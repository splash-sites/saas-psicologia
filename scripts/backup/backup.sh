#!/usr/bin/env bash
# Backup diário do Gradatim (banco + documentos) para o Cloudflare R2.
#
# O Supabase no plano grátis não faz backup nenhum, e o do Pro não copia o
# Storage. Este script:
#   1. faz pg_dump dos schemas public e auth (formato custom, já comprimido);
#   2. conta as linhas de cada tabela (para conferir na restauração);
#   3. baixa todos os arquivos do bucket "documentos" (API S3 do Supabase);
#   4. junta tudo num tar e CIFRA com age (chave pública: quem roda o backup
#      não consegue abrir o arquivo — só quem tem a chave privada, offline);
#   5. envia para o R2. A limpeza das cópias antigas é a regra de ciclo de
#      vida do próprio bucket (30 dias).
#
# Nada de dado ou contagem vai para o log (o repositório é público e os logs
# do GitHub Actions também): só o tamanho do arquivo cifrado.
#
# Variáveis (todas obrigatórias):
#   BACKUP_DB_URL          conexão Postgres (pooler de sessão do Supabase)
#   STORAGE_S3_ENDPOINT    https://<ref>.storage.supabase.co/storage/v1/s3
#   STORAGE_S3_REGION      região do projeto (sa-east-1)
#   STORAGE_S3_KEY_ID      chave S3 do Storage (Storage → S3 → Access keys)
#   STORAGE_S3_SECRET
#   BACKUP_AGE_RECIPIENT   chave PÚBLICA do age (age1…)
#   R2_ENDPOINT            https://<account id>.r2.cloudflarestorage.com
#   R2_KEY_ID              token do R2 só para o bucket de backup
#   R2_SECRET
#   R2_BUCKET              nome do bucket
set -euo pipefail
umask 077

for v in BACKUP_DB_URL STORAGE_S3_ENDPOINT STORAGE_S3_REGION STORAGE_S3_KEY_ID \
  STORAGE_S3_SECRET BACKUP_AGE_RECIPIENT R2_ENDPOINT R2_KEY_ID R2_SECRET R2_BUCKET; do
  if [ -z "${!v:-}" ]; then echo "Falta a variável $v" >&2; exit 1; fi
done

# AWS CLI recente manda checksums que nem todo S3 compatível aceita.
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required
export AWS_RESPONSE_CHECKSUM_VALIDATION=when_required

DIA="$(date -u +%Y-%m-%d-%H%M)"  # com a hora: o Bucket Lock do R2 não deixa substituir
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/gradatim-backup/documentos"
DEST="$TMP/gradatim-backup"

echo "1/4 Banco"
pg_dump "$BACKUP_DB_URL" --format=custom --no-owner --no-privileges \
  --schema=public --schema=auth --file "$DEST/banco.dump"

# Contagem exata de cada tabela (public + auth.users), para a restauração
# conferir que nada faltou.
psql "$BACKUP_DB_URL" -X -q -v ON_ERROR_STOP=1 -tA -F $'\t' > "$DEST/contagens.tsv" <<'SQL'
select format('select %L, count(*) from %I.%I', schemaname || '.' || tablename, schemaname, tablename)
from pg_tables
where schemaname = 'public' or (schemaname = 'auth' and tablename = 'users')
order by schemaname, tablename
\gexec
SQL

echo "2/4 Documentos"
AWS_ACCESS_KEY_ID="$STORAGE_S3_KEY_ID" AWS_SECRET_ACCESS_KEY="$STORAGE_S3_SECRET" \
  aws s3 sync "s3://documentos" "$DEST/documentos" \
  --endpoint-url "$STORAGE_S3_ENDPOINT" --region "$STORAGE_S3_REGION" --only-show-errors

{
  echo "Backup do Gradatim — $DIA (UTC)"
  echo "banco.dump: pg_dump custom dos schemas public e auth"
  echo "contagens.tsv: linhas por tabela no momento do backup"
  echo "documentos/: arquivos do bucket documentos (<psicologa>/<id>.<ext>)"
  echo "Restaurar: scripts/backup/restaurar.sh (ver scripts/backup/LEIA-ME.md)"
} > "$DEST/LEIA-ME.txt"

echo "3/4 Cifrando"
tar -C "$TMP" -cf - gradatim-backup | age -r "$BACKUP_AGE_RECIPIENT" -o "$TMP/backup.tar.age"
rm -rf "$DEST"

echo "4/4 Enviando"
# Teto no bucket (o R2 não tem limite próprio): o grátis vai até 10 GB, então
# acima de 9 GB o backup falha sem enviar — o GitHub avisa por e-mail e nada
# é cobrado. Ajustável com R2_LIMITE_GB.
LIMITE=$(( ${R2_LIMITE_GB:-9} * 1024 * 1024 * 1024 ))
NOVO=$(stat -c %s "$TMP/backup.tar.age")
USADO=$(AWS_ACCESS_KEY_ID="$R2_KEY_ID" AWS_SECRET_ACCESS_KEY="$R2_SECRET" \
  aws s3 ls "s3://$R2_BUCKET" --recursive --summarize \
  --endpoint-url "$R2_ENDPOINT" --region auto | awk '/Total Size:/ {print $3}')
if [ $(( ${USADO:-0} + NOVO )) -gt "$LIMITE" ]; then
  echo "Bucket passaria de ${R2_LIMITE_GB:-9} GB — backup NÃO enviado. Ver scripts/backup/LEIA-ME.md." >&2
  exit 1
fi
AWS_ACCESS_KEY_ID="$R2_KEY_ID" AWS_SECRET_ACCESS_KEY="$R2_SECRET" \
  aws s3 cp "$TMP/backup.tar.age" "s3://$R2_BUCKET/diario/gradatim-$DIA.tar.age" \
  --endpoint-url "$R2_ENDPOINT" --region auto --only-show-errors

echo "Backup enviado: $(du -h "$TMP/backup.tar.age" | cut -f1)"
