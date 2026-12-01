import { describe, it, expect } from "vitest";
import { situacaoDasCobrancas } from "@/lib/assinatura/cobrancaAtual";
import type { CobrancaAsaas } from "@/lib/asaas/client";

const c = (dueDate: string, status: string, id = dueDate): CobrancaAsaas => ({
  id,
  status,
  value: 49.9,
  subscription: "sub_1",
  invoiceUrl: `https://asaas/${id}`,
  dueDate,
  billingType: "UNDEFINED",
});

// Caso real de 2026-12-01: a de 28/11 vencida e a de 28/12 já criada.
describe("cobrança atual = a mais antiga em aberto", () => {
  it("vencida de novembro fica na frente da de dezembro já criada", () => {
    const s = situacaoDasCobrancas([c("2026-12-28", "PENDING"), c("2026-11-28", "OVERDUE"), c("2026-10-28", "RECEIVED")], "2026-12-01");
    expect(s.emAberto?.dueDate).toBe("2026-11-28");
    expect(s.temVencida).toBe(true);
    expect(s.periodoPago).toBe(false);
  });

  it("antes de vencer, a de novembro continua a atual mesmo com a de dezembro criada", () => {
    const s = situacaoDasCobrancas([c("2026-11-28", "PENDING"), c("2026-12-28", "PENDING"), c("2026-10-28", "RECEIVED")], "2026-11-20");
    expect(s.emAberto?.dueDate).toBe("2026-11-28");
    expect(s.temVencida).toBe(false);
    // Período atual (outubro) pago.
    expect(s.periodoPago).toBe(true);
  });

  it("paga a de novembro: a de dezembro vira a atual e o período está pago", () => {
    const s = situacaoDasCobrancas([c("2026-11-28", "RECEIVED"), c("2026-12-28", "PENDING")], "2026-12-01");
    expect(s.emAberto?.dueDate).toBe("2026-12-28");
    expect(s.periodoPago).toBe(true);
  });

  it("cobrança antiga paga não libera quem tem a atual vencida; estornada não conta como paga", () => {
    expect(situacaoDasCobrancas([c("2026-10-28", "RECEIVED"), c("2026-11-28", "OVERDUE")], "2026-12-01").periodoPago).toBe(false);
    expect(situacaoDasCobrancas([c("2026-11-28", "REFUNDED")], "2026-12-01").periodoPago).toBe(false);
  });

  it("primeira cobrança ainda no futuro (teste grátis): paga adiantado conta; nada em aberto", () => {
    expect(situacaoDasCobrancas([c("2026-12-10", "CONFIRMED")], "2026-12-01")).toMatchObject({ emAberto: null, periodoPago: true, temVencida: false });
    expect(situacaoDasCobrancas([c("2026-12-10", "PENDING")], "2026-12-01").periodoPago).toBe(false);
    expect(situacaoDasCobrancas([], "2026-12-01")).toMatchObject({ emAberto: null, periodoPago: false });
  });
});

describe("cancelamento automático no 2º atraso (2026-12-01)", () => {
  it("uma vencida: só atrasada; duas vencidas: cancela", async () => {
    const { deveCancelarPorAtraso } = await import("@/lib/assinatura/cobrancaAtual");
    const uma = situacaoDasCobrancas([c("2026-11-28", "OVERDUE"), c("2026-12-28", "PENDING")], "2026-12-01");
    expect(uma.vencidas).toBe(1);
    expect(deveCancelarPorAtraso(uma)).toBe(false);
    const duas = situacaoDasCobrancas([c("2026-11-28", "OVERDUE"), c("2026-12-28", "OVERDUE"), c("2027-01-28", "PENDING")], "2026-12-29");
    expect(duas.vencidas).toBe(2);
    expect(deveCancelarPorAtraso(duas)).toBe(true);
    // Pagou a de novembro e depois a de dezembro venceu: uma só, não cancela.
    const pagouUma = situacaoDasCobrancas([c("2026-11-28", "RECEIVED"), c("2026-12-28", "OVERDUE")], "2026-12-29");
    expect(deveCancelarPorAtraso(pagouUma)).toBe(false);
  });
});

describe("tolerância de 7 dias para manter o dia de vencimento (2026-12-01)", () => {
  it("venceu 01/12: até 06/12 paga a vencida; de 07/12 em diante volta com data nova", async () => {
    const { voltaComNovaData, diasDeAtraso } = await import("@/lib/assinatura/tela");
    const a = { status: "atrasada", proximo_vencimento: "2026-12-01" };
    expect(diasDeAtraso("2026-12-01", "2026-12-06")).toBe(5);
    expect(voltaComNovaData(a, "2026-12-06")).toBe(false);
    expect(voltaComNovaData(a, "2026-12-07")).toBe(true);
    expect(voltaComNovaData(a, "2026-12-08")).toBe(true);
    expect(voltaComNovaData({ status: "atrasada", proximo_vencimento: null }, "2026-12-08")).toBe(true);
    expect(voltaComNovaData({ status: "ativa", proximo_vencimento: "2026-10-01" }, "2026-12-08")).toBe(false);
    // Sem fatura para pagar: volta assinando de novo, mesmo dentro do prazo.
    expect(voltaComNovaData({ ...a, invoice_url_atual: null }, "2026-12-03")).toBe(true);
    expect(voltaComNovaData({ ...a, invoice_url_atual: "https://asaas/f" }, "2026-12-03")).toBe(false);
  });
});
