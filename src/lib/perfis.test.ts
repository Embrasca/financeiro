import { describe, expect, it } from "vitest";
import { ACOES, pode, podeEnviarAnexo, type Acao } from "./perfis";

describe("matriz de ações", () => {
  it("ti só lê e administra — nunca lança, aprova, exporta ou fecha", () => {
    const proibidas: Acao[] = [
      "titulos.editar",
      "baixas.editar",
      "pagamentos.aprovar",
      "lancamentos.ajuste",
      "fechamento.iniciar",
      "fechamento.aprovar",
      "periodo.reabrir",
      "exportacao.gerar",
      "parceiros.editar",
      "plano_contas.editar",
      "anexos.enviar",
    ];
    for (const a of proibidas) expect(pode(["ti"], a), a).toBe(false);
    expect(pode(["ti"], "financeiro.ler")).toBe(true);
    expect(pode(["ti"], "admin.editar")).toBe(true);
    expect(pode(["ti"], "auditoria.ver")).toBe(true);
  });
  it("somente aprovador aprova pagamento e fechamento", () => {
    for (const p of ["financeiro", "contador", "ti"]) {
      expect(pode([p], "pagamentos.aprovar")).toBe(false);
      expect(pode([p], "fechamento.aprovar")).toBe(false);
    }
    expect(pode(["aprovador"], "pagamentos.aprovar")).toBe(true);
  });
  it("ajuste contábil só pelo contador; admin só pelo ti", () => {
    expect(
      Object.entries(ACOES)
        .filter(([, ps]) => (ps as readonly string[]).includes("contador"))
        .map(([a]) => a),
    ).toContain("lancamentos.ajuste");
    for (const p of ["financeiro", "aprovador", "contador"])
      expect(pode([p], "admin.editar")).toBe(false);
    expect(pode(["financeiro"], "auditoria.ver")).toBe(false);
  });
  it("sem perfis, nada", () => {
    expect(pode([], "financeiro.ler")).toBe(false);
    expect(pode(null, "financeiro.ler")).toBe(false);
  });
});

describe("administrador de acessos", () => {
  it("só o administrador gerencia usuários — nenhum perfil financeiro, nem a TI", () => {
    for (const p of ["financeiro", "aprovador", "contador", "ti"])
      expect(pode([p], "usuarios.gerenciar"), p).toBe(false);
    expect(pode(["administrador"], "usuarios.gerenciar")).toBe(true);
  });
  it("ser administrador não dá acesso aos dados financeiros", () => {
    expect(pode(["administrador"], "financeiro.ler")).toBe(false);
    expect(pode(["administrador"], "admin.editar")).toBe(false);
  });
});

describe("envio de anexos por perfil", () => {
  it("espelha a política RLS", () => {
    expect(podeEnviarAnexo(["financeiro"], "titulo")).toBe(true);
    expect(podeEnviarAnexo(["financeiro"], "fechamento")).toBe(false);
    expect(podeEnviarAnexo(["contador"], "exportacao")).toBe(true);
    expect(podeEnviarAnexo(["contador"], "titulo")).toBe(false);
    expect(podeEnviarAnexo(["ti"], "teste_integracao")).toBe(true);
    expect(podeEnviarAnexo(["ti"], "titulo")).toBe(false);
    expect(podeEnviarAnexo(["aprovador"], "baixa")).toBe(false);
  });
});
