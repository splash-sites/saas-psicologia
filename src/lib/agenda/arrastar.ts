// Arrastar e soltar para remarcar na grade semanal (decisões do usuário,
// 2026-12-02): só consulta agendada que ainda não terminou, para um horário
// que ainda não começou, encaixando de 15 em 15 minutos, mantendo a duração.
// Ao soltar, a psicóloga confirma antes de salvar. Lógica pura (sem React).

import { BR_OFFSET } from "./datas";
import { sobrepoe } from "./overlap";
import { NOMES_DIA, paraHora, paraMinutos, type HorarioDia } from "./horarioAtendimento";

export const ENCAIXE_MIN = 15;

/** Pode ser arrastada: agendada e ainda não terminou. */
export function podeArrastar(c: { status: string; fim: string }, agora: Date): boolean {
  return c.status === "agendada" && new Date(c.fim).getTime() > agora.getTime();
}

/**
 * Minuto do dia (Brasília) onde o bloco começa, a partir do topo do bloco em
 * pixels dentro da coluna. Encaixa no múltiplo de 15 mais próximo e não deixa
 * o bloco sair da faixa exibida.
 */
export function minutoDoTopo(p: {
  topoPx: number;
  horaPx: number;
  minIni: number;
  minFim: number;
  duracaoMin: number;
}): number {
  const bruto = p.minIni + (p.topoPx / p.horaPx) * 60;
  const encaixado = Math.round(bruto / ENCAIXE_MIN) * ENCAIXE_MIN;
  const ultimo = Math.max(p.minIni, p.minFim - p.duracaoMin);
  return Math.min(Math.max(encaixado, p.minIni), ultimo);
}

/** Início e fim (ISO) de um bloco que começa em `minuto` do dia `dia`. */
export function intervaloNoDia(dia: string, minuto: number, duracaoMin: number): { inicio: string; fim: string } {
  const inicio = new Date(`${dia}T${paraHora(minuto)}:00${BR_OFFSET}`);
  return {
    inicio: inicio.toISOString(),
    fim: new Date(inicio.getTime() + duracaoMin * 60_000).toISOString(),
  };
}

export type Impedimento = "passou" | "ocupado" | "dia_bloqueado";

export const MENSAGEM_IMPEDIMENTO: Record<Impedimento, string> = {
  passou: "Horário já passou",
  ocupado: "Horário ocupado",
  dia_bloqueado: "Dia com evento de dia inteiro",
};

/** Por que não dá para soltar ali (null = dá). */
export function impedimento(p: {
  inicio: string;
  fim: string;
  agora: Date;
  /** Consultas não canceladas (menos a arrastada) e eventos com horário. */
  ocupados: { inicio: string; fim: string }[];
  diaBloqueado: boolean;
}): Impedimento | null {
  if (new Date(p.inicio).getTime() <= p.agora.getTime()) return "passou";
  if (p.diaBloqueado) return "dia_bloqueado";
  if (p.ocupados.some((o) => sobrepoe(p.inicio, p.fim, o.inicio, o.fim))) return "ocupado";
  return null;
}

/**
 * Avisos que não impedem (mesma regra do formulário: o horário de atendimento
 * só orienta). `dow` 0 = domingo.
 */
export function foraDoAtendimento(horario: HorarioDia[], dow: number, minuto: number, duracaoMin: number): string | null {
  const h = horario.find((x) => x.dia === dow);
  if (!h || !h.ativo) {
    return `${NOMES_DIA[dow]} está fora do seu horário de atendimento. Dá para remarcar mesmo assim.`;
  }
  if (minuto < paraMinutos(h.inicio) || minuto + duracaoMin > paraMinutos(h.fim)) {
    return `Fora do seu horário de atendimento de ${NOMES_DIA[dow].toLowerCase()} (${h.inicio}–${h.fim}). Dá para remarcar mesmo assim.`;
  }
  return null;
}
