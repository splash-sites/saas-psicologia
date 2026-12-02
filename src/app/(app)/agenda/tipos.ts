import type { EstadoVisual } from "@/lib/agenda/grade";
import type {
  ConsultaStatus,
  Modalidade,
  Recorrencia,
} from "@/lib/agenda/types";

export type ItemConsulta = {
  id: string;
  inicio: string;
  fim: string;
  modalidade: Modalidade;
  status: ConsultaStatus;
  recorrencia: Recorrencia;
  serie_id: string | null;
  confirmada_em: string | null;
  meet_link: string | null;
  paciente: { id: string; nome: string } | null;
  /** Valor da sessão (0035); null = sem cobrança. */
  valor: number | null;
  cobrar: boolean;
  estado: EstadoVisual;
  evolucaoId?: string;
  evolucaoPendente: boolean;
  pagamentoPendente: boolean;
  /** Sessão importada já passada: não exige evolução (0045). */
  dispensa_evolucao?: boolean;
  /** Tem "Anotações para a sessão" (0043). */
  temAnotacoes?: boolean;
};

export type ItemBloqueio = {
  id: string;
  inicio: string;
  fim: string;
  motivo: string | null;
  dia_inteiro?: boolean;
  /** "Gerar link do Meet" (0047). */
  online?: boolean;
};

/** Estado da tela da agenda que vive na URL. */
export type ParamsAgenda = {
  semana: string;
  dia?: string;
  consulta?: string;
  /** Painel de um evento aberto (0047). */
  evento?: string;
  /** Canceladas ficam ocultas por padrão (2026-12-02); `?canceladas=1` mostra. */
  mostrarCanceladas?: boolean;
  /** Abre o painel já escrevendo as anotações para a sessão. */
  anotar?: boolean;
};

export function agendaHref(p: ParamsAgenda): string {
  const q = new URLSearchParams({ semana: p.semana });
  if (p.dia) q.set("dia", p.dia);
  if (p.mostrarCanceladas) q.set("canceladas", "1");
  if (p.consulta) q.set("consulta", p.consulta);
  else if (p.evento) q.set("evento", p.evento);
  if (p.consulta && p.anotar) q.set("anotar", "1");
  return `/agenda?${q.toString()}`;
}

/** Aniversariante do dia na agenda (item H). */
export type ItemAniversario = { id: string; nome: string; idade: number };
