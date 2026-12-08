"use client";

import { useFormStatus } from "react-dom";

// Atalho do painel da consulta: "Mudar para presencial"/"Mudar para online"
// (2026-12-02). O envio atualiza o Google, que pode levar um instante.
export function TrocarModalidade({
  action,
  para,
}: {
  action: (formData: FormData) => void | Promise<void>;
  para: "online" | "presencial";
}) {
  return (
    <form action={action}>
      <Botao para={para} />
    </form>
  );
}

function Botao({ para }: { para: "online" | "presencial" }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="inline-flex min-h-11 items-center text-[13px] font-semibold text-[#0F766E] hover:text-[#12302B] disabled:opacity-60 sm:min-h-0"
    >
      {pending ? "Mudando…" : `Mudar para ${para}`}
    </button>
  );
}
