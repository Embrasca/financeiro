import { createFileRoute } from "@tanstack/react-router";
import { ShieldOff } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";

const MENSAGENS: Record<string, string> = {
  nao_cadastrado:
    "Sua conta Microsoft da Embrasca foi reconhecida, mas você ainda não foi cadastrado no Sistema Financeiro. Peça ao administrador para criar o seu acesso com este e-mail.",
  outra_conta:
    "O e-mail da sua conta já está ligado a outra conta Microsoft no Sistema Financeiro. Peça ao administrador para desvincular a conta antiga.",
  inativo: "O seu acesso ao Sistema Financeiro está desativado. Fale com o administrador.",
  acesso_encerrado:
    "Seu acesso externo a contratos foi encerrado ou venceu. Fale com a Embrasca para renovar.",
  sem_perfil:
    "Você está cadastrado, mas sem nenhum perfil (Financeiro, Aprovador, Contador ou TI). Peça ao administrador para definir o seu perfil.",
};

export const Route = createFileRoute("/sem-acesso")({
  validateSearch: z.object({ motivo: z.string().max(30).optional() }),
  head: () => ({ meta: [{ title: "Sem acesso — Embrasca Financeiro" }] }),
  component: SemAcesso,
});

function SemAcesso() {
  const { motivo } = Route.useSearch();
  return (
    <div className="min-h-screen grid place-items-center px-4">
      <div className="max-w-md rounded-2xl border border-border bg-card p-8 shadow-soft text-center space-y-4">
        <ShieldOff className="mx-auto size-10 text-muted-foreground" />
        <h1 className="text-2xl font-display font-semibold tracking-tight">Sem acesso</h1>
        <p className="text-sm text-muted-foreground">
          {(motivo && MENSAGENS[motivo]) ?? MENSAGENS.nao_cadastrado}
        </p>
        <Button asChild variant="outline">
          <a href="/entrar">Voltar ao login</a>
        </Button>
      </div>
    </div>
  );
}
