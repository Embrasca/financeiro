import { useRouteContext } from "@tanstack/react-router";
import { pode, type Acao } from "@/lib/perfis";

/** Usuário da sessão (vem do servidor, sem tokens). Só use dentro de /_authenticated. */
export function useUsuario() {
  const { sessao } = useRouteContext({ from: "/_authenticated" });
  const usuario = sessao.usuario!;
  return {
    ...usuario,
    ambiente: sessao.ambiente,
    pode: (acao: Acao) => pode(usuario.perfis, acao),
  };
}
