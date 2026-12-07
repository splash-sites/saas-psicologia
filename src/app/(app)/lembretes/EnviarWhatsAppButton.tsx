"use client";

import { useTransition } from "react";
import { marcarLembreteEnviado } from "./actions";

export function EnviarWhatsAppButton({
  href,
  consultaId,
  enviado,
  rotulo,
  className,
}: {
  href: string;
  consultaId: string;
  enviado: boolean;
  /** Painel: "Enviar", com o visual do cartão "A fazer". */
  rotulo?: string;
  className?: string;
}) {
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        // Abre o WhatsApp no clique (evita bloqueio de pop-up) e só depois registra.
        window.open(href, "_blank", "noopener,noreferrer");
        startTransition(async () => {
          await marcarLembreteEnviado(consultaId);
        });
      }}
      className={
        className ??
        (enviado
          ? "btn btn-outline btn-sm disabled:opacity-50"
          : "btn btn-success-outline btn-sm disabled:opacity-50")
      }
    >
      {rotulo ?? (enviado ? "Enviar de novo" : "Enviar no WhatsApp")}
    </button>
  );
}
