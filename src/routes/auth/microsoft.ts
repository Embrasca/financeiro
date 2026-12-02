import { createFileRoute } from "@tanstack/react-router";
import { COOKIE_OIDC, iniciarLogin, MAX_AGE_OIDC } from "@/integrations/entra/oidc.server";
import { cookieHost, redirecionar } from "@/lib/server/cookies.server";
import { dentroDoLimite, respostaLimite } from "@/lib/server/limite.server";
import { log } from "@/lib/server/log.server";
import { ipDe } from "@/lib/server/requisicao.server";

export const Route = createFileRoute("/auth/microsoft")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (!(await dentroDoLimite("LIMITE_LOGIN", ipDe(request) ?? "desconhecido")))
          return respostaLimite();
        try {
          const { url, cookie } = await iniciarLogin();
          return redirecionar(url.toString(), [cookieHost(COOKIE_OIDC, cookie, MAX_AGE_OIDC)]);
        } catch (erro) {
          log("erro", "login_inicio_falhou", { erro });
          return redirecionar("/entrar?erro=configuracao");
        }
      },
    },
  },
});
