import { createFileRoute } from "@tanstack/react-router";
import { semSessao } from "@/integrations/db/banco.server";
import {
  COOKIE_OIDC,
  concluirLogin,
  FalhaLogin,
  lerEstado,
} from "@/integrations/entra/oidc.server";
import { apagarCookie, cookieHost, lerCookie, redirecionar } from "@/lib/server/cookies.server";
import { dentroDoLimite, respostaLimite } from "@/lib/server/limite.server";
import { log } from "@/lib/server/log.server";
import { dadosDaRequisicao } from "@/lib/server/requisicao.server";
import {
  COOKIE_SESSAO,
  criarSessao,
  MAX_AGE_SESSAO,
  registrarAcesso,
} from "@/lib/server/sessao.server";

type SituacaoEntrada =
  "ok" | "nao_cadastrado" | "outra_conta" | "inativo" | "sem_perfil" | "acesso_encerrado";

export const Route = createFileRoute("/auth/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { ip, userAgent } = dadosDaRequisicao(request);
        if (!(await dentroDoLimite("LIMITE_LOGIN", ip ?? "desconhecido"))) return respostaLimite();
        const limparOidc = apagarCookie(COOKIE_OIDC);
        const url = new URL(request.url);
        const falha = async (motivo: string, destino = "/entrar?erro=falha") => {
          log("aviso", "login_falhou", { motivo });
          await registrarAcesso("login_falha", null, { motivo }, ip, userAgent).catch(() => {});
          return redirecionar(destino, [limparOidc]);
        };

        const erroProvedor = url.searchParams.get("error");
        if (erroProvedor)
          return falha(`provedor:${erroProvedor.slice(0, 60)}`, "/entrar?erro=cancelado");

        const estado = await lerEstado(lerCookie(request, COOKIE_OIDC));
        const code = url.searchParams.get("code");
        if (!estado || !code || url.searchParams.get("state") !== estado.state) {
          return falha("state_invalido");
        }

        try {
          const id = await concluirLogin(code, estado);
          // Quem pode entrar é decidido pelo cadastro no sistema (DECISOES D36).
          const { rows } = await semSessao(
            (c) =>
              c.query<{ usuario_id: string | null; situacao: SituacaoEntrada }>(
                "SELECT usuario_id, situacao FROM public.usuario_entrar($1, $2)",
                [id.oid, id.email],
              ),
            { ip, userAgent },
          );
          const { usuario_id: usuarioId, situacao } = rows[0]!;
          if (situacao !== "ok" || !usuarioId) {
            await registrarAcesso(
              "acesso_negado",
              usuarioId,
              { motivo: situacao, email: id.email, nome: id.nome },
              ip,
              userAgent,
            );
            return redirecionar(`/sem-acesso?motivo=${situacao}`, [limparOidc]);
          }
          const sessaoId = await criarSessao(usuarioId, ip, userAgent);
          await registrarAcesso("login", usuarioId, { metodo: "entra_id" }, ip, userAgent);
          return redirecionar("/", [
            limparOidc,
            cookieHost(COOKIE_SESSAO, sessaoId, MAX_AGE_SESSAO),
          ]);
        } catch (e) {
          if (e instanceof FalhaLogin) return falha(e.motivo);
          log("erro", "login_erro", { erro: e });
          return falha("erro_interno");
        }
      },
    },
  },
});
