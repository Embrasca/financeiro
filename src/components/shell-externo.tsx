import { Link } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Moldura simples do convidado: sem o menu do sistema, só o nome e o botão de sair. */
export function ShellExterno({ nome, children }: { nome: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3">
          <Link to="/externo" className="font-display text-lg font-semibold tracking-tight">
            Embrasca · Meus contratos
          </Link>
          <div className="flex items-center gap-3 text-sm text-muted-foreground">
            <span className="hidden sm:inline">{nome}</span>
            <form method="post" action="/auth/sair">
              <Button type="submit" variant="outline" size="sm">
                <LogOut className="size-4 mr-1" /> Sair
              </Button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8">{children}</main>
    </div>
  );
}
