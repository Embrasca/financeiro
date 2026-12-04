/**
 * Log estruturado (JSON) para os logs da Vercel (Runtime Logs / Log Drains).
 * Nunca registre segredos, tokens, cookies ou dados pessoais (CPF/CNPJ, e-mail, dados bancários).
 */
type Nivel = "info" | "aviso" | "erro";

const PROIBIDAS =
  /(senha|password|secret|token|cookie|authorization|cpf|cnpj|pix|conta|agencia|email)/i;

function limpar(dados: Record<string, unknown>): Record<string, unknown> {
  const saida: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(dados)) {
    if (PROIBIDAS.test(k)) continue;
    if (v instanceof Error)
      saida[k] = {
        nome: v.name,
        mensagem: v.message.slice(0, 500),
        codigo: (v as { code?: string }).code,
      };
    else saida[k] = v;
  }
  return saida;
}

export function log(nivel: Nivel, evento: string, dados: Record<string, unknown> = {}) {
  const linha = JSON.stringify({ nivel, evento, em: new Date().toISOString(), ...limpar(dados) });
  if (nivel === "erro") console.error(linha);
  else if (nivel === "aviso") console.warn(linha);
  else console.log(linha);
}
