"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { usuarioAtual } from "@/lib/auth/usuario";
import { mensagemErroEscrita } from "@/lib/assinatura/guard";
import { pacientePertenceAPsicologa } from "@/lib/pacientes/dono";
import {
  consultaSchema,
  consultaEdicaoSchema,
  bloqueioSchema,
} from "@/lib/agenda/schema";
import {
  brWallTimeToDate,
  gerarOcorrencias,
  horaBR,
  dataBR,
  segundaDaSemana,
} from "@/lib/agenda/datas";
import { LIMITES } from "@/lib/limites";
import { proximaSessaoDoPaciente, textoLevado } from "@/lib/prontuario/anotacoes";
import { sobrepoe } from "@/lib/agenda/overlap";
import {
  removerEventosDeBloqueios,
  sincronizarBloqueios,
  sincronizarConsulta,
  sincronizarConsultas,
} from "@/lib/agenda/sync";
import { horarioDoBloqueio, intervalosDoBloqueio } from "@/lib/agenda/bloqueios";

export type FormState = {
  error?: string;
  fieldErrors?: Record<string, string[]>;
  /** Bloqueio: consultas no período, para a psicóloga confirmar o cancelamento. */
  conflitos?: { id: string; quando: string; paciente: string }[];
  /** Bloqueio: outros bloqueios no período (podem se sobrepor; só avisa). */
  sobrepostos?: { id: string; quando: string; motivo: string }[];
};

async function requirePsicologa() {
  const supabase = await createClient();
  const user = await usuarioAtual();
  if (!user) redirect("/login");
  return { supabase, user };
}

// Conflitos com consultas ativas ou bloqueios da psicóloga, para os slots dados.
async function slotsEmConflito(
  supabase: Awaited<ReturnType<typeof requirePsicologa>>["supabase"],
  slots: { inicio: Date; fim: Date }[],
  ignorarConsultaId?: string,
): Promise<{ inicio: Date; fim: Date }[]> {
  const min = new Date(
    Math.min(...slots.map((s) => s.inicio.getTime())),
  ).toISOString();
  const max = new Date(
    Math.max(...slots.map((s) => s.fim.getTime())),
  ).toISOString();

  const [{ data: consultas }, { data: bloqueios }] = await Promise.all([
    supabase
      .from("consultas")
      .select("id, inicio, fim")
      .neq("status", "cancelada")
      .is("deleted_at", null)
      .lt("inicio", max)
      .gt("fim", min),
    supabase
      .from("bloqueios")
      .select("inicio, fim")
      .lt("inicio", max)
      .gt("fim", min),
  ]);

  const ocupados = [
    ...(consultas ?? []).filter((c) => c.id !== ignorarConsultaId),
    ...(bloqueios ?? []),
  ];

  return slots.filter((s) =>
    ocupados.some((o) => sobrepoe(s.inicio, s.fim, o.inicio, o.fim)),
  );
}

function listaDatas(slots: { inicio: Date }[]): string {
  return slots
    .map((s) => `${dataBR(s.inicio.toISOString())} ${horaBR(s.inicio.toISOString())}`)
    .join(", ");
}

export async function criarConsulta(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const { supabase, user } = await requirePsicologa();

  const parsed = consultaSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { fieldErrors: parsed.error.flatten().fieldErrors };
  }
  const v = parsed.data;

  if (!(await pacientePertenceAPsicologa(supabase, v.paciente_id))) {
    return { fieldErrors: { paciente_id: ["Paciente inválido"] } };
  }

  const primeiroInicio = brWallTimeToDate(v.data, v.hora);
  if (Number.isNaN(primeiroInicio.getTime())) {
    return { fieldErrors: { hora: ["Data/hora inválida"] } };
  }

  const slots = gerarOcorrencias(
    primeiroInicio,
    v.duracao_min,
    v.recorrencia,
    v.ocorrencias,
  );

  const conflitos = await slotsEmConflito(supabase, slots);
  if (conflitos.length > 0) {
    return {
      error: `Conflito de horário em: ${listaDatas(conflitos)}. Ajuste o horário ou remova o evento.`,
    };
  }

  const serieId = v.recorrencia === "nenhuma" ? null : randomUUID();
  const linhas = slots.map((s) => ({
    psicologa_id: user.id,
    paciente_id: v.paciente_id,
    inicio: s.inicio.toISOString(),
    fim: s.fim.toISOString(),
    modalidade: v.modalidade,
    recorrencia: v.recorrencia,
    serie_id: serieId,
    observacoes: v.observacoes ?? null,
    valor: v.valor ?? null,
  }));

  const { data: inseridas, error } = await supabase
    .from("consultas")
    .insert(linhas)
    .select("id");
  if (error) {
    if (error.code === "23P01") {
      return { error: "Conflito de horário com outra consulta. Recarregue e tente de novo." };
    }
    return { error: await mensagemErroEscrita(supabase, error, "Não foi possível agendar a consulta.") };
  }

  // Empurra para o Google Calendar (best-effort — não bloqueia o agendamento).
  await sincronizarConsultas(
    supabase,
    user.id,
    (inseridas ?? []).map((r) => r.id),
  );

  revalidatePath("/agenda");
  redirect("/agenda");
}

export async function atualizarConsulta(
  id: string,
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const { supabase, user } = await requirePsicologa();

  const parsed = consultaEdicaoSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { fieldErrors: parsed.error.flatten().fieldErrors };
  }
  const v = parsed.data;
  const inicio = brWallTimeToDate(v.data, v.hora);
  const fim = new Date(inicio.getTime() + v.duracao_min * 60000);

  if (v.status !== "cancelada") {
    const conflitos = await slotsEmConflito(supabase, [{ inicio, fim }], id);
    if (conflitos.length > 0) {
      return { error: "Conflito de horário com outra consulta ou evento." };
    }
  }

  // Remarcou? A confirmação do paciente era para o horário antigo.
  const { data: atual } = await supabase
    .from("consultas")
    .select("inicio")
    .eq("id", id)
    .maybeSingle();
  const remarcou =
    !atual || new Date(atual.inicio).getTime() !== inicio.getTime();

  // O RLS não dá erro em update de linha alheia/arquivada: só não afeta nada.
  const { data: alterados, error } = await supabase
    .from("consultas")
    .update({
      inicio: inicio.toISOString(),
      fim: fim.toISOString(),
      modalidade: v.modalidade,
      status: v.status,
      observacoes: v.observacoes ?? null,
      valor: v.valor ?? null,
      cobrar: v.status === "falta" ? v.cobrar : true,
      ...(remarcou ? { confirmada_em: null } : {}),
    })
    .eq("id", id)
    .is("deleted_at", null)
    .select("id");

  if (error) {
    if (error.code === "23P01") {
      return { error: "Conflito de horário com outra consulta." };
    }
    return { error: await mensagemErroEscrita(supabase, error, "Não foi possível atualizar a consulta.") };
  }
  if (!alterados?.length) return { error: "Consulta não encontrada." };

  await sincronizarConsulta(supabase, user.id, id);

  revalidatePath("/agenda");
  revalidatePath(`/agenda/${id}`);
  redirect(`/agenda/${id}`);
}

/**
 * Arrastar e soltar na grade (2026-12-02): muda só dia e horário de uma
 * consulta agendada que ainda não terminou, para um horário que ainda não
 * começou, mantendo a duração. Numa série, só esta sessão. Mesmas regras do
 * Editar: conflito recusa, remarcar desfaz a confirmação do paciente e o
 * Google Agenda é atualizado (o convidado recebe o aviso de remarcação).
 */
export async function remarcarConsulta(
  id: string,
  data: string,
  hora: string,
): Promise<{ ok: true } | { error: string }> {
  const { supabase, user } = await requirePsicologa();

  if (
    typeof id !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(data) ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)
  ) {
    return { error: "Horário inválido." };
  }
  const inicio = brWallTimeToDate(data, hora);
  if (Number.isNaN(inicio.getTime())) return { error: "Horário inválido." };

  const { data: atual } = await supabase
    .from("consultas")
    .select("inicio, fim, status")
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();
  if (!atual) return { error: "Consulta não encontrada." };

  const agora = Date.now();
  if (atual.status !== "agendada" || new Date(atual.fim).getTime() <= agora) {
    return { error: "Só dá para arrastar consulta agendada que ainda não terminou." };
  }
  if (inicio.getTime() <= agora) {
    return { error: "Esse horário já passou." };
  }
  const duracao = new Date(atual.fim).getTime() - new Date(atual.inicio).getTime();
  const fim = new Date(inicio.getTime() + duracao);
  if (inicio.getTime() === new Date(atual.inicio).getTime()) return { ok: true };

  const conflitos = await slotsEmConflito(supabase, [{ inicio, fim }], id);
  if (conflitos.length > 0) {
    return { error: "Conflito de horário com outra consulta ou evento." };
  }

  const { data: alterados, error } = await supabase
    .from("consultas")
    .update({
      inicio: inicio.toISOString(),
      fim: fim.toISOString(),
      confirmada_em: null,
    })
    .eq("id", id)
    .eq("status", "agendada")
    .is("deleted_at", null)
    .select("id");

  if (error) {
    if (error.code === "23P01") {
      return { error: "Conflito de horário com outra consulta." };
    }
    return { error: await mensagemErroEscrita(supabase, error, "Não foi possível remarcar a consulta.") };
  }
  if (!alterados?.length) return { error: "Consulta não encontrada." };

  await sincronizarConsulta(supabase, user.id, id);

  revalidatePath("/agenda");
  revalidatePath("/dashboard");
  revalidatePath(`/agenda/${id}`);
  return { ok: true };
}

/**
 * Excluir de vez uma consulta cancelada (2026-12-02, decisão do usuário): some
 * da agenda, do Painel e da ficha, sem desfazer. No banco é soft delete
 * (`deleted_at`), como paciente e lançamento: consulta nunca é apagada
 * fisicamente. Recusa se houver algo ligado a ela — anotações para a sessão,
 * evolução registrada pela consulta ou lançamento financeiro ativo (a cobrança
 * que o cancelamento arquivou não conta) —, para nada clínico ou financeiro
 * sumir por tabela. O evento no Google já saiu quando ela foi cancelada.
 */
export async function excluirConsultaCancelada(
  id: string,
  voltar: string,
): Promise<{ error: string } | void> {
  const { supabase } = await requirePsicologa();
  const erro = await excluirCancelada(supabase, id);
  if (erro) return { error: erro };

  revalidatePath("/agenda");
  revalidatePath("/dashboard");
  revalidatePath("/pacientes");
  redirect(destinoSeguro(voltar));
}

type SupabaseDaAcao = Awaited<ReturnType<typeof requirePsicologa>>["supabase"];

/** Exclui (soft delete) uma consulta cancelada. Devolve o motivo se não der. */
async function excluirCancelada(supabase: SupabaseDaAcao, id: string): Promise<string | null> {
  const { data: c } = await supabase
    .from("consultas")
    .select("id, status, anotacoes_sessao")
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();
  if (!c) return "Consulta não encontrada.";
  if (c.status !== "cancelada") return "Só dá para excluir consulta cancelada.";

  const motivo = await motivoParaNaoExcluir(supabase, id, c.anotacoes_sessao);
  if (motivo) return motivo;

  const { data: alterados, error } = await supabase
    .from("consultas")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "cancelada")
    .is("deleted_at", null)
    .select("id");
  if (error) return mensagemErroEscrita(supabase, error, "Não foi possível excluir a consulta.");
  if (!alterados?.length) return "Consulta não encontrada.";
  return null;
}

async function motivoParaNaoExcluir(
  supabase: SupabaseDaAcao,
  id: string,
  anotacoes: string | null,
): Promise<string | null> {
  if (anotacoes) {
    return "Tem anotações para a sessão. Leve para a próxima sessão ou apague o texto antes de excluir.";
  }
  const [{ count: evolucoes }, { count: pagamentos }] = await Promise.all([
    supabase.from("evolucoes").select("id", { count: "exact", head: true }).eq("consulta_id", id).is("deleted_at", null),
    supabase.from("pagamentos").select("id", { count: "exact", head: true }).eq("consulta_id", id).is("deleted_at", null),
  ]);
  if (evolucoes) return "Tem evolução registrada para esta sessão.";
  if (pagamentos) return "Tem lançamento financeiro ligado a esta sessão. Cancele ou arquive o pagamento antes.";
  return null;
}

/** Cancela esta consulta ou esta e as próximas da série; devolve os ids cancelados. */
async function cancelar(
  supabase: SupabaseDaAcao,
  psicologaId: string,
  id: string,
  escopo: "esta" | "serie",
): Promise<string[]> {
  let query = supabase.from("consultas").update({ status: "cancelada" });

  if (escopo === "serie") {
    const { data: alvo } = await supabase
      .from("consultas")
      .select("serie_id")
      .eq("id", id)
      .maybeSingle();
    if (alvo?.serie_id) {
      // Cancela as ocorrências futuras (>= agora) da série; mantém histórico.
      query = query
        .eq("serie_id", alvo.serie_id)
        .gte("inicio", new Date().toISOString());
    } else {
      query = query.eq("id", id);
    }
  } else {
    query = query.eq("id", id);
  }

  const { data: canceladas } = await query.is("deleted_at", null).select("id");
  const ids = (canceladas ?? []).map((r) => r.id as string);

  // Remove os eventos correspondentes no Google Calendar (best-effort).
  await sincronizarConsultas(supabase, psicologaId, ids);
  return ids;
}

export async function cancelarConsulta(
  id: string,
  escopo: "esta" | "serie",
  _formData: FormData,
): Promise<void> {
  const { supabase, user } = await requirePsicologa();
  await cancelar(supabase, user.id, id, escopo === "serie" ? "serie" : "esta");
  revalidatePath("/agenda");
  redirect("/agenda");
}

/**
 * Cancelar pela caixa de confirmação (2026-12-02, decisão do usuário): a
 * cancelada fica oculta na agenda ("Mostrar canceladas"). `excluir` = "Cancelar
 * e excluir" (só esta sessão, nunca a série): exclui na mesma hora se nada
 * estiver ligado a ela; se não der, ela fica cancelada e o motivo volta.
 */
export async function cancelarConsultaConfirmada(
  id: string,
  escopo: "esta" | "serie",
  excluir: boolean,
  voltar: string,
): Promise<{ error: string } | void> {
  const { supabase, user } = await requirePsicologa();
  const serie = escopo === "serie";
  const ids = await cancelar(supabase, user.id, id, serie ? "serie" : "esta");
  if (ids.length === 0) return { error: "Consulta não encontrada." };

  revalidatePath("/agenda");
  revalidatePath("/dashboard");
  revalidatePath(`/agenda/${id}`);

  if (excluir === true && !serie) {
    const erro = await excluirCancelada(supabase, id);
    if (erro) return { error: `A consulta foi cancelada, mas não foi excluída: ${erro}` };
    revalidatePath("/pacientes");
  }
  redirect(destinoSeguro(voltar));
}

// Para onde voltar depois de uma ação rápida (painel lateral da agenda ou
// painel inicial). Só caminhos internos conhecidos — nunca um redirect aberto.
function destinoSeguro(voltar: string): string {
  return /^\/(agenda|dashboard)(\/|\?|$)/.test(voltar) && !voltar.includes("//")
    ? voltar
    : "/agenda";
}

/**
 * Marca uma sessão como realizada, falta ou de volta para agendada. Na falta,
 * `cobrar` diz se a sessão é cobrada mesmo assim (o lançamento automático
 * segue a consulta: falta sem cobrança o arquiva, migration 0035).
 */
export async function definirStatusConsulta(
  id: string,
  status: "realizada" | "falta" | "agendada",
  voltar: string,
  cobrarOuForm: boolean | FormData,
  _formData?: FormData,
): Promise<void> {
  const { supabase } = await requirePsicologa();
  if (!["realizada", "falta", "agendada"].includes(status)) redirect("/agenda");
  // Falta sem a escolha explícita não é cobrada.
  const cobrar = status === "falta" ? cobrarOuForm === true : true;

  await supabase
    .from("consultas")
    .update({ status, cobrar })
    .eq("id", id)
    .neq("status", "cancelada")
    .is("deleted_at", null);

  revalidatePath("/agenda");
  revalidatePath("/dashboard");
  revalidatePath(`/agenda/${id}`);
  redirect(destinoSeguro(voltar));
}

/**
 * Lista de evoluções pendentes: a sessão já passada não aconteceu (falta ou
 * cancelada) e sai da lista. Só para sessão encerrada e ainda agendada/
 * realizada. Não mexe no Google Agenda: o evento já passou, e cancelar lá
 * mandaria ao paciente convidado um aviso de cancelamento de semanas atrás.
 */
export async function marcarSessaoNaoRealizada(
  id: string,
  status: "falta" | "cancelada",
  cobrarOuForm: boolean | FormData,
  _formData?: FormData,
): Promise<void> {
  const { supabase } = await requirePsicologa();
  if (status !== "falta" && status !== "cancelada") redirect("/evolucoes/pendentes");
  const cobrar = status === "falta" && cobrarOuForm === true;

  await supabase
    .from("consultas")
    .update({ status, cobrar })
    .eq("id", id)
    .in("status", ["agendada", "realizada"])
    .lte("fim", new Date().toISOString())
    .is("deleted_at", null);

  revalidatePath("/evolucoes/pendentes");
  revalidatePath("/dashboard");
  revalidatePath("/agenda");
  redirect("/evolucoes/pendentes");
}

/**
 * Atalho do painel (2026-12-02): troca online ↔ presencial sem abrir o Editar.
 * Só esta sessão (numa série, as outras ficam). O Google é atualizado: online
 * ganha o Meet, presencial perde; o convidado recebe a atualização.
 */
export async function trocarModalidade(
  id: string,
  modalidade: "online" | "presencial",
  voltar: string,
  _formData: FormData,
): Promise<void> {
  const { supabase, user } = await requirePsicologa();
  if (modalidade !== "online" && modalidade !== "presencial") redirect(destinoSeguro(voltar));

  const { data: alterados } = await supabase
    .from("consultas")
    .update({ modalidade })
    .eq("id", id)
    .neq("status", "cancelada")
    .neq("modalidade", modalidade)
    .is("deleted_at", null)
    .select("id");

  if (alterados?.length) await sincronizarConsulta(supabase, user.id, id);

  revalidatePath("/agenda");
  revalidatePath("/dashboard");
  revalidatePath(`/agenda/${id}`);
  redirect(destinoSeguro(voltar));
}

/** Confirmação manual: a psicóloga registra que o paciente confirmou. */
export async function definirConfirmacao(
  id: string,
  confirmada: boolean,
  voltar: string,
  _formData: FormData,
): Promise<void> {
  const { supabase } = await requirePsicologa();

  await supabase
    .from("consultas")
    .update({ confirmada_em: confirmada ? new Date().toISOString() : null })
    .eq("id", id)
    .eq("status", "agendada")
    .is("deleted_at", null);

  revalidatePath("/agenda");
  revalidatePath("/dashboard");
  revalidatePath(`/agenda/${id}`);
  redirect(destinoSeguro(voltar));
}

/**
 * "Já combinei" do aviso de feriado (0039): grava na consulta do feriado a
 * data combinada. Remarcada para outro dia, o aviso volta a valer.
 */
export async function dispensarAvisoFeriado(
  proximaId: string,
  data: string,
  voltar: string,
  _formData: FormData,
): Promise<void> {
  const { supabase } = await requirePsicologa();
  if (/^\d{4}-\d{2}-\d{2}$/.test(data)) {
    await supabase
      .from("consultas")
      .update({ aviso_feriado_dispensado_para: data })
      .eq("id", proximaId)
      .is("deleted_at", null);
  }
  revalidatePath("/agenda");
  revalidatePath("/dashboard");
  redirect(destinoSeguro(voltar));
}

export type AnotacoesState = { error?: string; salvoEm?: number };

/**
 * "Anotações para a sessão" (0043): texto clínico da psicóloga na consulta.
 * Editável sempre, inclusive depois da sessão (decisão do usuário). Nunca vai
 * para o Google. Texto vazio apaga.
 */
export async function salvarAnotacoesSessao(
  id: string,
  _prev: AnotacoesState,
  formData: FormData,
): Promise<AnotacoesState> {
  const { supabase } = await requirePsicologa();
  const texto = String(formData.get("anotacoes_sessao") ?? "").trim();
  if (texto.length > LIMITES.consulta.anotacoes) {
    return { error: `Máximo de ${LIMITES.consulta.anotacoes} caracteres.` };
  }

  const { data, error } = await supabase
    .from("consultas")
    .update({ anotacoes_sessao: texto || null })
    .eq("id", id)
    .is("deleted_at", null)
    .select("id");
  if (error) return { error: await mensagemErroEscrita(supabase, error, "Não foi possível salvar as anotações.") };
  if (!data?.length) return { error: "Consulta não encontrada." };

  revalidatePath("/agenda");
  revalidatePath(`/agenda/${id}`);
  return { salvoEm: Date.now() };
}

/**
 * Sessão cancelada ou falta com anotação: copia o texto para a próxima
 * consulta marcada do paciente (o original fica) e abre a próxima na agenda.
 */
export async function levarAnotacaoParaProxima(
  id: string,
  _prev: AnotacoesState,
  _formData: FormData,
): Promise<AnotacoesState> {
  const { supabase } = await requirePsicologa();
  const { data: origem } = await supabase
    .from("consultas")
    .select("id, paciente_id, inicio, anotacoes_sessao")
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();
  if (!origem) return { error: "Consulta não encontrada." };
  if (!origem.anotacoes_sessao) return { error: "Esta sessão não tem anotações." };

  const proxima = await proximaSessaoDoPaciente(supabase, origem.paciente_id as string, origem.inicio as string);
  if (!proxima) return { error: "O paciente não tem uma próxima sessão marcada." };

  const { data: destino } = await supabase
    .from("consultas")
    .select("anotacoes_sessao")
    .eq("id", proxima.id)
    .maybeSingle();
  const texto = textoLevado(
    { inicio: origem.inicio as string, texto: origem.anotacoes_sessao as string },
    (destino?.anotacoes_sessao as string | null) ?? null,
  );
  if (texto === null) {
    return { error: "A próxima sessão ficaria com anotações longas demais. Copie só o que precisar." };
  }

  const { data: alterados, error } = await supabase
    .from("consultas")
    .update({ anotacoes_sessao: texto })
    .eq("id", proxima.id)
    .is("deleted_at", null)
    .select("id");
  if (error) return { error: await mensagemErroEscrita(supabase, error, "Não foi possível levar as anotações.") };
  if (!alterados?.length) return { error: "Próxima sessão não encontrada." };

  // Move (2026-12-02, decisão do usuário): a sessão cancelada/falta fica sem o
  // texto e pode ser excluída. Só depois de gravar na próxima — se isto falhar,
  // o texto fica nas duas, nunca se perde. Só apaga se o texto não mudou.
  await supabase
    .from("consultas")
    .update({ anotacoes_sessao: null })
    .eq("id", origem.id)
    .eq("anotacoes_sessao", origem.anotacoes_sessao as string)
    .is("deleted_at", null);

  revalidatePath("/agenda");
  redirect(`/agenda?semana=${segundaDaSemana(new Date(proxima.inicio))}&consulta=${proxima.id}`);
}

export async function sincronizarConsultaAgora(
  id: string,
  _formData: FormData,
): Promise<void> {
  const { supabase, user } = await requirePsicologa();
  await sincronizarConsulta(supabase, user.id, id);
  revalidatePath("/agenda");
  revalidatePath(`/agenda/${id}`);
  redirect(`/agenda/${id}`);
}

/** Consulta que o bloqueio cancelaria (mostrada antes de confirmar). */
export type ConflitoBloqueio = { id: string; quando: string; paciente: string };

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * Consultas ainda marcadas e outros eventos no período dos slots. Consultas
 * passadas no período não impedem. `ignorar`: o próprio evento (edição).
 */
async function conferirPeriodoDoEvento(
  supabase: Supabase,
  slots: { inicio: Date; fim: Date }[],
  ignorar?: string,
) {
  const min = new Date(Math.min(...slots.map((s) => s.inicio.getTime()))).toISOString();
  const max = new Date(Math.max(...slots.map((s) => s.fim.getTime()))).toISOString();
  const agoraISO = new Date().toISOString();

  const [{ data: outros }, { data: consultas }] = await Promise.all([
    supabase.from("bloqueios").select("id, inicio, fim, motivo, dia_inteiro").lt("inicio", max).gt("fim", min).order("inicio"),
    supabase
      .from("consultas")
      .select("id, inicio, fim, pacientes(nome)")
      .eq("status", "agendada")
      .is("deleted_at", null)
      .lt("inicio", max)
      .gt("fim", min)
      .gt("fim", agoraISO)
      .order("inicio"),
  ]);

  // Eventos podem se sobrepor (férias por cima do futevôlei de terça): só avisa.
  const sobrepostos = (outros ?? []).filter(
    (o) => o.id !== ignorar && slots.some((x) => sobrepoe(x.inicio, x.fim, o.inicio, o.fim)),
  );
  const afetadas = (consultas ?? []).filter((c) => slots.some((x) => sobrepoe(x.inicio, x.fim, c.inicio, c.fim)));
  const aviso: FormState = {
    conflitos: afetadas.map((c) => {
      const p = c.pacientes as { nome: string } | { nome: string }[] | null;
      const nome = (Array.isArray(p) ? p[0]?.nome : p?.nome) ?? "Paciente";
      return { id: c.id as string, quando: `${dataBR(c.inicio as string)} ${horaBR(c.inicio as string)}`, paciente: nome };
    }),
    sobrepostos: sobrepostos.map((o) => ({
      id: o.id as string,
      quando: `${dataBR(o.inicio as string)} · ${horarioDoBloqueio(o as { inicio: string; fim: string; dia_inteiro: boolean })}`,
      motivo: (o.motivo as string | null) ?? "Sem motivo",
    })),
  };
  return { afetadas: afetadas.map((c) => c.id as string), temAviso: afetadas.length > 0 || sobrepostos.length > 0, aviso };
}

/** Cancela as consultas do período (o paciente convidado recebe o aviso pelo Google). */
async function cancelarConsultasDoEvento(supabase: Supabase, psicologaId: string, ids: string[]) {
  if (ids.length === 0) return;
  const { data: canceladas } = await supabase
    .from("consultas")
    .update({ status: "cancelada" })
    .in("id", ids)
    .eq("status", "agendada")
    .select("id");
  await sincronizarConsultas(supabase, psicologaId, (canceladas ?? []).map((r) => r.id));
}

/** Volta para a agenda (vindo dela) ou para a lista de eventos. */
function destinoDoEvento(formData: FormData, padrao: string): string {
  const voltar = formData.get("voltar");
  return typeof voltar === "string" && /^\/agenda(\/|\?|$)/.test(voltar) && !voltar.includes("//") ? voltar : padrao;
}

/**
 * Evento (entrega D, 0036; Meet em 0047): horário, dia inteiro (um ou vários
 * dias) ou recorrente até uma data. Consultas ainda marcadas no período:
 * primeiro devolve a lista; só cancela quando a psicóloga confirma. Vai para
 * o Google Agenda dela, com Meet se ela ligou "Gerar link do Meet" (cada
 * ocorrência da série ganha o seu link).
 */
export async function criarBloqueio(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const { supabase, user } = await requirePsicologa();

  const parsed = bloqueioSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { fieldErrors: parsed.error.flatten().fieldErrors };
  }
  const v = parsed.data;
  const slots = intervalosDoBloqueio(v);
  const periodo = await conferirPeriodoDoEvento(supabase, slots);
  if (periodo.temAviso && !v.cancelar_consultas) return periodo.aviso;

  const serieId = v.recorrencia === "nenhuma" ? null : randomUUID();
  const { data: inseridos, error } = await supabase
    .from("bloqueios")
    .insert(
      slots.map((s) => ({
        psicologa_id: user.id,
        inicio: s.inicio.toISOString(),
        fim: s.fim.toISOString(),
        motivo: v.motivo,
        dia_inteiro: v.dia_inteiro,
        online: v.online && !v.dia_inteiro,
        recorrencia: v.recorrencia,
        serie_id: serieId,
      })),
    )
    .select("id");

  if (error) {
    return { error: await mensagemErroEscrita(supabase, error, "Não foi possível criar o evento.") };
  }

  await cancelarConsultasDoEvento(supabase, user.id, periodo.afetadas);
  await sincronizarBloqueios(supabase, user.id, (inseridos ?? []).map((r) => r.id));

  revalidatePath("/agenda");
  revalidatePath("/dashboard");
  redirect(destinoDoEvento(formData, "/agenda/eventos"));
}

/**
 * Edita um evento (0047): nome, data, horário, dia inteiro e Meet. Numa
 * série, só esta ocorrência (sem mudar a recorrência). O evento no Google é
 * atualizado e o link do Meet continua o mesmo; trocar entre "dia inteiro" e
 * horário recria o evento lá (o Google não converte um no outro).
 */
export async function atualizarBloqueio(
  id: string,
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const { supabase, user } = await requirePsicologa();

  const { data: atual } = await supabase
    .from("bloqueios")
    .select("id, serie_id, dia_inteiro, google_event_id")
    .eq("id", id)
    .maybeSingle();
  if (!atual) return { error: "Evento não encontrado." };

  const entrada = Object.fromEntries(formData);
  // Uma ocorrência só: sem recorrência; numa série, dia inteiro é um dia só.
  const parsed = bloqueioSchema.safeParse({
    ...entrada,
    recorrencia: "nenhuma",
    repetir_ate: "",
    ...(atual.serie_id ? { data_fim: "" } : {}),
  });
  if (!parsed.success) {
    return { fieldErrors: parsed.error.flatten().fieldErrors };
  }
  const v = parsed.data;
  const [slot] = intervalosDoBloqueio(v);
  const periodo = await conferirPeriodoDoEvento(supabase, [slot], id);
  if (periodo.temAviso && !v.cancelar_consultas) return periodo.aviso;

  const online = v.online && !v.dia_inteiro;
  const trocouTipo = atual.dia_inteiro !== v.dia_inteiro;
  if (trocouTipo && atual.google_event_id) {
    await removerEventosDeBloqueios(user.id, [atual.google_event_id as string]);
  }

  const { error } = await supabase
    .from("bloqueios")
    .update({
      inicio: slot.inicio.toISOString(),
      fim: slot.fim.toISOString(),
      motivo: v.motivo,
      dia_inteiro: v.dia_inteiro,
      online,
      ...(online ? {} : { meet_link: null }),
      ...(trocouTipo ? { google_event_id: null, meet_link: null } : {}),
    })
    .eq("id", id);
  if (error) {
    return { error: await mensagemErroEscrita(supabase, error, "Não foi possível salvar o evento.") };
  }

  await cancelarConsultasDoEvento(supabase, user.id, periodo.afetadas);
  await sincronizarBloqueios(supabase, user.id, [id]);

  revalidatePath("/agenda");
  revalidatePath("/dashboard");
  redirect(destinoDoEvento(formData, "/agenda/eventos"));
}

/**
 * Remove um evento; numa série, só este ou este e os próximos. `voltar`:
 * caminho da agenda quando vem do painel do evento (padrão: lista de eventos).
 */
export async function excluirBloqueio(
  id: string,
  escopo: "este" | "proximos" | FormData,
  voltar?: string | FormData,
  _formData?: FormData,
): Promise<void> {
  const { supabase, user } = await requirePsicologa();

  const { data: alvo } = await supabase.from("bloqueios").select("id, inicio, serie_id").eq("id", id).maybeSingle();
  if (alvo) {
    let query = supabase.from("bloqueios").delete();
    query = escopo === "proximos" && alvo.serie_id
      ? query.eq("serie_id", alvo.serie_id).gte("inicio", alvo.inicio)
      : query.eq("id", id);
    const { data: removidos } = await query.select("google_event_id");
    await removerEventosDeBloqueios(
      user.id,
      (removidos ?? []).map((r) => r.google_event_id as string | null).filter((g): g is string => Boolean(g)),
    );
  }
  revalidatePath("/agenda");
  const destino =
    typeof voltar === "string" && /^\/agenda(\/|\?|$)/.test(voltar) && !voltar.includes("//") ? voltar : "/agenda/eventos";
  redirect(destino);
}
