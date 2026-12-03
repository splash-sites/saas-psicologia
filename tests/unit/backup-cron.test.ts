import { afterEach, describe, expect, it, vi } from "vitest";

const pedido = (segredo?: string) =>
  new Request("http://x/api/cron/backup", segredo ? { headers: { authorization: `Bearer ${segredo}` } } : {});

function githubCom(ultimaExecucao: string | null, statusDisparo = 204) {
  const chamadas: { url: string; method: string }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      chamadas.push({ url, method: init?.method ?? "GET" });
      if (url.endsWith("/dispatches")) return new Response(null, { status: statusDisparo });
      return Response.json({ workflow_runs: ultimaExecucao ? [{ run_started_at: ultimaExecucao }] : [] });
    }),
  );
  return chamadas;
}

describe("cron do backup", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("sem CRON_SECRET ou com segredo errado responde 401 e não chama o GitHub", async () => {
    const chamadas = githubCom(null);
    const { GET } = await import("@/app/api/cron/backup/route");
    vi.stubEnv("CRON_SECRET", "");
    expect((await GET(pedido())).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "certo");
    expect((await GET(pedido("errado"))).status).toBe(401);
    expect(chamadas).toHaveLength(0);
  });

  it("não dispara se o backup já rodou nas últimas 20 h", async () => {
    vi.stubEnv("CRON_SECRET", "certo");
    vi.stubEnv("GITHUB_BACKUP_TOKEN", "t");
    const chamadas = githubCom(new Date(Date.now() - 2 * 3_600_000).toISOString());
    const { GET } = await import("@/app/api/cron/backup/route");
    const r = await GET(pedido("certo"));
    expect(await r.json()).toMatchObject({ disparado: false });
    expect(chamadas.some((c) => c.method === "POST")).toBe(false);
  });

  it("dispara se o último backup é antigo ou não existe", async () => {
    vi.stubEnv("CRON_SECRET", "certo");
    vi.stubEnv("GITHUB_BACKUP_TOKEN", "t");
    for (const ultima of [new Date(Date.now() - 30 * 3_600_000).toISOString(), null]) {
      const chamadas = githubCom(ultima);
      const { GET } = await import("@/app/api/cron/backup/route");
      const r = await GET(pedido("certo"));
      expect(r.status).toBe(200);
      expect(await r.json()).toMatchObject({ disparado: true });
      expect(chamadas.filter((c) => c.method === "POST" && c.url.endsWith("/dispatches"))).toHaveLength(1);
    }
  });

  it("responde 502 quando o GitHub recusa o disparo (ou falta o token)", async () => {
    vi.stubEnv("CRON_SECRET", "certo");
    vi.stubEnv("GITHUB_BACKUP_TOKEN", "t");
    githubCom(null, 403);
    const { GET } = await import("@/app/api/cron/backup/route");
    expect((await GET(pedido("certo"))).status).toBe(502);
    vi.stubEnv("GITHUB_BACKUP_TOKEN", "");
    expect((await GET(pedido("certo"))).status).toBe(502);
  });
});
