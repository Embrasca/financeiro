import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCheck, ShieldCheck } from "lucide-react";
import { CabecalhoPagina, Carregando, ErroCarregamento, Vazio } from "@/components/estados";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  listarAlertas,
  marcarAlertaVisto,
  marcarTodosAlertasVistos,
} from "@/lib/alertas.functions";
import { formatarDataHora } from "@/lib/dominio/formatos";

export const Route = createFileRoute("/_authenticated/alertas")({
  head: () => ({ meta: [{ title: "Alertas — Embrasca Financeiro" }] }),
  component: Alertas,
});

const SEVERIDADE = {
  info: { rotulo: "Informativo", variante: "info" },
  atencao: { rotulo: "Atenção", variante: "aviso" },
  critico: { rotulo: "Crítico", variante: "perigo" },
} as const;

function Alertas() {
  const listar = useServerFn(listarAlertas);
  const marcar = useServerFn(marcarAlertaVisto);
  const marcarTodos = useServerFn(marcarTodosAlertasVistos);
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["alertas", "todos"],
    queryFn: () => listar({ data: { limite: 200 } }),
  });
  const atualizar = () => qc.invalidateQueries({ queryKey: ["alertas"] });
  const um = useMutation({
    mutationFn: (id: string) => marcar({ data: { id } }),
    onSuccess: atualizar,
  });
  const todos = useMutation({ mutationFn: () => marcarTodos(), onSuccess: atualizar });

  return (
    <div className="space-y-6">
      <CabecalhoPagina
        titulo="Alertas"
        subtitulo="Ocorrências que exigem atenção: dados bancários, aprovações, reaberturas, falhas."
        icone={ShieldCheck}
        acoes={
          <Button variant="outline" onClick={() => todos.mutate()} disabled={todos.isPending}>
            <CheckCheck className="size-4 mr-1.5" /> Marcar todos como vistos
          </Button>
        }
      />
      {q.isLoading && <Carregando />}
      {q.isError && <ErroCarregamento erro={q.error} tentarDeNovo={() => q.refetch()} />}
      {q.data && q.data.length === 0 && (
        <Vazio titulo="Nenhum alerta" descricao="Tudo tranquilo por aqui." />
      )}
      {q.data && q.data.length > 0 && (
        <div className="rounded-2xl border border-border bg-card shadow-soft divide-y divide-border">
          {q.data.map((a) => (
            <div
              key={a.id}
              className={`p-4 flex items-start gap-4 ${a.visto ? "" : "bg-primary/5"}`}
            >
              <Badge
                variant={SEVERIDADE[a.severidade].variante}
                className={`shrink-0 ${a.severidade === "critico" && !a.visto ? "pulso-perigo" : ""}`}
              >
                {SEVERIDADE[a.severidade].rotulo}
              </Badge>
              <div className="flex-1 min-w-0">
                <div className="font-medium">{a.titulo}</div>
                {a.mensagem && (
                  <div className="text-sm text-muted-foreground break-words">{a.mensagem}</div>
                )}
                <div className="text-xs text-muted-foreground data mt-1">
                  {formatarDataHora(a.criado_em)}
                </div>
              </div>
              {a.visto ? (
                <span className="text-xs text-muted-foreground">Visto</span>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => um.mutate(a.id)}>
                  Marcar como visto
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
