import { describe, expect, it } from "vitest";
import { lerData, lerPlanilha, normalizarNome, sugerirCategoria } from "./importacao-contas";

const REF = { ano: 2026, mes: 12 };

describe("lerData", () => {
  it("aceita dd/mm/aaaa, dd/mm, dia e ISO", () => {
    expect(lerData("15/12/2026", REF)).toBe("2026-12-15");
    expect(lerData("5/1", REF)).toBe("2026-01-05");
    expect(lerData("18", REF)).toBe("2026-12-18");
    expect(lerData("2026-12-31", REF)).toBe("2026-12-31");
  });
  it("dia 31 num mês curto usa o último dia", () => {
    expect(lerData("31", { ano: 2026, mes: 2 })).toBe("2026-02-28");
  });
  it("datas impossíveis viram null", () => {
    expect(lerData("31/02/2026", REF)).toBeNull();
    expect(lerData("40", REF)).toBeNull();
  });
});

describe("lerPlanilha — modelo GERAL (data, discriminação, valor)", () => {
  const texto = [
    "GERAL NOV/26\t\t",
    "DATA\tDISCRIMINAÇÃO\t",
    "\tFolha PJ\t R$ 25.000,00 ",
    "\tFolha CLT + 13o\t R$ 20.000,00 ",
    "\tI Fed. Atrasados\t",
    "\tAluguel Matheus\t R$ 2.500,00 ",
    "",
    "TOTAL\t\t R$ 203.000,00 ",
    "\t\t SALDO \t R$ 203.000,00 ",
  ].join("\n");

  it("lê as contas e ignora título, cabeçalho, total e saldo", () => {
    const { linhas, ignoradas } = lerPlanilha(texto, REF);
    expect(linhas.map((l) => l.descricao)).toEqual([
      "Folha PJ",
      "Folha CLT + 13o",
      "I Fed. Atrasados",
      "Aluguel Matheus",
    ]);
    expect(ignoradas.length).toBe(4);
  });
  it("valores em centavos; linha sem valor fica null (valor a definir)", () => {
    const { linhas } = lerPlanilha(texto, REF);
    expect(linhas.map((l) => l.valor)).toEqual([2_500_000, 2_000_000, null, 250_000]);
  });
  it("sem data na planilha: vencimento null", () => {
    expect(lerPlanilha(texto, REF).linhas.every((l) => l.vencimento === null)).toBe(true);
  });
});

describe("lerPlanilha — modelo MENSAIS (dia, descrição, valor)", () => {
  const texto = [
    "30\tImpostos Federais mensais\t 8.000,00 ",
    "18\tParcela BB 1 de 66\t R$ 27.000,00 ",
    "\tAluguel Sócio\t R$ 2.650,00 ",
    "15",
    "30\tLuiz Mario 6 x 5.000 inicio nov/25\t R$ 2.500,00 ",
  ].join("\n");

  it("o número do começo é o dia do vencimento", () => {
    const { linhas } = lerPlanilha(texto, REF);
    expect(linhas[0]).toMatchObject({
      descricao: "Impostos Federais mensais",
      vencimento: "2026-12-30",
      valor: 800_000,
    });
    expect(linhas[1]).toMatchObject({ descricao: "Parcela BB 1 de 66", vencimento: "2026-12-18" });
    expect(linhas[2]).toMatchObject({ descricao: "Aluguel Sócio", vencimento: null });
  });
  it("linha só com o dia é ignorada; números na descrição não atrapalham", () => {
    const { linhas, ignoradas } = lerPlanilha(texto, REF);
    expect(ignoradas.map((i) => i.linha)).toEqual([4]);
    expect(linhas[3]).toMatchObject({
      descricao: "Luiz Mario 6 x 5.000 inicio nov/25",
      valor: 250_000,
    });
  });
});

describe("lerPlanilha — CSV com ponto e vírgula", () => {
  it("separa por ;", () => {
    const { linhas } = lerPlanilha('15/12/2026;"Contador";4.000,00', REF);
    expect(linhas[0]).toEqual({
      linha: 1,
      descricao: "Contador",
      vencimento: "2026-12-15",
      valor: 400_000,
    });
  });
});

describe("sugestões", () => {
  it("normaliza nomes", () => {
    expect(normalizarNome("  Sócio  ÁGUA ")).toBe("socio agua");
  });
  it("sugere categoria pelo nome", () => {
    const cats = [
      { id: "1", nome: "Aluguel" },
      { id: "2", nome: "Energia elétrica" },
      { id: "3", nome: "Folha de pagamento" },
    ];
    expect(sugerirCategoria("Aluguel Matheus", cats)?.id).toBe("1");
    expect(sugerirCategoria("Energia", cats)?.id).toBe("2");
    expect(sugerirCategoria("Valvulas agua", cats)).toBeNull();
  });
});
