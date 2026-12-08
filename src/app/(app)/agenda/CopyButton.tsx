"use client";

import { useState } from "react";
import { Check, Link2 } from "lucide-react";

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
   * texto; no celular, só o ícone (44×44) e, com navigator.share, abre o
   * compartilhamento do aparelho em vez de copiar.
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
      className={`btn btn-outline min-h-11 shrink-0 sm:min-h-0 sm:px-4 ${copiado ? "px-3" : "w-11 px-0 sm:w-auto"}`}
    >
      {copiado ? (
        <Check className="size-4 text-green-700" aria-hidden />
      ) : (
        <Link2 className="size-4" aria-hidden />
      )}
      {/* No celular o texto só aparece depois de copiar. */}
      <span className={copiado ? "inline" : "hidden sm:inline"} aria-live="polite">
        {copiado ? "Link copiado" : "Copiar link"}
      </span>
    </button>
  );
}
