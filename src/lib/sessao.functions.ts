import { createServerFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { ambiente, devLoginHabilitado } from "@/lib/server/env.server";
import { COOKIE_SESSAO, validarSessao } from "@/lib/server/sessao.server";

/** Sessão atual para o cliente (sem tokens): usuário, perfis e ambiente. */
export const obterSessaoAtual = createServerFn({ method: "GET" }).handler(async () => {
  const sessao = await validarSessao(getCookie(COOKIE_SESSAO)).catch(() => null);
  const a = ambiente();
  return {
    usuario: sessao?.usuario ?? null,
    ambiente: a.AMBIENTE,
  };
});

/** Opções da tela de login (o login de teste só aparece em desenvolvimento). */
export const opcoesDeLogin = createServerFn({ method: "GET" }).handler(async () => {
  const a = ambiente();
  return {
    microsoftConfigurado: !!(
      a.ENTRA_TENANT_ID &&
      a.ENTRA_CLIENT_ID &&
      a.ENTRA_CLIENT_SECRET &&
      a.ENTRA_REDIRECT_URI
    ),
    loginDeTeste: devLoginHabilitado(),
    ambiente: a.AMBIENTE,
  };
});
