/**
 * Limite de tentativas por IP, guardado no banco (função limite_consumir,
 * migração 0006). Complementa as regras de rate limiting do Vercel Firewall
 * (docs/OPERACAO.md). Janela fixa de 60 s.
 */
import { semSessao } from "@/integrations/db/banco.server";
import { log } from "./log.server";

const LIMITES = {
  LIMITE_LOGIN: 20,
  LIMITE_UPLOAD: 30,
} as const;

type NomeLimite = keyof typeof LIMITES;

export async function dentroDoLimite(nome: NomeLimite, chave: string): Promise<boolean> {
  try {
    const { rows } = await semSessao((c) =>
      c.query<{ ok: boolean }>("SELECT public.limite_consumir($1, $2, 60) AS ok", [
        `${nome}:${chave}`,
        LIMITES[nome],
      ]),
    );
    const ok = rows[0]?.ok ?? true;
    if (!ok) log("aviso", "limite_excedido", { limite: nome });
    return ok;
  } catch (erro) {
    // Banco indisponível: não bloqueia aqui (o login falharia de qualquer forma);
    // o Vercel Firewall continua limitando.
    log("aviso", "limite_indisponivel", { erro });
    return true;
  }
}

export const respostaLimite = () =>
  new Response("Muitas tentativas. Aguarde um minuto e tente novamente.", {
    status: 429,
    headers: { "retry-after": "60", "content-type": "text/plain; charset=utf-8" },
  });
