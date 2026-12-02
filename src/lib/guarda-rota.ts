import { redirect } from "@tanstack/react-router";
import { pode, type Acao } from "@/lib/perfis";

/**
 * Bloqueio de rota por perfil (conveniência de navegação). A proteção real
 * está nas server functions e no banco.
 */
export function exigirAcao(acao: Acao) {
  return ({ context }: { context: { sessao: { usuario: { perfis: string[] } | null } } }) => {
    if (!pode(context.sessao.usuario?.perfis, acao)) throw redirect({ to: "/acesso-negado" });
  };
}
