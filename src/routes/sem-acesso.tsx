import { createFileRoute } from "@tanstack/react-router";
import { ShieldOff } from "lucide-react";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/sem-acesso")({
  head: () => ({ meta: [{ title: "Sem acesso — Embrasca Financeiro" }] }),
  component: SemAcesso,
});

function SemAcesso() {
  return (
    <div className="min-h-screen grid place-items-center px-4">
      <div className="max-w-md rounded-2xl border border-border bg-card p-8 shadow-soft text-center space-y-4">
        <ShieldOff className="mx-auto size-10 text-muted-foreground" />
        <h1 className="text-2xl font-display font-semibold tracking-tight">Sem acesso</h1>
        <p className="text-sm text-muted-foreground">
          Sua conta Microsoft foi reconhecida, mas ainda não tem um perfil no Sistema Financeiro
          (Financeiro, Aprovador, Contador ou TI). Peça à TI para liberar o seu acesso.
        </p>
        <Button asChild variant="outline">
          <a href="/entrar">Voltar ao login</a>
        </Button>
      </div>
    </div>
  );
}
