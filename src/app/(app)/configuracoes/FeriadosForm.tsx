"use client";

import { useActionState, useState } from "react";
import { enviarSemLimpar } from "@/lib/form/enviarSemLimpar";
import { UFS } from "@/lib/feriados";
import type { FormState } from "./actions";
import { BOTAO_PRIMARIO, CAMPO, ROTULO, TEXTO, TITULO_CARTAO } from "./estilos";

type Props = {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  uf: string | null;
  mostrar: boolean;
};

export function FeriadosForm({ action, uf, mostrar }: Props) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(action, {});
  const [estado, setEstado] = useState(uf ?? "");

  return (
    <form
      id="feriados"
      onSubmit={enviarSemLimpar(formAction)}
      className={`flex scroll-mt-20 flex-col gap-3.5 rounded-2xl border bg-white px-4 py-[18px] sm:p-[22px] ${estado ? "border-[#DFEBE7]" : "border-[#F0D9A8]"}`}
    >
      <h3 className={TITULO_CARTAO}>Feriados</h3>
      <p className={TEXTO}>
        Aparecem na agenda e no painel, e o sistema avisa se você marcar consulta num feriado.
      </p>

      <label className={ROTULO}>
        Seu estado
        <select
          name="feriados_uf"
          value={estado}
          onChange={(e) => setEstado(e.target.value)}
          className={`${CAMPO} font-normal sm:max-w-sm`}
        >
          <option value="">Só feriados nacionais</option>
          {Object.entries(UFS).map(([sigla, nome]) => (
            <option key={sigla} value={sigla}>
              {nome}
            </option>
          ))}
        </select>
      </label>
      {!estado && (
        <span className="-mt-1 text-[13px] text-[#8A4B08]">Sem estado, a agenda mostra só os feriados nacionais.</span>
      )}

      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm">
        <input type="checkbox" name="mostrar_feriados" defaultChecked={mostrar} className="size-[18px] accent-[#0F766E]" />
        Mostrar feriados na agenda
      </label>

      {state.error && <p className="alert alert-error">{state.error}</p>}
      {state.ok && !pending && <p className="alert alert-success">Preferência salva.</p>}

      <button type="submit" disabled={pending} className={`${BOTAO_PRIMARIO} w-full sm:w-fit`}>
        {pending ? "Salvando..." : "Salvar"}
      </button>
    </form>
  );
}
