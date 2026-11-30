import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { asaasModo, cobrancasDaAssinatura } from "@/lib/asaas/client";

// Cupom de desconto só conta como usado depois do 1º pagamento (decisão do
// usuário, 2026-11-30). Caso real: assinou o semestral com cupom, cancelou sem
// pagar, foi assinar o trimestral e o cupom vinha como "já usou". Cancelar uma
// assinatura que nunca teve pagamento devolve o cupom (apaga a reserva ligada
// a ela): ela pode usá-lo de novo e a vaga do limite de usos volta.

/** Status de cobrança do Asaas que contam como "já pagou" (inclusive estornada depois). */
const PAGO = new Set([
  "RECEIVED",
  "CONFIRMED",
  "RECEIVED_IN_CASH",
  "DUNNING_RECEIVED",
  "REFUNDED",
  "REFUND_REQUESTED",
  "REFUND_IN_PROGRESS",
  "CHARGEBACK_REQUESTED",
  "CHARGEBACK_DISPUTE",
  "AWAITING_CHARGEBACK_REVERSAL",
]);

export function statusDePago(status: string | null | undefined): boolean {
  return status != null && PAGO.has(status);
}

/**
 * A assinatura teve algum pagamento? Olha o registro do webhook (eventos de
 * pagamento confirmado dela) e, se `consultarAsaas`, as cobranças na API.
 * Dúvida (API fora do ar) = true: na dúvida o cupom continua usado.
 */
export async function assinaturaTevePagamento(
  admin: SupabaseClient,
  subscriptionId: string,
  { consultarAsaas }: { consultarAsaas: boolean },
): Promise<boolean> {
  const { data: eventos, error } = await admin
    .from("assinatura_eventos")
    .select("id")
    .in("tipo_evento", ["PAYMENT_CONFIRMED", "PAYMENT_RECEIVED"])
    .eq("payload->payment->>subscription", subscriptionId)
    .limit(1);
  if (error) return true;
  if ((eventos ?? []).length > 0) return true;
  if (!consultarAsaas || asaasModo() === "mock") return false;
  const cobrancas = await cobrancasDaAssinatura(subscriptionId);
  if (cobrancas === null) return true;
  return cobrancas.some((c) => statusDePago(c.status));
}

/**
 * Assinatura cancelada sem nenhum pagamento: o cupom de desconto ligado a ela
 * volta a ficar livre. `jaPagou` = o chamador já sabe (ex.: status "ativa" no
 * modo simulado, que não grava eventos de pagamento).
 */
export async function liberarCupomSemPagamento(
  admin: SupabaseClient,
  subscriptionId: string,
  opcoes: { consultarAsaas: boolean; jaPagou?: boolean },
): Promise<boolean> {
  if (opcoes.jaPagou) return false;
  if (await assinaturaTevePagamento(admin, subscriptionId, opcoes)) return false;
  const { data } = await admin
    .from("cupom_descontos")
    .delete()
    .eq("asaas_subscription_id", subscriptionId)
    .select("id");
  return (data ?? []).length > 0;
}
