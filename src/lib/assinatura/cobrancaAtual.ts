import type { SupabaseClient } from "@supabase/supabase-js";
import { cobrancasDaAssinatura, type CobrancaAsaas } from "@/lib/asaas/client";

// "Cobrança atual" da assinatura (2026-12-01, decisão do usuário). O Asaas cria
// a cobrança seguinte ~40 dias antes do vencimento; antes, o webhook trocava o
// link e a data pela cobrança nova mesmo com a anterior em aberto — o "Pagar
// agora" abria a fatura de dezembro com a de novembro por pagar, e a tela de
// uma conta atrasada mostrava "Venceu em" com a data da próxima. Agora a
// cobrança atual é sempre a MAIS ANTIGA ainda não paga.

const EM_ABERTO = new Set(["PENDING", "OVERDUE"]);
const PAGA = new Set(["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH", "DUNNING_RECEIVED"]);

export type SituacaoCobrancas = {
  /** A mais antiga em aberto (pendente ou vencida); null = nada a pagar. */
  emAberto: CobrancaAsaas | null;
  /** Alguma cobrança vencida e não paga. */
  temVencida: boolean;
  /**
   * O período atual está pago: a cobrança mais recente que já venceu (ou, se
   * nenhuma venceu ainda, a primeira — paga adiantado) foi recebida.
   */
  periodoPago: boolean;
};

export function situacaoDasCobrancas(lista: CobrancaAsaas[], hoje: string): SituacaoCobrancas {
  const porData = [...lista].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const emAberto = porData.find((c) => EM_ABERTO.has(c.status)) ?? null;
  const temVencida = porData.some((c) => c.status === "OVERDUE");
  const vencidas = porData.filter((c) => c.dueDate <= hoje);
  const referencia = vencidas.length ? vencidas[vencidas.length - 1] : porData[0];
  return { emAberto, temVencida, periodoPago: Boolean(referencia && PAGA.has(referencia.status)) };
}

/**
 * Lê as cobranças da assinatura no Asaas e grava a cobrança atual (link,
 * valor e vencimento da mais antiga em aberto; sem nenhuma, limpa o link).
 * Devolve a situação, ou null se a API não respondeu (nada é gravado).
 */
export async function atualizarCobrancaAtual(
  admin: SupabaseClient,
  psicologaId: string,
  subscriptionId: string,
  hoje: string = new Date().toISOString().slice(0, 10),
): Promise<SituacaoCobrancas | null> {
  const lista = await cobrancasDaAssinatura(subscriptionId);
  if (lista === null) return null;
  const s = situacaoDasCobrancas(lista, hoje);
  await admin
    .from("assinaturas")
    .update(
      s.emAberto
        ? {
            invoice_url_atual: s.emAberto.invoiceUrl,
            valor_fatura_atual: s.emAberto.value,
            proximo_vencimento: s.emAberto.dueDate,
          }
        : { invoice_url_atual: null, valor_fatura_atual: null },
    )
    .eq("psicologa_id", psicologaId)
    .eq("asaas_subscription_id", subscriptionId);
  return s;
}
