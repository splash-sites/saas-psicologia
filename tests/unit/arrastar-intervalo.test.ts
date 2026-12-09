import { describe, expect, it } from "vitest";
import { foraDoAtendimento } from "@/lib/agenda/arrastar";
import { HORARIO_PADRAO } from "@/lib/agenda/horarioAtendimento";

describe("foraDoAtendimento com intervalo (0048)", () => {
  const horario = HORARIO_PADRAO.map((d) => (d.dia === 3 ? { ...d, intervaloInicio: "12:00", intervaloFim: "13:30" } : d));
  it("consulta que cruza o intervalo avisa; fora dele não", () => {
    expect(foraDoAtendimento(horario, 3, 11 * 60 + 30, 50)).toBe(
      "Fora do seu horário de atendimento de quarta (08:00–12:00 e 13:30–20:00). Dá para remarcar mesmo assim.",
    );
    expect(foraDoAtendimento(horario, 3, 11 * 60, 50)).toBeNull();
    expect(foraDoAtendimento(horario, 3, 13 * 60 + 30, 50)).toBeNull();
    // Sem intervalo, o mesmo horário continua dentro.
    expect(foraDoAtendimento(HORARIO_PADRAO, 3, 11 * 60 + 30, 50)).toBeNull();
  });
});
