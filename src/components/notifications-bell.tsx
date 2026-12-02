import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  contarAlertasNaoVistos,
  listarAlertas,
  marcarAlertaVisto,
  marcarTodosAlertasVistos,
} from "@/lib/alertas.functions";
import { formatarDataHora } from "@/lib/dominio/formatos";
import { cn } from "@/lib/utils";

const COR = { info: "bg-chart-2", atencao: "bg-warning", critico: "bg-destructive" } as const;

export function NotificationsBell() {
  const contar = useServerFn(contarAlertasNaoVistos);
  const listar = useServerFn(listarAlertas);
  const marcar = useServerFn(marcarAlertaVisto);
  const marcarTodos = useServerFn(marcarTodosAlertasVistos);
  const qc = useQueryClient();

  const total = useQuery({
    queryKey: ["alertas", "total"],
    queryFn: () => contar(),
    refetchInterval: 60_000,
  });
  const recentes = useQuery({
    queryKey: ["alertas", "recentes"],
    queryFn: () => listar({ data: { limite: 8 } }),
    refetchInterval: 60_000,
  });
  const atualizar = () => qc.invalidateQueries({ queryKey: ["alertas"] });
  const marcarUm = useMutation({
    mutationFn: (id: string) => marcar({ data: { id } }),
    onSuccess: atualizar,
  });
  const marcarTudo = useMutation({ mutationFn: () => marcarTodos(), onSuccess: atualizar });

  const naoVistos = total.data?.total ?? 0;
  const itens = recentes.data ?? [];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className="relative rounded-md hover:bg-accent p-2"
          aria-label={`Notificações (${naoVistos} não vistas)`}
        >
          <Bell className="size-5" />
          {naoVistos > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-destructive text-destructive-foreground text-[10px] font-semibold grid place-items-center tabular-nums">
              {naoVistos > 99 ? "99+" : naoVistos}
            </span>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-96 max-h-[70vh] overflow-y-auto">
        <DropdownMenuLabel className="flex items-center justify-between gap-2">
          <span>Notificações</span>
          <span className="flex gap-1">
            {naoVistos > 0 && (
              <Button
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-xs"
                onClick={() => marcarTudo.mutate()}
              >
                <CheckCheck className="size-3.5 mr-1" /> Marcar todas
              </Button>
            )}
            <Button asChild variant="ghost" size="sm" className="h-6 px-2 text-xs">
              <Link to="/alertas">Ver todas</Link>
            </Button>
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {itens.length === 0 && (
          <div className="px-3 py-6 text-center text-xs text-muted-foreground">
            Sem notificações.
          </div>
        )}
        {itens.map((n) => (
          <DropdownMenuItem
            key={n.id}
            className={cn("flex items-start gap-2", !n.visto && "bg-primary/5")}
            onSelect={(e) => {
              e.preventDefault();
              if (!n.visto) marcarUm.mutate(n.id);
            }}
          >
            <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", COR[n.severidade])} />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium truncate">{n.titulo}</div>
              {n.mensagem && (
                <div className="text-xs text-muted-foreground line-clamp-2">{n.mensagem}</div>
              )}
              <div className="text-[10px] text-muted-foreground data">
                {formatarDataHora(n.criado_em)}{" "}
                {n.visto ? "· visto" : "· clique para marcar como visto"}
              </div>
            </div>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
