# Backup diário (Cloudflare R2)

O Supabase no plano grátis não faz backup, e o do Pro não copia o Storage. Todo
dia às 03:17 (Brasília) o GitHub Actions (`.github/workflows/backup.yml`) roda
`backup.sh`:

1. `pg_dump` dos schemas `public` e `auth` (contas, senhas cifradas, prontuário, tudo);
2. contagem de linhas por tabela (`contagens.tsv`, para conferir na restauração);
3. cópia de todos os arquivos do bucket `documentos`;
4. tudo num `.tar` **cifrado com age** (chave pública no GitHub, chave privada só offline);
5. envio para `diario/gradatim-AAAA-MM-DD-HHMM.tar.age` (UTC; com a hora porque o Bucket Lock de 25 dias impede substituir) no R2. O bucket apaga sozinho as cópias com mais de 30 dias.

Testado de ponta a ponta no Supabase local em 2026-12-01: backup → `db reset` → restauração →
contagens iguais nas 26 tabelas, 7 documentos de volta, login com a senha antiga, 142 testes de RLS ok.

## Configuração (uma vez)

**Chave do age** — gerar no próprio computador (`winget install FiloSottile.age`, depois
`age-keygen -o gradatim-backup-chave.txt`). O arquivo tem a chave privada (`AGE-SECRET-KEY-…`):
guardar no gerenciador de senhas **e** numa cópia offline. Sem ela nenhum backup abre. A linha
`# public key: age1…` vai para o secret `BACKUP_AGE_RECIPIENT`.

**Cloudflare R2** — criar o bucket (ex.: `gradatim-backup`); em Settings → Object lifecycle rules,
apagar objetos com prefixo `diario/` depois de 30 dias; em R2 → Manage API tokens, token
"Object Read & Write" **só para esse bucket**.

**Supabase** — Storage → S3 Configuration → New access key (endpoint
`https://<ref>.storage.supabase.co/storage/v1/s3`); a conexão do banco é a do **Session pooler**
(Connect → Session pooler; os runners do GitHub não têm IPv6 para a conexão direta).

**Secrets do GitHub** (Settings → Secrets and variables → Actions):

| Secret | Valor |
|---|---|
| `BACKUP_DB_URL` | `postgresql://postgres.<ref>:<senha>@aws-…-sa-east-1.pooler.supabase.com:5432/postgres` |
| `STORAGE_S3_ENDPOINT` | `https://<ref>.storage.supabase.co/storage/v1/s3` |
| `STORAGE_S3_KEY_ID` / `STORAGE_S3_SECRET` | chave S3 do Storage |
| `BACKUP_AGE_RECIPIENT` | `age1…` (chave pública) |
| `R2_ENDPOINT` | `https://<account id>.r2.cloudflarestorage.com` |
| `R2_KEY_ID` / `R2_SECRET` | token do R2 |
| `R2_BUCKET` | nome do bucket |

Depois: Actions → Backup → Run workflow, e conferir o arquivo no R2.

**Disparo pela Vercel (o agendamento do GitHub não é garantido — não disparou em 02/12 nem em 03/12,
e em 05/12 e 06/12 rodou com 9 h de atraso, às 12:43):** o cron `/api/cron/backup` (`vercel.json`,
~18:30 de Brasília) consulta a última execução bem-sucedida e, se não houve backup naquele dia
(data de Brasília), dispara o workflow. Precisa na Vercel (Production) de `CRON_SECRET` e de
`GITHUB_BACKUP_TOKEN`: GitHub → Settings (do seu perfil) → Developer settings → Personal access tokens →
Fine-grained tokens → Generate new token; Resource owner `splash-sites`; Only select repositories →
`saas-psicologia`; Repository permissions → **Actions: Read and write** (nada mais). O `/admin` mostra o
último backup e fica vermelho com mais de 30 h sem backup.

## Avisos

- **Teto de 9 GB:** o R2 não tem limite de gastos. Antes de enviar, o script soma o bucket + o arquivo novo; passando de 9 GB (o grátis vai até 10), falha sem enviar e o GitHub manda e-mail. Excedente custaria US$ 0,015/GB/mês. Ajustável com `R2_LIMITE_GB`.
- **Falha:** o GitHub manda e-mail para quem fez o último commit no workflow.
- **Repositório público sem commits por 60 dias:** o GitHub desliga os agendamentos (avisa por
  e-mail antes). Basta reativar em Actions.
- **Conta excluída** continua nas cópias por até 30 dias — a Privacidade precisa dizer isso.

## Restaurar

Precisa de `bash`, `psql`/`pg_restore` 17, `age` e AWS CLI (no Windows, mais fácil num contêiner
`alpine` com `apk add bash postgresql17-client age aws-cli tar coreutils diffutils findutils`).

1. Baixar o arquivo do dia no painel do R2.
2. Destino com as migrations aplicadas: Supabase local depois de `npx supabase db reset`, ou um
   projeto novo com as migrations rodadas.
3. Rodar (o script **apaga os dados do destino** antes):

```bash
RESTORE_DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres \
CONFIRMO_APAGAR_DESTINO=sim \
RESTORE_S3_ENDPOINT=http://127.0.0.1:54321/storage/v1/s3 RESTORE_S3_REGION=local \
RESTORE_S3_KEY_ID=… RESTORE_S3_SECRET=… \
bash scripts/backup/restaurar.sh gradatim-2026-12-01-0600.tar.age gradatim-backup-chave.txt
```

O script restaura só os dados (a estrutura vem das migrations), com triggers e FKs desligados
durante a carga, confere as contagens tabela por tabela e devolve os documentos ao bucket.

**Teste de restauração: uma vez por mês**, no Supabase local, com o backup mais recente.
Backup que nunca foi restaurado não é backup.

Recuperar **uma conta só** (ex.: excluída por engano): restaurar o backup num Supabase local e
copiar as linhas daquela `psicologa_id` para produção — fazer com cuidado, conta por conta.
