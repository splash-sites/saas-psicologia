"use client";

import { useState } from "react";
import { Check, Copy, Share } from "lucide-react";

// Mesmo corte do Tailwind `sm`: abaixo disso o botão do painel é só o ícone.
const CELULAR = "(max-width: 639px)";

export function CopyButton({
  value,
  label = "Copiar link",
  painel = false,
}: {
  value: string;
  label?: string;
  /**
   * Painel da consulta: ao lado do "Entrar na chamada". No computador, ícone +
   * "Copiar link"; no celular, só o ícone (48×48) e, com navigator.share, abre
   * o compartilhamento do aparelho em vez de copiar.
   */
  painel?: boolean;
}) {
  const [copiado, setCopiado] = useState(false);

  async function copiar() {
    try {
      await navigator.clipboard.writeText(value);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      // clipboard indisponível — ignora
    }
  }

  if (!painel) {
    return (
      <button type="button" onClick={copiar} className="btn btn-outline btn-sm">
        {copiado ? "Copiado!" : label}
      </button>
    );
  }

  return (
    <span className="relative flex shrink-0">
      <button
        type="button"
        aria-label="Copiar link da chamada"
        onClick={async () => {
          if (window.matchMedia(CELULAR).matches && typeof navigator.share === "function") {
            try {
              await navigator.share({ url: value });
            } catch {
              // cancelado pela psicóloga — nada a fazer
            }
            return;
          }
          await copiar();
        }}
        className={`flex size-12 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#C9D6D2] bg-white text-sm font-semibold hover:bg-[#F4F7F6] sm:h-11 sm:w-auto sm:px-3.5 ${copiado ? "text-[#0F766E]" : "text-[#12302B]"}`}
      >
        {copiado ? (
          <Check className="size-4" aria-hidden />
        ) : (
          <>
            <Share className="size-[18px] sm:hidden" aria-hidden />
            <Copy className="hidden size-4 sm:block" aria-hidden />
          </>
        )}
        <span className="hidden sm:inline">{copiado ? "Link copiado" : "Copiar link"}</span>
      </button>
      {/* No celular o botão é só o ícone: o aviso fica embaixo dele. */}
      <span
        role="status"
        className="absolute right-0 top-full mt-1 whitespace-nowrap text-xs font-semibold text-[#0F766E] sm:sr-only"
      >
        {copiado ? "✓ Link copiado" : ""}
      </span>
    </span>
  );
}
