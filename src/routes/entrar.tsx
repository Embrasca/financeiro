import { createFileRoute, redirect } from "@tanstack/react-router";
import { AlertTriangle, ShieldCheck } from "lucide-react";
import { z } from "zod";
import logoUrl from "@/assets/logo.svg";
import { Button } from "@/components/ui/button";
import { ADMINISTRADOR, ROTULO_PERFIL, PERFIS } from "@/lib/perfis";
import { obterSessaoAtual, opcoesDeLogin } from "@/lib/sessao.functions";

const MENSAGENS: Record<string, string> = {
  falha: "Não foi possível concluir o login. Tente novamente.",
  cancelado: "O login foi cancelado ou recusado pela Microsoft.",
  configuracao: "O login ainda não está configurado neste ambiente. Avise a TI.",
  expirada: "Sua sessão expirou. Entre novamente.",
};

export const Route = createFileRoute("/entrar")({
  validateSearch: z.object({ erro: z.string().max(20).optional() }),
  head: () => ({ meta: [{ title: "Entrar — Embrasca Financeiro" }] }),
  beforeLoad: async () => {
    const s = await obterSessaoAtual();
    if (s.usuario) throw redirect({ to: "/" });
  },
  loader: () => opcoesDeLogin(),
  component: Entrar,
});

function Entrar() {
  const { erro } = Route.useSearch();
  const opcoes = Route.useLoaderData();
  return (
    <div className="min-h-screen grid place-items-center px-4">
      <div className="w-full max-w-md space-y-6">
        <div className="flex items-center gap-3 justify-center">
          <div className="size-14 shrink-0 rounded-2xl bg-white grid place-items-center shadow-sm ring-1 ring-black/5">
            <img src={logoUrl} alt="Embrasca" className="size-11" />
          </div>
          <div>
            <div className="font-display text-xl font-semibold tracking-tight">
              Embrasca Financeiro
            </div>
            <div className="text-[11px] text-muted-foreground uppercase tracking-widest">
              Lançamentos auditáveis
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-card p-8 shadow-soft space-y-5">
          <div>
            <h1 className="text-2xl font-display font-semibold tracking-tight">Entrar</h1>
            <p className="text-sm text-muted-foreground mt-1">
              Use sua conta Microsoft 365 da Embrasca. O acesso é liberado pelo administrador do
              sistema.
            </p>
          </div>

          {erro && MENSAGENS[erro] && (
            <div
              className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive flex gap-2"
              role="alert"
            >
              <AlertTriangle className="size-4 mt-0.5 shrink-0" /> {MENSAGENS[erro]}
            </div>
          )}

          <Button asChild size="lg" className="w-full" disabled={!opcoes.microsoftConfigurado}>
            <a href="/auth/microsoft">
              <svg aria-hidden viewBox="0 0 21 21" className="size-4 mr-2">
                <rect x="1" y="1" width="9" height="9" fill="#f25022" />
                <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
                <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
                <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
              </svg>
              Entrar com Microsoft
            </a>
          </Button>
          {!opcoes.microsoftConfigurado && (
            <p className="text-xs text-muted-foreground">
              Login Microsoft não configurado neste ambiente.
            </p>
          )}

          <div className="flex items-start gap-2 text-xs text-muted-foreground">
            <ShieldCheck className="size-4 shrink-0 text-success mt-px" />
            <p>
              Sem senha própria: entra quem tem conta Microsoft 365 da Embrasca <strong>e</strong>{" "}
              foi cadastrado no sistema.
            </p>
          </div>
        </div>

        {opcoes.loginDeTeste && (
          <form
            method="post"
            action="/auth/dev"
            className="rounded-2xl border-2 border-dashed border-warning bg-warning/10 p-6 space-y-3"
          >
            <div className="text-sm font-semibold">Login de teste (somente desenvolvimento)</div>
            <div className="grid grid-cols-2 gap-2">
              {PERFIS.map((p) => (
                <label key={p} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="perfil"
                    value={p}
                    className="size-4 accent-primary"
                  />{" "}
                  {ROTULO_PERFIL[p]}
                </label>
              ))}
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="perfil"
                  value={ADMINISTRADOR}
                  className="size-4 accent-primary"
                />{" "}
                Administrador
              </label>
            </div>
            <Button type="submit" variant="outline" className="w-full">
              Entrar como usuário de teste
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
