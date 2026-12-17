import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Briefcase } from "lucide-react";
import { Carregando, ErroCarregamento } from "@/components/estados";
import { formatarData } from "@/lib/dominio/formatos";
import { meusContratos } from "@/lib/externo.functions";

export const Route = createFileRoute("/_authenticated/externo/")({
  head: () => ({ meta: [{ title: "Meus contratos — Embrasca" }] }),
  component: MeusContratos,
});

function MeusContratos() {
  const listar = useServerFn(meusContratos);
  const q = useQuery({ queryKey: ["externo", "contratos"], queryFn: () => listar() });
  if (q.isPending) return <Carregando />;
  if (q.isError) return <ErroCarregamento erro={q.error} tentarDeNovo={() => q.refetch()} />;
  return (
    <>
      <div>
        <h1 className="text-3xl font-display font-semibold tracking-tight">Meus contratos</h1>
        <p className="text-muted-foreground mt-1">Contratos que a Embrasca liberou para você.</p>
      </div>
      {q.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum contrato liberado no momento.</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {q.data.map((c) => (
            <Link
              key={c.id}
              to="/externo/$id"
              params={{ id: c.id }}
              className="rounded-2xl border border-border bg-card p-5 shadow-soft hover:border-primary/50 transition-colors"
            >
              <Briefcase className="size-5 text-primary mb-3" />
              <div className="font-display font-semibold">
                {c.cliente} · {c.nome}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {c.numero ? `Nº ${c.numero} · ` : ""}
                {formatarData(c.inicio)} → {c.fim ? formatarData(c.fim) : "sem fim"}
              </div>
              <div className="mt-2 text-xs text-muted-foreground">
                Seu acesso vale até {formatarData(c.valido_ate)}
              </div>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
