"use client";

import { useState, useTransition } from "react";
import type { FormState } from "./actions";
import { useLinkAtendimento } from "./LinkAtendimentoContext";

type Props = {
  /** A mesma action do formulário das mensagens (salvarPreferenciasLembrete). */
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  /** Antecedência e mensagem já salvas: vão junto, sem mudar. */
  salvo: { antecedencia_horas: number; mensagem_template: string | null };
};

/**
 * "Convidar o paciente por e-mail" no cartão do Google. Grava ao marcar ou
 * desmarcar, pela mesma action e na mesma coluna de antes
 * (preferencias_lembrete.convite_google), mandando a antecedência e a
 * mensagem já salvas. O valor fica no contexto para o "Salvar mensagens"
 * enviar o mesmo.
 */
export function ConviteGoogle({ action, salvo }: Props) {
  const ctx = useLinkAtendimento();
  const [pending, startTransition] = useTransition();
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const marcado = ctx?.convite ?? false;

  const mudar = (novo: boolean) => {
    ctx?.setConvite(novo);
    setAviso(null);
    const fd = new FormData();
    fd.set("antecedencia_horas", String(salvo.antecedencia_horas));
    fd.set("mensagem_template", salvo.mensagem_template ?? "");
    if (novo) fd.set("convite_google", "on");
    startTransition(async () => {
      const r = await action({}, fd);
      if (r.ok) setAviso({ ok: true, texto: "Salvo." });
      else {
        ctx?.setConvite(!novo);
        setAviso({ ok: false, texto: r.error ?? "Não foi possível salvar. Tente de novo." });
      }
    });
  };

  return (
    <div className="flex flex-wrap items-center gap-x-3">
      <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm sm:min-h-10">
        <input
          type="checkbox"
          checked={marcado}
          disabled={pending}
          onChange={(e) => mudar(e.target.checked)}
          className="size-[18px] shrink-0 accent-[#0F766E]"
        />
        Convidar o paciente por e-mail (só quem aceita lembretes e tem e-mail)
      </label>
      <span aria-live="polite" className={`text-xs ${aviso?.ok ? "text-[#0F766E]" : "text-red-700"}`}>
        {pending ? "Salvando..." : aviso?.texto}
      </span>
    </div>
  );
}
