/**
 * Rate limiting no Worker (binding Rate Limiting do Cloudflare), complementar
 * à regra de WAF documentada em docs/OPERACAO.md.
 */
import { log } from "./log.server";

type NomeLimite = "LIMITE_LOGIN" | "LIMITE_UPLOAD";

export async function dentroDoLimite(nome: NomeLimite, chave: string): Promise<boolean> {
  try {
    const { env } = await import("cloudflare:workers");
    const binding = (env as unknown as Record<string, RateLimit | undefined>)[nome];
    if (!binding) return true;
    const { success } = await binding.limit({ key: `${nome}:${chave}` });
    if (!success) log("aviso", "limite_excedido", { limite: nome });
    return success;
  } catch {
    // Fora do runtime do Workers (testes): sem limite.
    return true;
  }
}

export const respostaLimite = () =>
  new Response("Muitas tentativas. Aguarde um minuto e tente novamente.", {
    status: 429,
    headers: { "retry-after": "60", "content-type": "text/plain; charset=utf-8" },
  });
