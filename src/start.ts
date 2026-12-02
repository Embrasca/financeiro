import { createCsrfMiddleware, createMiddleware, createStart } from "@tanstack/react-start";
import { renderErrorPage } from "./lib/error-page";
import { tratarErros } from "./lib/tratar-erros";

/**
 * CSRF: toda requisição que altera estado (server functions e POST/PUT/PATCH/DELETE
 * nas rotas de API) precisa vir do próprio site (Sec-Fetch-Site/Origin/Referer).
 * Complementa o cookie SameSite=Lax.
 */
const csrf = createCsrfMiddleware({
  filter: (ctx) =>
    ctx.handlerType === "serverFn" || !["GET", "HEAD", "OPTIONS"].includes(ctx.request.method),
  failureResponse: () =>
    Response.json({ erro: "Requisição recusada (origem não confirmada)." }, { status: 403 }),
});

const paginaDeErro = createMiddleware().server(async ({ next }) => {
  try {
    return await next();
  } catch (error) {
    if (error != null && typeof error === "object" && "statusCode" in error) throw error;
    console.error(
      JSON.stringify({
        nivel: "erro",
        evento: "requisicao_falhou",
        mensagem: String(error).slice(0, 300),
      }),
    );
    return new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
});

export const startInstance = createStart(() => ({
  requestMiddleware: [csrf, paginaDeErro],
  functionMiddleware: [tratarErros],
}));
