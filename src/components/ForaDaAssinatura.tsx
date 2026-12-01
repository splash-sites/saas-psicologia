"use client";

import { usePathname } from "next/navigation";

// O banner da assinatura ("Regularizar assinatura", "Pagar agora") leva para
// /assinatura; nela mesma ele só confunde — o clique não faz nada e a página
// já mostra a situação (decisão do usuário, 2026-12-01).
export function ForaDaAssinatura({ children }: { children: React.ReactNode }) {
  const caminho = usePathname();
  if (caminho === "/assinatura" || caminho.startsWith("/assinatura/")) return null;
  return <>{children}</>;
}
