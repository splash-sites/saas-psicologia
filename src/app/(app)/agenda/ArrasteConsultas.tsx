"use client";

import { useCallback, useEffect, useRef, useState, useTransition, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { AlertTriangle, CalendarClock } from "lucide-react";
import {
  MENSAGEM_IMPEDIMENTO,
  foraDoAtendimento,
  impedimento,
  intervaloNoDia,
  minutoDoTopo,
  type Impedimento,
} from "@/lib/agenda/arrastar";
import { semPontoNoDia } from "@/lib/agenda/datas";
import { paraHora, type HorarioDia } from "@/lib/agenda/horarioAtendimento";
import { remarcarConsulta } from "./actions";

// Arrastar e soltar para remarcar (grade semanal do computador; 2026-12-02).
// A grade continua renderizada no servidor: cada consulta arrastável leva
// `data-arrastar=<id>` e cada coluna de dia `data-dia=<AAAA-MM-DD>`. Este
// componente escuta o mouse, desenha a "sombra" no horário de destino e, ao
// soltar, pede confirmação antes de salvar. Só mouse/caneta: no toque, arrastar
// briga com a rolagem — no tablet, remarcar continua pelo Editar.

export type ConsultaArrastavel = {
  id: string;
  inicio: string;
  fim: string;
  nome: string;
  emSerie: boolean;
  confirmada: boolean;
};

type Props = {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  horaPx: number;
  minIni: number;
  minFim: number;
  arrastaveis: ConsultaArrastavel[];
  /** Consultas não canceladas (com id) e eventos com horário da semana. */
  ocupados: { id?: string; inicio: string; fim: string }[];
  diasBloqueados: string[];
  /** Dia → "Feriado: Natal" (vazio se desligado). */
  feriados: Record<string, string>;
  horario: HorarioDia[];
};

type Arraste = {
  c: ConsultaArrastavel;
  el: HTMLElement;
  x0: number;
  y0: number;
  /** Distância do ponteiro ao topo do bloco, para o bloco não "pular". */
  pega: number;
  duracao: number;
  ativo: boolean;
};

type Sombra = {
  dia: string;
  minuto: number;
  left: number;
  width: number;
  top: number;
  height: number;
  inicio: string;
  fim: string;
  problema: Impedimento | null;
};

const LIMIAR_PX = 5;

const FMT_DIA = new Intl.DateTimeFormat("pt-BR", {
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
  timeZone: "America/Sao_Paulo",
});
const FMT_HORA = new Intl.DateTimeFormat("pt-BR", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "America/Sao_Paulo",
});
const quando = (inicio: string, fim: string) =>
  `${semPontoNoDia(FMT_DIA.format(new Date(inicio)))} · ${FMT_HORA.format(new Date(inicio))}–${FMT_HORA.format(new Date(fim))}`;

export function ArrasteConsultas({
  children,
  className,
  style,
  horaPx,
  minIni,
  minFim,
  arrastaveis,
  ocupados,
  diasBloqueados,
  feriados,
  horario,
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const arraste = useRef<Arraste | null>(null);
  const [sombra, setSombra] = useState<Sombra | null>(null);
  const [confirmar, setConfirmar] = useState<{ c: ConsultaArrastavel; s: Sombra } | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, startTransition] = useTransition();


  const limpar = useCallback(() => {
    const a = arraste.current;
    if (a) a.el.style.opacity = "";
    arraste.current = null;
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    setSombra(null);
  }, []);

  // Aviso curto de "não dá para soltar aqui".
  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(null), 3500);
    return () => clearTimeout(t);
  }, [aviso]);

  const calcular = useCallback(
    (a: Arraste, x: number, y: number): Sombra | null => {
      const raiz = ref.current;
      if (!raiz) return null;
      const colunas = Array.from(raiz.querySelectorAll<HTMLElement>("[data-dia]"));
      const col = colunas.find((el) => {
        const r = el.getBoundingClientRect();
        return x >= r.left && x < r.right;
      });
      if (!col) return null;
      const rc = col.getBoundingClientRect();
      const rr = raiz.getBoundingClientRect();
      const dia = col.dataset.dia!;
      const minuto = minutoDoTopo({ topoPx: y - a.pega - rc.top, horaPx, minIni, minFim, duracaoMin: a.duracao });
      const { inicio, fim } = intervaloNoDia(dia, minuto, a.duracao);
      const problema = impedimento({
        inicio,
        fim,
        agora: new Date(),
        ocupados: ocupados.filter((o) => o.id !== a.c.id),
        diaBloqueado: diasBloqueados.includes(dia),
      });
      return {
        dia,
        minuto,
        left: rc.left - rr.left + 4,
        width: rc.width - 8,
        top: ((minuto - minIni) / 60) * horaPx + 1,
        height: Math.max((a.duracao / 60) * horaPx - 3, 24),
        inicio,
        fim,
        problema,
      };
    },
    [horaPx, minIni, minFim, ocupados, diasBloqueados],
  );

  useEffect(() => {
    const mover = (e: PointerEvent) => {
      const a = arraste.current;
      if (!a) return;
      if (!a.ativo) {
        if (Math.hypot(e.clientX - a.x0, e.clientY - a.y0) < LIMIAR_PX) return;
        a.ativo = true;
        a.el.style.opacity = "0.4";
        document.body.style.cursor = "grabbing";
        document.body.style.userSelect = "none";
      }
      setSombra(calcular(a, e.clientX, e.clientY));
    };

    const soltar = (e: PointerEvent) => {
      const a = arraste.current;
      if (!a) return;
      if (!a.ativo) {
        // Foi só um clique: o link abre o painel normalmente.
        arraste.current = null;
        return;
      }
      // O clique que vem depois do arraste não pode abrir o painel.
      // (O click sai na mesma rodada do pointerup; se não sair — soltou fora
      // da janela —, o bloqueio some logo depois e não come o próximo clique.)
      const engolir = (ev: MouseEvent) => {
        ev.preventDefault();
        ev.stopPropagation();
      };
      window.addEventListener("click", engolir, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", engolir, true), 0);

      const s = calcular(a, e.clientX, e.clientY);
      const c = a.c;
      limpar();
      if (!s || s.inicio === new Date(c.inicio).toISOString()) return;
      if (s.problema) {
        setAviso(`Não remarcada: ${MENSAGEM_IMPEDIMENTO[s.problema].toLowerCase()}.`);
        return;
      }
      setErro(null);
      setConfirmar({ c, s });
    };

    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape" && arraste.current?.ativo) {
        e.stopImmediatePropagation();
        limpar();
      }
    };

    window.addEventListener("pointermove", mover);
    window.addEventListener("pointerup", soltar);
    window.addEventListener("pointercancel", limpar);
    window.addEventListener("keydown", tecla, true);
    return () => {
      window.removeEventListener("pointermove", mover);
      window.removeEventListener("pointerup", soltar);
      window.removeEventListener("pointercancel", limpar);
      window.removeEventListener("keydown", tecla, true);
    };
  }, [calcular, limpar]);

  const comecar = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.pointerType === "touch" || confirmar) return;
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-arrastar]");
    if (!el || !ref.current?.contains(el)) return;
    const c = arrastaveis.find((x) => x.id === el.dataset.arrastar);
    if (!c) return;
    // Sem isso o navegador arrasta o link (URL) e seleciona texto.
    e.preventDefault();
    arraste.current = {
      c,
      el,
      x0: e.clientX,
      y0: e.clientY,
      pega: e.clientY - el.getBoundingClientRect().top,
      duracao: Math.round((new Date(c.fim).getTime() - new Date(c.inicio).getTime()) / 60_000),
      ativo: false,
    };
  };

  const salvar = () => {
    if (!confirmar) return;
    const { c, s } = confirmar;
    startTransition(async () => {
      const r = await remarcarConsulta(c.id, s.dia, paraHora(s.minuto));
      if ("error" in r) {
        setErro(r.error);
        return;
      }
      setConfirmar(null);
    });
  };

  const avisosConfirmar = confirmar
    ? [
        feriados[confirmar.s.dia] && `Cai em ${feriados[confirmar.s.dia].replace(/^Feriado/, "feriado").replace(/^Ponto/, "ponto")}.`,
        foraDoAtendimento(
          horario,
          new Date(`${confirmar.s.dia}T12:00:00Z`).getUTCDay(),
          confirmar.s.minuto,
          Math.round((new Date(confirmar.s.fim).getTime() - new Date(confirmar.s.inicio).getTime()) / 60_000),
        ),
      ].filter((x): x is string => Boolean(x))
    : [];

  return (
    <>
      <div ref={ref} className={`relative ${className ?? ""}`} style={style} onPointerDown={comecar}>
        {children}
        {(sombra || confirmar) && (() => {
          const s = sombra ?? confirmar!.s;
          const ruim = Boolean(s.problema);
          return (
            <div
              aria-hidden
              className={`pointer-events-none absolute z-40 flex flex-col justify-center gap-0.5 overflow-hidden rounded-[10px] border-2 border-dashed px-[9px] py-1 text-xs font-semibold shadow-md ${
                ruim ? "border-[#D92D20] bg-[#FEF3F2] text-[#B42318]" : "border-[#0F766E] bg-[#EAF5F2] text-[#0F766E]"
              }`}
              style={{ left: s.left, width: s.width, top: s.top, height: s.height }}
            >
              <span>
                {paraHora(s.minuto)}–{FMT_HORA.format(new Date(s.fim))}
              </span>
              {ruim && <span className="truncate font-medium">{MENSAGEM_IMPEDIMENTO[s.problema!]}</span>}
            </div>
          );
        })()}
      </div>

      {aviso && (
        <div role="status" className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-[#12302B] px-4 py-2.5 text-sm font-medium text-white shadow-lg">
          {aviso}
        </div>
      )}

      {confirmar && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#12302B]/30 p-4" onClick={() => !salvando && setConfirmar(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="remarcar-titulo"
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              // Sem isso o Esc também fecharia o painel da consulta (FecharComEsc).
              e.stopPropagation();
              if (!salvando) setConfirmar(null);
            }}
          >
            <h2 id="remarcar-titulo" className="flex items-center gap-2 text-lg font-bold text-[#12302B]">
              <CalendarClock className="size-5 text-[#0F766E]" aria-hidden />
              Remarcar consulta
            </h2>
            <p className="mt-1 text-sm font-semibold text-[#12302B]" data-sensivel>
              {confirmar.c.nome}
            </p>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              <dt className="text-[#5B6E69]">De</dt>
              <dd className="text-[#4A5F5A] line-through">{quando(confirmar.c.inicio, confirmar.c.fim)}</dd>
              <dt className="text-[#5B6E69]">Para</dt>
              <dd className="font-semibold text-[#12302B]">{quando(confirmar.s.inicio, confirmar.s.fim)}</dd>
            </dl>

            {avisosConfirmar.length > 0 && (
              <ul className="mt-3 flex flex-col gap-1 rounded-lg bg-[#FFF8EB] px-3 py-2 text-sm text-[#7A4B00]">
                {avisosConfirmar.map((a) => (
                  <li key={a} className="flex gap-1.5">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                    {a}
                  </li>
                ))}
              </ul>
            )}

            <ul className="mt-3 flex list-disc flex-col gap-0.5 pl-5 text-xs text-[#5B6E69]">
              {confirmar.c.emSerie && <li>Só esta sessão muda; as outras da série continuam no horário.</li>}
              {confirmar.c.confirmada && <li>A confirmação do paciente era para o horário antigo e será desfeita.</li>}
              <li>Se o paciente recebe convite do Google Agenda, ele é avisado da mudança.</li>
            </ul>

            {erro && (
              <p role="alert" className="mt-3 rounded-lg bg-[#FEF3F2] px-3 py-2 text-sm text-[#B42318]">
                {erro}
              </p>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmar(null)}
                disabled={salvando}
                className="min-h-10 rounded-xl border border-[#DFEBE7] px-4 text-sm font-semibold text-[#12302B] hover:bg-[#F5FAF8] disabled:opacity-60"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={salvar}
                disabled={salvando}
                autoFocus
                className="min-h-10 rounded-xl bg-[#0F766E] px-4 text-sm font-semibold text-white hover:bg-[#0B5F58] disabled:opacity-60"
              >
                {salvando ? "Remarcando…" : "Remarcar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
