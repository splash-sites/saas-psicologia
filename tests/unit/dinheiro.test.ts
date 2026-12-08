import { describe, expect, it } from "vitest";
import { completarCentavos, mascararDinheiro, numeroDoValor, valorOpcional, valorParaCampo } from "@/lib/dinheiro";

describe("máscara de dinheiro", () => {
  it("põe os pontos de milhar enquanto digita", () => {
    expect(mascararDinheiro("2")).toBe("2");
    expect(mascararDinheiro("200")).toBe("200");
    expect(mascararDinheiro("2000")).toBe("2.000");
    expect(mascararDinheiro("1.0000")).toBe("10.000");
    expect(mascararDinheiro("100000")).toBe("100.000");
    expect(mascararDinheiro("1.00")).toBe("100"); // apagou um dígito de "1.000"
  });

  it("vírgula abre os centavos, no máximo 2 casas", () => {
    expect(mascararDinheiro("150,")).toBe("150,");
    expect(mascararDinheiro("150,5")).toBe("150,5");
    expect(mascararDinheiro("150,555")).toBe("150,55");
    expect(mascararDinheiro("2000,5,")).toBe("2.000,5");
    expect(mascararDinheiro(",5")).toBe("0,5");
  });

  it("tira letras e zeros à esquerda", () => {
    expect(mascararDinheiro("R$ 0200a")).toBe("200");
    expect(mascararDinheiro("")).toBe("");
  });

  it("completa os centavos ao sair do campo", () => {
    expect(completarCentavos("2.000")).toBe("2.000,00");
    expect(completarCentavos("200")).toBe("200,00");
    expect(completarCentavos("150,5")).toBe("150,50");
    expect(completarCentavos("0,")).toBe("0,00");
    expect(completarCentavos("")).toBe("");
  });

  it("número do banco vai para o campo já formatado", () => {
    expect(valorParaCampo(2000)).toBe("2.000,00");
    expect(valorParaCampo("180.5")).toBe("180,50");
    expect(valorParaCampo(null)).toBe("");
  });

  it("lê o texto do campo e o de requisições antigas", () => {
    expect(numeroDoValor("2.000,50")).toBe(2000.5);
    expect(numeroDoValor("200,00")).toBe(200);
    expect(numeroDoValor("2.000")).toBe(2000);
    expect(numeroDoValor("180.50")).toBe(180.5);
    expect(numeroDoValor("200")).toBe(200);
    expect(numeroDoValor("R$ 1.234,56")).toBe(1234.56);
    expect(numeroDoValor("abc")).toBeNaN();
    expect(numeroDoValor("2,00,0")).toBeNaN();
  });

  it("o schema aceita o formato da máscara", () => {
    expect(valorOpcional().parse("2.000,00")).toBe(2000);
    expect(valorOpcional().parse("")).toBeUndefined();
    expect(valorOpcional().safeParse("100.000,01").success).toBe(false);
  });
});
