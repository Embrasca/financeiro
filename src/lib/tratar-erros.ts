/**
 * Middleware global das server functions: traduz erros em mensagens seguras
 * (sem detalhes técnicos) e registra o detalhe no log do servidor.
 * Fica fora de *.server.ts porque é referenciado por src/start.ts.
 */
import { createMiddleware } from "@tanstack/react-start";
import { setResponseStatus } from "@tanstack/react-start/server";
import { ErroApp, traduzirErro } from "@/lib/server/erros";

export const tratarErros = createMiddleware({ type: "function" }).server(async ({ next }) => {
  try {
    return await next();
  } catch (e) {
    const erro = traduzirErro(e);
    if (erro.status >= 500 || !(e instanceof ErroApp)) {
      const codigo = (e as { code?: string })?.code;
      console.error(
        JSON.stringify({
          nivel: erro.status >= 500 ? "erro" : "aviso",
          evento: "server_fn_falhou",
          em: new Date().toISOString(),
          codigo,
          mensagem: e instanceof Error ? e.message.slice(0, 500) : "desconhecido",
        }),
      );
    }
    setResponseStatus(erro.status);
    throw erro;
  }
});
