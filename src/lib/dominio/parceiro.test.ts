import { describe, expect, it } from "vitest";
import { interpretarDocumento } from "./parceiro";

const CPF = "529.982.247-25";
const CNPJ = "45.723.174/0001-10";

describe("interpretarDocumento", () => {
  it("sem documento: cadastro incompleto", () => {
    expect(interpretarDocumento("pessoa", "  ")).toEqual({
      cpf_cnpj: null,
      tipo_pessoa: null,
      mei: false,
    });
  });
  it("CPF é pessoa física", () => {
    expect(interpretarDocumento("pessoa", CPF)).toEqual({
      cpf_cnpj: "52998224725",
      tipo_pessoa: "fisica",
      mei: false,
    });
  });
  it("CNPJ de empresa", () => {
    expect(interpretarDocumento("empresa", CNPJ)).toMatchObject({
      tipo_pessoa: "juridica",
      mei: false,
    });
  });
  it("CNPJ de pessoa é MEI", () => {
    expect(interpretarDocumento("pessoa", CNPJ)).toMatchObject({
      tipo_pessoa: "juridica",
      mei: true,
    });
  });
  it("empresa com CPF é recusada", () => {
    expect(() => interpretarDocumento("empresa", CPF)).toThrow(/CNPJ/);
  });
  it("documento inválido é recusado", () => {
    expect(() => interpretarDocumento("pessoa", "111.111.111-11")).toThrow(/inválido/);
  });
});
