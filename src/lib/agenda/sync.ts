import type { SupabaseClient } from "@supabase/supabase-js";
import {
  criarEvento,
  atualizarEvento,
  removerEvento,
  integracaoGoogleConfigurada,
  GoogleNaoConectada,
  ehErroDeEscopo,
  MSG_SEM_PERMISSAO_CALENDAR,
} from "@/lib/google/calendar";
import type { ConsultaStatus } from "./types";

type PacienteEmbed = {
  nome: string;
  email: string | null;
  aceita_lembretes: boolean;
};

type ConsultaRow = {
  id: string;
  inicio: string;
  fim: string;
  modalidade: "online" | "presencial";
  status: ConsultaStatus;
  google_event_id: string | null;
  pacientes: PacienteEmbed | PacienteEmbed[] | null;
};

/**
 * Título do evento no Google Agenda: "Consulta — Maria S." (primeiro nome +
 * inicial do último sobrenome). O Google guarda o título e o paciente
 * convidado o vê; o nome completo fica só no Gradatim (LGPD, minimização —
 * relatório de 2026-11-12, item 014).
 */
export function tituloDoEvento(nome: string | null | undefined): string {
  const partes = (nome ?? "").trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return "Consulta";
  const primeiro = partes[0];
  if (partes.length === 1) return `Consulta — ${primeiro}`;
  const inicial = partes[partes.length - 1].charAt(0).toLocaleUpperCase("pt-BR");
  return `Consulta — ${primeiro} ${inicial}.`;
}

/**
 * Quem o Google avisa. Consulta que já terminou (registrada ou mexida depois)
 * vira só registro na agenda da psicóloga: sem convidado e sem e-mail —
 * convite de uma sessão de semanas atrás confunde o paciente.
 */
export function conviteDoPaciente(
  c: { fim: string },
  pac: { email: string | null; aceita_lembretes: boolean } | null,
  conviteLigado: boolean,
  agora: Date = new Date(),
): { convidadoEmail: string | null; notificar: boolean } {
  const jaPassou = new Date(c.fim).getTime() <= agora.getTime();
  if (jaPassou) return { convidadoEmail: null, notificar: false };
  return {
    convidadoEmail: conviteLigado && pac?.aceita_lembretes && pac.email ? pac.email : null,
    notificar: true,
  };
}

function paciente(p: ConsultaRow["pacientes"]): PacienteEmbed | null {
  if (!p) return null;
  return Array.isArray(p) ? (p[0] ?? null) : p;
}

async function marcar(
  supabase: SupabaseClient,
  id: string,
  campos: Record<string, unknown>,
) {
  await supabase
    .from("consultas")
    .update({ ...campos, sync_em: new Date().toISOString() })
    .eq("id", id);
}

/**
 * Empurra uma consulta para o Google Calendar da psicóloga (mão única).
 * Best-effort: nunca lança — grava o resultado em sync_status/sync_erro.
 */
export async function sincronizarConsulta(
  supabase: SupabaseClient,
  psicologaId: string,
  consultaId: string,
  opcoes: OpcoesSync = {},
): Promise<void> {
  if (!integracaoGoogleConfigurada()) {
    await marcar(supabase, consultaId, {
      sync_status: "desativada",
      sync_erro: null,
    });
    return;
  }

  const { data } = await supabase
    .from("consultas")
    .select(
      "id, inicio, fim, modalidade, status, google_event_id, pacientes(nome, email, aceita_lembretes)",
    )
    .eq("id", consultaId)
    .maybeSingle();

  if (!data) return;
  const c = data as unknown as ConsultaRow;
  const pac = paciente(c.pacientes);

  // Convite ao paciente (e-mail do Google Agenda): só se ele aceita lembretes,
  // tem e-mail, e a psicóloga não desligou o convite. Sem linha de preferência
  // = padrão ligado.
  const { data: pref } = await supabase
    .from("preferencias_lembrete")
    .select("convite_google")
    .eq("psicologa_id", psicologaId)
    .maybeSingle();
  const conviteLigado = pref?.convite_google ?? true;
  // Importação (sessões futuras do sistema antigo): evento com Meet, sem
  // convidar o paciente (decisão do usuário: nada de dezenas de convites).
  const { convidadoEmail, notificar } = opcoes.semConvite
    ? { convidadoEmail: null, notificar: false }
    : conviteDoPaciente(c, pac, conviteLigado);

  // O evento é visível ao convidado: sem observações da consulta nem nada
  // clínico. Só primeiro nome + inicial do paciente, horário e Meet.
  const evento = {
    titulo: tituloDoEvento(pac?.nome),
    inicio: c.inicio,
    fim: c.fim,
    online: c.modalidade === "online",
    // Presencial: tira o Meet que a consulta tinha quando era online (o PATCH
    // mantém a conferência se conferenceData não vier; 2026-12-02).
    tirarMeet: true,
    convidadoEmail,
    notificar,
  };

  try {
    if (c.status === "cancelada") {
      if (c.google_event_id) await removerEvento(psicologaId, c.google_event_id, notificar);
      await marcar(supabase, c.id, {
        google_event_id: null,
        meet_link: null,
        sync_status: "sincronizada",
        sync_erro: null,
      });
      return;
    }

    const r = c.google_event_id
      ? await atualizarEvento(psicologaId, c.google_event_id, evento)
      : await criarEvento(psicologaId, evento);

    await marcar(supabase, c.id, {
      google_event_id: r.googleEventId,
      meet_link: r.meetLink,
      sync_status: "sincronizada",
      sync_erro: null,
    });
  } catch (err) {
    const mensagem = String(err instanceof Error ? err.message : err);
    if (err instanceof GoogleNaoConectada) {
      await marcar(supabase, c.id, {
        sync_status: "desativada",
        sync_erro: err.message,
      });
      return;
    }
    // 403 por token sem a permissão da Agenda: mensagem clara, sem o JSON cru.
    if (ehErroDeEscopo(mensagem)) {
      await marcar(supabase, c.id, {
        sync_status: "desativada",
        sync_erro: MSG_SEM_PERMISSAO_CALENDAR,
      });
      return;
    }
    await marcar(supabase, c.id, {
      sync_status: "erro",
      sync_erro: mensagemErroGoogle(mensagem),
    });
  }
}

/**
 * O que mostrar à psicóloga quando o Google falha. Nunca o erro cru: ele vem
 * em inglês, com o JSON da API, e pode repetir dados do evento (nome do
 * paciente) — fica fora da tela e do banco.
 */
export function mensagemErroGoogle(mensagem: string): string {
  const tenteDeNovo = "Use “Sincronizar agora” para tentar de novo.";
  if (/: (429|5\d\d)\b|fetch failed|ECONN|ETIMEDOUT|ENOTFOUND|network|socket/i.test(mensagem)) {
    return `O Google Agenda não respondeu agora. ${tenteDeNovo}`;
  }
  if (/renovar token/i.test(mensagem)) {
    return `Não foi possível falar com o Google agora. ${tenteDeNovo}`;
  }
  return `O Google Agenda recusou esta consulta. ${tenteDeNovo} Se continuar, fale com o suporte.`;
}

// Uma série pode ter até 52 consultas, cada uma com ~5 idas e voltas (banco,
// token OAuth, Calendar API). Em série isso passava fácil do timeout da função
// serverless; com poucas em paralelo fica rápido sem estourar a cota do Google.
const SYNC_EM_PARALELO = 5;

/** Roda `fn` em todos os itens, no máximo `limite` ao mesmo tempo. */
export async function emParalelo<T>(
  itens: T[],
  limite: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  let proximo = 0;
  const trabalhador = async () => {
    while (proximo < itens.length) {
      const item = itens[proximo++];
      await fn(item);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limite, itens.length) }, trabalhador),
  );
}

export type OpcoesSync = { semConvite?: boolean };

/** Sincroniza várias consultas (séries recorrentes, importação). */
export async function sincronizarConsultas(
  supabase: SupabaseClient,
  psicologaId: string,
  ids: string[],
  opcoes: OpcoesSync = {},
): Promise<void> {
  await emParalelo(ids, SYNC_EM_PARALELO, (id) =>
    sincronizarConsulta(supabase, psicologaId, id, opcoes),
  );
}

/** Título do evento (bloqueio) no Google Agenda da psicóloga (só ela vê): só o nome. */
export function tituloDoBloqueio(motivo: string | null | undefined): string {
  return motivo || "Evento";
}

/**
 * Empurra um bloqueio para o Google Agenda da psicóloga (0036): sem
 * convidados e sem aviso a ninguém. Best-effort, como as consultas: nunca
 * lança, grava o resultado em sync_status/sync_erro.
 */
export async function sincronizarBloqueio(
  supabase: SupabaseClient,
  psicologaId: string,
  bloqueioId: string,
): Promise<void> {
  const marcarBloqueio = (campos: Record<string, unknown>) =>
    supabase.from("bloqueios").update({ ...campos, sync_em: new Date().toISOString() }).eq("id", bloqueioId);

  if (!integracaoGoogleConfigurada()) {
    await marcarBloqueio({ sync_status: "desativada", sync_erro: null });
    return;
  }
  const { data: b } = await supabase
    .from("bloqueios")
    .select("id, inicio, fim, motivo, dia_inteiro, online, google_event_id")
    .eq("id", bloqueioId)
    .maybeSingle();
  if (!b) return;

  const evento = {
    titulo: tituloDoBloqueio(b.motivo as string | null),
    inicio: b.inicio as string,
    fim: b.fim as string,
    // Meet só se a psicóloga pediu (0047); ninguém é convidado.
    online: Boolean(b.online) && !b.dia_inteiro,
    tirarMeet: true,
    convidadoEmail: null,
    notificar: false,
    diaInteiro: b.dia_inteiro as boolean,
  };
  try {
    const r = b.google_event_id
      ? await atualizarEvento(psicologaId, b.google_event_id as string, evento)
      : await criarEvento(psicologaId, evento);
    await marcarBloqueio({
      google_event_id: r.googleEventId,
      meet_link: evento.online ? r.meetLink : null,
      sync_status: "sincronizada",
      sync_erro: null,
    });
  } catch (err) {
    const mensagem = String(err instanceof Error ? err.message : err);
    if (err instanceof GoogleNaoConectada || ehErroDeEscopo(mensagem)) {
      await marcarBloqueio({
        sync_status: "desativada",
        sync_erro: err instanceof GoogleNaoConectada ? err.message : MSG_SEM_PERMISSAO_CALENDAR,
      });
      return;
    }
    await marcarBloqueio({ sync_status: "erro", sync_erro: mensagemErroGoogle(mensagem) });
  }
}

export async function sincronizarBloqueios(
  supabase: SupabaseClient,
  psicologaId: string,
  ids: string[],
): Promise<void> {
  await emParalelo(ids, SYNC_EM_PARALELO, (id) => sincronizarBloqueio(supabase, psicologaId, id));
}

/** Tira do Google os eventos de bloqueios removidos (best-effort). */
export async function removerEventosDeBloqueios(psicologaId: string, googleEventIds: string[]): Promise<void> {
  if (!integracaoGoogleConfigurada()) return;
  await emParalelo(googleEventIds, SYNC_EM_PARALELO, async (gid) => {
    try {
      await removerEvento(psicologaId, gid, false);
    } catch {
      // O evento fica no Google; o bloqueio já saiu do Gradatim.
    }
  });
}
