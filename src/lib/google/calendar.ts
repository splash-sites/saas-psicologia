import "server-only";
import { randomUUID } from "node:crypto";
import { createAdminClient, adminDisponivel } from "@/lib/supabase/admin";
import { decrypt, cryptoDisponivel } from "@/lib/crypto";
import { GOOGLE_AGENDA_ATIVA } from "./flag";
import { dataChaveBR } from "@/lib/agenda/datas";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const CAL_BASE = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const TIMEZONE = "America/Sao_Paulo";

export class GoogleNaoConectada extends Error {}

// Permissões aceitas para criar/alterar eventos. O app pede só
// `calendar.events.owned` (eventos das agendas de que a pessoa é dona — o app
// só escreve na agenda principal dela; pedido da verificação do Google por
// menor privilégio, 2026-10-22). `calendar.events` e `calendar` continuam
// aceitos para tokens concedidos antes das trocas de escopo.
const ESCOPOS_CALENDAR = [
  "https://www.googleapis.com/auth/calendar",
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.events.owned",
];

export const MSG_GOOGLE_EXPIRADO =
  "A conexão com o Google expirou. Reconecte a Google Agenda em Configurações.";
export const MSG_GOOGLE_NAO_CONECTADO =
  "A Google Agenda não está conectada. Conecte em Configurações para as consultas irem para lá.";

export const MSG_SEM_PERMISSAO_CALENDAR =
  "O Google não liberou a permissão da Agenda. Reconecte em Configurações e mantenha marcada a permissão de Agenda na tela do Google.";

/** O escopo concedido (string separada por espaço) permite mexer em eventos? */
export function escopoTemCalendar(scope: string | null | undefined): boolean {
  if (!scope) return false;
  const concedidos = scope.split(/\s+/);
  return ESCOPOS_CALENDAR.some((e) => concedidos.includes(e));
}

/** Erro 403 do Google por falta de permissão (token sem escopo do Calendar). */
export function ehErroDeEscopo(mensagem: string): boolean {
  return /insufficient authentication scopes|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i.test(
    mensagem,
  );
}

/**
 * true se a integração está ligada (GOOGLE_AGENDA_ATIVA) e as env vars mínimas
 * para falar com o Google estão presentes.
 */
export function integracaoGoogleConfigurada(): boolean {
  return Boolean(
    GOOGLE_AGENDA_ATIVA &&
    process.env.GOOGLE_OAUTH_CLIENT_ID &&
      process.env.GOOGLE_OAUTH_CLIENT_SECRET &&
      cryptoDisponivel() &&
      adminDisponivel(),
  );
}

/** Troca um refresh token por access token e devolve o escopo realmente concedido. */
export async function trocarRefreshToken(
  refreshToken: string,
): Promise<{ accessToken: string; scope: string }> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_OAUTH_CLIENT_ID!,
      client_secret: process.env.GOOGLE_OAUTH_CLIENT_SECRET!,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });

  if (!res.ok) {
    const txt = await res.text();
    // invalid_grant = refresh token revogado/expirado: exige reconexão.
    if (txt.includes("invalid_grant")) {
      throw new GoogleNaoConectada(MSG_GOOGLE_EXPIRADO);
    }
    throw new Error(`Falha ao renovar token do Google: ${res.status}`);
  }

  const json = (await res.json()) as { access_token: string; scope?: string };
  return { accessToken: json.access_token, scope: json.scope ?? "" };
}

async function getAccessToken(psicologaId: string): Promise<string> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("google_oauth_tokens")
    .select("refresh_token_cifrado")
    .eq("psicologa_id", psicologaId)
    .maybeSingle();

  if (!data) throw new GoogleNaoConectada(MSG_GOOGLE_NAO_CONECTADO);

  try {
    const { accessToken, scope } = await trocarRefreshToken(
      decrypt(data.refresh_token_cifrado),
    );
    // Token válido, mas sem a permissão da Agenda (usuária desmarcou no consent).
    if (!escopoTemCalendar(scope)) {
      throw new GoogleNaoConectada(MSG_SEM_PERMISSAO_CALENDAR);
    }
    return accessToken;
  } catch (err) {
    if (
      err instanceof GoogleNaoConectada &&
      err.message === MSG_GOOGLE_EXPIRADO
    ) {
      await admin
        .from("google_oauth_tokens")
        .delete()
        .eq("psicologa_id", psicologaId);
    }
    throw err;
  }
}

export type EventoInput = {
  titulo: string;
  descricao?: string | null;
  inicio: string; // ISO UTC
  fim: string; // ISO UTC
  online: boolean;
  // E-mail do paciente a convidar (Google envia convite e avisos de remarcação
  // / cancelamento). Nulo = sem convidados. Nunca colocar dado clínico em
  // titulo/descricao: o convidado enxerga o evento.
  convidadoEmail?: string | null;
  // false = o Google não manda e-mail a ninguém (sendUpdates=none). Usado para
  // consulta que já passou, registrada depois. Padrão: avisa (sendUpdates=all).
  notificar?: boolean;
  // Bloqueio de dia inteiro (0036): evento de dia inteiro no Google (datas,
  // com o fim exclusivo, como a própria API pede).
  diaInteiro?: boolean;
  // Sem online, tira o Meet que o evento tinha (o PATCH mantém a conferência
  // se conferenceData não vier). Eventos (0047) e consultas (2026-12-02).
  tirarMeet?: boolean;
};

function sendUpdates(ev: { notificar?: boolean }): "all" | "none" {
  return ev.notificar === false ? "none" : "all";
}

export function corpoEvento(ev: EventoInput, comConference: boolean) {
  const body: Record<string, unknown> = {
    summary: ev.titulo,
    description: ev.descricao ?? undefined,
    start: ev.diaInteiro ? { date: dataChaveBR(ev.inicio) } : { dateTime: ev.inicio, timeZone: TIMEZONE },
    end: ev.diaInteiro ? { date: dataChaveBR(ev.fim) } : { dateTime: ev.fim, timeZone: TIMEZONE },
    // Sempre enviado: no PATCH, lista vazia remove um convidado antigo.
    attendees: ev.convidadoEmail ? [{ email: ev.convidadoEmail }] : [],
    // Consulta é individual e sigilosa: o paciente não convida terceiros, não
    // altera o evento nem enxerga outros convidados.
    guestsCanInviteOthers: false,
    guestsCanModify: false,
    guestsCanSeeOtherGuests: false,
  };
  if (comConference && !ev.online && ev.tirarMeet) body.conferenceData = null;
  if (comConference && ev.online) {
    body.conferenceData = {
      createRequest: {
        requestId: randomUUID(),
        conferenceSolutionKey: { type: "hangoutsMeet" },
      },
    };
  }
  return body;
}

export type ResultadoSync = { googleEventId: string; meetLink: string | null };

export async function criarEvento(
  psicologaId: string,
  ev: EventoInput,
): Promise<ResultadoSync> {
  const token = await getAccessToken(psicologaId);
  const res = await fetch(`${CAL_BASE}?conferenceDataVersion=1&sendUpdates=${sendUpdates(ev)}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(corpoEvento(ev, true)),
  });
  if (!res.ok) {
    throw new Error(`Google Calendar recusou a criação: ${res.status} ${await res.text()}`);
  }
  const json = (await res.json()) as { id: string; hangoutLink?: string };
  return { googleEventId: json.id, meetLink: json.hangoutLink ?? null };
}

export async function atualizarEvento(
  psicologaId: string,
  googleEventId: string,
  ev: EventoInput,
): Promise<ResultadoSync> {
  const token = await getAccessToken(psicologaId);
  const res = await fetch(
    `${CAL_BASE}/${encodeURIComponent(googleEventId)}?conferenceDataVersion=1&sendUpdates=${sendUpdates(ev)}`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(corpoEvento(ev, true)),
    },
  );
  if (res.status === 404) {
    // Evento sumiu no Google: recria.
    return criarEvento(psicologaId, ev);
  }
  if (!res.ok) {
    throw new Error(`Google Calendar recusou a atualização: ${res.status}`);
  }
  const json = (await res.json()) as { id: string; hangoutLink?: string };
  return { googleEventId: json.id, meetLink: json.hangoutLink ?? null };
}

export async function removerEvento(
  psicologaId: string,
  googleEventId: string,
  notificar = true,
): Promise<void> {
  const token = await getAccessToken(psicologaId);
  // sendUpdates=all: o convidado recebe o aviso de cancelamento.
  const res = await fetch(
    `${CAL_BASE}/${encodeURIComponent(googleEventId)}?sendUpdates=${sendUpdates({ notificar })}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  // 404/410 = já não existe: ok.
  if (!res.ok && res.status !== 404 && res.status !== 410) {
    throw new Error(`Google Calendar recusou a remoção: ${res.status}`);
  }
}
