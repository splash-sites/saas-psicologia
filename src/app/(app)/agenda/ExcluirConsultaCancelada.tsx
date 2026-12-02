"use client";

import { useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { excluirConsultaCancelada } from "./actions";

// "Excluir consulta" no painel de uma consulta cancelada (2026-12-02): some da
// agenda de vez. Pede confirmação; com algo ligado à sessão, fica desabilitado
// com o motivo (o servidor confere de novo).
export function ExcluirConsultaCancelada({
  consultaId,
  voltar,
  bloqueio,
}: {
  consultaId: string;
  voltar: string;
  /** Motivo para não deixar excluir (null = pode). */
  bloqueio: string | null;
}) {
  const [confirmando, setConfirmando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [excluindo, startTransition] = useTransition();

  if (bloqueio) {
    return (
      <div className="flex flex-col gap-1">
        <button type="button" disabled className="btn btn-outline w-full opacity-60">
          <Trash2 className="size-4" aria-hidden />
          Excluir consulta
        </button>
        <p className="text-center text-xs text-slate-500">{bloqueio}</p>
      </div>
    );
  }

  if (!confirmando) {
    return (
      <button
        type="button"
        onClick={() => setConfirmando(true)}
        className="btn btn-outline w-full border-red-200 text-red-700 hover:bg-red-50"
      >
        <Trash2 className="size-4" aria-hidden />
        Excluir consulta
      </button>
    );
  }

  return (
    <div role="alertdialog" aria-labelledby="excluir-consulta-titulo" className="flex flex-col gap-3 rounded-lg border border-red-200 bg-red-50/60 p-3">
      <div className="flex flex-col gap-1 text-sm">
        <p id="excluir-consulta-titulo" className="font-semibold text-red-900">
          Excluir esta consulta cancelada?
        </p>
        <p className="text-red-900/80">Ela some da agenda, do Painel e da ficha do paciente. Não dá para desfazer.</p>
      </div>
      {erro && (
        <p role="alert" className="text-sm text-red-800">
          {erro}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => {
            setConfirmando(false);
            setErro(null);
          }}
          disabled={excluindo}
          className="btn btn-outline"
        >
          Voltar
        </button>
        <button
          type="button"
          disabled={excluindo}
          onClick={() =>
            startTransition(async () => {
              const r = await excluirConsultaCancelada(consultaId, voltar);
              if (r?.error) setErro(r.error);
            })
          }
          className="btn bg-red-700 text-white hover:bg-red-800"
        >
          {excluindo ? "Excluindo…" : "Excluir"}
        </button>
      </div>
    </div>
  );
}
