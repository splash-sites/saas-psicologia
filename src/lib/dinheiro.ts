import { z } from "@/lib/zod";

/** Máximo de um valor em reais (sessão, consulta, lançamento) — igual aos CHECKs do banco. */
export const VALOR_MAXIMO = 100000;

/**
 * Valor em reais opcional vindo de formulário: vazio vira undefined, aceita
 * o formato da máscara ("2.000,50") e vírgula ou ponto decimal, maior que
 * zero, no máximo 2 casas.
 */
export function valorOpcional(vazio = "Informe um valor maior que zero, ou deixe em branco") {
  return z
    .string()
    .trim()
    .transform((v) => (v === "" ? undefined : numeroDoValor(v)))
    .pipe(
      z
        .number({ error: "Valor inválido" })
        .positive(vazio)
        .max(VALOR_MAXIMO, "Valor acima do limite (R$ 100.000)")
        .multipleOf(0.01, "Use no máximo 2 casas decimais")
        .optional(),
    )
    .optional();
}

// Máscara de dinheiro dos campos de valor (2026-12-08, decisão do usuário):
// enquanto digita, "2000" vira "2.000"; ao sair do campo, "2.000,00". A vírgula
// separa os centavos (até 2 casas); os pontos de milhar são postos pela máscara.

/** Formata o que está sendo digitado: "2000" → "2.000", "150,5" → "150,5". */
export function mascararDinheiro(texto: string): string {
  const limpo = texto.replace(/[^\d,]/g, "");
  const virgula = limpo.indexOf(",");
  const inteiro = (virgula === -1 ? limpo : limpo.slice(0, virgula)).replace(/^0+(?=\d)/, "");
  const centavos = virgula === -1 ? null : limpo.slice(virgula + 1).replace(/,/g, "").slice(0, 2);
  const comPontos = inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  if (centavos === null) return comPontos;
  return `${comPontos || "0"},${centavos}`;
}

/** Ao sair do campo: completa os centavos ("2.000" → "2.000,00", "150,5" → "150,50"). */
export function completarCentavos(texto: string): string {
  const m = mascararDinheiro(texto);
  if (m === "") return "";
  const [inteiro, centavos = ""] = m.split(",");
  return `${inteiro || "0"},${centavos.padEnd(2, "0")}`;
}

/** Número do banco para o campo: 2000 → "2.000,00"; null → "". */
export function valorParaCampo(valor: number | string | null | undefined): string {
  if (valor === null || valor === undefined || valor === "") return "";
  const n = Number(valor);
  if (!Number.isFinite(n)) return "";
  return n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * Texto do campo para número: "2.000,50" → 2000.5. Sem vírgula, aceita também
 * o ponto decimal ("180.50", vindo de requisição) e só-milhar ("2.000").
 * Texto que não é valor devolve NaN.
 */
export function numeroDoValor(texto: string): number {
  const t = texto.trim().replace(/^R\$\s*/, "");
  if (t === "") return NaN;
  if (t.includes(",")) {
    return /^(\d{1,3}(\.\d{3})*|\d+),\d*$/.test(t) ? Number(t.replace(/\./g, "").replace(",", ".")) : NaN;
  }
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) return Number(t.replace(/\./g, ""));
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
}
