"use client";

import { useFormStatus } from "react-dom";
import { ArrowLeftRight } from "lucide-react";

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
      className="inline-flex items-center gap-1 text-xs font-medium text-teal-800 hover:opacity-80 disabled:opacity-60"
    >
      <ArrowLeftRight className="size-3.5" aria-hidden />
      {pending ? "Mudando…" : `Mudar para ${para}`}
    </button>
  );
}
