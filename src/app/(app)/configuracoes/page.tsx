import Link from "next/link";
import { redirect } from "next/navigation";
import { Calendar, Check } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { usuarioAtual } from "@/lib/auth/usuario";
import {
  escopoTemCalendar,
  integracaoGoogleConfigurada,
} from "@/lib/google/calendar";
import { GOOGLE_AGENDA_ATIVA } from "@/lib/google/flag";
import { UFS } from "@/lib/feriados";
import { ConectarGoogleButton } from "./ConectarGoogleButton";
import { ConviteGoogle } from "./ConviteGoogle";
import { LinkAtendimentoForm } from "./LinkAtendimentoForm";
import { LinkAtendimentoProvider } from "./LinkAtendimentoContext";
import { MensagensForm } from "./MensagensForm";
import { FeriadosForm } from "./FeriadosForm";
import { HorarioAtendimentoForm } from "./HorarioAtendimentoForm";
import { horarioDaConta, resumoDosDias } from "@/lib/agenda/horarioAtendimento";
import {
  desconectarGoogle,
  salvarFeriados,
  salvarHorarioAtendimento,
  salvarMensagemAniversario,
  salvarLinkAtendimento,
  salvarPreferenciasLembrete,
} from "./actions";
import { BOTAO_PERIGO, BOTAO_SECUNDARIO, CARTAO, TEXTO, TITULO_CARTAO, TITULO_SECAO } from "./estilos";

export const metadata = { title: "Configurações" };

/** Antecedência do lembrete por extenso, para o resumo do topo. */
function antecedenciaPorExtenso(horas: number): string {
  if (horas === 24) return "No dia anterior";
  return horas === 1 ? "1 hora antes" : `${horas} horas antes`;
}

type ItemResumo = { titulo: string; status: string; ancora: string; pronto: boolean };

function CartaoResumo({ item }: { item: ItemResumo }) {
  return (
    <a
      href={item.ancora}
      className={`flex min-h-11 items-start gap-2.5 rounded-[14px] border bg-white p-3.5 text-[#12302B] hover:bg-[#FAFCFB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600 ${item.pronto ? "border-[#DFEBE7]" : "border-[#F0D9A8]"}`}
    >
      <span
        aria-hidden
        className={`flex size-[22px] flex-none items-center justify-center rounded-full text-[13px] font-bold ${item.pronto ? "bg-[#0F766E] text-white" : "bg-[#F0B93B] text-[#12302B]"}`}
      >
        {item.pronto ? "✓" : "!"}
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-sm font-semibold">{item.titulo}</span>
        <span className={`text-[13px] ${item.pronto ? "text-[#4A5F5A]" : "text-[#8A4B08]"}`}>
          <span className="sr-only">{item.pronto ? "Pronto: " : "Falta: "}</span>
          {item.status}
        </span>
      </span>
    </a>
  );
}

function ItemVantagem({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex gap-2.5">
      <Check className="mt-px size-[18px] flex-none text-[#0F766E]" strokeWidth={2.4} aria-hidden />
      {children}
    </li>
  );
}

export default async function ConfiguracoesPage({
  searchParams,
}: {
  searchParams: Promise<{ google?: string }>;
}) {
  const { google } = await searchParams;
  const supabase = await createClient();
  const user = await usuarioAtual();
  if (!user) redirect("/login");

  // Uma consulta só (eram 3 em sequência): dados da psicóloga com o token do
  // Google e as preferências de lembrete embutidos.
  // Horário de atendimento (0044/0048) em paralelo: sem a migration, dá erro e
  // vale o padrão (não derruba a consulta principal).
  const [{ data: contexto }, { data: horarioRaw }] = await Promise.all([
    supabase
      .from("psicologas")
      .select(
        "link_atendimento_online, feriados_uf, mostrar_feriados, mensagem_aniversario, google_oauth_tokens(updated_at, escopo), preferencias_lembrete(antecedencia_horas, mensagem_template, convite_google)",
      )
      .eq("id", user.id)
      .maybeSingle(),
    supabase.from("horarios_atendimento").select("dia_semana, ativo, inicio, fim, intervalo_inicio, intervalo_fim"),
  ]);
  const um = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));
  const psicologa = contexto;
  const token = um(contexto?.google_oauth_tokens as { updated_at: string; escopo: string | null } | { updated_at: string; escopo: string | null }[] | null);
  const pref = um(
    contexto?.preferencias_lembrete as
      | { antecedencia_horas: number; mensagem_template: string | null; convite_google: boolean }
      | { antecedencia_horas: number; mensagem_template: string | null; convite_google: boolean }[]
      | null,
  );

  // escopo nulo = token antigo, gravado antes de registrarmos o escopo; a
  // sincronização valida de verdade. Só sinaliza quando sabemos que falta.
  const tokenSemAgenda =
    token?.escopo != null && !escopoTemCalendar(token.escopo);

  const configurada = integracaoGoogleConfigurada();
  const conectada = Boolean(token) && !tokenSemAgenda;
  const clientIdGoogle = process.env.GOOGLE_OAUTH_CLIENT_ID ?? "";
  // Com a Agenda conectada, cada consulta online ganha o próprio link do Meet:
  // o link fixo some da tela (continua salvo e volta a valer se desconectar).
  const meetAutomatico = configurada && conectada;

  const horario = horarioDaConta(horarioRaw as Parameters<typeof horarioDaConta>[0]);
  const lembreteSalvo = {
    antecedencia_horas: pref?.antecedencia_horas ?? 24,
    mensagem_template: pref?.mensagem_template ?? null,
  };
  const uf = psicologa?.feriados_uf ?? null;
  const dias = resumoDosDias(horario);

  // Resumo do topo: só lê o que a página já busca.
  const resumo: ItemResumo[] = [
    ...(GOOGLE_AGENDA_ATIVA
      ? [{ titulo: "Google Agenda", status: meetAutomatico ? "Conectado" : "Falta conectar", ancora: "#google", pronto: meetAutomatico }]
      : []),
    { titulo: "Horário", status: dias ?? "Nenhum dia marcado", ancora: "#horario", pronto: Boolean(dias) },
    {
      titulo: "Feriados",
      status: uf ? (UFS[uf as keyof typeof UFS] ?? uf) : "Escolha seu estado",
      ancora: "#feriados",
      pronto: Boolean(uf),
    },
    { titulo: "Lembrete", status: antecedenciaPorExtenso(lembreteSalvo.antecedencia_horas), ancora: "#lembrete", pronto: true },
    {
      titulo: "Aniversário",
      status: psicologa?.mensagem_aniversario ? "Mensagem própria" : "Mensagem padrão",
      ancora: "#aniversario",
      pronto: true,
    },
  ];
  const prontos = resumo.filter((r) => r.pronto).length;

  const alertasGoogle = (
    <>
      {(google === "sem-permissao" || tokenSemAgenda) && (
        <p className="alert alert-error basis-full">
          O Google não liberou a permissão da <strong>Agenda</strong>. Reconecte
          e, na tela do Google, deixe marcada a permissão de Agenda antes de
          continuar.
        </p>
      )}
      {google === "erro" && (
        <p className="alert alert-error basis-full">
          Não foi possível conectar essa conta Google. Ela pode já estar
          ligada a outra conta do Gradatim, ou a permissão foi negada. Tente
          de novo com outra conta Google.
        </p>
      )}
    </>
  );

  return (
    <LinkAtendimentoProvider
      inicial={psicologa?.link_atendimento_online ?? null}
      conviteInicial={pref?.convite_google ?? true}
    >
      <div className="mx-auto flex w-full max-w-[1040px] flex-col gap-7 font-display text-[#12302B] sm:gap-9">
        <header className="flex flex-col gap-[18px]">
          <div className="flex flex-col gap-1.5">
            <h1 className="text-[26px] font-bold tracking-[-0.01em] sm:text-[30px]">Configurações</h1>
            <p className="text-[15px] text-[#4A5F5A]">
              {prontos} de {resumo.length} itens prontos. Toque num item para ir direto a ele.
            </p>
          </div>
          <nav aria-label="Resumo das configurações" className="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fit,minmax(180px,1fr))] sm:gap-2.5">
            {resumo.map((r) => (
              <CartaoResumo key={r.ancora} item={r} />
            ))}
          </nav>
        </header>

        {GOOGLE_AGENDA_ATIVA && (
          <section id="google" aria-labelledby="g-google" className="scroll-mt-20">
            {conectada && configurada ? (
              <div className="flex flex-wrap items-center gap-x-7 gap-y-4 rounded-2xl border border-[#B9E0D8] bg-white px-4 py-[18px] sm:px-[22px] sm:py-5">
                {alertasGoogle}
                <span aria-hidden className="flex size-10 flex-none items-center justify-center rounded-full bg-[#0F766E]">
                  <Check className="size-5 text-white" strokeWidth={2.6} />
                </span>
                <div className="flex min-w-0 flex-[1_1_220px] flex-col gap-1 sm:flex-[1_1_360px]">
                  <h2 id="g-google" className="text-lg font-bold">Google Agenda e Meet conectados</h2>
                  <p className="text-sm leading-[1.45] text-[#4A5F5A]">
                    As consultas vão para a sua Google Agenda e as online ganham link do Meet.
                  </p>
                  <ConviteGoogle action={salvarPreferenciasLembrete} salvo={lembreteSalvo} />
                </div>
                <div className="flex flex-wrap items-start gap-2">
                  <ConectarGoogleButton label="Trocar de conta" clientId={clientIdGoogle} className={BOTAO_SECUNDARIO} />
                  <form action={desconectarGoogle}>
                    <button className={BOTAO_PERIGO}>Desconectar</button>
                  </form>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-4 rounded-2xl border border-[#9FD3C8] bg-[#F2FAF8] px-4 py-[18px] sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-8 sm:gap-y-[18px] sm:px-6 sm:py-[22px]">
                {alertasGoogle}
                <div className="flex flex-col gap-2.5 sm:flex-[1_1_420px]">
                  <span className="text-[13px] font-semibold text-[#0F766E]">Primeiro passo</span>
                  <h2 id="g-google" className="text-xl leading-tight font-bold">Conecte a sua Google Agenda</h2>
                  <ul className="flex flex-col gap-1.5 text-sm leading-[1.45] text-[#3D524D]">
                    <ItemVantagem>Cada consulta vai sozinha para a sua Google Agenda.</ItemVantagem>
                    <ItemVantagem>Consulta online ganha o link do Google Meet automaticamente.</ItemVantagem>
                    <ItemVantagem>O paciente que aceita lembretes recebe o convite por e-mail.</ItemVantagem>
                  </ul>
                </div>
                <div className="flex flex-col gap-2 sm:flex-[0_1_280px]">
                  {configurada ? (
                    <>
                      <ConectarGoogleButton
                        label="Conectar Google Agenda"
                        clientId={clientIdGoogle}
                        className="btn btn-primary min-h-12 w-full rounded-xl px-5 text-[15px] font-semibold sm:min-h-12"
                        icone={<Calendar className="size-[22px]" strokeWidth={2} aria-hidden />}
                      />
                      <span className="text-[13px] leading-[1.45] text-[#4A5F5A]">
                        Na tela do Google, deixe marcada a permissão de Agenda. Nada da sua Google Agenda vem para o Gradatim.
                      </span>
                    </>
                  ) : (
                    <p className="alert alert-warning">
                      A integração não está configurada neste ambiente (faltam variáveis de
                      servidor). Sincronização indisponível por enquanto.
                    </p>
                  )}
                </div>
              </div>
            )}
          </section>
        )}

        {!meetAutomatico && (
          <section className={`flex flex-col gap-3 px-4 py-[18px] sm:p-[22px] ${CARTAO}`}>
            <h2 className={TITULO_CARTAO}>Atendimento online</h2>
            {GOOGLE_AGENDA_ATIVA && (
              <p className={TEXTO}>
                Conectando a Google Agenda (acima), cada consulta online ganha um
                link do Meet automático. Enquanto isso, use o link da sua sala.
              </p>
            )}
            <LinkAtendimentoForm
              action={salvarLinkAtendimento}
              valorAtual={psicologa?.link_atendimento_online ?? null}
            />
          </section>
        )}

        <section aria-labelledby="g-agenda" className="flex flex-col gap-3.5">
          <h2 id="g-agenda" className={TITULO_SECAO}>Agenda</h2>
          <div id="horario" className="scroll-mt-20">
            {/* Links antigos (prévia de horários livres) apontam para cá. */}
            <span id="horario-atendimento" className="block scroll-mt-20" aria-hidden />
            <HorarioAtendimentoForm action={salvarHorarioAtendimento} horario={horario} />
          </div>
          <FeriadosForm action={salvarFeriados} uf={uf} mostrar={psicologa?.mostrar_feriados ?? true} />
        </section>

        <section aria-labelledby="g-msg" className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1">
            <h2 id="g-msg" className={TITULO_SECAO}>Mensagens ao paciente</h2>
            <p className="text-sm text-[#4A5F5A]">
              Saem do seu WhatsApp, com um clique seu. Nada é enviado sozinho. Não coloque informação clínica.
            </p>
          </div>
          <MensagensForm
            salvarLembrete={salvarPreferenciasLembrete}
            salvarAniversario={salvarMensagemAniversario}
            lembrete={lembreteSalvo}
            aniversario={psicologa?.mensagem_aniversario ?? null}
            meetAutomatico={meetAutomatico}
          />
        </section>

        <section id="dados" aria-labelledby="g-dados" className="flex scroll-mt-20 flex-col gap-3.5">
          <h2 id="g-dados" className={TITULO_SECAO}>Seus dados</h2>
          <div className={`flex flex-col ${CARTAO}`}>
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:px-[22px] sm:py-[18px]">
              <span className="flex flex-[1_1_220px] flex-col gap-1 sm:flex-[1_1_360px]">
                <span className="text-[15px] font-semibold">Exportar todos os dados</span>
                <span className="text-[13px] leading-[1.45] text-[#4A5F5A]">
                  Pacientes, agenda, evoluções e financeiro em planilhas. Guarde em local seguro: são dados de saúde.
                </span>
              </span>
              <a href="/api/exportar" download className={`${BOTAO_SECUNDARIO} w-full sm:w-auto`}>
                Baixar (.zip)
              </a>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EEF3F1] p-4 sm:px-[22px] sm:py-[18px]">
              <span className="flex flex-[1_1_220px] flex-col gap-1 sm:flex-[1_1_360px]">
                <span className="text-[15px] font-semibold">Importar de outro sistema</span>
                <span className="text-[13px] leading-[1.45] text-[#4A5F5A]">
                  Vindo do PsicoManager? Traga pacientes, sessões, evoluções e pagamentos
                  a partir das planilhas exportadas de lá. Antes de gravar, você vê uma
                  prévia; importar de novo não duplica.
                </span>
              </span>
              <Link href="/configuracoes/importar" className={`${BOTAO_SECUNDARIO} w-full sm:w-auto`}>
                Importar
              </Link>
            </div>
          </div>
        </section>
      </div>
    </LinkAtendimentoProvider>
  );
}
