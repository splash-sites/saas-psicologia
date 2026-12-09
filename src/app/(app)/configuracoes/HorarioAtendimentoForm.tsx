"use client";

import { useActionState, useState } from "react";
import { enviarSemLimpar } from "@/lib/form/enviarSemLimpar";
import {
  NOMES_DIA,
  ORDEM_DIAS,
  erroDoDia,
  intervaloSugerido,
  type HorarioDia,
} from "@/lib/agenda/horarioAtendimento";
import type { FormState } from "./actions";
import { BOTAO_PRIMARIO, BOTAO_SECUNDARIO, CAMPO_HORA } from "./estilos";

type Props = {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  horario: HorarioDia[];
};

/**
 * Dia na tela: o intervalo desmarcado guarda os horários (`ivIni`/`ivFim`)
 * para voltar iguais se marcar de novo, como o dia desligado guarda os seus.
 */
type DiaTela = { dia: number; ativo: boolean; inicio: string; fim: string; iv: boolean; ivIni: string | null; ivFim: string | null };

const paraTela = (h: HorarioDia): DiaTela => ({
  dia: h.dia,
  ativo: h.ativo,
  inicio: h.inicio,
  fim: h.fim,
  iv: Boolean(h.intervaloInicio && h.intervaloFim),
  ivIni: h.intervaloInicio,
  ivFim: h.intervaloFim,
});

const paraHorario = (d: DiaTela): HorarioDia => ({
  dia: d.dia,
  ativo: d.ativo,
  inicio: d.inicio,
  fim: d.fim,
  intervaloInicio: d.iv ? (d.ivIni ?? "") : null,
  intervaloFim: d.iv ? (d.ivFim ?? "") : null,
});

/** Horário de atendimento (0044, intervalo 0048): um cartão, uma linha por dia. */
export function HorarioAtendimentoForm({ action, horario }: Props) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(action, {});
  const [dias, setDias] = useState(() => horario.map(paraTela));
  const [copiado, setCopiado] = useState(false);
  const fe = state.fieldErrors ?? {};

  const mudar = (dia: number, campo: Partial<DiaTela>) => {
    setCopiado(false);
    setDias((atual) => atual.map((d) => (d.dia === dia ? { ...d, ...campo } : d)));
  };

  // Só no formulário: nada é salvo até "Salvar horário".
  const copiarSegunda = () => {
    const seg = dias.find((d) => d.dia === 1)!;
    setDias((atual) => atual.map((d) => (d.dia >= 2 && d.dia <= 5 ? { ...seg, dia: d.dia } : d)));
    setCopiado(true);
  };

  const alternarIntervalo = (d: DiaTela) => {
    if (d.iv) return mudar(d.dia, { iv: false });
    const s = d.ivIni && d.ivFim ? { inicio: d.ivIni, fim: d.ivFim } : intervaloSugerido(d);
    mudar(d.dia, { iv: true, ivIni: s.inicio, ivFim: s.fim });
  };

  const errosCliente = new Map(dias.filter((d) => d.ativo).map((d) => [d.dia, erroDoDia(paraHorario(d))]));
  const temErro = [...errosCliente.values()].some(Boolean);

  return (
    <form
      onSubmit={enviarSemLimpar(formAction)}
      className="overflow-hidden rounded-2xl border border-[#DFEBE7] bg-white"
    >
      <div className="flex flex-col items-start gap-3 px-4 pt-[18px] pb-3.5 sm:flex-row sm:flex-wrap sm:justify-between sm:gap-x-6 sm:px-[22px] sm:pt-[22px] sm:pb-[18px]">
        <div className="flex flex-col gap-1.5 sm:flex-[1_1_340px]">
          <h3 className="text-lg font-bold">Horário de atendimento</h3>
          <p className="text-sm leading-normal text-[#4A5F5A]">
            Os dias e horários em que você atende. Ao marcar consulta, só aparecem
            horários livres dentro deles. Se você para no meio do dia, como no
            almoço, marque &quot;Intervalo&quot;.
          </p>
        </div>
        <button type="button" onClick={copiarSegunda} className={`${BOTAO_SECUNDARIO} w-full sm:w-auto sm:flex-none`}>
          {copiado ? "Copiado para ter a sex" : "Copiar segunda para os dias úteis"}
        </button>
      </div>

      <ul>
        {ORDEM_DIAS.map((n) => {
          const d = dias.find((x) => x.dia === n)!;
          const nome = NOMES_DIA[n];
          const erro = errosCliente.get(n) ?? fe[`fim_${n}`]?.[0] ?? null;
          const linha = (rotuloIni: string, nomeIni: string, valorIni: string, campoIni: keyof DiaTela, rotuloFim: string, nomeFim: string, valorFim: string, campoFim: keyof DiaTela) => (
            <span className="flex items-center gap-2 text-sm text-[#3D524D]">
              <span className="w-7">das</span>
              <input
                type="time"
                name={nomeIni}
                value={valorIni}
                onChange={(e) => mudar(n, { [campoIni]: e.target.value } as Partial<DiaTela>)}
                required
                step={300}
                aria-label={`${rotuloIni} de ${nome.toLowerCase()}`}
                className={CAMPO_HORA}
              />
              às
              <input
                type="time"
                name={nomeFim}
                value={valorFim}
                onChange={(e) => mudar(n, { [campoFim]: e.target.value } as Partial<DiaTela>)}
                required
                step={300}
                aria-label={`${rotuloFim} de ${nome.toLowerCase()}`}
                aria-invalid={Boolean(erro) || undefined}
                className={CAMPO_HORA}
              />
            </span>
          );
          return (
            <li
              key={n}
              className={`flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 border-t border-[#EEF3F1] px-4 pt-2.5 pb-3 sm:items-start sm:justify-start sm:gap-x-6 sm:gap-y-2 sm:px-[22px] sm:py-3 ${d.ativo ? "bg-white" : "bg-[#FAFCFB]"}`}
            >
              <span className="order-1 flex min-h-11 items-center gap-2.5 sm:w-[170px]">
                <button
                  type="button"
                  aria-pressed={d.ativo}
                  aria-label={`Atende ${nome.toLowerCase()}`}
                  onClick={() => mudar(n, { ativo: !d.ativo })}
                  className="flex size-11 items-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600"
                >
                  <span
                    className={`flex h-6 w-[42px] rounded-full p-0.5 transition-colors ${d.ativo ? "justify-end bg-[#0F766E]" : "justify-start bg-[#C9D6D2]"}`}
                  >
                    <span className="size-5 rounded-full bg-white shadow-[0_1px_2px_rgba(18,48,43,.3)]" />
                  </span>
                </button>
                <span className="text-[15px] font-semibold">{nome}</span>
                {d.ativo && <input type="hidden" name={`ativo_${n}`} value="on" />}
              </span>

              {d.ativo ? (
                <>
                  <span className="order-3 flex basis-full flex-col gap-2 sm:order-2 sm:flex-[1_1_260px]">
                    {d.iv
                      ? (
                        <>
                          {linha("Início", `inicio_${n}`, d.inicio, "inicio", "Começo do intervalo", `intervalo_inicio_${n}`, d.ivIni ?? "", "ivIni")}
                          {linha("Volta do intervalo", `intervalo_fim_${n}`, d.ivFim ?? "", "ivFim", "Fim do dia", `fim_${n}`, d.fim, "fim")}
                        </>
                      )
                      : linha("Início", `inicio_${n}`, d.inicio, "inicio", "Fim", `fim_${n}`, d.fim, "fim")}
                  </span>
                  <label className="order-2 flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium sm:order-3">
                    <input
                      type="checkbox"
                      name={`intervalo_${n}`}
                      checked={d.iv}
                      onChange={() => alternarIntervalo(d)}
                      className="size-[18px] accent-[#0F766E]"
                    />
                    Intervalo
                  </label>
                </>
              ) : (
                <>
                  <span className="order-2 flex items-center text-sm text-[#5C706B] sm:min-h-11">Não atende</span>
                  {/* Guarda os horários para quando religar. */}
                  <input type="hidden" name={`inicio_${n}`} value={d.inicio} />
                  <input type="hidden" name={`fim_${n}`} value={d.fim} />
                  {d.iv && (
                    <>
                      <input type="hidden" name={`intervalo_${n}`} value="on" />
                      <input type="hidden" name={`intervalo_inicio_${n}`} value={d.ivIni ?? ""} />
                      <input type="hidden" name={`intervalo_fim_${n}`} value={d.ivFim ?? ""} />
                    </>
                  )}
                </>
              )}

              {erro && (
                <p className="order-4 basis-full text-xs text-red-700 sm:pl-[194px]" role="alert">
                  {erro}
                </p>
              )}
            </li>
          );
        })}
      </ul>

      <div className="flex flex-col gap-3 border-t border-[#DFEBE7] bg-[#FAFCFB] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-end sm:px-[22px] sm:py-4">
        <span aria-live="polite" className="sm:mr-auto">
          {state.error && <span className="alert alert-error block">{state.error}</span>}
          {state.ok && !pending && <span className="alert alert-success block">Horário salvo.</span>}
        </span>
        <button type="submit" disabled={pending || temErro} className={`${BOTAO_PRIMARIO} w-full sm:w-auto`}>
          {pending ? "Salvando..." : "Salvar horário"}
        </button>
      </div>
    </form>
  );
}
