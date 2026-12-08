"use client";

import { ErroCampo } from "@/components/ErroCampo";
import type { ErrosValidacao } from "@/lib/form/validacao";
import { CampoDinheiro } from "@/components/CampoDinheiro";

/** Valor da consulta (R$): vem do paciente, editável; vazio = sem cobrança. */
export function CampoValorConsulta({
  valor,
  onChange,
  erros,
  servidor,
}: {
  valor: string;
  onChange: (v: string) => void;
  erros: ErrosValidacao;
  servidor?: string[];
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      Valor da sessão (R$)
      <CampoDinheiro
        name="valor"
        value={valor}
        onChange={onChange}
        placeholder="Sem cobrança"
        className="input"
      />
      <span className="text-xs text-slate-500">
        Depois da sessão, entra no Financeiro como a receber. Em branco: sem cobrança.
      </span>
      <ErroCampo nome="valor" cliente={erros} servidor={servidor} />
    </label>
  );
}
