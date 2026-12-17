import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { ShellExterno } from "@/components/shell-externo";
import { CompetenciaProvider } from "@/lib/competencia-context";
import { obterSessaoAtual } from "@/lib/sessao.functions";

export const Route = createFileRoute("/_authenticated")({
  beforeLoad: async ({ context, location }) => {
    const sessao = await context.queryClient.fetchQuery({
      queryKey: ["sessao"],
      queryFn: () => obterSessaoAtual(),
      staleTime: 60_000,
    });
    if (!sessao.usuario) throw redirect({ to: "/entrar" });
    // Convidado de contrato: só enxerga a área /externo.
    const externo = sessao.usuario.perfis.includes("externo");
    const emExterno = location.pathname === "/externo" || location.pathname.startsWith("/externo/");
    if (externo && !emExterno) throw redirect({ to: "/externo" });
    if (!externo && emExterno) throw redirect({ to: "/" });
    return { sessao };
  },
  component: Camada,
});

function Camada() {
  const { sessao } = Route.useRouteContext();
  if (sessao.usuario!.perfis.includes("externo")) {
    return (
      <ShellExterno nome={sessao.usuario!.nome}>
        <Outlet />
      </ShellExterno>
    );
  }
  return (
    <CompetenciaProvider>
      <AppShell>
        <Outlet />
      </AppShell>
    </CompetenciaProvider>
  );
}
