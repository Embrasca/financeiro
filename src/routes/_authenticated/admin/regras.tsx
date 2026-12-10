import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Settings2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { CabecalhoPagina, Carregando, ErroCarregamento } from "@/components/estados";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatarDataHora } from "@/lib/dominio/formatos";
import { exigirAcao } from "@/lib/guarda-rota";
import { deTela, REGRAS, type DefinicaoRegra } from "@/lib/regras";
import { alterarRegra, listarRegras, type RegraAtual } from "@/lib/regras.functions";
import { useUsuario } from "@/lib/usuario";

export const Route = createFileRoute("/_authenticated/admin/regras")({
  beforeLoad: exigirAcao("admin.limites.ver"),
  head: () => ({ meta: [{ title: "Regras e limites — Embrasca Financeiro" }] }),
  component: Regras,
});

const GRUPOS = [
  {
    grupo: "aprovacao",
    titulo: "Aprovação de pagamentos",
    texto:
      "Quando um pagamento cai em qualquer uma destas regras, ele só pode ser baixado depois que um aprovador aprovar. Toda alteração aqui avisa o aprovador e a TI na hora.",
  },
  {
    grupo: "alerta",
    titulo: "Alertas",
    texto: "Situações que geram aviso no sino para os perfis responsáveis.",
  },
] as const;

function Regras() {
  const listar = useServerFn(listarRegras);
  const q = useQuery({ queryKey: ["regras"], queryFn: () => listar() });
  const { pode } = useUsuario();
  const editavel = pode("admin.editar");

  return (
    <div className="space-y-6">
      <CabecalhoPagina
        titulo="Regras e limites"
        subtitulo={
          editavel
            ? "Altere e salve cada regra. Todas as alterações ficam na auditoria."
            : "Somente leitura: apenas a TI altera estas regras."
        }
        icone={Settings2}
      />
      {q.isLoading && <Carregando />}
      {q.isError && <ErroCarregamento erro={q.error} tentarDeNovo={() => q.refetch()} />}
      {q.data &&
        GRUPOS.map((g) => (
          <section
            key={g.grupo}
            className="rounded-2xl border border-border bg-card p-6 shadow-soft space-y-4"
          >
            <div>
              <h2 className="font-display text-lg font-semibold">{g.titulo}</h2>
              <p className="text-sm text-muted-foreground">{g.texto}</p>
            </div>
            <div className="divide-y divide-border">
              {REGRAS.filter((r) => r.grupo === g.grupo).map((d) => (
                <LinhaRegra
                  // Recria a linha quando o valor salvo muda (campo volta formatado).
                  key={`${d.chave}:${q.data.find((r) => r.chave === d.chave)?.valor ?? ""}`}
                  definicao={d}
                  atual={q.data.find((r) => r.chave === d.chave)}
                  editavel={editavel}
                />
              ))}
            </div>
          </section>
        ))}
    </div>
  );
}

function LinhaRegra({
  definicao,
  atual,
  editavel,
}: {
  definicao: DefinicaoRegra;
  atual: RegraAtual | undefined;
  editavel: boolean;
}) {
  const alterar = useServerFn(alterarRegra);
  const qc = useQueryClient();
  const [texto, setTexto] = useState(atual?.valor ?? "");
  const [erro, setErro] = useState<string | null>(null);
  const mudou = texto.trim() !== (atual?.valor ?? "");

  const salvar = useMutation({
    mutationFn: () => alterar({ data: { chave: definicao.chave, valor: texto } }),
    onSuccess: async () => {
      toast.success(`${definicao.rotulo} atualizado.`);
      await qc.invalidateQueries({ queryKey: ["regras"] });
    },
    onError: (e) => toast.error(e.message),
  });

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    try {
      deTela(definicao.tipo, texto);
    } catch (falha) {
      setErro((falha as Error).message);
      return;
    }
    setErro(null);
    salvar.mutate();
  }

  return (
    <form onSubmit={enviar} className="py-4 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-start">
      <div className="space-y-1">
        <label htmlFor={definicao.chave} className="font-medium">
          {definicao.rotulo}
        </label>
        <p className="text-xs text-muted-foreground">{definicao.ajuda}</p>
        {atual?.alterado_em && (
          <p className="text-xs text-muted-foreground">
            Alterado em {formatarDataHora(atual.alterado_em)}
            {atual.alterado_por ? ` por ${atual.alterado_por}` : ""}.
          </p>
        )}
      </div>
      <div className="space-y-1 sm:w-64">
        <div className="flex gap-2">
          <Input
            id={definicao.chave}
            value={texto}
            onChange={(e) => {
              setTexto(e.target.value);
              setErro(null);
            }}
            disabled={!editavel || salvar.isPending}
            inputMode={definicao.tipo === "hora" ? "text" : "decimal"}
            className="tabular-nums"
            aria-invalid={!!erro}
          />
          {editavel && (
            <Button type="submit" disabled={!mudou || salvar.isPending}>
              <Check className="size-4 mr-1" /> Salvar
            </Button>
          )}
        </div>
        {erro && <p className="text-xs text-destructive">{erro}</p>}
      </div>
    </form>
  );
}
