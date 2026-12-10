import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Pencil, Plus, Tags } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/campos";
import { CabecalhoPagina, Carregando, ErroCarregamento, Vazio } from "@/components/estados";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  listarCategorias,
  opcoesCategoria,
  ROTULO_TIPO,
  salvarCategoria,
  TIPOS_CATEGORIA,
  type Categoria,
  type TipoCategoria,
} from "@/lib/categorias.functions";
import { exigirAcao } from "@/lib/guarda-rota";
import { useUsuario } from "@/lib/usuario";

export const Route = createFileRoute("/_authenticated/cadastros/categorias")({
  beforeLoad: exigirAcao("financeiro.ler"),
  head: () => ({ meta: [{ title: "Categorias — Embrasca Financeiro" }] }),
  component: Categorias,
});

interface Formulario {
  id?: string;
  nome: string;
  tipo: TipoCategoria;
  conta_contabil_id: string;
  centro_custo_padrao_id: string;
  exige_documento_fiscal: boolean;
  ativa: boolean;
}

const VAZIO: Formulario = {
  nome: "",
  tipo: "despesa",
  conta_contabil_id: "",
  centro_custo_padrao_id: "",
  exige_documento_fiscal: true,
  ativa: true,
};

const SELECT =
  "h-9 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60";

function Categorias() {
  const listar = useServerFn(listarCategorias);
  const q = useQuery({ queryKey: ["categorias"], queryFn: () => listar() });
  const { pode } = useUsuario();
  const editavel = pode("categorias.editar");
  const [filtro, setFiltro] = useState<TipoCategoria | "">("");
  const [editando, setEditando] = useState<Formulario | null>(null);
  const lista = (q.data ?? []).filter((c) => !filtro || c.tipo === filtro);
  const pendentes = (q.data ?? []).filter((c) => c.ativa && !c.conta_contabil_id).length;

  return (
    <div className="space-y-6">
      <CabecalhoPagina
        titulo="Categorias"
        subtitulo="Como as receitas e despesas são classificadas. Cada categoria aponta para uma conta do plano de contas, usada nos lançamentos contábeis automáticos."
        icone={Tags}
        acoes={
          editavel && (
            <Button onClick={() => setEditando({ ...VAZIO })}>
              <Plus className="size-4 mr-1.5" /> Nova categoria
            </Button>
          )
        }
      />

      {pendentes > 0 && (
        <div className="rounded-2xl border border-warning/40 bg-warning/5 p-4 text-sm">
          <strong>{pendentes}</strong>{" "}
          {pendentes === 1 ? "categoria ativa está" : "categorias ativas estão"} sem conta contábil.
          Elas poderão ser usadas nos títulos depois que o contador indicar a conta de cada uma.
        </div>
      )}

      <div className="flex flex-wrap gap-1">
        <Button size="sm" variant={!filtro ? "default" : "outline"} onClick={() => setFiltro("")}>
          Todas
        </Button>
        {TIPOS_CATEGORIA.map((t) => (
          <Button
            key={t}
            size="sm"
            variant={filtro === t ? "default" : "outline"}
            onClick={() => setFiltro(t)}
          >
            {ROTULO_TIPO[t]}
          </Button>
        ))}
      </div>

      {q.isLoading && <Carregando />}
      {q.isError && <ErroCarregamento erro={q.error} tentarDeNovo={() => q.refetch()} />}
      {q.data && lista.length === 0 && (
        <Vazio
          titulo="Nenhuma categoria"
          descricao={editavel ? "Cadastre a primeira em “Nova categoria”." : undefined}
        />
      )}
      {lista.length > 0 && (
        <div className="rounded-2xl border border-border bg-card shadow-soft overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground border-b">
              <tr>
                <th className="text-left p-3">Categoria</th>
                <th className="text-left p-3">Tipo</th>
                <th className="text-left p-3">Conta contábil</th>
                <th className="text-left p-3">Centro de custo</th>
                <th className="text-left p-3">Nota fiscal</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody>
              {lista.map((c) => (
                <tr key={c.id} className={`border-t ${c.ativa ? "" : "opacity-50"}`}>
                  <td className="p-3 font-medium">
                    {c.nome}
                    {!c.ativa && (
                      <Badge variant="secondary" className="ml-2">
                        inativa
                      </Badge>
                    )}
                  </td>
                  <td className="p-3">{ROTULO_TIPO[c.tipo]}</td>
                  <td className="p-3">{c.conta ?? <Badge variant="outline">pendente</Badge>}</td>
                  <td className="p-3 text-muted-foreground">{c.centro_custo ?? "—"}</td>
                  <td className="p-3">{c.exige_documento_fiscal ? "Exige" : "Não exige"}</td>
                  <td className="p-3 text-right">
                    {editavel && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditando(paraFormulario(c))}
                      >
                        <Pencil className="size-4 mr-1" /> Editar
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editando && <DialogoCategoria inicial={editando} fechar={() => setEditando(null)} />}
    </div>
  );
}

function paraFormulario(c: Categoria): Formulario {
  return {
    id: c.id,
    nome: c.nome,
    tipo: c.tipo,
    conta_contabil_id: c.conta_contabil_id ?? "",
    centro_custo_padrao_id: c.centro_custo_padrao_id ?? "",
    exige_documento_fiscal: c.exige_documento_fiscal,
    ativa: c.ativa,
  };
}

function DialogoCategoria({ inicial, fechar }: { inicial: Formulario; fechar: () => void }) {
  const salvar = useServerFn(salvarCategoria);
  const opcoes = useServerFn(opcoesCategoria);
  const qo = useQuery({ queryKey: ["categorias-opcoes"], queryFn: () => opcoes() });
  const qc = useQueryClient();
  const [f, setF] = useState<Formulario>(inicial);
  const m = useMutation({
    mutationFn: () => salvar({ data: f }),
    onSuccess: async () => {
      toast.success(inicial.id ? "Categoria atualizada." : "Categoria cadastrada.");
      await qc.invalidateQueries({ queryKey: ["categorias"] });
      fechar();
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && fechar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{inicial.id ? "Editar categoria" : "Nova categoria"}</DialogTitle>
          <DialogDescription>
            Categorias não são excluídas: desmarque “Ativa” para parar de usar.
          </DialogDescription>
        </DialogHeader>
        <form
          id="form-categoria"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label="Nome" htmlFor="cat-nome">
            <Input
              id="cat-nome"
              value={f.nome}
              onChange={(e) => setF({ ...f, nome: e.target.value })}
              placeholder="Ex.: Energia elétrica"
              required
              minLength={2}
              maxLength={120}
            />
          </Field>
          <Field label="Tipo" htmlFor="cat-tipo">
            <select
              id="cat-tipo"
              className={SELECT}
              value={f.tipo}
              onChange={(e) => setF({ ...f, tipo: e.target.value as TipoCategoria })}
            >
              {TIPOS_CATEGORIA.map((t) => (
                <option key={t} value={t}>
                  {ROTULO_TIPO[t]}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Conta contábil"
            htmlFor="cat-conta"
            hint={
              qo.data && qo.data.contas.length === 0
                ? "O plano de contas ainda não foi cadastrado: deixe pendente; o contador indica depois."
                : "Conta analítica do plano de contas (de-para). Pode ficar pendente até o contador indicar."
            }
          >
            <select
              id="cat-conta"
              className={SELECT}
              value={f.conta_contabil_id}
              onChange={(e) => setF({ ...f, conta_contabil_id: e.target.value })}
              disabled={!qo.data || qo.data.contas.length === 0}
            >
              <option value="">Pendente (definir depois)</option>
              {qo.data?.contas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.rotulo}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Centro de custo padrão" htmlFor="cat-centro" hint="Opcional.">
            <select
              id="cat-centro"
              className={SELECT}
              value={f.centro_custo_padrao_id}
              onChange={(e) => setF({ ...f, centro_custo_padrao_id: e.target.value })}
              disabled={!qo.data || qo.data.centros.length === 0}
            >
              <option value="">Nenhum</option>
              {qo.data?.centros.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.rotulo}
                </option>
              ))}
            </select>
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={f.exige_documento_fiscal}
              onChange={(e) => setF({ ...f, exige_documento_fiscal: e.target.checked })}
            />
            Exige nota fiscal ou documento fiscal
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={f.ativa}
              onChange={(e) => setF({ ...f, ativa: e.target.checked })}
            />
            Ativa (aparece para uso nos lançamentos)
          </label>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={fechar} disabled={m.isPending}>
            Cancelar
          </Button>
          <Button type="submit" form="form-categoria" disabled={m.isPending}>
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
