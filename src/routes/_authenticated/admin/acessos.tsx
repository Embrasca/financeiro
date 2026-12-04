import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { KeyRound, RefreshCw } from "lucide-react";
import { useState } from "react";
import { CabecalhoPagina, Carregando, ErroCarregamento, Vazio } from "@/components/estados";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { explicarMotivo } from "@/lib/acessos";
import { listarAcessos, type EventoAcesso } from "@/lib/acessos.functions";
import { formatarDataHora } from "@/lib/dominio/formatos";
import { exigirAcao } from "@/lib/guarda-rota";
import { ROTULO_PERFIL, type Perfil } from "@/lib/perfis";

export const Route = createFileRoute("/_authenticated/admin/acessos")({
  beforeLoad: exigirAcao("auditoria.ver"),
  head: () => ({ meta: [{ title: "Acessos — Embrasca Financeiro" }] }),
  component: Acessos,
});

const ACAO: Record<
  EventoAcesso["acao"],
  { rotulo: string; variante: "default" | "secondary" | "destructive" | "outline" }
> = {
  login: { rotulo: "Entrou", variante: "default" },
  logout: { rotulo: "Saiu", variante: "secondary" },
  sessao_expirada: { rotulo: "Sessão expirou", variante: "secondary" },
  login_falha: { rotulo: "Falha no login", variante: "destructive" },
  acesso_negado: { rotulo: "Recusado", variante: "destructive" },
};

function Acessos() {
  const listar = useServerFn(listarAcessos);
  const [dias, setDias] = useState(7);
  const [somenteFalhas, setSomenteFalhas] = useState(false);
  const [busca, setBusca] = useState("");
  const q = useQuery({
    queryKey: ["acessos", dias, somenteFalhas, busca],
    queryFn: () => listar({ data: { dias, somenteFalhas, busca: busca || undefined } }),
  });

  return (
    <div className="space-y-6">
      <CabecalhoPagina
        titulo="Acessos"
        subtitulo="Cada entrada, saída e tentativa recusada no sistema, com o motivo."
        icone={KeyRound}
        acoes={
          <Button variant="outline" onClick={() => q.refetch()}>
            <RefreshCw className="size-4 mr-1.5" /> Atualizar
          </Button>
        }
      />

      <div className="rounded-2xl border border-border bg-card p-4 shadow-soft flex flex-wrap items-end gap-3">
        <label className="text-sm space-y-1">
          <span className="block text-xs uppercase tracking-wider text-muted-foreground">
            Busca
          </span>
          <Input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Nome, e-mail ou IP"
            className="w-64"
          />
        </label>
        <div className="flex gap-1">
          {[1, 7, 30, 90].map((d) => (
            <Button
              key={d}
              size="sm"
              variant={dias === d ? "default" : "outline"}
              onClick={() => setDias(d)}
            >
              {d === 1 ? "24 h" : `${d} dias`}
            </Button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={somenteFalhas}
            onChange={(e) => setSomenteFalhas(e.target.checked)}
          />
          Só falhas e recusas
        </label>
      </div>

      <p className="text-xs text-muted-foreground">
        Contas Microsoft <strong>de fora da Embrasca</strong> são barradas pela própria Microsoft e
        não chegam ao sistema: veja em Entra › Aplicativos empresariais › Embrasca Financeiro ›{" "}
        <em>Logs de entrada</em>. Contas da Embrasca sem cadastro aparecem aqui como{" "}
        <em>Recusado</em>.
      </p>

      {q.isLoading && <Carregando />}
      {q.isError && <ErroCarregamento erro={q.error} tentarDeNovo={() => q.refetch()} />}
      {q.data && q.data.length === 0 && <Vazio titulo="Nenhum acesso no período" />}
      {q.data && q.data.length > 0 && (
        <div className="rounded-2xl border border-border bg-card shadow-soft overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground border-b">
              <tr>
                <th className="text-left p-3">Quando</th>
                <th className="text-left p-3">Evento</th>
                <th className="text-left p-3">Pessoa</th>
                <th className="text-left p-3">Detalhe</th>
                <th className="text-left p-3">IP</th>
              </tr>
            </thead>
            <tbody>
              {q.data.map((e) => {
                const m = explicarMotivo(e.motivo);
                return (
                  <tr key={e.id} className="border-t align-top">
                    <td className="p-3 data">{formatarDataHora(e.criado_em)}</td>
                    <td className="p-3">
                      <Badge variant={ACAO[e.acao].variante}>{ACAO[e.acao].rotulo}</Badge>
                    </td>
                    <td className="p-3">
                      {e.usuario ? (
                        <>
                          <div className="font-medium">{e.usuario}</div>
                          <div className="text-xs text-muted-foreground">{e.email}</div>
                        </>
                      ) : (
                        <span className="text-muted-foreground">não identificada</span>
                      )}
                    </td>
                    <td className="p-3 max-w-md">
                      {m ? (
                        <>
                          <div>{m.texto}</div>
                          {m.acao && (
                            <div className="text-xs text-muted-foreground mt-0.5">
                              O que fazer: {m.acao}
                            </div>
                          )}
                        </>
                      ) : e.perfis?.length ? (
                        <span className="text-muted-foreground">
                          Perfis: {e.perfis.map((p) => ROTULO_PERFIL[p as Perfil] ?? p).join(", ")}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="p-3 data text-muted-foreground">{e.ip ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
