import "server-only";

// Backup diário (GitHub Actions, scripts/backup/). O agendamento do próprio
// GitHub não é garantido (não disparou em 2026-12-02 nem em 2026-12-03), então
// o cron da Vercel também dispara o workflow e o /admin mostra o último
// backup que deu certo.
//
// GITHUB_BACKUP_TOKEN: token "fine-grained" só deste repositório, com a única
// permissão "Actions: Read and write" (dispara e lê execuções; não lê nem
// altera o código).

const WORKFLOW =
  "https://api.github.com/repos/splash-sites/saas-psicologia/actions/workflows/backup.yml";

/** Sem backup bem-sucedido há mais que isso = atrasado (o normal é ~24 h). */
export const HORAS_BACKUP_ATRASADO = 30;

function cabecalhos(token: string): HeadersInit {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "gradatim-backup",
  };
}

export type UltimoBackup =
  | { ok: true; quando: string | null }
  | { ok: false; motivo: "sem_token" | "erro" };

/** Início da última execução do backup que terminou com sucesso. */
export async function ultimoBackup(): Promise<UltimoBackup> {
  const token = process.env.GITHUB_BACKUP_TOKEN;
  if (!token) return { ok: false, motivo: "sem_token" };
  try {
    const r = await fetch(`${WORKFLOW}/runs?status=success&per_page=1`, {
      headers: cabecalhos(token),
      cache: "no-store",
    });
    if (!r.ok) return { ok: false, motivo: "erro" };
    const j = (await r.json()) as { workflow_runs?: { run_started_at?: string; created_at: string }[] };
    const run = j.workflow_runs?.[0];
    return { ok: true, quando: run ? (run.run_started_at ?? run.created_at) : null };
  } catch {
    return { ok: false, motivo: "erro" };
  }
}

/** Pede ao GitHub para rodar o workflow (o mesmo "Run workflow" da tela). */
export async function dispararBackup(): Promise<boolean> {
  const token = process.env.GITHUB_BACKUP_TOKEN;
  if (!token) return false;
  try {
    const r = await fetch(`${WORKFLOW}/dispatches`, {
      method: "POST",
      headers: { ...cabecalhos(token), "Content-Type": "application/json" },
      body: JSON.stringify({ ref: "main" }),
      cache: "no-store",
    });
    return r.status === 204;
  } catch {
    return false;
  }
}

export function horasDesde(iso: string, agora = Date.now()): number {
  return (agora - new Date(iso).getTime()) / 3_600_000;
}

/** Data (AAAA-MM-DD) em Brasília. */
export function diaEmBrasilia(quando: string | number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(quando));
}
