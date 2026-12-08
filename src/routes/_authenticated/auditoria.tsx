import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { RefreshCw, ScrollText } from "lucide-react";
import { useState } from "react";
import { CabecalhoPagina, Carregando, ErroCarregamento, Vazio } from "@/components/estados";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ENTIDADES_AUDITADAS,
  listarAuditoria,
  type EntidadeAuditada,
  type Mudanca,
} from "@/lib/auditoria.functions";
import { formatarDataHora } from "@/lib/dominio/formatos";
import { exigirAcao } from "@/lib/guarda-rota";

export const Route = createFileRoute("/_authenticated/auditoria")({
  beforeLoad: exigirAcao("auditoria.ver"),
  head: () => ({ meta: [{ title: "Auditoria — Embrasca Financeiro" }] }),
  component: Auditoria,
});

const ACAO: Record<string, { rotulo: string; variante: "default" | "secondary" | "outline" }> = {
  inclusao: { rotulo: "Inclusão", variante: "default" },
  alteracao: { rotulo: "Alteração", variante: "secondary" },
};

const valor = (v: string | null) => v ?? "—";

function Mudancas({ acao, mudancas }: { acao: string; mudancas: Mudanca[] }) {
  if (mudancas.length === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <ul className="space-y-0.5">
      {mudancas.map((m) => (
        <li key={m.campo} className="break-words">
          <span className="text-muted-foreground">{m.campo}:</span>{" "}
          {acao === "alteracao" && (
            <>
              <span className="line-through text-muted-foreground">{valor(m.antes)}</span> →{" "}
            </>
          )}
          <span>{valor(m.depois)}</span>
        </li>
      ))}
    </ul>
  );
}

function Auditoria() {
  const listar = useServerFn(listarAuditoria);
  const [dias, setDias] = useState(7);
  const [entidade, setEntidade] = useState<EntidadeAuditada | "">("");
  const [busca, setBusca] = useState("");
  const q = useQuery({
    queryKey: ["auditoria", dias, entidade, busca],
    queryFn: () =>
      listar({ data: { dias, entidade: entidade || undefined, busca: busca || undefined } }),
  });

  return (
    <div className="space-y-6">
      <CabecalhoPagina
        titulo="Auditoria"
        subtitulo="Toda inclusão e alteração, com quem fez, quando, de onde e o que mudou. Registros imutáveis."
        icone={ScrollText}
        acoes={
          <Button variant="outline" onClick={() => q.refetch()}>
            <RefreshCw className="size-4 mr-1.5" /> Atualizar
          </Button>
        }
      />

      <div className="rounded-2xl border border-border bg-card p-4 shadow-soft flex flex-wrap items-end gap-3">
        <label className="text-sm space-y-1">
          <span className="block text-xs uppercase tracking-wider text-muted-foreground">
            Cadastro / tabela
          </span>
          <select
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            value={entidade}
            onChange={(e) => setEntidade(e.target.value as EntidadeAuditada | "")}
          >
            <option value="">Todos</option>
            {Object.entries(ENTIDADES_AUDITADAS).map(([v, r]) => (
              <option key={v} value={v}>
                {r}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm space-y-1">
          <span className="block text-xs uppercase tracking-wider text-muted-foreground">
            Pessoa
          </span>
          <Input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Nome, e-mail ou IP"
            className="w-64"
          />
        </label>
        <div className="flex gap-1">
          {[1, 7, 30, 90, 365].map((d) => (
            <Button
              key={d}
              size="sm"
              variant={dias === d ? "default" : "outline"}
              onClick={() => setDias(d)}
            >
              {d === 1 ? "24 h" : d === 365 ? "1 ano" : `${d} dias`}
            </Button>
          ))}
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        Entradas e saídas do sistema ficam em <em>Acessos (logins)</em>. Exclusões não existem: a
        correção de um lançamento é sempre um estorno, que também aparece aqui. Mostra até 300
        registros; use os filtros para refinar.
      </p>

      {q.isLoading && <Carregando />}
      {q.isError && <ErroCarregamento erro={q.error} tentarDeNovo={() => q.refetch()} />}
      {q.data && q.data.length === 0 && <Vazio titulo="Nenhum registro no período" />}
      {q.data && q.data.length > 0 && (
        <div className="rounded-2xl border border-border bg-card shadow-soft overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground border-b">
              <tr>
                <th className="text-left p-3">Quando</th>
                <th className="text-left p-3">Ação</th>
                <th className="text-left p-3">Onde</th>
                <th className="text-left p-3">Quem</th>
                <th className="text-left p-3">O que mudou</th>
                <th className="text-left p-3">IP</th>
              </tr>
            </thead>
            <tbody>
              {q.data.map((e) => (
                <tr key={e.id} className="border-t align-top">
                  <td className="p-3 data whitespace-nowrap">{formatarDataHora(e.criado_em)}</td>
                  <td className="p-3">
                    <Badge variant={ACAO[e.acao]?.variante ?? "outline"}>
                      {ACAO[e.acao]?.rotulo ?? e.acao}
                    </Badge>
                  </td>
                  <td className="p-3">
                    <div>{ENTIDADES_AUDITADAS[e.entidade as EntidadeAuditada] ?? e.entidade}</div>
                    {e.entidade_id && (
                      <div className="text-xs text-muted-foreground data">
                        {e.entidade_id.slice(0, 8)}
                      </div>
                    )}
                  </td>
                  <td className="p-3">
                    {e.usuario ? (
                      <>
                        <div className="font-medium">{e.usuario}</div>
                        <div className="text-xs text-muted-foreground">{e.email}</div>
                      </>
                    ) : (
                      <span className="text-muted-foreground">Sistema / dono do banco</span>
                    )}
                  </td>
                  <td className="p-3 max-w-xl text-xs">
                    <Mudancas acao={e.acao} mudancas={e.mudancas} />
                  </td>
                  <td className="p-3 data text-muted-foreground">{e.ip ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
