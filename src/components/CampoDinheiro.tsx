"use client";

import { useState } from "react";
import { completarCentavos, mascararDinheiro, valorParaCampo } from "@/lib/dinheiro";

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "defaultValue" | "onChange" | "type"> & {
  /** Controlado: texto já mascarado ("2.000,00"). */
  value?: string;
  onChange?: (texto: string) => void;
  /** Não controlado: valor do banco (número), mostrado como "2.000,00". */
  defaultValue?: number | string | null;
};

/**
 * Campo de valor em reais com máscara (2026-12-08, decisão do usuário):
 * "2000" vira "2.000" enquanto digita e "2.000,00" ao sair do campo; a vírgula
 * (ou o ponto digitado) abre os centavos. O servidor lê o texto com
 * `numeroDoValor` (src/lib/dinheiro.ts).
 */
export function CampoDinheiro({ value, onChange, defaultValue, onBlur, ...resto }: Props) {
  const [interno, setInterno] = useState(() => valorParaCampo(defaultValue));
  const texto = value ?? interno;
  const mudar = (novo: string) => {
    if (value === undefined) setInterno(novo);
    onChange?.(novo);
  };

  return (
    <input
      {...resto}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={texto}
      onChange={(e) => {
        let digitado = e.target.value;
        // Ponto digitado agora (teclado com ponto decimal) vale como vírgula,
        // se ainda não há vírgula; os pontos de milhar a máscara põe sozinha.
        const tecla = (e.nativeEvent as InputEvent).data;
        const pos = e.target.selectionStart ?? digitado.length;
        if (tecla === "." && !digitado.includes(",") && digitado[pos - 1] === ".") {
          digitado = `${digitado.slice(0, pos - 1)},${digitado.slice(pos)}`;
        }
        mudar(mascararDinheiro(digitado));
      }}
      onBlur={(e) => {
        mudar(completarCentavos(texto));
        onBlur?.(e);
      }}
    />
  );
}
