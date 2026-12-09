// Horário de atendimento (migrations 0044 e 0048) e horários livres da prévia
// do formulário de consulta. Lógica pura, em minutos no dia (horário de
// Brasília).

/**
 * 0 = domingo … 6 = sábado (igual a Date.getUTCDay). Intervalo opcional
 * (0048, ex.: almoço): as duas pontas preenchidas ou as duas nulas; o dia
 * fica `inicio`→`intervaloInicio` e `intervaloFim`→`fim`.
 */
export type HorarioDia = {
  dia: number;
  ativo: boolean;
  inicio: string;
  fim: string;
  intervaloInicio: string | null;
  intervaloFim: string | null;
};

export const NOMES_DIA = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const CURTOS_DIA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
/** Ordem da tela: segunda primeiro. */
export const ORDEM_DIAS = [1, 2, 3, 4, 5, 6, 0];

/** Padrão para quem nunca salvou: segunda a sexta, 08:00 às 20:00. */
export const HORARIO_PADRAO: HorarioDia[] = [0, 1, 2, 3, 4, 5, 6].map((dia) => ({
  dia,
  ativo: dia >= 1 && dia <= 5,
  inicio: "08:00",
  fim: "20:00",
  intervaloInicio: null,
  intervaloFim: null,
}));

/** Passo entre os começos de horário oferecidos. */
export const PASSO_MIN = 30;

export function paraMinutos(hhmm: string): number {
  const [h, m] = hhmm.slice(0, 5).split(":").map(Number);
  return h * 60 + m;
}

export function paraHora(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

type LinhaHorario = {
  dia_semana: number;
  ativo: boolean;
  inicio: string;
  fim: string;
  intervalo_inicio?: string | null;
  intervalo_fim?: string | null;
};

/** Linhas do banco (podem faltar dias, hora como "08:00:00") → os 7 dias. */
export function horarioDaConta(linhas: LinhaHorario[] | null | undefined): HorarioDia[] {
  return HORARIO_PADRAO.map((p) => {
    const l = linhas?.find((x) => x.dia_semana === p.dia);
    if (!l) return p;
    const temIntervalo = Boolean(l.intervalo_inicio && l.intervalo_fim);
    return {
      dia: p.dia,
      ativo: l.ativo,
      inicio: l.inicio.slice(0, 5),
      fim: l.fim.slice(0, 5),
      intervaloInicio: temIntervalo ? l.intervalo_inicio!.slice(0, 5) : null,
      intervaloFim: temIntervalo ? l.intervalo_fim!.slice(0, 5) : null,
    };
  });
}

export type Intervalo = { ini: number; fim: number };

/** Uma ponta preenchida já conta (a outra vazia é erro em erroDoDia). */
export function temIntervalo(h: HorarioDia): boolean {
  return h.intervaloInicio != null || h.intervaloFim != null;
}

/** Os trechos em que atende no dia: um, ou dois com o intervalo no meio. */
export function periodosDoDia(h: HorarioDia): Intervalo[] {
  const ini = paraMinutos(h.inicio);
  const fim = paraMinutos(h.fim);
  if (!temIntervalo(h)) return [{ ini, fim }];
  return [
    { ini, fim: paraMinutos(h.intervaloInicio!) },
    { ini: paraMinutos(h.intervaloFim!), fim },
  ];
}

/** "08:00–20:00" ou "08:00–12:00 e 13:30–20:00". */
export function textoDoDia(h: HorarioDia): string {
  return periodosDoDia(h)
    .map((p) => `${paraHora(p.ini)}–${paraHora(p.fim)}`)
    .join(" e ");
}

const HORA_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Erro de um dia ligado (sem o nome do dia), ou null. Mesma regra do CHECK
 * do banco: fim depois do início e, com intervalo,
 * início < começo do intervalo < fim do intervalo < fim.
 */
export function erroDoDia(h: HorarioDia): string | null {
  if (!HORA_RE.test(h.inicio) || !HORA_RE.test(h.fim)) return "Informe o início e o fim.";
  if (!temIntervalo(h)) {
    return paraMinutos(h.fim) > paraMinutos(h.inicio) ? null : "O fim precisa ser depois do início.";
  }
  if (!HORA_RE.test(h.intervaloInicio ?? "") || !HORA_RE.test(h.intervaloFim ?? "")) return "Informe os horários do intervalo.";
  const [manha, tarde] = periodosDoDia(h);
  if (manha.fim <= manha.ini) return "No primeiro horário, o fim precisa ser depois do início.";
  if (tarde.ini <= manha.fim) return "O segundo horário precisa começar depois do fim do primeiro.";
  if (tarde.fim <= tarde.ini) return "No segundo horário, o fim precisa ser depois do início.";
  return null;
}

/**
 * Intervalo que aparece ao marcar "Intervalo": 12:00–13:30 se couber dentro
 * do dia; senão uma hora no meio do dia (de meia em meia hora).
 */
export function intervaloSugerido(h: Pick<HorarioDia, "inicio" | "fim">): { inicio: string; fim: string } {
  const ini = HORA_RE.test(h.inicio) ? paraMinutos(h.inicio) : 8 * 60;
  const fim = HORA_RE.test(h.fim) ? paraMinutos(h.fim) : 20 * 60;
  if (ini < 12 * 60 && 13 * 60 + 30 < fim) return { inicio: "12:00", fim: "13:30" };
  const meio = Math.floor((ini + fim) / 2 / PASSO_MIN) * PASSO_MIN;
  return { inicio: paraHora(meio), fim: paraHora(Math.min(meio + 60, 23 * 60 + 59)) };
}

/**
 * Lê os 7 dias do formulário de Configurações (`ativo_N`, `inicio_N`, `fim_N`,
 * `intervalo_N`, `intervalo_inicio_N`, `intervalo_fim_N`, N = 0…6). Dia ligado
 * precisa de horários válidos (erro em `fim_N`); dia desligado com horário
 * inválido guarda o padrão e, com intervalo inválido, fica sem intervalo (o
 * banco confere tudo em toda linha).
 */
export function lerHorarioDoFormulario(get: (campo: string) => string | null): {
  horario: HorarioDia[];
  erros: Record<string, string[]>;
} {
  const erros: Record<string, string[]> = {};
  const horario = HORARIO_PADRAO.map((p) => {
    const ativo = get(`ativo_${p.dia}`) === "on";
    const comIntervalo = get(`intervalo_${p.dia}`) === "on";
    const lido: HorarioDia = {
      dia: p.dia,
      ativo,
      inicio: (get(`inicio_${p.dia}`) ?? "").slice(0, 5),
      fim: (get(`fim_${p.dia}`) ?? "").slice(0, 5),
      intervaloInicio: comIntervalo ? (get(`intervalo_inicio_${p.dia}`) ?? "").slice(0, 5) : null,
      intervaloFim: comIntervalo ? (get(`intervalo_fim_${p.dia}`) ?? "").slice(0, 5) : null,
    };
    const erro = erroDoDia(lido);
    if (!erro) return lido;
    if (ativo) {
      erros[`fim_${p.dia}`] = [`${NOMES_DIA[p.dia]}: ${erro.charAt(0).toLowerCase()}${erro.slice(1)}`];
      return lido;
    }
    const semIntervalo = { ...lido, intervaloInicio: null, intervaloFim: null };
    return erroDoDia(semIntervalo) ? { ...p, ativo } : semIntervalo;
  });
  return { horario, erros };
}

/**
 * Começos livres (minutos no dia) para uma consulta de `duracao` minutos:
 * de meia em meia hora dentro do atendimento, a consulta inteira cabe antes
 * do fim, sem cruzar o intervalo do dia nem nada de `ocupados` (consultas não
 * canceladas e eventos); `aPartirDe` corta o que já passou hoje.
 */
export function horariosLivres(p: {
  horario: HorarioDia;
  duracao: number;
  ocupados: Intervalo[];
  aPartirDe?: number | null;
}): number[] {
  if (!p.horario.ativo || !(p.duracao > 0)) return [];
  const periodos = periodosDoDia(p.horario);
  const ini = periodos[0].ini;
  const fim = periodos[periodos.length - 1].fim;
  const bloqueado = periodos.length > 1 ? [...p.ocupados, { ini: periodos[0].fim, fim: periodos[1].ini }] : p.ocupados;
  const livres: number[] = [];
  for (let m = Math.ceil(ini / PASSO_MIN) * PASSO_MIN; m + p.duracao <= fim; m += PASSO_MIN) {
    if (p.aPartirDe != null && m < p.aPartirDe) continue;
    const f = m + p.duracao;
    if (bloqueado.some((o) => o.ini < f && o.fim > m)) continue;
    livres.push(m);
  }
  return livres;
}

/** A consulta [minuto, minuto + duração) cabe inteira num trecho do dia? */
export function dentroDoAtendimento(h: HorarioDia, minuto: number, duracaoMin: number): boolean {
  return h.ativo && periodosDoDia(h).some((p) => minuto >= p.ini && minuto + duracaoMin <= p.fim);
}

/**
 * Resumo dos dias ligados para o topo de Configurações: "Seg a sex",
 * "Seg, qua e sex", "Seg a qua, sáb". Nenhum dia = null.
 */
export function resumoDosDias(horario: HorarioDia[]): string | null {
  const ligado = ORDEM_DIAS.map((d) => horario.find((h) => h.dia === d)?.ativo ?? false);
  const blocos: string[] = [];
  let i = 0;
  while (i < 7) {
    if (!ligado[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < 7 && ligado[j + 1]) j++;
    const nome = (k: number) => CURTOS_DIA[ORDEM_DIAS[k]];
    if (j - i >= 2) blocos.push(`${nome(i)} a ${nome(j)}`);
    else for (let k = i; k <= j; k++) blocos.push(nome(k));
    i = j + 1;
  }
  if (!blocos.length) return null;
  const texto = blocos.length === 1 ? blocos[0] : `${blocos.slice(0, -1).join(", ")} e ${blocos.at(-1)}`;
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

export const PERIODOS = [
  { nome: "Manhã", de: 0, ate: 12 * 60 },
  { nome: "Tarde", de: 12 * 60, ate: 18 * 60 },
  { nome: "Noite", de: 18 * 60, ate: 24 * 60 },
] as const;

/** O que termina antes e o que começa depois de um horário escolhido. */
export function vizinhos<T extends Intervalo>(itens: T[], inicio: number, duracao: number): { antes: T | null; depois: T | null } {
  let antes: T | null = null;
  let depois: T | null = null;
  for (const it of itens) {
    if (it.fim <= inicio && (!antes || it.fim > antes.fim)) antes = it;
    if (it.ini >= inicio + duracao && (!depois || it.ini < depois.ini)) depois = it;
  }
  return { antes, depois };
}
