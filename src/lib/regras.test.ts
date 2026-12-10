import { describe, expect, it } from "vitest";
import { deTela, paraTela } from "./regras";

describe("regras e limites", () => {
  it("valor-limite: aceita reais em pt-BR e grava com ponto decimal", () => {
    expect(deTela("dinheiro", "10.000,00")).toBe("10000.00");
    expect(deTela("dinheiro", "R$ 2.500,5")).toBe("2500.50");
    expect(paraTela("dinheiro", "10000.00")).toBe("R$ 10.000,00");
  });
  it("valor-limite: recusa zero, negativo e texto", () => {
    for (const v of ["0", "-10,00", "dez mil", "100.000.000,01"]) {
      expect(() => deTela("dinheiro", v)).toThrow();
    }
  });
  it("dias, hora e quantidade", () => {
    expect(deTela("dias", "30")).toBe(30);
    expect(() => deTela("dias", "400")).toThrow();
    expect(deTela("hora", "07:00")).toBe("07:00");
    expect(() => deTela("hora", "25:00")).toThrow();
    expect(() => deTela("quantidade", "0")).toThrow();
  });
});
