"use client";

import { createContext, useContext, useState } from "react";

// Estado compartilhado entre cartões diferentes da página:
// - o link da sala (Atendimento online), para a prévia do lembrete
//   (Mensagens ao paciente) acompanhar o que está sendo digitado;
// - o "Convidar o paciente por e-mail", que fica no cartão do Google mas é
//   gravado junto das preferências do lembrete (preferencias_lembrete.
//   convite_google): o formulário das mensagens envia o valor atual.
type Valor = {
  link: string;
  setLink: (v: string) => void;
  convite: boolean;
  setConvite: (v: boolean) => void;
};

const Ctx = createContext<Valor | null>(null);

export function LinkAtendimentoProvider({
  inicial,
  conviteInicial,
  children,
}: {
  inicial: string | null;
  conviteInicial: boolean;
  children: React.ReactNode;
}) {
  const [link, setLink] = useState(inicial ?? "");
  const [convite, setConvite] = useState(conviteInicial);
  return <Ctx.Provider value={{ link, setLink, convite, setConvite }}>{children}</Ctx.Provider>;
}

export function useLinkAtendimento(): Valor | null {
  return useContext(Ctx);
}
