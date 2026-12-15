import { validarDocumento } from "@/lib/dominio/documento";
import { ErroApp } from "@/lib/server/erros";

/**
 * Documento + tipo escolhido na tela → colunas do banco.
 * - sem documento: cadastro incompleto (tipo_pessoa e cpf_cnpj nulos);
 * - CPF: só “pessoa”; - CNPJ: “empresa”, ou “pessoa” = MEI.
 */
export function interpretarDocumento(tipo: "empresa" | "pessoa", documento: string) {
  if (documento.trim() === "") return { cpf_cnpj: null, tipo_pessoa: null, mei: false };
  const v = validarDocumento(documento);
  if (!v.valido) throw new ErroApp("CPF ou CNPJ inválido. Confira os números.");
  if (v.tipo === "cpf") {
    if (tipo === "empresa")
      throw new ErroApp("Empresa precisa de CNPJ. Para CPF, escolha “Pessoa”.");
    return { cpf_cnpj: v.normalizado, tipo_pessoa: "fisica" as const, mei: false };
  }
  return { cpf_cnpj: v.normalizado, tipo_pessoa: "juridica" as const, mei: tipo === "pessoa" };
}
