import { QueryCache, QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

function nonceDaRequisicao(): string | undefined {
  if (typeof window !== "undefined") return undefined;
  return (globalThis as { __nonceCsp?: () => string | undefined }).__nonceCsp?.();
}

export const getRouter = () => {
  const queryClient = new QueryClient({
    // Sessão expirada (401) em qualquer consulta → volta ao login.
    queryCache: new QueryCache({
      onError: (erro) => {
        if (typeof window !== "undefined" && erro.message.startsWith("Sua sessão expirou")) {
          window.location.assign("/entrar?erro=expirada");
        }
      },
    }),
    defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false } },
  });
  return createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
    ssr: { nonce: nonceDaRequisicao() },
  });
};
