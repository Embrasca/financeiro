import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { CompetenciaProvider } from "@/lib/competencia-context";
import { obterSessaoAtual } from "@/lib/sessao.functions";

export const Route = createFileRoute("/_authenticated")({
  beforeLoad: async ({ context }) => {
    const sessao = await context.queryClient.fetchQuery({
      queryKey: ["sessao"],
      queryFn: () => obterSessaoAtual(),
      staleTime: 60_000,
    });
    if (!sessao.usuario) throw redirect({ to: "/entrar" });
    return { sessao };
  },
  component: () => (
    <CompetenciaProvider>
      <AppShell>
        <Outlet />
      </AppShell>
    </CompetenciaProvider>
  ),
});
