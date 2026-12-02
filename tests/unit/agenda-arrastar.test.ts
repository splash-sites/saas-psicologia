import { describe, expect, it } from "vitest";
import {
  foraDoAtendimento,
  impedimento,
  intervaloNoDia,
  minutoDoTopo,
  podeArrastar,
} from "@/lib/agenda/arrastar";
import { HORARIO_PADRAO } from "@/lib/agenda/horarioAtendimento";

const agora = new Date("2026-12-03T15:00:00-03:00");

describe("podeArrastar", () => {
  it("só agendada que ainda não terminou", () => {
    expect(podeArrastar({ status: "agendada", fim: "2026-12-03T15:30:00-03:00" }, agora)).toBe(true);
    expect(podeArrastar({ status: "agendada", fim: "2026-12-03T15:00:00-03:00" }, agora)).toBe(false);
    expect(podeArrastar({ status: "realizada", fim: "2026-12-04T15:00:00-03:00" }, agora)).toBe(false);
    expect(podeArrastar({ status: "cancelada", fim: "2026-12-04T15:00:00-03:00" }, agora)).toBe(false);
    expect(podeArrastar({ status: "falta", fim: "2026-12-04T15:00:00-03:00" }, agora)).toBe(false);
  });
});

describe("minutoDoTopo", () => {
  const base = { horaPx: 60, minIni: 8 * 60, minFim: 20 * 60, duracaoMin: 50 };
  it("encaixa de 15 em 15 minutos", () => {
    expect(minutoDoTopo({ ...base, topoPx: 0 })).toBe(480);
    expect(minutoDoTopo({ ...base, topoPx: 7 })).toBe(480);
    expect(minutoDoTopo({ ...base, topoPx: 8 })).toBe(495);
    expect(minutoDoTopo({ ...base, topoPx: 6 * 60 + 44 })).toBe(14 * 60 + 45);
  });
  it("não sai da faixa exibida", () => {
    expect(minutoDoTopo({ ...base, topoPx: -100 })).toBe(480);
    expect(minutoDoTopo({ ...base, topoPx: 12 * 60 })).toBe(20 * 60 - 50);
  });
});

describe("intervaloNoDia", () => {
  it("horário de Brasília, mantendo a duração", () => {
    expect(intervaloNoDia("2026-12-04", 14 * 60, 50)).toEqual({
      inicio: "2026-12-04T17:00:00.000Z",
      fim: "2026-12-04T17:50:00.000Z",
    });
  });
});

describe("impedimento", () => {
  const ocupados = [{ inicio: "2026-12-04T14:00:00-03:00", fim: "2026-12-04T14:50:00-03:00" }];
  const p = (inicio: string, fim: string, diaBloqueado = false) =>
    impedimento({ inicio, fim, agora, ocupados, diaBloqueado });

  it("horário que já começou", () => {
    expect(p("2026-12-03T14:45:00-03:00", "2026-12-03T15:35:00-03:00")).toBe("passou");
    expect(p("2026-12-03T15:00:00-03:00", "2026-12-03T15:50:00-03:00")).toBe("passou");
  });
  it("sobreposição com consulta ou evento", () => {
    expect(p("2026-12-04T14:30:00-03:00", "2026-12-04T15:20:00-03:00")).toBe("ocupado");
    expect(p("2026-12-04T13:10:00-03:00", "2026-12-04T14:00:00-03:00")).toBeNull();
    expect(p("2026-12-04T14:50:00-03:00", "2026-12-04T15:40:00-03:00")).toBeNull();
  });
  it("dia com evento de dia inteiro", () => {
    expect(p("2026-12-05T10:00:00-03:00", "2026-12-05T10:50:00-03:00", true)).toBe("dia_bloqueado");
  });
});

describe("foraDoAtendimento", () => {
  it("avisa dia desligado e horário fora", () => {
    expect(foraDoAtendimento(HORARIO_PADRAO, 0, 600, 50)).toBe("Domingo está fora do seu horário de atendimento. Dá para remarcar mesmo assim.");
    expect(foraDoAtendimento(HORARIO_PADRAO, 3, 7 * 60 + 30, 50)).toBe("Fora do seu horário de atendimento de quarta (08:00–20:00). Dá para remarcar mesmo assim.");
    expect(foraDoAtendimento(HORARIO_PADRAO, 3, 19 * 60 + 30, 50)).toMatch(/Fora/);
    expect(foraDoAtendimento(HORARIO_PADRAO, 3, 19 * 60 + 10, 50)).toBeNull();
  });
});
