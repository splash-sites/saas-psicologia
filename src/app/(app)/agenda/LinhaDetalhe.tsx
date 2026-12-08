// Linha do painel da consulta (Anotações, Pagamento, Lembrete, Prontuário;
// canvas de 2026-12-08): ícone em quadrado cinza, rótulo pequeno, o estado em
// negrito e a ação como link à direita. Sem hooks: serve ao servidor e ao cliente.

export const ACAO_LINHA =
  "inline-flex min-h-11 shrink-0 items-center whitespace-nowrap text-[13px] font-semibold text-[#0F766E] hover:text-[#12302B] disabled:opacity-60 sm:min-h-9";

export function LinhaDetalhe({
  icone: Icone,
  rotulo,
  valor,
  acao,
  abaixo,
}: {
  icone: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  rotulo: string;
  valor: React.ReactNode;
  /** Link ou botão à direita (use ACAO_LINHA). */
  acao?: React.ReactNode;
  /** Formulário ou aviso que ocupa a largura toda, embaixo. */
  abaixo?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 border-b border-[#F1F5F4] px-4 py-2 sm:px-[22px] sm:py-3">
      <div className="flex min-h-11 items-center gap-3">
        <span
          aria-hidden
          className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-[#F4F7F6] text-[#3D524D]"
        >
          <Icone className="size-[18px]" aria-hidden />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-px">
          <span className="text-xs text-[#4A5F5A]">{rotulo}</span>
          <div className="text-sm font-semibold text-[#12302B]">{valor}</div>
        </div>
        {acao}
      </div>
      {abaixo}
    </div>
  );
}
