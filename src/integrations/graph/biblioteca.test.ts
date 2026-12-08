import { describe, expect, it } from "vitest";
import { escolherBiblioteca } from "./biblioteca";

const BIBLIOTECAS = [
  {
    id: "padrao",
    name: "Documentos",
    webUrl: "https://x.sharepoint.com/sites/FINANCEIRO/Documentos%20Compartilhados",
  },
  {
    id: "sistema",
    name: "Sistema Financeiro",
    webUrl: "https://x.sharepoint.com/sites/FINANCEIRO/SistemaFinanceiro",
  },
];

describe("biblioteca do sistema no SharePoint", () => {
  it("acha pelo nome exibido, sem diferenciar maiúsculas", () => {
    expect(escolherBiblioteca(BIBLIOTECAS, "sistema financeiro")?.id).toBe("sistema");
  });
  it("acha pelo nome na URL", () => {
    expect(escolherBiblioteca(BIBLIOTECAS, "SistemaFinanceiro")?.id).toBe("sistema");
  });
  it("nunca cai na biblioteca padrão quando a do sistema não existe", () => {
    expect(escolherBiblioteca(BIBLIOTECAS.slice(0, 1), "Sistema Financeiro")).toBeNull();
  });
});
