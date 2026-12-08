import Link from "next/link";
import { MinutosAte } from "@/components/Relogio";
import {
  Building2,
  Cake,
  CalendarDays,
  CalendarHeart,
  Check,
  CircleDollarSign,
  FileText,
  MessageCircle,
  Repeat,
  UserX,
  Video,
  X,
} from "lucide-react";
import { exigeEvolucao } from "@/lib/agenda/grade";
import {
  dataBR,
  dataChaveBR,
  dataLongaBR,
  horaBR,
  segundaDaSemana,
} from "@/lib/agenda/datas";
import type { AvisoProxima } from "@/lib/agenda/feriadoProxima";
import {
  estadoSessao,
  meetEmDestaque,
  minutosAteInicio,
} from "@/lib/agenda/estado";
import { RECORRENCIA_LABEL } from "@/lib/agenda/types";
import {
  formatarBRL,
  rotuloFormaPagamento,
  statusExibicao,
} from "@/lib/financeiro/types";
import {
  trocarModalidade,
  definirConfirmacao,
  definirStatusConsulta,
  dispensarAvisoFeriado,
} from "./actions";
import { devolverPagamento } from "../financeiro/actions";
import { EstadoBadge } from "./estilos";
import { FecharComEsc } from "./FecharComEsc";
import { PagamentoDaConsulta } from "./PagamentoDaConsulta";
import { situacaoLancamento } from "@/lib/financeiro/situacao";
import { AnotacoesSessao } from "./AnotacoesSessao";
import { ObservacaoConsulta } from "./ObservacaoConsulta";
import { ExcluirConsultaCancelada } from "./ExcluirConsultaCancelada";
import { TrocarModalidade } from "./TrocarModalidade";
import { CancelarConsulta } from "./CancelarConsulta";
import { CopyButton } from "./CopyButton";
import { ACAO_LINHA, LinhaDetalhe } from "./LinhaDetalhe";
import { agendaHref, type ItemConsulta } from "./tipos";

type Props = {
  c: ItemConsulta;
  pagamento: {
    id: string;
    valor: number;
    status: "pendente" | "pago";
    vencimento: string;
    data_pagamento: string | null;
    forma_pagamento: string | null;
    /** "sessao" = cobrança automática (o cancelamento a arquiva). */
    origem?: string | null;
  } | null;
  lembreteEnviadoEm: string | null;
  /** A próxima sessão do paciente cai em feriado (0039). */
  avisoFeriado?: AvisoProxima | null;
  /** A sessão cai no aniversário do paciente (item H). */
  aniversario?: { nome: string; idade: number; hoje: boolean; whatsapp: string | null } | null;
  /** Anotações para a sessão (0043). */
  anotacoes: { texto: string | null; levarPara: string | null; abrirEditando: boolean };
  /** Observações da consulta (logística: "trazer o laudo"), do formulário de marcar. */
  observacoes: string | null;
  hoje: string;
  agoraISO: string;
  /** URL da agenda sem o painel aberto. */
  fecharHref: string;
  /** URL da agenda com este painel aberto (volta das ações rápidas). */
  aquiHref: string;
};

// Painel lateral de uma consulta: tudo o que se faz com ela sem sair da agenda.
export function PainelConsulta({
  c,
  pagamento,
  lembreteEnviadoEm,
  avisoFeriado,
  aniversario,
  anotacoes,
  observacoes,
  hoje,
  agoraISO,
  fecharHref,
  aquiHref,
}: Props) {
  const agora = new Date(agoraISO);
  const est = estadoSessao(c.inicio, c.fim, agora);
  const futura = est === "futura" || est === "proxima";
  const pac = c.paciente;
  const novaEvolucao = pac
    ? `/pacientes/${pac.id}/evolucoes/nova?consulta=${c.id}&data=${dataChaveBR(c.inicio)}`
    : null;
  const Modal = c.modalidade === "online" ? Video : Building2;

  // Ação principal: o que a psicóloga mais provavelmente quer agora.
  let principal: React.ReactNode = null;
  let nota: React.ReactNode = null;
  if (
    c.status === "agendada" &&
    c.modalidade === "online" &&
    c.meet_link &&
    est !== "encerrada"
  ) {
    principal = (
      <div className="flex gap-2">
        <a
          href={c.meet_link}
          target="_blank"
          rel="noopener noreferrer"
          className={`${BOTAO_GRANDE} min-w-0 flex-1 ${meetEmDestaque(est) ? BOTAO_DESTAQUE : "border-[#B9E0D8] bg-[#F2FAF8] text-[#0B3F3A] hover:bg-[#E4F4F0]"}`}
        >
          <Video className="size-[18px]" aria-hidden />
          Entrar na chamada
        </a>
        <CopyButton value={c.meet_link} painel />
      </div>
    );
    const min = minutosAteInicio(c.inicio, agora);
    nota =
      est === "em_andamento"
        ? "Sessão em andamento"
        : min <= 60
          ? <>Começa em <MinutosAte inicio={c.inicio} inicialISO={agoraISO} /> min</>
          : null;
  } else if (c.evolucaoPendente && novaEvolucao) {
    principal = (
      <Link href={novaEvolucao} className={`${BOTAO_GRANDE} w-full ${BOTAO_DESTAQUE}`}>
        <FileText className="size-[18px]" aria-hidden />
        Registrar evolução
      </Link>
    );
    nota = "Sessão encerrada ainda sem registro no prontuário";
  } else if (c.evolucaoId && pac) {
    principal = (
      <Link
        href={`/pacientes/${pac.id}/evolucoes/${c.evolucaoId}`}
        className={`${BOTAO_GRANDE} w-full border-[#C9D6D2] bg-white text-[#12302B] hover:bg-[#F4F7F6]`}
      >
        <Check className="size-[18px] text-green-700" aria-hidden />
        Ver evolução registrada
      </Link>
    );
  }

  // Presença: o estado em cima (com a ação principal como link à direita) e
  // as faltas embaixo. As ações e quando aparecem são as mesmas de antes.
  let presenca: {
    tom: "ok" | "falta" | "aberto";
    titulo: string;
    detalhe?: string;
    acao?: { rotulo: string; aria?: string; action: (formData: FormData) => void | Promise<void> };
  } | null = null;
  if (c.status === "agendada" && futura) {
    presenca = c.confirmada_em
      ? {
          tom: "ok",
          titulo: "Presença confirmada",
          detalhe: `Em ${dataBR(c.confirmada_em)} às ${horaBR(c.confirmada_em)}`,
          acao: {
            rotulo: "Desfazer",
            aria: "Desfazer confirmação",
            action: definirConfirmacao.bind(null, c.id, !c.confirmada_em, aquiHref),
          },
        }
      : {
          tom: "aberto",
          titulo: "Presença a confirmar",
          detalhe: "O paciente ainda não confirmou",
          acao: {
            rotulo: "Paciente confirmou",
            action: definirConfirmacao.bind(null, c.id, !c.confirmada_em, aquiHref),
          },
        };
  } else if (c.status === "agendada") {
    presenca = {
      tom: "aberto",
      titulo: est === "em_andamento" ? "Sessão em andamento" : "Sessão encerrada",
      detalhe: "Presença não registrada",
      acao: {
        rotulo: "Marcar realizada",
        action: definirStatusConsulta.bind(null, c.id, "realizada", aquiHref),
      },
    };
  } else if (c.status === "realizada" || c.status === "falta") {
    presenca = {
      tom: c.status === "realizada" ? "ok" : "falta",
      titulo: c.status === "realizada" ? "Sessão realizada" : "Falta",
      detalhe: c.status === "falta" ? (c.cobrar ? "Com cobrança" : "Sem cobrança") : undefined,
      acao: {
        rotulo: "Voltar para agendada",
        action: definirStatusConsulta.bind(null, c.id, "agendada", aquiHref),
      },
    };
  }

  const statusPag = pagamento ? statusExibicao(pagamento, hoje) : null;

  // O que impede excluir a sessão (mesma regra do servidor). Antes de cancelar,
  // a cobrança automática em aberto não conta: o cancelamento a arquiva.
  const motivoNaoExcluir = (antesDeCancelar: boolean): string | null =>
    anotacoes.texto
      ? "Tem anotações para a sessão: leve para a próxima ou apague o texto antes."
      : pagamento && !(antesDeCancelar && pagamento.status === "pendente" && pagamento.origem === "sessao")
        ? "Tem pagamento registrado para esta sessão."
        : c.evolucaoId
          ? "Tem evolução registrada nesta data."
          : null;
  const quando = `${dataLongaBR(c.inicio)} · ${horaBR(c.inicio)}–${horaBR(c.fim)}`;

  return (
    <div className="fixed inset-0 z-50">
      <FecharComEsc href={fecharHref} />
      <Link
        href={fecharHref}
        scroll={false}
        aria-label="Fechar detalhes"
        className="absolute inset-0 bg-slate-900/20"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="painel-consulta-titulo"
        className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col bg-white font-display text-[#12302B] shadow-2xl sm:border-l sm:border-[#DFEBE7]"
      >
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <section className="flex flex-col gap-2.5 px-4 pb-3.5 pt-3 sm:px-[22px] sm:pb-4 sm:pt-5">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <EstadoBadge estado={c.estado} />
                {c.recorrencia !== "nenhuma" && (
                  <span className="inline-flex items-center gap-1 text-[13px] text-[#4A5F5A]">
                    <Repeat className="size-3.5" aria-hidden />
                    {RECORRENCIA_LABEL[c.recorrencia]}
                  </span>
                )}
              </span>
              <Link
                href={fecharHref}
                scroll={false}
                aria-label="Fechar"
                className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#F4F7F6] hover:bg-[#E9EFED] sm:size-10 sm:rounded-[10px] sm:border sm:border-[#DFEBE7] sm:bg-white"
              >
                <X className="size-4" aria-hidden />
              </Link>
            </div>

            <h2 id="painel-consulta-titulo" className="text-[22px] font-bold tracking-[-0.01em] sm:text-2xl">
              {pac ? (
                <Link href={`/pacientes/${pac.id}`} className="hover:opacity-80" data-sensivel>
                  {pac.nome}
                </Link>
              ) : (
                "Consulta"
              )}
            </h2>

            <div className="flex flex-col gap-1 text-sm text-[#3D524D]">
              <span className="flex items-center gap-2">
                <CalendarDays className="size-4 shrink-0 text-[#4A5F5A]" aria-hidden />
                <span className="first-letter:uppercase">{quando}</span>
              </span>
              <span className="flex flex-wrap items-center gap-x-2">
                <Modal className="size-4 shrink-0 text-[#4A5F5A]" aria-hidden />
                {c.modalidade === "online" ? "Online" : "Presencial"}
                {c.status !== "cancelada" && (
                  <>
                    <span aria-hidden className="text-[#A9BFB9]">·</span>
                    <TrocarModalidade
                      para={c.modalidade === "online" ? "presencial" : "online"}
                      action={trocarModalidade.bind(null, c.id, c.modalidade === "online" ? "presencial" : "online", aquiHref)}
                    />
                  </>
                )}
              </span>
              {observacoes && <ObservacaoConsulta texto={observacoes} />}
            </div>

            {principal && (
              <div className="mt-1 flex flex-col gap-1.5 sm:mt-1.5">
                {principal}
                {nota && <span className="text-xs text-[#4A5F5A]">{nota}</span>}
              </div>
            )}
          </section>

          {aniversario && (
            <section className="flex flex-col gap-2 border-t border-amber-100 bg-amber-50/70 px-4 py-3.5 sm:px-[22px]" role="status">
              <p className="flex items-start gap-2 text-sm text-amber-950">
                <Cake className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  {aniversario.hoje ? "Hoje é" : "Nesse dia é"} aniversário de{" "}
                  <span data-sensivel>{aniversario.nome}</span>: {aniversario.idade} anos.
                </span>
              </p>
              {aniversario.whatsapp && (
                <a
                  href={aniversario.whatsapp}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-outline btn-sm w-fit"
                >
                  <MessageCircle className="size-4" aria-hidden />
                  Dar parabéns pelo WhatsApp
                </a>
              )}
            </section>
          )}

          {avisoFeriado && (
            <section className="flex flex-col gap-2 border-t border-rose-100 bg-rose-50/70 px-4 py-3.5 sm:px-[22px]" role="status">
              <p className="flex items-start gap-2 text-sm text-rose-900">
                <CalendarHeart className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  A próxima sessão, <span className="first-letter:lowercase">{dataLongaBR(avisoFeriado.proxima.inicio)}</span>,
                  cai em {avisoFeriado.feriado.facultativo ? "ponto facultativo" : "feriado"}: {avisoFeriado.feriado.nome}.
                  Vale combinar com o paciente.
                </span>
              </p>
              <div className="flex flex-wrap gap-2">
                <Link
                  href={agendaHref({
                    semana: segundaDaSemana(new Date(avisoFeriado.proxima.inicio)),
                    consulta: avisoFeriado.proxima.id,
                  })}
                  className="btn btn-outline btn-sm"
                >
                  Ver a sessão de {dataBR(avisoFeriado.proxima.inicio)}
                </Link>
                <form
                  action={dispensarAvisoFeriado.bind(
                    null,
                    avisoFeriado.proxima.id,
                    dataChaveBR(avisoFeriado.proxima.inicio),
                    aquiHref,
                  )}
                >
                  <button className="btn btn-outline btn-sm">
                    <Check className="size-4" aria-hidden />
                    Já combinei
                  </button>
                </form>
              </div>
            </section>
          )}

          {presenca && (
            <section
              aria-label="Presença"
              className="flex flex-col gap-2.5 border-t border-[#EEF3F1] px-4 py-3.5 sm:px-[22px] sm:py-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2">
                  <IconePresenca tom={presenca.tom} />
                  <span className="flex min-w-0 flex-col">
                    <span className="text-sm font-semibold">{presenca.titulo}</span>
                    {presenca.detalhe && (
                      <span className="text-xs text-[#4A5F5A]">{presenca.detalhe}</span>
                    )}
                  </span>
                </span>
                {presenca.acao && (
                  <form action={presenca.acao.action}>
                    <button aria-label={presenca.acao.aria} className={`${ACAO_LINHA} px-2`}>
                      {presenca.acao.rotulo}
                    </button>
                  </form>
                )}
              </div>
              {c.status === "agendada" && c.valor === null && (
                <form action={definirStatusConsulta.bind(null, c.id, "falta", aquiHref, false)}>
                  <button className={BOTAO_FALTA}>Marcar falta</button>
                </form>
              )}
              {c.status === "agendada" && c.valor !== null && (
                <div className="grid grid-cols-2 gap-2">
                  <form action={definirStatusConsulta.bind(null, c.id, "falta", aquiHref, true)}>
                    <button className={BOTAO_FALTA}>Falta · cobrar</button>
                  </form>
                  <form action={definirStatusConsulta.bind(null, c.id, "falta", aquiHref, false)}>
                    <button className={BOTAO_FALTA}>Falta · não cobrar</button>
                  </form>
                </div>
              )}
            </section>
          )}

          <section aria-label="Detalhes" className="flex flex-col border-t border-[#EEF3F1]">
            <AnotacoesSessao
              key={`anot-${c.id}`}
              consultaId={c.id}
              texto={anotacoes.texto}
              levarPara={anotacoes.levarPara}
              abrirEditando={anotacoes.abrirEditando}
              linha
            />

            {pagamento && statusPag ? (
              <PagamentoDaConsulta
                key={`pag-${c.id}`}
                consultaId={c.id}
                acao={
                  pagamento.status === "pendente" && c.status !== "cancelada"
                    ? { longo: "Dar baixa", curto: "Dar baixa" }
                    : null
                }
                resumo={
                  <Link href={`/financeiro/${pagamento.id}`} className="hover:opacity-80">
                    <span data-sensivel>{formatarBRL(pagamento.valor)}</span>
                    <span className="font-normal text-[#4A5F5A]">
                      {" "}·{" "}
                      {pagamento.status === "pago"
                        ? `${situacaoLancamento(pagamento, hoje).texto}${pagamento.forma_pagamento ? ` · ${rotuloFormaPagamento(pagamento.forma_pagamento)}` : ""}`
                        : situacaoLancamento(pagamento, hoje).texto}
                    </span>
                  </Link>
                }
                abaixo={
                  c.status === "cancelada" && pagamento.status === "pago" ? (
                    <span className="flex flex-col gap-2 rounded-md bg-amber-50 p-2 text-xs text-amber-900">
                      Esta sessão já foi paga.
                      <form action={devolverPagamento.bind(null, pagamento.id, aquiHref)}>
                        <button className="btn btn-outline btn-sm">Cancelar pagamento (devolvido ao paciente)</button>
                      </form>
                    </span>
                  ) : undefined
                }
              />
            ) : c.status === "cancelada" ? (
              <LinhaDetalhe icone={CircleDollarSign} rotulo="Pagamento" valor="Sem lançamento" />
            ) : c.status === "falta" && !c.cobrar ? (
              <LinhaDetalhe icone={CircleDollarSign} rotulo="Pagamento" valor="Falta sem cobrança" />
            ) : c.valor !== null ? (
              <PagamentoDaConsulta
                key={`pag-${c.id}`}
                consultaId={c.id}
                acao={
                  futura
                    ? { longo: "Registrar adiantado", curto: "Adiantar" }
                    : { longo: "Registrar pagamento", curto: "Registrar" }
                }
                resumo={<span data-sensivel>{formatarBRL(c.valor)}</span>}
              />
            ) : (
              <LinhaDetalhe
                icone={CircleDollarSign}
                rotulo="Pagamento"
                valor="Nenhum lançamento"
                acao={
                  pac && (
                    <Link
                      href={`/financeiro/novo?paciente=${pac.id}&consulta=${c.id}&data=${dataChaveBR(c.inicio)}`}
                      className={ACAO_LINHA}
                    >
                      <span className="hidden sm:inline">Lançar agora ›</span>
                      <span className="sm:hidden">Lançar ›</span>
                    </Link>
                  )
                }
              />
            )}

            <LinhaDetalhe
              icone={MessageCircle}
              rotulo="Lembrete"
              valor={
                lembreteEnviadoEm
                  ? `WhatsApp enviado em ${dataBR(lembreteEnviadoEm)} às ${horaBR(lembreteEnviadoEm)}`
                  : c.status === "agendada" && futura
                    ? "Ainda não enviado"
                    : "Não enviado"
              }
              acao={
                !lembreteEnviadoEm && c.status === "agendada" && futura && (
                  <Link href="/lembretes" className={ACAO_LINHA}>
                    <span className="hidden sm:inline">Ver lembretes ›</span>
                    <span className="sm:hidden">Ver ›</span>
                  </Link>
                )
              }
            />

            <LinhaDetalhe
              icone={FileText}
              rotulo="Prontuário"
              valor={
                c.evolucaoId
                  ? "Evolução desta sessão registrada"
                  : exigeEvolucao(c, agora)
                    ? "Evolução desta sessão pendente"
                    : c.status === "falta"
                      ? "Falta não exige evolução"
                      : "Evolução após a sessão"
              }
              acao={
                pac && (
                  <Link href={`/pacientes/${pac.id}/evolucoes`} className={ACAO_LINHA}>
                    Abrir ›
                  </Link>
                )
              }
            />
          </section>
        </div>

        <footer className="flex flex-none flex-col gap-2 border-t border-[#DFEBE7] bg-white px-4 pb-[18px] pt-3 sm:gap-2.5 sm:px-[22px] sm:pb-4 sm:pt-3.5">
          {c.status !== "cancelada" && (
            <div className="grid grid-cols-2 gap-2">
              <Link
                href={`/agenda/${c.id}/editar`}
                className={`${BOTAO_RODAPE} border-[#C9D6D2] text-[#12302B] hover:bg-[#F4F7F6]`}
              >
                Remarcar
              </Link>
              <CancelarConsulta
                consultaId={c.id}
                escopo="esta"
                nome={pac?.nome ?? "Consulta"}
                quando={quando}
                voltar={fecharHref}
                motivoNaoExcluir={motivoNaoExcluir(true)}
                rotulo="Cancelar"
                className={`${BOTAO_RODAPE} border-[#E8B4AE] text-[#A3261B] hover:bg-red-50`}
              />
            </div>
          )}
          {c.status === "cancelada" && (
            <ExcluirConsultaCancelada
              key={c.id}
              consultaId={c.id}
              voltar={fecharHref}
              bloqueio={motivoNaoExcluir(false)}
            />
          )}
          <div className="flex justify-center gap-5 text-[13px] sm:gap-[18px]">
            {c.status !== "cancelada" && c.serie_id && (
              <CancelarConsulta
                consultaId={c.id}
                escopo="serie"
                nome={pac?.nome ?? "Consulta"}
                quando={quando}
                voltar={fecharHref}
                motivoNaoExcluir={null}
                rotulo="Cancelar a série"
                className={LINK_RODAPE}
              />
            )}
            <Link href={`/agenda/${c.id}`} className={LINK_RODAPE}>
              Mais detalhes
            </Link>
          </div>
        </footer>
      </aside>
    </div>
  );
}

const BOTAO_GRANDE =
  "inline-flex h-12 items-center justify-center gap-2 rounded-xl border text-[15px] font-semibold sm:h-11";
const BOTAO_DESTAQUE = "border-[#0F766E] bg-[#0F766E] text-white hover:bg-[#0B5A54]";
const BOTAO_FALTA =
  "h-11 w-full rounded-[10px] border border-[#DFEBE7] bg-white text-[13px] font-medium text-[#12302B] hover:bg-[#F4F7F6] sm:h-10";
const BOTAO_RODAPE =
  "inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl border bg-white text-[15px] font-semibold sm:h-11";
const LINK_RODAPE =
  "inline-flex min-h-9 items-center font-medium text-[#4A5F5A] hover:text-[#12302B]";

function IconePresenca({ tom }: { tom: "ok" | "falta" | "aberto" }) {
  if (tom === "ok") {
    return (
      <span aria-hidden className="flex size-[22px] shrink-0 items-center justify-center rounded-full bg-[#0F766E] text-white">
        <Check className="size-3.5" strokeWidth={3} />
      </span>
    );
  }
  if (tom === "falta") {
    return (
      <span aria-hidden className="flex size-[22px] shrink-0 items-center justify-center rounded-full bg-[#FBE3D3] text-[#8A3B12]">
        <UserX className="size-3.5" />
      </span>
    );
  }
  return <span aria-hidden className="size-[22px] shrink-0 rounded-full border-2 border-[#C9D6D2]" />;
}
