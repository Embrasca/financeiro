import { createFileRoute } from "@tanstack/react-router";
import { cookieHost, redirecionar } from "@/lib/server/cookies.server";
import { dadosDaRequisicao } from "@/lib/server/requisicao.server";
import { COOKIE_SESSAO, MAX_AGE_SESSAO } from "@/lib/server/sessao.server";

/**
 * Login de teste: só existe no servidor de desenvolvimento. Em build de
 * produção `import.meta.env.DEV` é false e o módulo de login nem é incluído.
 */
export const Route = createFileRoute("/auth/dev")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!import.meta.env.DEV) return new Response("Não encontrado", { status: 404 });
        const { devLoginHabilitado } = await import("@/lib/server/env.server");
        if (!devLoginHabilitado()) return new Response("Não encontrado", { status: 404 });
        const { loginDeTeste } = await import("@/lib/server/login-dev.server");
        const form = await request.formData();
        const perfis = form.getAll("perfil").map(String);
        const { ip, userAgent } = dadosDaRequisicao(request);
        try {
          const id = await loginDeTeste(perfis, ip, userAgent);
          return redirecionar("/", [cookieHost(COOKIE_SESSAO, id, MAX_AGE_SESSAO)]);
        } catch (erro) {
          const { log } = await import("@/lib/server/log.server");
          log("erro", "login_teste_falhou", { erro });
          return redirecionar("/entrar?erro=falha");
        }
      },
    },
  },
});
