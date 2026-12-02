"use client";

import { useEffect, useState, useTransition } from "react";
import { XCircle } from "lucide-react";
import { cancelarConsultaConfirmada } from "./actions";

// Cancelar com confirmação (2026-12-02, decisões do usuário): a cancelada fica
// oculta na agenda ("Mostrar canceladas"). Na sessão avulsa, três botões:
// Voltar · Cancelar e excluir · Cancelar consulta. Na série, sem excluir.
// "Cancelar e excluir" só aparece quando nada impede a exclusão.
export function CancelarConsulta({
  consultaId,
  escopo,
  nome,
  quando,
  voltar,
  motivoNaoExcluir,
  rotulo,
  className,
}: {
  consultaId: string;
  escopo: "esta" | "serie";
  nome: string;
  /** "qui., 03/12 · 10:00–10:50" */
  quando: string;
  voltar: string;
  /** Por que "Cancelar e excluir" não aparece (null = aparece). */
  motivoNaoExcluir: string | null;
  rotulo: string;
  className: string;
}) {
  const [aberto, setAberto] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, startTransition] = useTransition();
  const serie = escopo === "serie";

  useEffect(() => {
    if (!aberto) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Sem isso o Esc também fecharia o painel da consulta (FecharComEsc).
      e.stopImmediatePropagation();
      if (!enviando) setAberto(false);
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [aberto, enviando]);

  const enviar = (excluir: boolean) =>
    startTransition(async () => {
      setErro(null);
      const r = await cancelarConsultaConfirmada(consultaId, escopo, excluir, voltar);
      if (r?.error) setErro(r.error);
    });

  return (
    <>
      <button type="button" onClick={() => setAberto(true)} className={className}>
        {!serie && <XCircle className="size-4" aria-hidden />}
        {rotulo}
      </button>

      {aberto && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/30 p-4"
          onClick={() => !enviando && setAberto(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={`cancelar-${escopo}-titulo`}
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id={`cancelar-${escopo}-titulo`} className="text-lg font-bold text-slate-900">
              {serie ? "Cancelar esta e as próximas da série?" : "Cancelar a consulta?"}
            </h2>
            <p className="mt-1 text-sm text-slate-700">
              <span className="font-semibold" data-sensivel>
                {nome}
              </span>{" "}
              · {quando}
            </p>
            <p className="mt-3 text-sm text-slate-700">
              {serie ? "As sessões ficam ocultas na agenda." : "A consulta fica oculta na agenda."} Para ver de novo,
              use &quot;Mostrar canceladas&quot; no topo.
            </p>
            {serie && <p className="mt-1 text-sm text-slate-700">As sessões que já passaram não mudam.</p>}
            {!serie && motivoNaoExcluir && (
              <p className="mt-2 text-xs text-slate-500">Para excluir depois: {motivoNaoExcluir}</p>
            )}

            {erro && (
              <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
                {erro}
              </p>
            )}

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setAberto(false)}
                disabled={enviando}
                className="btn btn-outline"
              >
                Voltar
              </button>
              {!serie && !motivoNaoExcluir && (
                <button
                  type="button"
                  onClick={() => enviar(true)}
                  disabled={enviando}
                  className="btn btn-outline border-red-200 text-red-700 hover:bg-red-50"
                >
                  Cancelar e excluir
                </button>
              )}
              <button
                type="button"
                onClick={() => enviar(false)}
                disabled={enviando}
                autoFocus
                className="btn bg-red-700 text-white hover:bg-red-800"
              >
                {enviando ? "Cancelando…" : serie ? "Cancelar sessões" : "Cancelar consulta"}
              </button>
            </div>
            {!serie && !motivoNaoExcluir && (
              <p className="mt-2 text-right text-xs text-slate-500">Excluir não tem volta.</p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
