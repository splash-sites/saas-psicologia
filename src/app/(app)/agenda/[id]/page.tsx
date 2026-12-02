import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { usuarioAtual } from "@/lib/auth/usuario";
import { CabecalhoPagina } from "@/components/CabecalhoPagina";
import type { Consulta } from "@/lib/agenda/types";
import {
  MODALIDADE_LABEL,
  CONSULTA_STATUS_LABEL,
  RECORRENCIA_LABEL,
  SYNC_STATUS_LABEL,
} from "@/lib/agenda/types";
import { horaBR, dataLongaBR, dataChaveBR, dataBR, segundaDaSemana } from "@/lib/agenda/datas";
import { registrarAcesso } from "@/lib/prontuario/acesso";
import { proximaSessaoDoPaciente } from "@/lib/prontuario/anotacoes";
import { AnotacoesSessao } from "../AnotacoesSessao";
import { sincronizarConsultaAgora } from "../actions";
import { CancelarConsulta } from "../CancelarConsulta";
import { CopyButton } from "../CopyButton";
import { linkDaConsulta } from "@/lib/agenda/linkOnline";
import { GOOGLE_AGENDA_ATIVA } from "@/lib/google/flag";

type Row = Consulta & { pacientes: { id: string; nome: string } | null };

export default async function ConsultaDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const user = await usuarioAtual();
  if (!user) redirect("/login");

  const { data } = await supabase
    .from("consultas")
    .select("*, pacientes(id, nome)")
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();

  if (!data) notFound();
  const c = data as unknown as Row;

  const { data: psicologa } = await supabase
    .from("psicologas")
    .select("link_atendimento_online")
    .eq("id", user.id)
    .maybeSingle();
  const link = linkDaConsulta(c, psicologa?.link_atendimento_online);

  // Anotações para a sessão (0043): registra o acesso quando há texto; sessão
  // que não aconteceu oferece levar o texto para a próxima.
  let levarPara: string | null = null;
  if (c.anotacoes_sessao) {
    const naoAconteceu = c.status === "cancelada" || c.status === "falta";
    const [, proxima] = await Promise.all([
      registrarAcesso(supabase, "anotacao", c.paciente_id),
      naoAconteceu ? proximaSessaoDoPaciente(supabase, c.paciente_id, c.inicio) : Promise.resolve(null),
    ]);
    levarPara = proxima ? dataBR(proxima.inicio) : null;
  }

  return (
    <div className="flex w-full max-w-2xl flex-col gap-6">
      <CabecalhoPagina
        titulo={<span data-sensivel>{c.pacientes?.nome ?? "Consulta"}</span>}
        voltar={{ href: "/agenda", rotulo: "Agenda" }}
        descricao={
          <span className="inline-block first-letter:uppercase">
            {dataLongaBR(c.inicio)} · {horaBR(c.inicio)}–{horaBR(c.fim)}
          </span>
        }
        acoes={
          c.status !== "cancelada" && (
            <Link href={`/agenda/${id}/editar`} className="btn btn-outline">
              Editar
            </Link>
          )
        }
      />

      <dl className="grid grid-cols-1 gap-x-6 sm:grid-cols-2 gap-y-3 card text-sm">
        <Item rotulo="Modalidade" valor={MODALIDADE_LABEL[c.modalidade]} />
        <Item rotulo="Status" valor={CONSULTA_STATUS_LABEL[c.status]} />
        <Item rotulo="Recorrência" valor={RECORRENCIA_LABEL[c.recorrencia]} />
        {c.pacientes && (
          <div className="flex flex-col">
            <dt className="text-xs text-slate-500">Paciente</dt>
            <dd>
              <Link
                href={`/pacientes/${c.pacientes.id}`}
                className="font-medium text-teal-700 hover:text-teal-800"
              >
                {c.pacientes.nome}
              </Link>
            </dd>
          </div>
        )}
      </dl>

      {c.pacientes && c.status !== "cancelada" && (
        <div className="flex flex-wrap gap-3">
          <Link
            href={`/pacientes/${c.pacientes.id}/evolucoes/nova?consulta=${id}&data=${dataChaveBR(c.inicio)}`}
            className="w-fit btn btn-outline"
          >
            Registrar evolução desta sessão
          </Link>
          <Link
            href={`/financeiro/novo?paciente=${c.pacientes.id}&consulta=${id}&data=${dataChaveBR(c.inicio)}`}
            className="w-fit btn btn-outline"
          >
            Lançar pagamento desta sessão
          </Link>
        </div>
      )}

      <div className="card !p-0 overflow-hidden">
        <AnotacoesSessao consultaId={c.id} texto={c.anotacoes_sessao} levarPara={levarPara} />
      </div>

      {c.observacoes && (
        <section className="flex flex-col gap-1 text-sm">
          <h2 className="font-medium">Observações</h2>
          <p className="whitespace-pre-wrap text-slate-700">{c.observacoes}</p>
        </section>
      )}

      {c.modalidade === "online" && c.status !== "cancelada" && (
        <section className="flex flex-col gap-2 card text-sm">
          <h2 className="font-medium">Videochamada</h2>
          {link ? (
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={link}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-700 hover:text-blue-800 break-all"
              >
                {link}
              </a>
              <CopyButton value={link} />
            </div>
          ) : GOOGLE_AGENDA_ATIVA ? (
            <p className="text-slate-500">
              Link do Meet ainda não gerado. Ele aparece após a sincronização com
              o Google Calendar.
            </p>
          ) : (
            <p className="text-slate-500">
              Sem link de atendimento online.{" "}
              <Link href="/configuracoes" className="font-medium text-teal-700 hover:text-teal-800">
                Cadastre o seu em Configurações
              </Link>
              .
            </p>
          )}
        </section>
      )}

      {GOOGLE_AGENDA_ATIVA && c.status !== "cancelada" && (
        <section className="flex flex-wrap items-center gap-3 text-sm">
          <span
            className={
              c.sync_status === "erro"
                ? "text-red-600"
                : c.sync_status === "sincronizada"
                  ? "text-green-700"
                  : "text-slate-500"
            }
          >
            {SYNC_STATUS_LABEL[c.sync_status]}
            {(c.sync_status === "erro" || c.sync_status === "desativada") &&
            c.sync_erro
              ? `: ${c.sync_erro}`
              : ""}
          </span>
          {c.sync_status === "desativada" && (
            <Link href="/configuracoes" className="text-xs font-medium text-teal-700 hover:text-teal-800">
              Ir para Configurações
            </Link>
          )}
          {/* Também disponível quando desativada: serve para tentar de novo
              depois de reconectar o Google. */}
          <form action={sincronizarConsultaAgora.bind(null, id)}>
            <button className="btn btn-outline btn-sm">
              Sincronizar agora
            </button>
          </form>
        </section>
      )}

      {c.status !== "cancelada" && (
        <div className="flex flex-wrap gap-3 border-t pt-4">
          <CancelarConsulta
            consultaId={id}
            escopo="esta"
            nome={c.pacientes?.nome ?? "Consulta"}
            quando={`${dataLongaBR(c.inicio)} · ${horaBR(c.inicio)}–${horaBR(c.fim)}`}
            voltar={`/agenda?semana=${segundaDaSemana(new Date(c.inicio))}`}
            motivoNaoExcluir={
              c.anotacoes_sessao ? "Tem anotações para a sessão: leve para a próxima ou apague o texto antes." : null
            }
            rotulo="Cancelar esta consulta"
            className="inline-flex items-center gap-1 text-sm text-red-600 hover:opacity-80"
          />
          {c.serie_id && (
            <CancelarConsulta
              consultaId={id}
              escopo="serie"
              nome={c.pacientes?.nome ?? "Consulta"}
              quando={`${dataLongaBR(c.inicio)} · ${horaBR(c.inicio)}–${horaBR(c.fim)}`}
              voltar={`/agenda?semana=${segundaDaSemana(new Date(c.inicio))}`}
              motivoNaoExcluir={null}
              rotulo="Cancelar esta e as próximas da série"
              className="text-sm text-red-600 hover:opacity-80"
            />
          )}
        </div>
      )}
    </div>
  );
}

function Item({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="flex flex-col">
      <dt className="text-xs text-slate-500">{rotulo}</dt>
      <dd>{valor}</dd>
    </div>
  );
}
