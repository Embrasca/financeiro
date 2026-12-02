/** Sessão e respostas de erro para as rotas de API (server routes). */
import { comTransacao } from "@/integrations/db/banco.server";
import type { Banco } from "@/lib/middleware";
import { lerCookie } from "./cookies.server";
import { traduzirErro } from "./erros";
import { log } from "./log.server";
import { dadosDaRequisicao } from "./requisicao.server";
import { COOKIE_SESSAO, validarSessao } from "./sessao.server";

export async function sessaoDaRequisicao(request: Request) {
  const sessao = await validarSessao(lerCookie(request, COOKIE_SESSAO));
  if (!sessao) return null;
  const { ip, userAgent } = dadosDaRequisicao(request);
  const banco: Banco = (fn) => comTransacao({ sessaoHash: sessao.hash, ip, userAgent }, fn);
  return { usuario: sessao.usuario, banco };
}

export function respostaErro(e: unknown): Response {
  const erro = traduzirErro(e);
  if (erro.status >= 500) log("erro", "api_falhou", { erro: e });
  return Response.json(
    { erro: erro.message },
    { status: erro.status, headers: { "cache-control": "no-store" } },
  );
}
