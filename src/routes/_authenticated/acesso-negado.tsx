import { createFileRoute, Link } from "@tanstack/react-router";
import { ShieldOff } from "lucide-react";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/acesso-negado")({
  head: () => ({ meta: [{ title: "Acesso negado — Embrasca Financeiro" }] }),
  component: () => (
    <div className="rounded-2xl border border-border bg-card p-8 shadow-soft text-center space-y-3 max-w-lg mx-auto">
      <ShieldOff className="mx-auto size-10 text-muted-foreground" />
      <h1 className="text-xl font-display font-semibold">Acesso negado</h1>
      <p className="text-sm text-muted-foreground">Seu perfil não permite acessar esta área.</p>
      <Button asChild variant="outline">
        <Link to="/">Voltar ao painel</Link>
      </Button>
    </div>
  ),
});
