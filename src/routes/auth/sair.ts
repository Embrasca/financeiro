import { createFileRoute } from "@tanstack/react-router";
import { urlLogoutMicrosoft } from "@/integrations/entra/oidc.server";
import { apagarCookie, lerCookie, redirecionar } from "@/lib/server/cookies.server";
import { ambiente } from "@/lib/server/env.server";
import { dadosDaRequisicao } from "@/lib/server/requisicao.server";
import { COOKIE_SESSAO, encerrarSessao, registrarAcesso } from "@/lib/server/sessao.server";

// Somente POST (formulário do menu do usuário) — protegido pelo middleware de CSRF.
export const Route = createFileRoute("/auth/sair")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { ip, userAgent } = dadosDaRequisicao(request);
        const usuarioId = await encerrarSessao(lerCookie(request, COOKIE_SESSAO), "logout").catch(
          () => null,
        );
        if (usuarioId)
          await registrarAcesso("logout", usuarioId, {}, ip, userAgent).catch(() => {});
        const limpar = apagarCookie(COOKIE_SESSAO);
        const a = ambiente();
        const origem = new URL(request.url).origin;
        if (a.ENTRA_TENANT_ID && a.APP_ENV === "production") {
          return redirecionar(urlLogoutMicrosoft(`${a.APP_URL ?? origem}/entrar`), [limpar]);
        }
        return redirecionar("/entrar", [limpar]);
      },
    },
  },
});
