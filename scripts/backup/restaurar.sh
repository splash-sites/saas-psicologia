#!/usr/bin/env bash
# Restaura um backup do Gradatim (ver LEIA-ME.md).
#
# O destino precisa ser um banco com as migrations já aplicadas (Supabase
# local depois de `npx supabase db reset`, ou um projeto novo). O script
# APAGA os dados de public e auth do destino antes de restaurar — por isso
# exige CONFIRMO_APAGAR_DESTINO=sim.
#
# Uso:
#   RESTORE_DB_URL=postgresql://… CONFIRMO_APAGAR_DESTINO=sim \
#     scripts/backup/restaurar.sh gradatim-2026-12-01.tar.age chave-age.txt
#
# Documentos (opcional): com RESTORE_S3_ENDPOINT, RESTORE_S3_REGION,
# RESTORE_S3_KEY_ID e RESTORE_S3_SECRET, os arquivos voltam para o bucket
# "documentos" do destino.
set -euo pipefail
umask 077

ARQUIVO="${1:?Informe o arquivo .tar.age}"
CHAVE="${2:?Informe o arquivo da chave privada do age}"
: "${RESTORE_DB_URL:?Falta RESTORE_DB_URL}"
if [ "${CONFIRMO_APAGAR_DESTINO:-}" != "sim" ]; then
  echo "Isto apaga os dados do banco de destino. Rode com CONFIRMO_APAGAR_DESTINO=sim." >&2
  exit 1
fi

export AWS_REQUEST_CHECKSUM_CALCULATION=when_required
export AWS_RESPONSE_CHECKSUM_VALIDATION=when_required

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "1/5 Abrindo o backup"
age -d -i "$CHAVE" "$ARQUIVO" | tar -C "$TMP" -xf -
SRC="$TMP/gradatim-backup"
cat "$SRC/LEIA-ME.txt"

echo "2/5 Limpando o destino"
# session_replication_role=replica desliga triggers e FKs durante a carga:
# os dados já passaram pelas regras quando foram gravados, e regras novas
# (ex.: CPF com dígito verificador) recusariam registros antigos.
psql "$RESTORE_DB_URL" -X -q -v ON_ERROR_STOP=1 <<'SQL'
set client_min_messages = warning;
set session_replication_role = replica;
do $$
declare t record;
begin
  for t in
    select schemaname, tablename from pg_tables
    where schemaname = 'public'
       or (schemaname = 'auth' and tablename <> 'schema_migrations')
  loop
    execute format('truncate table %I.%I cascade', t.schemaname, t.tablename);
  end loop;
end $$;
SQL

echo "3/5 Restaurando os dados"
# Só dados e valores de sequência; a estrutura vem das migrations do destino.
pg_restore -l "$SRC/banco.dump" \
  | grep -E ' (TABLE DATA|SEQUENCE SET) ' \
  | grep -v ' auth schema_migrations ' > "$TMP/lista.txt"
# O papel postgres do Supabase pode dar SET nesse parâmetro dentro da sessão,
# mas não na conexão (PGOPTIONS) — por isso o SQL passa pelo psql.
{
  echo "set session_replication_role = replica;"
  pg_restore --data-only --no-owner -L "$TMP/lista.txt" -f - "$SRC/banco.dump"
} | psql "$RESTORE_DB_URL" -X -q -v ON_ERROR_STOP=1 --single-transaction > /dev/null

echo "4/5 Conferindo as contagens"
psql "$RESTORE_DB_URL" -X -q -v ON_ERROR_STOP=1 -tA -F $'\t' > "$TMP/contagens-destino.tsv" <<'SQL'
select format('select %L, count(*) from %I.%I', schemaname || '.' || tablename, schemaname, tablename)
from pg_tables
where schemaname = 'public' or (schemaname = 'auth' and tablename = 'users')
order by schemaname, tablename
\gexec
SQL
if diff "$SRC/contagens.tsv" "$TMP/contagens-destino.tsv" > "$TMP/diferencas.txt"; then
  echo "Contagens iguais em $(wc -l < "$SRC/contagens.tsv") tabelas."
else
  echo "ATENÇÃO: contagens diferentes (< backup, > destino):" >&2
  cat "$TMP/diferencas.txt" >&2
  exit 1
fi

echo "5/5 Documentos"
QTD="$(find "$SRC/documentos" -type f | wc -l | tr -d ' ')"
if [ -n "${RESTORE_S3_ENDPOINT:-}" ]; then
  AWS_ACCESS_KEY_ID="${RESTORE_S3_KEY_ID:?}" AWS_SECRET_ACCESS_KEY="${RESTORE_S3_SECRET:?}" \
    aws s3 sync "$SRC/documentos" "s3://documentos" \
    --endpoint-url "$RESTORE_S3_ENDPOINT" --region "${RESTORE_S3_REGION:?}" --only-show-errors
  echo "$QTD arquivos enviados ao bucket documentos."
else
  echo "$QTD arquivos no backup (sem RESTORE_S3_ENDPOINT, não foram enviados)."
fi
echo "Restauração concluída."
