import Link from "next/link";
import { gerarLancamentosDasSessoes } from "@/lib/financeiro/gerar";
import { redirect } from "next/navigation";
import {
  Cake,
  CalendarCheck,
  CalendarPlus,
  Check,
  ChevronRight,
  MessageCircle,
  Receipt,
  UserPlus,
  Video,
} from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { usuarioAtual } from "@/lib/auth/usuario";
import {
  MODALIDADE_LABEL,
  type ConsultaStatus,
  type Modalidade,
} from "@/lib/agenda/types";
import { estadoVisual } from "@/lib/agenda/grade";
import { EstadoBadge, HACHURA_BLOQUEIO, classeFaixaFeriado } from "@/app/(app)/agenda/estilos";
import { EnviarWhatsAppButton } from "@/app/(app)/lembretes/EnviarWhatsAppButton";
import {
  addDias,
  dataBR,
  dataChaveBR,
  dataLongaBR,
  diaAlvoLembrete,
  horaBR,
  intervaloDiaBR,
  BR_OFFSET,
} from "@/lib/agenda/datas";
import {
  DIAS_PENDENCIA,
  consultasSemEvolucao,
  estadoSessao,
  meetEmDestaque,
  minutosAteInicio,
} from "@/lib/agenda/estado";
import { formatarBRL } from "@/lib/financeiro/types";
import { mesAtual, primeiroDia, ultimoDia } from "@/lib/financeiro/mes";
import { primeiroNome, renderizarLembrete } from "@/lib/lembretes/template";
import { whatsappLink, whatsappLinkComTexto } from "@/lib/pacientes/whatsapp";
import { linkDaConsulta, linkDoEvento } from "@/lib/agenda/linkOnline";
import { escopoTemCalendar, integracaoGoogleConfigurada } from "@/lib/google/calendar";
import { ConectarGoogleButton } from "@/app/(app)/configuracoes/ConectarGoogleButton";
import { AutoRefresh } from "@/components/AutoRefresh";
import { MinutosAte } from "@/components/Relogio";
import { marcosDoDia } from "@/lib/agenda/marcos";
import { resumoFinanceiroMes } from "@/lib/financeiro/resumo";
import { EstadoVazio } from "@/components/EstadoVazio";
import { AvisoCupom } from "./AvisoCupom";
import { AvisoSenhaFraca } from "./AvisoSenhaFraca";
import { AvisoTermos } from "./AvisoTermos";
import { mostrarAvisoTermos } from "@/lib/termos";
import { feriadosDaPsicologa } from "@/lib/feriados";
import { avisoDaProxima, proximasSessoes } from "@/lib/agenda/feriadoProxima";
import { aniversariantesPorDia, mensagemAniversario, type PacienteNascimento } from "@/lib/aniversario";

export const metadata = { title: "Painel" };

// Layout de 2026-12-07 (canvas "Main" e "Celular" do usuário, com ajustes):
// Hoje e Próximos dias à esquerda; à direita um cartão por assunto (evoluções
// pendentes, lembretes, pagamentos em aberto, aniversários); no celular, Hoje →
// esses cartões → Próximos dias. Regras e consultas iguais às de antes — só a organização mudou.

type PacienteRef = { id: string; nome: string };

type ConsultaPainel = {
  id: string;
  inicio: string;
  fim: string;
  modalidade: Modalidade;
  status: ConsultaStatus;
  confirmada_em: string | null;
  meet_link: string | null;
  /** Importada já passada: não vira evolução pendente (0045). */
  dispensa_evolucao: boolean;
  pacientes:
    | (PacienteRef & { telefone: string | null; aceita_lembretes: boolean })
    | (PacienteRef & { telefone: string | null; aceita_lembretes: boolean })[]
    | null;
  lembretes: { consulta_inicio: string }[] | null;
};

/** Evento (bloqueio) da agenda: aparece no Hoje e nos Próximos dias. */
type EventoPainel = {
  id: string;
  inicio: string;
  fim: string;
  motivo: string | null;
  dia_inteiro: boolean;
  online: boolean;
  meet_link: string | null;
};

type PrefLembrete = { antecedencia_horas: number; mensagem_template: string | null };

type ContextoPainel = {
  nome: string | null;
  created_at: string;
  termos_versao_vista: string | null;
  link_atendimento_online: string | null;
  feriados_uf: string | null;
  mostrar_feriados: boolean;
  mensagem_aniversario: string | null;
  preferencias_lembrete: PrefLembrete | PrefLembrete[] | null;
  google_oauth_tokens: { escopo: string | null } | { escopo: string | null }[] | null;
  cupom_avisos: AvisoCupomRow | AvisoCupomRow[] | null;
  assinaturas: { trial_fim: string } | { trial_fim: string }[] | null;
};

type AvisoCupomRow = { codigo: string; status: string; lido_em: string | null };

function unico<T>(v: T | T[] | null): T | null {
  if (!v) return null;
  return Array.isArray(v) ? (v[0] ?? null) : v;
}

const DIAS_PROXIMOS = 7;
const MAX_PENDENTES_LISTADAS = 3;
const MAX_LEMBRETES_LISTADOS = 3;
const SEMANA_CURTA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

// Visual do canvas.
const CARTAO = "rounded-2xl border border-[#DFEBE7] bg-white";
const TITULO_CARTAO = "text-[17px] font-bold sm:text-lg";
const LINK_ACAO = "font-semibold text-[#0F766E] hover:text-[#12302B]";
const BOTAO_LINHA =
  "inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] border px-3.5 text-[13px] font-semibold sm:min-h-[38px]";
const BOTAO_NEUTRO = `${BOTAO_LINHA} border-[#C9D6D2] bg-white text-[#12302B] hover:bg-[#F2FAF8]`;
const BOTAO_VERDE = `${BOTAO_LINHA} border-[#B9E0D8] bg-[#DCF0EC] text-[#0B3F3A] hover:bg-[#CDEAE4]`;
const PILULA = "inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold";
const PILULA_CREME = `${PILULA} border-[#EBD49A] bg-[#FBF2DC] text-[#5C460F]`;
const PILULA_PESSEGO = `${PILULA} border-[#F1C2A8] bg-[#FCE6DA] text-[#7A2A0A]`;
const PILULA_CINZA = `${PILULA} border-[#DDE6E3] bg-[#EEF2F1] text-[#3D524D]`;

export default async function DashboardPage() {
  const supabase = await createClient();
  const user = await usuarioAtual();
  if (!user) redirect("/login");

  const agora = new Date();
  const agoraISO = agora.toISOString();
  const hoje = dataChaveBR(agoraISO);
  const { inicio: diaIni, fim: diaFim } = intervaloDiaBR(hoje);
  const limiteProximos = intervaloDiaBR(addDias(hoje, DIAS_PROXIMOS + 1)).inicio;
  const mes = mesAtual();
  const desdePendencias = new Date(
    agora.getTime() - DIAS_PENDENCIA * 86_400_000,
  ).toISOString();

  // Lançamentos "a receber" das sessões que já passaram (0035), antes de ler.
  await gerarLancamentosDasSessoes(supabase);

  // Tudo numa rodada só, em paralelo.
  // - consultas: uma janela de DIAS_PENDENCIA dias atrás até DIAS_PROXIMOS à
  //   frente cobre hoje, próximos dias, pendências recentes e o dia-alvo dos
  //   lembretes (antecedência máxima é 168 h = 7 dias); separadas aqui no código.
  //   Os lembretes enviados vêm juntos (embed), sem segunda consulta.
  // - contexto: nome, link fixo, preferências do lembrete e escopo do Google.
  const [
    { data: contextoRaw },
    { data: consultasRaw },
    { data: evolucoesRaw },
    { count: pendentesTotalRaw },
    financeiro,
    { data: nascimentosRaw },
    { data: atrasadosRaw },
    { data: eventosRaw },
  ] = await Promise.all([
    supabase
      .from("psicologas")
      .select(
        "nome, created_at, termos_versao_vista, link_atendimento_online, feriados_uf, mostrar_feriados, mensagem_aniversario, preferencias_lembrete(antecedencia_horas, mensagem_template), google_oauth_tokens(escopo), cupom_avisos(codigo, status, lido_em), assinaturas(trial_fim)",
      )
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("consultas")
      .select(
        "id, inicio, fim, modalidade, status, confirmada_em, meet_link, dispensa_evolucao, pacientes(id, nome, telefone, aceita_lembretes), lembretes(consulta_inicio)",
      )
      .is("deleted_at", null)
      .gte("inicio", desdePendencias)
      .lt("inicio", limiteProximos)
      .order("inicio")
      .limit(1000),
    // Evoluções recentes: dizem o que já foi registrado. Uma sessão conta como
    // registrada se há evolução ligada a ela OU do mesmo paciente na mesma data
    // (evolução criada pela página do paciente não fica ligada à consulta).
    supabase
      .from("evolucoes")
      .select("id, consulta_id, paciente_id, data_sessao")
      .is("deleted_at", null)
      .gte("data_sessao", addDias(hoje, -(DIAS_PENDENCIA + 1)))
      .limit(1000),
    // Pendências de qualquer data (o contador mostra todas; a lista, só as dos
    // últimos DIAS_PENDENCIA dias).
    supabase.rpc("consultas_sem_evolucao", {}, { count: "exact", head: true }),
    resumoFinanceiroMes(supabase, primeiroDia(mes), ultimoDia(mes), hoje),
    // Aniversários (item H): todos os pacientes com data, menos arquivados.
    supabase
      .from("pacientes")
      .select("id, nome, data_nascimento, telefone")
      .is("deleted_at", null)
      .not("data_nascimento", "is", null)
      .limit(1000),
    // Pagamentos em aberto: a mesma regra dos "atrasados" de antes (pendente
    // com vencimento antes de hoje), agora também com o valor.
    supabase
      .from("pagamentos")
      .select("valor")
      .is("deleted_at", null)
      .eq("status", "pendente")
      .lt("vencimento", hoje)
      .limit(1000),
    // Eventos de hoje e dos próximos dias (por sobreposição: férias que
    // começaram antes também entram).
    supabase
      .from("bloqueios")
      .select("id, inicio, fim, motivo, dia_inteiro, online, meet_link")
      .lt("inicio", limiteProximos)
      .gt("fim", diaIni)
      .order("inicio")
      .limit(500),
  ]);

  const contexto = contextoRaw as ContextoPainel | null;
  const tokenGoogle = unico(contexto?.google_oauth_tokens ?? null);
  const pref = unico(contexto?.preferencias_lembrete ?? null);
  const antecedencia = pref?.antecedencia_horas ?? 24;
  const alvo = intervaloDiaBR(diaAlvoLembrete(agora, antecedencia));

  // Login em dois passos: a Agenda é conectada depois. Enquanto não estiver,
  // o painel oferece o botão (escopo nulo = token antigo, conta como conectado).
  const agendaPendente =
    integracaoGoogleConfigurada() &&
    (!tokenGoogle || (tokenGoogle.escopo != null && !escopoTemCalendar(tokenGoogle.escopo)));

  const todas = ((consultasRaw ?? []) as unknown as ConsultaPainel[]).map((c) => ({
    ...c,
    meet_link: linkDaConsulta(c, contexto?.link_atendimento_online),
  }));
  // Compara como data: o banco devolve "+00:00" e os intervalos vêm com "Z" (como
  // texto, 00:00 de Brasília cairia no dia errado).
  const ms = (iso: string) => new Date(iso).getTime();
  const consultasDoDia = todas.filter((c) => ms(c.inicio) >= ms(diaIni) && ms(c.inicio) < ms(diaFim));
  const consultasHoje = consultasDoDia.filter((c) => c.status !== "cancelada");
  const proximaHoje = consultasHoje.find(
    (c) => c.status === "agendada" && new Date(c.inicio) > agora,
  );
  const futuras = todas.filter((c) => c.status === "agendada" && ms(c.inicio) >= ms(diaFim));
  // Sessões já encerradas (sem canceladas e faltas) nos últimos DIAS_PENDENCIA dias.
  const passadas = todas
    .filter(
      (c) =>
        (c.status === "agendada" || c.status === "realizada") &&
        // Sessão passada importada de outro sistema (0045) não fica pendente.
        !c.dispensa_evolucao &&
        new Date(c.fim) < agora,
    )
    .reverse();

  const feriadoHoje = feriadosDaPsicologa([hoje], contexto).get(hoje);
  // Aniversários de hoje e dos próximos 7 dias.
  const aniversarios = aniversariantesPorDia(
    (nascimentosRaw ?? []) as PacienteNascimento[],
    Array.from({ length: 8 }, (_, i) => addDias(hoje, i)),
  );
  // Aviso de feriado na sessão anterior (0039): a próxima de cada paciente de hoje.
  const proximasDeHoje =
    contexto?.mostrar_feriados !== false && consultasDoDia.length > 0
      ? await proximasSessoes(
          supabase,
          consultasDoDia.map((c) => ({ id: c.id, inicio: c.inicio, status: c.status, paciente_id: unico(c.pacientes)?.id ?? null })),
        )
      : new Map();

  const { recebido, aReceber } = financeiro;
  const previsto = recebido + aReceber;
  const atrasadosValor = (atrasadosRaw ?? []).reduce((s, p) => s + Number(p.valor), 0);
  const atrasados = Math.max(financeiro.atrasados, atrasadosRaw?.length ?? 0);

  const evolucaoPorConsulta = new Map<string, string>();
  const evolucaoPorPacienteDia = new Map<string, string>();
  for (const e of evolucoesRaw ?? []) {
    if (e.consulta_id) evolucaoPorConsulta.set(e.consulta_id as string, e.id as string);
    evolucaoPorPacienteDia.set(`${e.paciente_id}|${e.data_sessao}`, e.id as string);
  }
  const evolucaoDe = (c: {
    id: string;
    inicio: string;
    pacientes: PacienteRef | PacienteRef[] | null;
  }): string | undefined => {
    const pac = unico(c.pacientes);
    return (
      evolucaoPorConsulta.get(c.id) ??
      (pac
        ? evolucaoPorPacienteDia.get(`${pac.id}|${dataChaveBR(c.inicio)}`)
        : undefined)
    );
  };

  // Lembretes a enviar: consultas do dia-alvo com paciente que aceita, telefone
  // válido e sem registro de envio para o horário atual. Contam também as que
  // ficaram sem lembrete antes do dia-alvo e ainda não começaram (atrasados).
  const semLembrete = (c: ConsultaPainel) => {
    const p = unico(c.pacientes);
    if (!p?.aceita_lembretes || !whatsappLink(p.telefone)) return false;
    const enviadoPara = unico(c.lembretes)?.consulta_inicio;
    return !(
      enviadoPara && new Date(enviadoPara).getTime() === new Date(c.inicio).getTime()
    );
  };
  const lembretesAtrasadosLista = todas.filter(
    (c) => c.status === "agendada" && new Date(c.inicio) > agora && ms(c.inicio) < ms(alvo.inicio) && semLembrete(c),
  );
  const lembretesDoAlvoLista = todas.filter(
    (c) => c.status === "agendada" && ms(c.inicio) >= ms(alvo.inicio) && ms(c.inicio) < ms(alvo.fim) && semLembrete(c),
  );
  const lembretesAtrasados = lembretesAtrasadosLista.length;
  const lembretesAEnviar = lembretesDoAlvoLista.length + lembretesAtrasados;
  // Mesma mensagem e mesmo envio de 1 clique da tela Lembretes.
  const lembretesListados = [...lembretesAtrasadosLista, ...lembretesDoAlvoLista]
    .slice(0, MAX_LEMBRETES_LISTADOS)
    .map((c) => {
      const pac = unico(c.pacientes)!;
      const mensagem = renderizarLembrete(pref?.mensagem_template, {
        nome: pac.nome,
        data: dataBR(c.inicio),
        hora: horaBR(c.inicio),
        modalidade: MODALIDADE_LABEL[c.modalidade].toLowerCase(),
        link: c.modalidade === "online" ? c.meet_link : null,
      });
      return { c, pac, href: whatsappLinkComTexto(pac.telefone, mensagem) };
    });

  const pendentes = consultasSemEvolucao(
    passadas,
    new Set(passadas.filter((c) => evolucaoDe(c)).map((c) => c.id)),
  );
  const evolucoesPendentes = pendentes.length;
  // As duas contas usam a mesma regra; o max só protege de uma diferença de
  // momento entre as duas consultas.
  const pendentesTotal = Math.max(pendentesTotalRaw ?? 0, evolucoesPendentes);

  const nome = contexto?.nome ? primeiroNome(contexto.nome) : "";
  const avisoCupom = unico(contexto?.cupom_avisos ?? null);
  const trialFim = unico(contexto?.assinaturas ?? null)?.trial_fim ?? null;
  const proximaConsulta = futuras[0];

  const meioDia = (chave: string) => `${chave}T12:00:00${BR_OFFSET}`;
  const semanaCurta = (chave: string) => SEMANA_CURTA[new Date(meioDia(chave)).getUTCDay()];
  const diaCurto = (chave: string) => `${semanaCurta(chave)}, ${dataBR(meioDia(chave))}`;
  const rotuloPassado = (iso: string) => {
    const chave = dataChaveBR(iso);
    if (chave === hoje) return `Hoje, ${horaBR(iso)}`;
    if (chave === addDias(hoje, -1)) return `Ontem, ${horaBR(iso)}`;
    return `${diaCurto(chave)} · ${horaBR(iso)}`;
  };
  const rotuloFuturo = (iso: string) => {
    const chave = dataChaveBR(iso);
    const dia = chave === hoje ? "Hoje" : chave === addDias(hoje, 1) ? "Amanhã" : diaCurto(chave);
    return `${dia} · ${horaBR(iso)}`;
  };

  // Consultas e eventos de um dia, em ordem: eventos de dia inteiro primeiro.
  const eventos = (eventosRaw ?? []) as EventoPainel[];
  const itensDoDia = (chave: string, consultas: ConsultaPainel[]): ItemDia[] => {
    const { inicio, fim } = intervaloDiaBR(chave);
    const itens: ItemDia[] = [
      ...consultas.map((c) => ({ tipo: "consulta" as const, c, ordem: ms(c.inicio) })),
      ...eventos
        .filter((e) => ms(e.inicio) < ms(fim) && ms(e.fim) > ms(inicio))
        .map((e) => ({ tipo: "evento" as const, e, ordem: e.dia_inteiro ? 0 : ms(e.inicio) })),
    ];
    return itens.sort((a, b) => a.ordem - b.ordem);
  };
  // Canceladas ficam de fora do Hoje (decisão do usuário, 2026-12-08).
  const itensHoje = itensDoDia(hoje, consultasHoje);
  const eventosHoje = itensHoje.filter((i) => i.tipo === "evento").length;

  // Próximos dias: de amanhã até a sexta desta semana (decisão do usuário,
  // 2026-12-08); na sexta, no sábado e no domingo, até a sexta da próxima.
  // Sábado e domingo no meio só aparecem se tiverem consulta ou evento.
  const proximosDias = diasAteSexta(hoje)
    .map((chave) => ({ chave, itens: itensDoDia(chave, futuras.filter((c) => dataChaveBR(c.inicio) === chave)) }))
    .filter((d) => !fimDeSemana(d.chave) || d.itens.length > 0);

  const listaAniversarios = aniversarios.size > 0 && (
    <section aria-label="Aniversários" className={`${CARTAO} overflow-hidden`}>
      <h2 className="flex items-center gap-2 px-4 pb-1.5 pt-3.5 text-[17px] font-bold sm:px-[18px] sm:pt-4 sm:text-lg">
        <Cake className="size-4 text-[#8A1F4C]" aria-hidden />
        Aniversários
      </h2>
      <ul className="flex flex-col px-4 pb-3 sm:px-[18px]">
        {[...aniversarios.entries()].flatMap(([dia, lista]) =>
          lista.map((a) => {
            const wa = whatsappLinkComTexto(a.telefone, mensagemAniversario(contexto?.mensagem_aniversario, a.nome));
            return (
              <li
                key={`${dia}-${a.id}`}
                className="flex items-center justify-between gap-2 border-t border-[#F1F5F4] py-2 first:border-t-0"
              >
                <Link href={`/pacientes/${a.id}`} className="flex min-w-0 flex-col hover:opacity-80">
                  <span className="truncate text-sm font-semibold" data-sensivel>{a.nome}</span>
                  <span className="text-xs text-[#4A5F5A]">
                    {dia === hoje ? "Hoje" : dia === addDias(hoje, 1) ? "Amanhã" : diaCurto(dia)} · {a.idade} anos
                  </span>
                </Link>
                {wa && (
                  <a href={wa} target="_blank" rel="noopener noreferrer" className={`${BOTAO_NEUTRO} min-h-11 sm:min-h-9`}>
                    <MessageCircle className="size-4" aria-hidden />
                    Parabéns
                  </a>
                )}
              </li>
            );
          }),
        )}
      </ul>
    </section>
  );

  return (
    <div className="flex w-full flex-col gap-4 font-display text-[#12302B] sm:gap-5">
      <AutoRefresh marcos={marcosDoDia(consultasDoDia, hoje)} />

      <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-4 sm:gap-5">
        <header className="flex flex-col gap-0.5">
          <h1 className="text-[22px] font-bold tracking-tight sm:text-[28px]">
            {saudacao(agora)}
            {nome ? `, ${nome}` : ""}
          </h1>
          <p className="text-sm text-[#4A5F5A] first-letter:uppercase sm:text-[15px]">
            {dataLongaBR(meioDia(hoje))}
          </p>
          {feriadoHoje && (
            <p className={`mt-2 w-fit rounded-md border px-2.5 py-1 text-sm font-medium ${classeFaixaFeriado(feriadoHoje.facultativo)}`}>
              {feriadoHoje.facultativo ? "Hoje é ponto facultativo" : "Hoje é feriado"}: {feriadoHoje.nome}
            </p>
          )}
        </header>

        <AvisoSenhaFraca />

        {mostrarAvisoTermos(hoje, contexto?.created_at ? dataChaveBR(contexto.created_at) : null, contexto?.termos_versao_vista ?? null) && (
          <AvisoTermos />
        )}

        {avisoCupom && !avisoCupom.lido_em && (
          <AvisoCupom codigo={avisoCupom.codigo} status={avisoCupom.status} trialFim={trialFim} />
        )}

        <section aria-label="Resumo" className="grid grid-cols-2 gap-2 sm:gap-3.5 lg:grid-cols-4">
          <Indicador
            rotulo="Consultas hoje"
            valor={String(consultasHoje.length)}
            href="/agenda"
            sub={
              proximaHoje
                ? `Próxima às ${horaBR(proximaHoje.inicio)}`
                : consultasHoje.length > 0
                  ? "Nenhuma restante hoje"
                  : undefined
            }
          />
          <Indicador
            rotulo="Evoluções pendentes"
            valor={pendentesTotal > 0 ? String(pendentesTotal) : null}
            href="/evolucoes/pendentes"
            destaque={pendentesTotal > 0 ? "amber" : undefined}
            sub={
              pendentesTotal === 0
                ? undefined
                : evolucoesPendentes > 0
                  ? `${evolucoesPendentes} nos últimos ${DIAS_PENDENCIA} dias`
                  : `Todas com mais de ${DIAS_PENDENCIA} dias`
            }
          />
          <Indicador
            rotulo="Lembretes a enviar"
            valor={lembretesAEnviar > 0 ? String(lembretesAEnviar) : null}
            href="/lembretes"
            destaque={lembretesAtrasados > 0 ? "red" : undefined}
            sub={lembretesAtrasados > 0 ? `${lembretesAtrasados} atrasado${lembretesAtrasados === 1 ? "" : "s"}` : undefined}
          />
          <Indicador
            rotulo="Recebido no mês"
            valor={formatarBRL(recebido)}
            href="/financeiro"
            destaque="green"
            sensivel
            sub={previsto > recebido ? `de ${formatarBRL(previsto)} previstos` : undefined}
            progresso={previsto > 0 ? recebido / previsto : undefined}
          />
        </section>

        {agendaPendente && (
          <section className="flex flex-col gap-3 rounded-2xl border border-[#B9E0D8] bg-[#F2FAF8] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-col gap-1">
              <h2 className="font-semibold text-[#0B3F3A]">Conecte sua Google Agenda</h2>
              <p className="text-sm text-[#2C6660]">
                As consultas aparecem na sua agenda e as online ganham link do
                Meet automaticamente. O app só cria e edita os eventos das
                consultas; não lê o resto da sua agenda.
              </p>
            </div>
            <div className="shrink-0">
              <ConectarGoogleButton
                label="Conectar Google Agenda"
                clientId={process.env.GOOGLE_OAUTH_CLIENT_ID ?? ""}
              />
            </div>
          </section>
        )}

        {/* No celular, rolagem lateral em vez de quebrar linha. */}
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-0.5 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
          <Link
            href="/agenda/nova"
            className="inline-flex h-11 flex-none items-center gap-2 rounded-xl bg-[#0F766E] px-4 text-sm font-semibold text-white hover:bg-[#0B5A54] sm:h-[42px]"
          >
            <CalendarPlus className="size-4" aria-hidden />
            Nova consulta
          </Link>
          <Link
            href="/pacientes/novo"
            className="inline-flex h-11 flex-none items-center gap-2 rounded-xl border border-[#DFEBE7] bg-white px-4 text-sm font-medium hover:bg-[#F2FAF8] sm:h-[42px]"
          >
            <UserPlus className="size-4" aria-hidden />
            Novo paciente
          </Link>
          <Link
            href="/financeiro/novo"
            className="inline-flex h-11 flex-none items-center gap-2 rounded-xl border border-[#DFEBE7] bg-white px-4 text-sm font-medium hover:bg-[#F2FAF8] sm:h-[42px]"
          >
            <Receipt className="size-4" aria-hidden />
            Novo lançamento
          </Link>
        </div>

        {/* Computador: Hoje e Próximos dias à esquerda (2/3), cartões à direita
            (1/3). Celular: Hoje → cartões → Próximos dias → Aniversários. */}
        <div className="grid items-start gap-4 sm:gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
          {/* ------------------------------------------------------- Hoje */}
          <section id="hoje" aria-label="Hoje" className={`${CARTAO} scroll-mt-4 overflow-hidden lg:col-start-1 lg:row-start-1`}>
            <div className="flex items-baseline justify-between gap-2 px-4 pb-2.5 pt-3.5 sm:px-5 sm:pb-3 sm:pt-4">
              <h2 className="text-[17px] font-bold sm:text-lg">
                Hoje
                <span className="text-[13px] font-medium text-[#4A5F5A] sm:text-sm">
                  {" "}· {consultasHoje.length} consulta{consultasHoje.length === 1 ? "" : "s"}
                  {eventosHoje > 0 && ` · ${eventosHoje} evento${eventosHoje === 1 ? "" : "s"}`}
                </span>
              </h2>
              <Link href="/agenda" className={`text-[13px] sm:text-sm ${LINK_ACAO}`}>
                <span className="sm:hidden">Agenda</span>
                <span className="hidden sm:inline">Ver agenda</span>
              </Link>
            </div>

            {itensHoje.length === 0 ? (
              <div className="border-t border-[#EEF3F1] p-3">
                <EstadoVazio
                  icon={CalendarCheck}
                  titulo="Sem consultas hoje"
                  texto={
                    proximaConsulta
                      ? `Próxima: ${rotuloFuturo(proximaConsulta.inicio).replace(" · ", " às ").toLowerCase()} com ${
                          unico(proximaConsulta.pacientes)?.nome ?? "paciente"
                        }.`
                      : "Sua agenda está livre."
                  }
                >
                  <Link href="/agenda/nova" className={BOTAO_NEUTRO}>
                    <CalendarPlus className="size-4" aria-hidden />
                    Agendar consulta
                  </Link>
                </EstadoVazio>
              </div>
            ) : (
              <ul>
                {itensHoje.map((item) => {
                  if (item.tipo === "evento") {
                    return (
                      <li key={`e-${item.e.id}`}>
                        <LinhaEvento e={item.e} agora={agora} linkFixo={contexto?.link_atendimento_online} />
                      </li>
                    );
                  }
                  const c = item.c;
                  const pac = unico(c.pacientes);
                  const estado = estadoSessao(c.inicio, c.fim, agora);
                  const visual = estadoVisual(c, agora);
                  const evolucaoId = evolucaoDe(c);
                  const min = minutosAteInicio(c.inicio, agora);
                  const ativa = c.status !== "cancelada" && c.status !== "falta";
                  const cancelada = c.status === "cancelada";
                  const proxima = proximaHoje?.id === c.id;
                  const avisoFeriado = avisoDaProxima(proximasDeHoje.get(c.id), contexto);

                  const acao = cancelada ? (
                    <Link href={`/agenda/${c.id}/editar`} className={BOTAO_NEUTRO}>
                      Remarcar
                    </Link>
                  ) : c.status === "falta" ? null : estado === "encerrada" ? (
                    evolucaoId && pac ? (
                      <Link
                        href={`/pacientes/${pac.id}/evolucoes/${evolucaoId}`}
                        className="inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap text-[13px] font-semibold text-[#2C6660] hover:opacity-80 sm:min-h-[38px]"
                      >
                        <Check className="size-3.5 text-[#0F766E]" strokeWidth={2.6} aria-hidden />
                        Evolução registrada
                      </Link>
                    ) : pac && !c.dispensa_evolucao ? (
                      <Link
                        href={`/pacientes/${pac.id}/evolucoes/nova?consulta=${c.id}&data=${dataChaveBR(c.inicio)}`}
                        className={BOTAO_VERDE}
                      >
                        Registrar evolução
                      </Link>
                    ) : null
                  ) : (
                    c.modalidade === "online" &&
                    c.meet_link && (
                      <a
                        href={c.meet_link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={
                          proxima && meetEmDestaque(estado)
                            ? `${BOTAO_LINHA} border-[#0F766E] bg-[#0F766E] text-white hover:bg-[#0B5A54]`
                            : BOTAO_NEUTRO
                        }
                      >
                        <Video className="size-4" aria-hidden />
                        Entrar na chamada
                      </a>
                    )
                  );

                  return (
                    <li key={c.id}>
                      <div
                        className={`flex gap-3 border-t border-[#EEF3F1] px-4 py-3 sm:items-center sm:gap-3.5 sm:px-5 ${
                          cancelada ? "opacity-70" : ""
                        } ${proxima && meetEmDestaque(estado) ? "bg-[#F2FAF8]" : ""}`}
                      >
                        <Link
                          href={`/agenda?consulta=${c.id}`}
                          className="flex w-11 flex-none flex-col hover:opacity-80 sm:w-12"
                        >
                          <span className="text-sm font-bold sm:text-[15px]">{horaBR(c.inicio)}</span>
                          <span className="text-xs text-[#4A5F5A]">{horaBR(c.fim)}</span>
                        </Link>
                        <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3.5">
                          <Link
                            href={`/agenda?consulta=${c.id}`}
                            className="flex min-w-0 flex-1 flex-col gap-1 hover:opacity-80"
                          >
                            <span
                              className={`break-words text-[15px] font-semibold ${cancelada ? "line-through" : ""}`}
                              data-sensivel
                            >
                              {pac?.nome ?? "Paciente"}
                            </span>
                            <span className="flex flex-wrap items-center gap-1.5 text-xs text-[#4A5F5A] sm:text-[13px]">
                              {MODALIDADE_LABEL[c.modalidade]}
                              <EstadoBadge estado={visual} />
                              {ativa && estado === "em_andamento" && (
                                <span className={`${PILULA} border-[#B9E0D8] bg-[#DCF0EC] text-[#0B3F3A]`}>
                                  Em andamento
                                </span>
                              )}
                              {c.status === "agendada" &&
                                (estado === "proxima" || (estado === "futura" && min <= 60)) && (
                                  <span className="font-semibold text-[#0F766E]">
                                    Começa em <MinutosAte inicio={c.inicio} inicialISO={agoraISO} /> min
                                  </span>
                                )}
                              {avisoFeriado && (
                                <span
                                  className={`${PILULA} border-[#F5C6D7] bg-[#FCE7EF] text-[#8A1F4C]`}
                                  title={`Próxima sessão em ${dataBR(avisoFeriado.proxima.inicio)}: ${avisoFeriado.feriado.nome}`}
                                >
                                  Próxima: {avisoFeriado.feriado.facultativo ? "ponto facultativo" : "feriado"}
                                </span>
                              )}
                            </span>
                          </Link>
                          {acao && <div className="self-start sm:self-center">{acao}</div>}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* --------------------------------- Coluna da direita: um cartão por assunto */}
          <div className="flex flex-col gap-4 sm:gap-5 lg:col-start-2 lg:row-span-2 lg:row-start-1">
            {/* Evoluções pendentes */}
            <section aria-label="Evoluções pendentes" className={`${CARTAO} flex flex-col gap-1.5 px-4 pb-3 pt-3.5 sm:gap-2 sm:px-[18px] sm:pb-3.5 sm:pt-4`}>
              <span className="flex items-center justify-between gap-2">
                <h2 className={TITULO_CARTAO}>
                  <Link href="/evolucoes/pendentes" className="hover:opacity-80">Evoluções pendentes</Link>
                </h2>
                {pendentesTotal > 0 && <span className={PILULA_CREME}>{pendentesTotal}</span>}
              </span>
              {pendentesTotal === 0 ? (
                <Feito texto="Evoluções em dia" />
              ) : pendentes.length === 0 ? (
                <p className="text-[13px] text-[#4A5F5A]">Todas com mais de {DIAS_PENDENCIA} dias.</p>
              ) : (
                <ul className="flex flex-col">
                  {pendentes.slice(0, MAX_PENDENTES_LISTADAS).map((c) => {
                    const pac = unico(c.pacientes);
                    if (!pac) return null;
                    return (
                      <li key={c.id} className="flex items-center gap-2 border-t border-[#F1F5F4] py-1 sm:py-1.5">
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-sm font-semibold" data-sensivel>
                            {pac.nome}
                          </span>
                          <span className="text-xs text-[#4A5F5A]">{rotuloPassado(c.inicio)}</span>
                        </span>
                        <Link
                          href={`/pacientes/${pac.id}/evolucoes/nova?consulta=${c.id}&data=${dataChaveBR(c.inicio)}`}
                          className="inline-flex min-h-11 flex-none items-center rounded-lg px-2.5 text-sm font-bold text-[#0F766E] hover:bg-[#F2FAF8] sm:min-h-9 sm:text-[13px]"
                        >
                          Registrar
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
              {pendentesTotal > 0 && (
                <Link href="/evolucoes/pendentes" className={`inline-flex min-h-8 items-center text-[13px] ${LINK_ACAO}`}>
                  Ver todas as {pendentesTotal}
                </Link>
              )}
            </section>

            {/* Lembretes para enviar */}
            <section aria-label="Lembretes para enviar" className={`${CARTAO} flex flex-col gap-1.5 px-4 py-3.5 sm:gap-2 sm:px-[18px] sm:py-4`}>
              <span className="flex items-center justify-between gap-2">
                <h2 className={TITULO_CARTAO}>
                  <Link href="/lembretes" className="hover:opacity-80">Lembretes para enviar</Link>
                </h2>
                {lembretesAEnviar > 0 && (
                  <span
                    className={lembretesAtrasados > 0 ? PILULA_PESSEGO : PILULA_CINZA}
                    title={lembretesAtrasados > 0 ? `${lembretesAtrasados} atrasado${lembretesAtrasados === 1 ? "" : "s"}` : undefined}
                  >
                    {lembretesAEnviar}
                  </span>
                )}
              </span>
              {lembretesAEnviar === 0 ? (
                <Feito texto="Lembretes enviados" />
              ) : (
                <>
                  <ul className="flex flex-col">
                    {lembretesListados.map(({ c, pac, href }) => (
                      <li key={c.id} className="flex items-center gap-2 border-t border-[#F1F5F4] py-1 sm:py-1.5">
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-sm font-semibold" data-sensivel>
                            {pac.nome}
                          </span>
                          <span className="text-xs text-[#4A5F5A]">{rotuloFuturo(c.inicio)}</span>
                        </span>
                        {href && (
                          <EnviarWhatsAppButton
                            href={href}
                            consultaId={c.id}
                            enviado={false}
                            rotulo="Enviar"
                            className="inline-flex min-h-11 flex-none items-center rounded-[10px] border border-[#B9E0D8] bg-[#F2FAF8] px-3.5 text-sm font-bold text-[#0B3F3A] hover:bg-[#DCF0EC] disabled:opacity-50 sm:min-h-9 sm:px-2.5 sm:text-[13px]"
                          />
                        )}
                      </li>
                    ))}
                  </ul>
                  {lembretesAEnviar > lembretesListados.length && (
                    <Link href="/lembretes" className={`inline-flex min-h-8 items-center text-[13px] ${LINK_ACAO}`}>
                      Ver todos os {lembretesAEnviar}
                    </Link>
                  )}
                </>
              )}
            </section>

            {/* Pagamentos em aberto (mesma regra dos "atrasados" de antes) */}
            <Link
              href="/financeiro/a-receber?aba=tudo&atrasados=1"
              aria-label="Pagamentos em aberto"
              className={`${CARTAO} flex flex-col gap-1.5 px-4 py-3.5 hover:border-[#B9E0D8] sm:px-[18px] sm:py-4`}
            >
              <span className="flex items-center justify-between gap-2">
                <h2 className={TITULO_CARTAO}>Pagamentos em aberto</h2>
                {atrasados > 0 ? (
                  <span className={PILULA_PESSEGO}>{atrasados}</span>
                ) : (
                  <Check className="size-4 text-[#0F766E]" aria-hidden />
                )}
              </span>
              <span className="text-[13px] text-[#3D524D]" data-sensivel>
                {atrasados > 0
                  ? `${formatarBRL(atrasadosValor)} em ${atrasados} ${atrasados === 1 ? "sessão" : "sessões"}`
                  : "Nada em aberto"}
              </span>
              <span className="text-[13px] font-semibold text-[#0F766E]">Ver a receber</span>
            </Link>

            <div className="hidden lg:block">{listaAniversarios}</div>
          </div>

          {/* --------------------------------------------- Próximos dias */}
          <section aria-label="Próximos dias" className={`${CARTAO} overflow-hidden lg:col-start-1 lg:row-start-2`}>
            <div className="flex items-baseline justify-between px-4 pb-2 pt-3.5 sm:px-5 sm:pb-2.5 sm:pt-4">
              <h2 className="text-[17px] font-bold sm:text-lg">Próximos dias</h2>
              <Link href="/agenda" className={`hidden text-sm sm:inline ${LINK_ACAO}`}>
                Ver agenda
              </Link>
            </div>
            <ul>
              {proximosDias.map((d) => {
                const rotulo = d.chave === addDias(hoje, 1) ? "Amanhã" : diaCurto(d.chave);
                const resumo = resumoDoDia(d.itens);
                const linha = "flex min-h-12 items-center gap-3 px-4 sm:gap-3.5 sm:px-5 sm:py-3";
                const dia = "w-[88px] flex-none whitespace-nowrap text-sm font-bold sm:w-[92px]";
                if (!d.itens.length) {
                  return (
                    <li key={d.chave} className={`border-t border-[#EEF3F1] ${linha}`}>
                      <span className={dia}>{rotulo}</span>
                      <span className="flex-1 text-[13px] text-[#4A5F5A] sm:text-sm">{resumo}</span>
                    </li>
                  );
                }
                // A seta abre e fecha as consultas do dia (amanhã já vem aberto).
                return (
                  <li key={d.chave} className="border-t border-[#EEF3F1]">
                    <details className="group">
                      <summary className={`${linha} cursor-pointer list-none hover:bg-[#F9FBFA] [&::-webkit-details-marker]:hidden`}>
                        <span className={dia}>{rotulo}</span>
                        <span className="flex-1 text-[13px] sm:text-sm">{resumo}</span>
                        <ChevronRight
                          className="size-4 text-[#4A5F5A] transition-transform group-open:rotate-90"
                          aria-hidden
                        />
                      </summary>
                      <ul className="flex flex-col pb-2">
                        {d.itens.map((item) => {
                          if (item.tipo === "evento") {
                            const e = item.e;
                            return (
                              <li key={`e-${e.id}`}>
                                <Link
                                  href={`/agenda?evento=${e.id}`}
                                  className="flex min-h-10 items-center gap-3 px-4 py-1.5 hover:bg-[#F9FBFA] sm:gap-3.5 sm:px-5"
                                >
                                  <span className="w-[88px] flex-none text-[13px] font-semibold text-[#3D524D] sm:w-[92px]">
                                    {e.dia_inteiro ? "Dia inteiro" : `${horaBR(e.inicio)}–${horaBR(e.fim)}`}
                                  </span>
                                  <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-sm font-semibold text-[#3D524D]">
                                    {e.online && <Video className="size-4 shrink-0" aria-hidden />}
                                    <span className="truncate">{e.motivo || "Evento"}</span>
                                  </span>
                                  <PilulaEvento />
                                </Link>
                              </li>
                            );
                          }
                          const c = item.c;
                          const pac = unico(c.pacientes);
                          return (
                            <li key={c.id}>
                              <Link
                                href={`/agenda?consulta=${c.id}`}
                                className="flex min-h-10 items-center gap-3 px-4 py-1.5 hover:bg-[#F9FBFA] sm:gap-3.5 sm:px-5"
                              >
                                <span className="w-[88px] flex-none text-[13px] font-semibold text-[#3D524D] sm:w-[92px]">
                                  {horaBR(c.inicio)}–{horaBR(c.fim)}
                                </span>
                                <span className="min-w-0 flex-1 truncate text-sm font-semibold" data-sensivel>
                                  {pac?.nome ?? "Paciente"}
                                </span>
                                <span className="flex flex-none items-center gap-1.5 text-xs text-[#4A5F5A]">
                                  <span className="hidden sm:inline">{MODALIDADE_LABEL[c.modalidade]}</span>
                                  <EstadoBadge estado={estadoVisual(c, agora)} />
                                </span>
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    </details>
                  </li>
                );
              })}
            </ul>
          </section>

          <div className="lg:hidden">{listaAniversarios}</div>
        </div>
      </div>
    </div>
  );
}

type ItemDia =
  | { tipo: "consulta"; c: ConsultaPainel; ordem: number }
  | { tipo: "evento"; e: EventoPainel; ordem: number };

/** "4 consultas · 1 evento · a partir das 08:00" (dia inteiro não conta para o horário). */
function resumoDoDia(itens: ItemDia[]): string {
  if (!itens.length) return "Nenhuma consulta";
  const consultas = itens.filter((i) => i.tipo === "consulta").length;
  const eventos = itens.length - consultas;
  const partes = [
    consultas ? `${consultas} consulta${consultas === 1 ? "" : "s"}` : "",
    eventos ? `${eventos} evento${eventos === 1 ? "" : "s"}` : "",
  ].filter(Boolean);
  const primeiro = itens.find((i) => i.tipo === "consulta" || !i.e.dia_inteiro);
  if (primeiro) partes.push(`a partir das ${horaBR(primeiro.tipo === "consulta" ? primeiro.c.inicio : primeiro.e.inicio)}`);
  return partes.join(" · ");
}

function PilulaEvento() {
  return (
    <span
      className="inline-flex shrink-0 items-center rounded-full border border-[#DDE6E3] px-2.5 py-0.5 text-xs font-semibold text-[#3D524D]"
      style={HACHURA_BLOQUEIO}
    >
      Evento
    </span>
  );
}

/** Evento no Hoje: horário (ou dia inteiro), nome e "Entrar na chamada" se tiver Meet. */
function LinhaEvento({
  e,
  agora,
  linkFixo,
}: {
  e: EventoPainel;
  agora: Date;
  linkFixo: string | null | undefined;
}) {
  const link = linkDoEvento(e, linkFixo);
  const terminou = new Date(e.fim) <= agora;
  return (
    <div className="flex gap-3 border-t border-[#EEF3F1] px-4 py-3 sm:items-center sm:gap-3.5 sm:px-5">
      <Link href={`/agenda?evento=${e.id}`} className="flex w-11 flex-none flex-col hover:opacity-80 sm:w-12">
        {e.dia_inteiro ? (
          <span className="text-xs font-bold leading-tight sm:text-[13px]">Dia inteiro</span>
        ) : (
          <>
            <span className="text-sm font-bold sm:text-[15px]">{horaBR(e.inicio)}</span>
            <span className="text-xs text-[#4A5F5A]">{horaBR(e.fim)}</span>
          </>
        )}
      </Link>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3.5">
        <Link href={`/agenda?evento=${e.id}`} className="flex min-w-0 flex-1 flex-col gap-1 hover:opacity-80">
          <span className={`flex items-center gap-1.5 break-words text-[15px] font-semibold text-[#3D524D] ${terminou ? "opacity-70" : ""}`}>
            {e.online && <Video className="size-4 shrink-0" aria-hidden />}
            {e.motivo || "Evento"}
          </span>
          <span className="flex flex-wrap items-center gap-1.5 text-xs text-[#4A5F5A] sm:text-[13px]">
            <PilulaEvento />
            {link ? "Com link de chamada" : "Horário bloqueado"}
          </span>
        </Link>
        {link && !terminou && (
          <div className="self-start sm:self-center">
            <a href={link} target="_blank" rel="noopener noreferrer" className={BOTAO_NEUTRO}>
              <Video className="size-4" aria-hidden />
              Entrar na chamada
            </a>
          </div>
        )}
      </div>
    </div>
  );
}

function saudacao(agora: Date): string {
  const h = Number(horaBR(agora.toISOString()).slice(0, 2));
  return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}

function Feito({ texto }: { texto: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#2C6660]">
      <Check className="size-3.5 text-[#0F766E]" strokeWidth={2.6} aria-hidden />
      {texto}
    </span>
  );
}

function Indicador({
  rotulo,
  valor,
  href,
  destaque,
  sub,
  sensivel = false,
  progresso,
}: {
  rotulo: string;
  /** null = nada pendente: mostra "Tudo em dia". */
  valor: string | null;
  href: string;
  destaque?: "green" | "amber" | "red";
  sub?: string;
  sensivel?: boolean;
  /** 0–1: barra de progresso abaixo do valor. */
  progresso?: number;
}) {
  const tom = {
    green: "text-[#0B5A54]",
    amber: "text-[#8A5A00]",
    red: "text-[#B42318]",
  }[destaque ?? "green"];
  return (
    <Link
      href={href}
      className="flex flex-col gap-0.5 rounded-[14px] border border-[#DFEBE7] bg-white px-3.5 py-2.5 hover:border-[#B9E0D8] sm:gap-1 sm:rounded-2xl sm:px-4 sm:py-3"
    >
      <span className="flex items-center justify-between text-xs text-[#4A5F5A] sm:text-[13px]">
        {rotulo}
        <ChevronRight className="hidden size-4 sm:block" aria-hidden />
      </span>
      {valor === null ? (
        <span className="flex items-center gap-1.5 text-base font-bold text-[#0F766E] sm:text-lg">
          <Check className="size-4" aria-hidden />
          Tudo em dia
        </span>
      ) : (
        <span
          className={`text-lg font-bold sm:text-[22px] ${destaque ? tom : "text-[#12302B]"}`}
          data-sensivel={sensivel || undefined}
        >
          {valor}
        </span>
      )}
      {sub && (
        <span className="text-xs text-[#4A5F5A] sm:text-[13px]" data-sensivel={sensivel || undefined}>
          {sub}
        </span>
      )}
      {progresso !== undefined && (
        <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-[#E6EEEB]">
          <span
            className="block h-full rounded-full bg-[#0F766E]"
            style={{ width: `${Math.min(100, Math.round(progresso * 100))}%` }}
          />
        </span>
      )}
    </Link>
  );
}

/** Dia da semana de uma data AAAA-MM-DD (0 = domingo). */
function diaDaSemana(chave: string): number {
  return new Date(`${chave}T12:00:00Z`).getUTCDay();
}

function fimDeSemana(chave: string): boolean {
  const d = diaDaSemana(chave);
  return d === 0 || d === 6;
}

/** De amanhã até a próxima sexta (hoje sexta: a da semana seguinte). Cabe nos DIAS_PROXIMOS. */
function diasAteSexta(hoje: string): string[] {
  const ate = (5 - diaDaSemana(hoje) + 7) % 7 || 7;
  return Array.from({ length: ate }, (_, i) => addDias(hoje, i + 1));
}
