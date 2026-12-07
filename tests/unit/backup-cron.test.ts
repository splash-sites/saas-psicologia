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
    vi.useRealTimers();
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

  it("não dispara se já houve backup hoje (data de Brasília)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-07T21:30:00Z")); // 18:30 em Brasília
    vi.stubEnv("CRON_SECRET", "certo");
    vi.stubEnv("GITHUB_BACKUP_TOKEN", "t");
    const chamadas = githubCom("2026-12-07T03:30:00Z"); // 00:30 em Brasília
    const { GET } = await import("@/app/api/cron/backup/route");
    const r = await GET(pedido("certo"));
    expect(await r.json()).toMatchObject({ disparado: false });
    expect(chamadas.some((c) => c.method === "POST")).toBe(false);
  });

  it("dispara se o último backup é de ontem (mesmo com menos de 24 h) ou não existe", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-07T21:30:00Z")); // 18:30 em Brasília
    vi.stubEnv("CRON_SECRET", "certo");
    vi.stubEnv("GITHUB_BACKUP_TOKEN", "t");
    // 06/12 às 23:59 em Brasília (já 07/12 em UTC) e 06/12 às 12:43
    for (const ultima of ["2026-12-07T02:59:00Z", "2026-12-06T15:43:22Z", null]) {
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
