import { describe, expect, it } from "vitest";
import { montarCsv } from "./exportar-csv";

describe("montarCsv", () => {
  it("usa ; e BOM, escapa aspas e quebras", () => {
    const csv = montarCsv(
      ["A", "B"],
      [
        ["x;y", 'diz "oi"'],
        [1.5, null],
      ],
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"x;y";"diz ""oi"""');
    expect(csv).toContain("1.5;");
  });
  it("protege contra fórmulas em texto", () => {
    expect(montarCsv(["A"], [["=SOMA(A1)"]])).toContain("'=SOMA(A1)");
  });
});
