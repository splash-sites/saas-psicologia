import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  asaasModo,
  asaasConfigurada,
  criarClienteAsaas,
  criarAssinaturaAsaas,
  cancelarAssinaturaAsaas,
  primeiraCobrancaDaAssinatura,
  buscarCobranca,
  assinaturaRemovidaNoAsaas,
  clienteAsaasParaAssinar,
} from "@/lib/asaas/client";

const originais = { modo: process.env.ASAAS_MODE, chave: process.env.ASAAS_API_KEY };

beforeEach(() => {
  delete process.env.ASAAS_MODE;
  delete process.env.ASAAS_API_KEY;
});

afterEach(() => {
  if (originais.modo === undefined) delete process.env.ASAAS_MODE;
  else process.env.ASAAS_MODE = originais.modo;
  if (originais.chave === undefined) delete process.env.ASAAS_API_KEY;
  else process.env.ASAAS_API_KEY = originais.chave;
});

describe("asaasModo / asaasConfigurada", () => {
  it("sem chave e sem modo explícito, é simulado", () => {
    expect(asaasModo()).toBe("mock");
    expect(asaasConfigurada()).toBe(false);
  });

  it("com chave e sem ASAAS_MODE, assume sandbox", () => {
    process.env.ASAAS_API_KEY = "chave-teste";
    expect(asaasModo()).toBe("sandbox");
    expect(asaasConfigurada()).toBe(true);
  });

  it("ASAAS_MODE=production respeita o valor mesmo com chave presente", () => {
    process.env.ASAAS_API_KEY = "chave-teste";
    process.env.ASAAS_MODE = "production";
    expect(asaasModo()).toBe("production");
  });

  it("ASAAS_MODE=mock força simulado mesmo com chave presente", () => {
    process.env.ASAAS_API_KEY = "chave-teste";
    process.env.ASAAS_MODE = "mock";
    expect(asaasModo()).toBe("mock");
  });
});

describe("modo simulado — nenhuma chamada de rede", () => {
  it("criarClienteAsaas devolve um id fabricado", async () => {
    const r = await criarClienteAsaas({ nome: "Teste", email: "t@t.com", cpfCnpj: "11144477735" });
    expect(r.id).toMatch(/^mock_cus_/);
  });

  it("criarAssinaturaAsaas devolve um id fabricado", async () => {
    const r = await criarAssinaturaAsaas({
      customerId: "mock_cus_x",
      valor: 49.9,
      primeiroVencimento: "2026-04-01",
      ciclo: "MONTHLY",
    });
    expect(r.id).toMatch(/^mock_sub_/);
  });

  it("cancelarAssinaturaAsaas não lança mesmo sem assinatura real", async () => {
    await expect(cancelarAssinaturaAsaas("mock_sub_x")).resolves.toBeUndefined();
  });

  it("primeiraCobrancaDaAssinatura e buscarCobranca devolvem null", async () => {
    expect(await primeiraCobrancaDaAssinatura("mock_sub_x")).toBeNull();
    expect(await buscarCobranca("mock_pay_x")).toBeNull();
  });
});

describe("criarClienteAsaas com o Asaas de verdade", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("cria o cliente sem as notificações do Asaas (taxa de mensageria)", async () => {
    process.env.ASAAS_MODE = "production";
    process.env.ASAAS_API_KEY = "chave-teste";
    const fetchFalso = vi.fn(async () => new Response(JSON.stringify({ id: "cus_1" })));
    vi.stubGlobal("fetch", fetchFalso);

    await criarClienteAsaas({ nome: "Teste", email: "t@t.com", cpfCnpj: "111.444.777-35" });

    const [url, init] = fetchFalso.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.asaas.com/v3/customers");
    expect(JSON.parse(String(init.body))).toMatchObject({
      cpfCnpj: "11144477735",
      notificationDisabled: true,
    });
  });
});

describe("assinaturaRemovidaNoAsaas", () => {
  beforeEach(() => {
    process.env.ASAAS_MODE = "production";
    process.env.ASAAS_API_KEY = "chave-teste";
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const responder = (corpo: unknown, status = 200) =>
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(corpo), { status })));

  it("lê o campo deleted da API", async () => {
    responder({ id: "sub_1", deleted: true });
    expect(await assinaturaRemovidaNoAsaas("sub_1")).toBe(true);
    responder({ id: "sub_1", deleted: false });
    expect(await assinaturaRemovidaNoAsaas("sub_1")).toBe(false);
  });

  it("404 conta como removida; outra falha não confirma nada", async () => {
    responder({ errors: [] }, 404);
    expect(await assinaturaRemovidaNoAsaas("sub_1")).toBe(true);
    responder({ errors: [] }, 500);
    expect(await assinaturaRemovidaNoAsaas("sub_1")).toBeNull();
  });

  it("em modo simulado não chama a API", async () => {
    process.env.ASAAS_MODE = "mock";
    expect(await assinaturaRemovidaNoAsaas("sub_1")).toBeNull();
  });
});

describe("clienteAsaasParaAssinar (reaproveita o cliente, 2026-11-30)", () => {
  const dados = { nome: "Ana", email: "ana@x.com", cpfCnpj: "111.444.777-35" };
  afterEach(() => vi.unstubAllGlobals());

  it("sem cliente anterior: cria", async () => {
    process.env.ASAAS_API_KEY = "chave-teste";
    const f = vi.fn(async () => new Response(JSON.stringify({ id: "cus_novo" })));
    vi.stubGlobal("fetch", f);
    expect((await clienteAsaasParaAssinar(null, dados)).id).toBe("cus_novo");
    expect((f.mock.calls[0] as unknown as [string])[0]).toMatch(/\/customers$/);
  });

  it("com cliente anterior: atualiza o mesmo, sem criar outro", async () => {
    process.env.ASAAS_API_KEY = "chave-teste";
    const f = vi.fn(async () => new Response(JSON.stringify({ id: "cus_antigo" })));
    vi.stubGlobal("fetch", f);
    expect((await clienteAsaasParaAssinar("cus_antigo", dados)).id).toBe("cus_antigo");
    const urls = f.mock.calls.map((c) => (c as unknown as [string])[0]);
    expect(urls).toHaveLength(2);
    expect(urls.every((u) => u.endsWith("/customers/cus_antigo"))).toBe(true);
    const corpo = JSON.parse(String((f.mock.calls[1] as unknown as [string, RequestInit])[1].body));
    expect(corpo).toMatchObject({ cpfCnpj: "11144477735", notificationDisabled: true });
  });

  it("cliente removido (404 ou deleted): cria um novo", async () => {
    process.env.ASAAS_API_KEY = "chave-teste";
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async () => (n++ === 0 ? new Response("nao", { status: 404 }) : new Response(JSON.stringify({ id: "cus_novo" })))));
    expect((await clienteAsaasParaAssinar("cus_sumiu", dados)).id).toBe("cus_novo");
    n = 0;
    vi.stubGlobal("fetch", vi.fn(async () => (n++ === 0 ? new Response(JSON.stringify({ id: "cus_x", deleted: true })) : new Response(JSON.stringify({ id: "cus_novo2" })))));
    expect((await clienteAsaasParaAssinar("cus_x", dados)).id).toBe("cus_novo2");
  });

  it("API fora do ar: erro sobe (não cria duplicado)", async () => {
    process.env.ASAAS_API_KEY = "chave-teste";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("erro", { status: 500 })));
    await expect(clienteAsaasParaAssinar("cus_antigo", dados)).rejects.toThrow();
  });

  it("simulado: devolve o mesmo id", async () => {
    expect((await clienteAsaasParaAssinar("mock_cus_1", dados)).id).toBe("mock_cus_1");
  });
});
