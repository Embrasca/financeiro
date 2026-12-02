import { describe, expect, it } from "vitest";
import * as D from "./dinheiro";
import { formatarDocumento, validarDocumento } from "./documento";
import { competenciaDe, deslocarCompetencia, pastaDoMes, rotuloCompetencia } from "./competencia";
import { formatarData, formatarDataHora, iniciais } from "./formatos";
import { limparSegmento, nomePadronizado } from "./nome-arquivo";
import { validarArquivo } from "./magic-bytes";

describe("dinheiro em centavos", () => {
  it("converte do banco e para o banco sem ponto flutuante", () => {
    expect(D.deBanco("1234.56")).toBe(123456);
    expect(D.deBanco("0.1")).toBe(10);
    expect(D.deBanco("-7.05")).toBe(-705);
    expect(D.paraBanco(123456)).toBe("1234.56");
    expect(D.paraBanco(-5)).toBe("-0.05");
    expect(D.somar(D.deBanco("0.1"), D.deBanco("0.2"))).toBe(30);
  });
  it("lê texto digitado em pt-BR", () => {
    expect(D.deTexto("1.234,56")).toBe(123456);
    expect(D.deTexto("R$ 10")).toBe(1000);
    expect(D.deTexto("1234,5")).toBe(123450);
    expect(() => D.deTexto("12,345")).toThrow();
    expect(() => D.deTexto("1,234.56")).toThrow();
  });
  it("formata como R$ 1.234,56", () => {
    expect(D.formatar(123456)).toBe("R$ 1.234,56");
    expect(D.formatar(-100)).toBe("-R$ 1,00");
  });
  it("divide parcelas sem perder centavos", () => {
    expect(D.dividir(10000, 3)).toEqual([3333, 3333, 3334]);
    expect(D.dividir(10000, 3).reduce((a, b) => a + b)).toBe(10000);
  });
  it("recusa valores fora de numeric(14,2)", () => {
    expect(() => D.deBanco("1000000000000.00")).toThrow();
    expect(() => D.deBanco("1.234")).toThrow();
  });
});

describe("CPF e CNPJ", () => {
  it.each([
    ["529.982.247-25", true, "cpf"],
    ["529.982.247-24", false, "cpf"],
    ["111.111.111-11", false, "cpf"],
    ["11.222.333/0001-81", true, "cnpj"],
    ["11.222.333/0001-80", false, "cnpj"],
    ["12.ABC.345/01DE-35", true, "cnpj"], // alfanumérico (exemplo oficial da Receita)
    ["12.ABC.345/01DE-36", false, "cnpj"],
    ["00.000.000/0000-00", false, "cnpj"],
    ["123", false, undefined],
  ])("%s → %s", (doc, valido, tipo) => {
    const r = validarDocumento(doc);
    expect(r.valido).toBe(valido);
    expect(r.tipo).toBe(tipo);
  });
  it("formata", () => {
    expect(formatarDocumento("11222333000181")).toBe("11.222.333/0001-81");
    expect(formatarDocumento("52998224725")).toBe("529.982.247-25");
  });
});

describe("competência e formatos", () => {
  it("usa o fuso de Brasília", () => {
    // 01/12/2026 01:00 UTC = 30/11/2026 22:00 em Brasília
    expect(competenciaDe(new Date("2026-12-01T01:00:00Z"))).toBe("2026-11-01");
    expect(competenciaDe(new Date("2026-12-01T04:00:00Z"))).toBe("2026-12-01");
  });
  it("rótulos e pastas", () => {
    expect(rotuloCompetencia("2026-03-01")).toBe("03/2026");
    expect(pastaDoMes("2026-03-01")).toBe("03 - Março");
    expect(deslocarCompetencia("2026-12-01", 1)).toBe("2027-01-01");
    expect(deslocarCompetencia("2026-01-01", -1)).toBe("2025-12-01");
  });
  it("datas dd/mm/aaaa", () => {
    expect(formatarData("2026-12-17")).toBe("17/12/2026");
    expect(formatarDataHora("2026-12-02T13:30:00Z")).toBe("02/12/2026 10:30");
    expect(iniciais("Maria da Silva")).toBe("MD");
  });
});

describe("nome padronizado de arquivo", () => {
  it("monta o nome sem acentos nem caracteres inválidos", () => {
    expect(
      nomePadronizado({
        data: "2026-12-02",
        tipo: "nf",
        numero: "123/A",
        parceiro: "Ação & Cia. Ltda: São Paulo",
        valor: 123456,
        descricao: "Serviço de consultoria #3",
        extensao: "pdf",
      }),
    ).toBe("2026-12-02_NF_DOC-123-A_Acao-Cia-Ltda-Sao-Paulo_1234,56_servico-de-consultoria-3.pdf");
  });
  it("usa padrões quando faltam dados", () => {
    expect(nomePadronizado({ data: "2026-01-05", tipo: "EXTRATO", extensao: "jpeg" })).toBe(
      "2026-01-05_EXTRATO_DOC-SN_sem-parceiro_sem-valor_documento.jpg",
    );
  });
  it("não deixa passar caracteres proibidos no SharePoint", () => {
    const s = limparSegmento('a"*:<>?/\\|#%~&{}.b');
    expect(s).toMatch(/^[A-Za-z0-9-]+$/);
  });
});

describe("validação de arquivo (extensão + magic bytes)", () => {
  const txt = (s: string) => new TextEncoder().encode(s);
  it("aceita conteúdo compatível", () => {
    expect(validarArquivo("a.pdf", txt("%PDF-1.7\n..."))).toMatchObject({
      ok: true,
      mime: "application/pdf",
    });
    expect(
      validarArquivo("a.png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1])),
    ).toMatchObject({ ok: true });
    expect(validarArquivo("a.JPG", new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toMatchObject({
      ok: true,
      mime: "image/jpeg",
    });
    expect(validarArquivo("nf.xml", txt('﻿<?xml version="1.0"?><nfeProc/>'))).toMatchObject({
      ok: true,
    });
    expect(validarArquivo("e.ofx", txt("OFXHEADER:100\nDATA:OFXSGML"))).toMatchObject({ ok: true });
    expect(validarArquivo("e.csv", txt("data;valor;historico\n01/12/2026;10,00;x"))).toMatchObject({
      ok: true,
    });
  });
  it("recusa extensão trocada, tipo não aceito, vazio e grande", () => {
    expect(validarArquivo("fatura.pdf", new Uint8Array([0x4d, 0x5a, 0x90]))).toMatchObject({
      ok: false,
    }); // .exe renomeado
    expect(validarArquivo("foto.png", txt("%PDF-1.4"))).toMatchObject({ ok: false });
    expect(validarArquivo("script.html", txt("<html>"))).toMatchObject({ ok: false });
    expect(validarArquivo("a.pdf", new Uint8Array())).toMatchObject({ ok: false });
    expect(validarArquivo("a.csv", new Uint8Array([0x61, 0x3b, 0x00, 0x62]))).toMatchObject({
      ok: false,
    });
    const grande = new Uint8Array(20 * 1024 * 1024 + 1);
    grande.set([0x25, 0x50, 0x44, 0x46, 0x2d]);
    expect(validarArquivo("a.pdf", grande)).toMatchObject({
      ok: false,
      motivo: "Arquivo maior que 20 MB.",
    });
  });
});
