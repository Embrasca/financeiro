/**
 * Middlewares das server functions. Toda função de negócio usa `comPerfil(acao)`:
 * exige sessão válida e o perfil da matriz (lib/perfis.ts). Esconder botão na
 * tela não basta — a regra está aqui e no banco (RLS).
 *
 * Este arquivo é referenciado pelo cliente (cadeia de middlewares), por isso
 * os módulos de servidor são importados dinamicamente DENTRO de .server().
 */
import { createMiddleware } from "@tanstack/react-start";
import type { Consulta } from "@/integrations/db/banco.server";
import { pode, type Acao } from "@/lib/perfis";
import type { UsuarioSessao } from "@/lib/server/sessao.server";

export type Banco = <T>(fn: (c: Consulta) => Promise<T>) => Promise<T>;

export const exigirSessao = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const { getCookie, getRequest } = await import("@tanstack/react-start/server");
  const { COOKIE_SESSAO, validarSessao } = await import("@/lib/server/sessao.server");
  const { comTransacao } = await import("@/integrations/db/banco.server");
  const { dadosDaRequisicao } = await import("@/lib/server/requisicao.server");
  const { naoAutenticado } = await import("@/lib/server/erros");

  const sessao = await validarSessao(getCookie(COOKIE_SESSAO));
  if (!sessao) throw naoAutenticado();
  const { ip, userAgent } = dadosDaRequisicao(getRequest());
  const banco: Banco = (fn) => comTransacao({ sessaoHash: sessao.hash, ip, userAgent }, fn);
  return next({ context: { usuario: sessao.usuario as UsuarioSessao, banco } });
});

export function comPerfil(acao: Acao) {
  return createMiddleware({ type: "function" })
    .middleware([exigirSessao])
    .server(async ({ next, context }) => {
      if (!pode(context.usuario.perfis, acao)) {
        const { semPermissao } = await import("@/lib/server/erros");
        throw semPermissao();
      }
      return next();
    });
}

/** Rotas do acesso externo (convidado de um contrato): só quem tem a sessão "externo". */
export const comExterno = createMiddleware({ type: "function" })
  .middleware([exigirSessao])
  .server(async ({ next, context }) => {
    if (!context.usuario.perfis.includes("externo")) {
      const { semPermissao } = await import("@/lib/server/erros");
      throw semPermissao();
    }
    return next();
  });
