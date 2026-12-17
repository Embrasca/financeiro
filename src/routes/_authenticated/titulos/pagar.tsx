import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  CalendarClock,
  CircleDollarSign,
  FileUp,
  HelpCircle,
  Pencil,
  Plus,
  Receipt,
  X,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/campos";
import { CabecalhoPagina, Carregando, ErroCarregamento, Vazio } from "@/components/estados";
import { ComboSelect } from "@/components/combo-select";
import { ImportarContas } from "@/components/importar-contas";
import { KpiCard } from "@/components/kpi-card";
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
import { useCompetencia } from "@/lib/competencia-context";
import { rotuloCompetencia } from "@/lib/dominio/competencia";
import { deBanco, deTexto, formatar } from "@/lib/dominio/dinheiro";
import { formatarData } from "@/lib/dominio/formatos";
import { exigirAcao } from "@/lib/guarda-rota";
import {
  cancelarTituloPagar,
  criarCategoriaRapida,
  criarCentroRapido,
  criarFornecedorRapido,
  listarTitulosPagar,
  opcoesTituloPagar,
  salvarTituloPagar,
  type SituacaoTitulo,
  type Titulo,
} from "@/lib/titulos.functions";
import { apagarRascunho, guardarRascunho, lerRascunho, useAvisoAoSair } from "@/lib/rascunho";
import { useUsuario } from "@/lib/usuario";

export const Route = createFileRoute("/_authenticated/titulos/pagar")({
  beforeLoad: exigirAcao("financeiro.ler"),
  head: () => ({ meta: [{ title: "Contas a pagar — Embrasca Financeiro" }] }),
  component: ContasAPagar,
});

type Filtro = "abertas" | "vencida" | "paga" | "cancelada" | "todas";
const FILTROS: { id: Filtro; rotulo: string }[] = [
  { id: "abertas", rotulo: "Em aberto" },
  { id: "vencida", rotulo: "Vencidas" },
  { id: "paga", rotulo: "Pagas" },
  { id: "cancelada", rotulo: "Canceladas" },
  { id: "todas", rotulo: "Todas" },
];

const SITUACAO: Record<
  SituacaoTitulo,
  { rotulo: string; variante: "info" | "perigo" | "sucesso" | "secondary" }
> = {
  prevista: { rotulo: "A vencer", variante: "info" },
  vencida: { rotulo: "Vencida", variante: "perigo" },
  paga: { rotulo: "Paga", variante: "sucesso" },
  cancelada: { rotulo: "Cancelada", variante: "secondary" },
};

interface Formulario {
  id?: string;
  parceiro_id: string;
  descricao: string;
  numero_documento: string;
  categoria_id: string;
  centro_custo_id: string;
  vencimento: string;
  valor: string;
  valor_a_definir: boolean;
}

const VAZIO: Formulario = {
  parceiro_id: "",
  descricao: "",
  numero_documento: "",
  categoria_id: "",
  centro_custo_id: "",
  vencimento: "",
  valor: "",
  valor_a_definir: false,
};

const centavos = (t: Titulo) => deBanco(t.valor_bruto);

/** Opções dos seletores e os "+ Adicionar novo" (fornecedor, categoria, centro de custo). */
function useOpcoes() {
  const opcoes = useServerFn(opcoesTituloPagar);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["titulos-opcoes"], queryFn: () => opcoes() });
  const novoFornecedor = useServerFn(criarFornecedorRapido);
  const novaCategoria = useServerFn(criarCategoriaRapida);
  const novoCentro = useServerFn(criarCentroRapido);
  const recarregar = () => qc.invalidateQueries({ queryKey: ["titulos-opcoes"] });
  const tentar = async (fn: () => Promise<string>) => {
    try {
      return await fn();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível cadastrar.");
      return null;
    }
  };
  return {
    dados: q.data,
    criarFornecedor: (nome: string) =>
      tentar(async () => {
        const r = await novoFornecedor({ data: { nome } });
        await recarregar();
        toast.success(
          r.existia
            ? `“${r.nome}” já existia: foi escolhido.`
            : `Fornecedor “${r.nome}” cadastrado. Complete o CPF/CNPJ em Clientes e fornecedores.`,
        );
        return r.id;
      }),
    criarCategoria: (nome: string) =>
      tentar(async () => {
        const r = await novaCategoria({ data: { nome } });
        await recarregar();
        toast.success(
          r.existia
            ? `“${r.nome}” já existia: foi escolhida.`
            : `Categoria “${r.nome}” criada, pendente de conta contábil.`,
        );
        return r.id;
      }),
    criarCentro: (nome: string) =>
      tentar(async () => {
        const r = await novoCentro({ data: { nome } });
        await recarregar();
        toast.success(`Centro de custo “${r.rotulo}” criado.`);
        return r.id;
      }),
  };
}

function ContasAPagar() {
  const listar = useServerFn(listarTitulosPagar);
  const q = useQuery({ queryKey: ["titulos", "pagar"], queryFn: () => listar() });
  const { pode } = useUsuario();
  const editavel = pode("titulos.editar");
  const { competencia } = useCompetencia();
  const [filtro, setFiltro] = useState<Filtro>("abertas");
  const [todosOsMeses, setTodosOsMeses] = useState(false);
  const [editando, setEditando] = useState<Formulario | null>(null);
  const [cancelando, setCancelando] = useState<Titulo | null>(null);
  const [importando, setImportando] = useState(false);
  const op = useOpcoes();
  const salvarFn = useServerFn(salvarTituloPagar);
  const qc = useQueryClient();

  /** Edição direto na linha: grava na hora e oferece "Desfazer" (volta ao valor anterior). */
  async function alterar(t: Titulo, mudanca: Partial<Formulario>, rotulo: string) {
    const antes = paraFormulario(t);
    try {
      await salvarFn({ data: { ...antes, ...mudanca } });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
      return;
    }
    await qc.invalidateQueries({ queryKey: ["titulos"] });
    toast.success(`${rotulo} atualizado.`, {
      action: {
        label: "Desfazer",
        onClick: async () => {
          try {
            await salvarFn({ data: antes });
            await qc.invalidateQueries({ queryKey: ["titulos"] });
            toast.success("Alteração desfeita.");
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "Não foi possível desfazer.");
          }
        },
      },
    });
  }

  const doMes = (q.data ?? []).filter((t) => todosOsMeses || t.competencia === competencia);
  const lista = doMes.filter((t) =>
    filtro === "todas"
      ? true
      : filtro === "abertas"
        ? t.situacao === "prevista" || t.situacao === "vencida"
        : t.situacao === filtro,
  );
  const soma = (xs: Titulo[]) => xs.reduce((a, t) => a + centavos(t), 0);
  const podeEditar = (t: Titulo) => editavel && t.situacao_gravada === "prevista";
  const abertas = doMes.filter((t) => t.situacao === "prevista" || t.situacao === "vencida");
  const vencidas = doMes.filter((t) => t.situacao === "vencida");
  const aVencer = doMes.filter((t) => t.situacao === "prevista");
  const aDefinir = abertas.filter((t) => t.valor_a_definir);
  const contagem = (f: Filtro) =>
    f === "todas"
      ? doMes.length
      : f === "abertas"
        ? abertas.length
        : doMes.filter((t) => t.situacao === f).length;

  return (
    <div className="space-y-6">
      <CabecalhoPagina
        titulo="Contas a pagar"
        subtitulo={
          todosOsMeses
            ? "Todas as competências."
            : `Competência ${rotuloCompetencia(competencia)} (muda no seletor do topo).`
        }
        icone={Receipt}
        acoes={
          editavel && (
            <>
              <Button variant="outline" onClick={() => setImportando(true)}>
                <FileUp className="size-4 mr-1.5" /> Importar planilha
              </Button>
              <Button onClick={() => setEditando({ ...VAZIO })}>
                <Plus className="size-4 mr-1.5" /> Nova conta
              </Button>
            </>
          )
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Total em aberto"
          value={formatar(soma(abertas))}
          icon={CircleDollarSign}
          caption={`${abertas.length} contas`}
        />
        <KpiCard
          label="Vencidas"
          value={formatar(soma(vencidas))}
          icon={AlertTriangle}
          accent="warning"
          caption={`${vencidas.length} contas`}
        />
        <KpiCard
          label="A vencer"
          value={formatar(soma(aVencer))}
          icon={CalendarClock}
          accent="info"
          caption={`${aVencer.length} contas`}
        />
        <KpiCard
          label="Valor a definir"
          value={String(aDefinir.length)}
          icon={HelpCircle}
          accent="success"
          caption="contas sem valor ainda"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {FILTROS.map((f) => (
          <Button
            key={f.id}
            size="sm"
            variant={filtro === f.id ? "default" : "outline"}
            onClick={() => setFiltro(f.id)}
          >
            {f.rotulo} <span className="ml-1.5 opacity-70 num">{contagem(f.id)}</span>
          </Button>
        ))}
        <label className="ml-auto flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={todosOsMeses}
            onChange={(e) => setTodosOsMeses(e.target.checked)}
          />
          Ver todos os meses
        </label>
      </div>

      {q.isLoading && <Carregando />}
      {q.isError && <ErroCarregamento erro={q.error} tentarDeNovo={() => q.refetch()} />}
      {q.data && lista.length === 0 && (
        <Vazio
          titulo="Nenhuma conta aqui"
          descricao={
            editavel
              ? "Use “Nova conta” ou “Importar planilha” para cadastrar as contas do mês."
              : undefined
          }
        />
      )}
      {lista.length > 0 && (
        <div className="rounded-2xl border border-border bg-card shadow-soft overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground border-b">
              <tr>
                <th className="text-left p-3">Vencimento</th>
                <th className="text-left p-3">Fornecedor e descrição</th>
                <th className="text-left p-3">Categoria</th>
                <th className="text-right p-3">Valor</th>
                <th className="text-left p-3">Situação</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody>
              {lista.map((t) => {
                const s = SITUACAO[t.situacao];
                return (
                  <tr key={t.id} className="border-t">
                    <td className="p-3 data">
                      {podeEditar(t) ? (
                        <TextoEditavel
                          tipo="date"
                          valor={t.vencimento}
                          exibir={formatarData(t.vencimento)}
                          aoSalvar={(v) =>
                            v && v !== t.vencimento && alterar(t, { vencimento: v }, "Vencimento")
                          }
                        />
                      ) : (
                        formatarData(t.vencimento)
                      )}
                    </td>
                    <td className="p-3">
                      {podeEditar(t) ? (
                        <ComboSelect
                          valor={t.parceiro_id}
                          opcoes={op.dados?.parceiros ?? [{ id: t.parceiro_id, nome: t.parceiro }]}
                          aoEscolher={(v) =>
                            v !== t.parceiro_id && alterar(t, { parceiro_id: v }, "Fornecedor")
                          }
                          aoCriar={op.criarFornecedor}
                          rotuloCriar="Adicionar fornecedor"
                          className="h-7 border-transparent bg-transparent px-1 font-medium hover:border-input"
                        />
                      ) : (
                        <div className="font-medium">{t.parceiro}</div>
                      )}
                      <div className="text-xs text-muted-foreground px-1">
                        {t.descricao}
                        {t.numero_documento && ` · doc. ${t.numero_documento}`}
                      </div>
                    </td>
                    <td className="p-3 text-muted-foreground">
                      {podeEditar(t) ? (
                        <ComboSelect
                          valor={t.categoria_id}
                          opcoes={
                            op.dados?.categorias ?? [{ id: t.categoria_id, nome: t.categoria }]
                          }
                          aoEscolher={(v) =>
                            v !== t.categoria_id && alterar(t, { categoria_id: v }, "Categoria")
                          }
                          aoCriar={op.criarCategoria}
                          rotuloCriar="Adicionar categoria"
                          className="h-7 border-transparent bg-transparent px-1 hover:border-input"
                        />
                      ) : (
                        t.categoria
                      )}
                    </td>
                    <td className="p-3 num">
                      {podeEditar(t) ? (
                        <TextoEditavel
                          tipo="text"
                          valor={t.valor_a_definir ? "" : paraFormulario(t).valor}
                          exibir={
                            t.valor_a_definir ? (
                              <Badge variant="aviso">a definir</Badge>
                            ) : (
                              formatar(centavos(t))
                            )
                          }
                          alinhar="right"
                          aoSalvar={(v) => {
                            const limpo = v.trim();
                            if (!limpo) return;
                            try {
                              deTexto(limpo);
                            } catch {
                              toast.error("Valor inválido. Use o formato 1.234,56.");
                              return;
                            }
                            return alterar(t, { valor: limpo, valor_a_definir: false }, "Valor");
                          }}
                        />
                      ) : t.valor_a_definir ? (
                        <Badge variant="aviso">a definir</Badge>
                      ) : (
                        formatar(centavos(t))
                      )}
                    </td>
                    <td className="p-3">
                      <Badge
                        variant={s.variante}
                        className={t.situacao === "vencida" ? "pulso-perigo" : ""}
                      >
                        {s.rotulo}
                        {t.situacao === "vencida" && ` · ${t.dias_atraso}d`}
                      </Badge>
                      {t.situacao === "cancelada" && t.motivo_cancelamento && (
                        <div className="text-xs text-muted-foreground mt-1">
                          {t.motivo_cancelamento}
                        </div>
                      )}
                    </td>
                    <td className="p-3 text-right whitespace-nowrap">
                      {editavel && t.situacao_gravada === "prevista" && (
                        <>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setEditando(paraFormulario(t))}
                          >
                            <Pencil className="size-4 mr-1" /> Editar
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setCancelando(t)}>
                            <X className="size-4 mr-1" /> Cancelar
                          </Button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {editando && <DialogoConta inicial={editando} fechar={() => setEditando(null)} />}
      {cancelando && <DialogoCancelar titulo={cancelando} fechar={() => setCancelando(null)} />}
      {importando && (
        <ImportarContas competencia={competencia} fechar={() => setImportando(false)} />
      )}
    </div>
  );
}

/** Texto que vira campo ao clicar: Enter ou sair do campo grava, Esc cancela. */
function TextoEditavel({
  tipo,
  valor,
  exibir,
  alinhar,
  aoSalvar,
}: {
  tipo: "date" | "text";
  valor: string;
  exibir: React.ReactNode;
  alinhar?: "right";
  aoSalvar: (v: string) => unknown;
}) {
  const [editando, setEditando] = useState(false);
  const [v, setV] = useState(valor);
  if (!editando)
    return (
      <button
        type="button"
        title="Clique para editar"
        className={`rounded px-1 py-0.5 hover:bg-accent ${alinhar === "right" ? "text-right w-full" : "text-left"}`}
        onClick={() => {
          setV(valor);
          setEditando(true);
        }}
      >
        {exibir}
      </button>
    );
  const concluir = () => {
    setEditando(false);
    if (v !== valor) void aoSalvar(v);
  };
  return (
    <Input
      autoFocus
      type={tipo}
      value={v}
      inputMode={tipo === "text" ? "decimal" : undefined}
      className={`h-8 w-36 ${alinhar === "right" ? "ml-auto text-right num" : ""}`}
      onChange={(e) => setV(e.target.value)}
      onBlur={concluir}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          setV(valor);
          setEditando(false);
        }
      }}
    />
  );
}

function paraFormulario(t: Titulo): Formulario {
  const c = centavos(t);
  return {
    id: t.id,
    parceiro_id: t.parceiro_id,
    descricao: t.descricao,
    numero_documento: t.numero_documento ?? "",
    categoria_id: t.categoria_id,
    centro_custo_id: t.centro_custo_id ?? "",
    vencimento: t.vencimento,
    valor: t.valor_a_definir
      ? ""
      : (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    valor_a_definir: t.valor_a_definir,
  };
}

const CHAVE_RASCUNHO = "conta-pagar-nova";

function DialogoConta({ inicial, fechar }: { inicial: Formulario; fechar: () => void }) {
  const salvar = useServerFn(salvarTituloPagar);
  const op = useOpcoes();
  const qc = useQueryClient();
  const nova = !inicial.id;
  // Conta nova: se sobrou um rascunho (aba fechada sem querer), ele volta preenchido.
  const [f, setF] = useState<Formulario>(() => {
    if (!nova) return inicial;
    const guardado = lerRascunho<Formulario>(CHAVE_RASCUNHO);
    return guardado ? { ...inicial, ...guardado, id: undefined } : inicial;
  });
  const [recuperado] = useState(() => nova && lerRascunho(CHAVE_RASCUNHO) !== null);
  const alterado = JSON.stringify(f) !== JSON.stringify(inicial);
  useAvisoAoSair(alterado);

  const set = <K extends keyof Formulario>(k: K, v: Formulario[K]) => {
    const novo = { ...f, [k]: v };
    setF(novo);
    if (nova) guardarRascunho(CHAVE_RASCUNHO, novo);
  };
  const m = useMutation({
    mutationFn: () => {
      if (!f.valor_a_definir) deTexto(f.valor); // valida o formato antes de enviar
      return salvar({ data: f });
    },
    onSuccess: async () => {
      apagarRascunho(CHAVE_RASCUNHO);
      toast.success(inicial.id ? "Conta atualizada." : "Conta cadastrada.");
      await qc.invalidateQueries({ queryKey: ["titulos"] });
      fechar();
    },
    onError: (e) => toast.error(e.message),
  });
  const tentarFechar = () => {
    if (alterado && !window.confirm("Há alterações não salvas. Sair mesmo assim?")) return;
    fechar();
  };
  const semConta = op.dados?.categorias.find((c) => c.id === f.categoria_id)?.sem_conta;
  const descartar = () => {
    apagarRascunho(CHAVE_RASCUNHO);
    setF({ ...VAZIO });
  };

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && tentarFechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{inicial.id ? "Editar conta a pagar" : "Nova conta a pagar"}</DialogTitle>
          <DialogDescription>
            Fornecedor, descrição, categoria, vencimento e valor são obrigatórios. A competência é o
            mês do vencimento. Se o fornecedor ou a categoria não existir, digite o nome e use
            “Adicionar novo”.
          </DialogDescription>
        </DialogHeader>
        {recuperado && !alterado && (
          <p className="text-xs text-muted-foreground">Rascunho anterior recuperado.</p>
        )}
        <form
          id="form-conta"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!f.parceiro_id || !f.categoria_id) {
              toast.error("Escolha o fornecedor e a categoria.");
              return;
            }
            m.mutate();
          }}
        >
          <Field label="Fornecedor" htmlFor="ct-parceiro">
            <ComboSelect
              id="ct-parceiro"
              valor={f.parceiro_id}
              opcoes={op.dados?.parceiros ?? []}
              aoEscolher={(v) => set("parceiro_id", v)}
              aoCriar={async (nome) => {
                const id = await op.criarFornecedor(nome);
                return id;
              }}
              rotuloCriar="Adicionar fornecedor"
              placeholder="Buscar ou cadastrar fornecedor…"
            />
          </Field>
          <Field label="Descrição" htmlFor="ct-desc">
            <Input
              id="ct-desc"
              value={f.descricao}
              onChange={(e) => set("descricao", e.target.value)}
              required
              minLength={2}
              maxLength={200}
            />
          </Field>
          <Field
            label="Categoria"
            htmlFor="ct-cat"
            hint={
              semConta
                ? "Esta categoria ainda não tem conta contábil: a conta pode ser cadastrada, mas o lançamento contábil aguarda o contador."
                : undefined
            }
          >
            <ComboSelect
              id="ct-cat"
              valor={f.categoria_id}
              opcoes={op.dados?.categorias ?? []}
              aoEscolher={(v) => set("categoria_id", v)}
              aoCriar={op.criarCategoria}
              rotuloCriar="Adicionar categoria"
              placeholder="Buscar ou criar categoria…"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Vencimento" htmlFor="ct-venc">
              <Input
                id="ct-venc"
                type="date"
                value={f.vencimento}
                onChange={(e) => set("vencimento", e.target.value)}
                required
              />
            </Field>
            <Field label="Valor (R$)" htmlFor="ct-valor">
              <Input
                id="ct-valor"
                inputMode="decimal"
                className="text-right num"
                value={f.valor_a_definir ? "" : f.valor}
                placeholder={f.valor_a_definir ? "a definir" : "0,00"}
                disabled={f.valor_a_definir}
                onChange={(e) => set("valor", e.target.value)}
                required={!f.valor_a_definir}
              />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={f.valor_a_definir}
              onChange={(e) => set("valor_a_definir", e.target.checked)}
            />
            Valor a definir (completo depois)
          </label>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Nº do documento" htmlFor="ct-doc" hint="Opcional (nota, boleto).">
              <Input
                id="ct-doc"
                value={f.numero_documento}
                onChange={(e) => set("numero_documento", e.target.value)}
                maxLength={60}
              />
            </Field>
            <Field label="Centro de custo" htmlFor="ct-centro" hint="Opcional.">
              <ComboSelect
                id="ct-centro"
                valor={f.centro_custo_id}
                opcoes={(op.dados?.centros ?? []).map((c) => ({ id: c.id, nome: c.rotulo }))}
                aoEscolher={(v) => set("centro_custo_id", v)}
                aoCriar={op.criarCentro}
                rotuloCriar="Adicionar centro"
                placeholder="Nenhum"
                limpavel
              />
            </Field>
          </div>
        </form>
        <DialogFooter className="items-center">
          {alterado && (
            <span className="mr-auto text-xs text-amber-600">Alterações não salvas</span>
          )}
          {nova && alterado && (
            <Button type="button" variant="ghost" onClick={descartar} disabled={m.isPending}>
              Limpar
            </Button>
          )}
          <Button variant="outline" onClick={tentarFechar} disabled={m.isPending}>
            Cancelar
          </Button>
          <Button type="submit" form="form-conta" disabled={m.isPending}>
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DialogoCancelar({ titulo, fechar }: { titulo: Titulo; fechar: () => void }) {
  const cancelar = useServerFn(cancelarTituloPagar);
  const qc = useQueryClient();
  const [motivo, setMotivo] = useState("");
  const m = useMutation({
    mutationFn: () => cancelar({ data: { id: titulo.id, motivo } }),
    onSuccess: async () => {
      toast.success("Conta cancelada.");
      await qc.invalidateQueries({ queryKey: ["titulos"] });
      fechar();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(aberto) => !aberto && fechar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Cancelar conta</DialogTitle>
          <DialogDescription>
            {titulo.parceiro} · {titulo.descricao}. Conta cancelada não volta e não é excluída: o
            motivo fica registrado.
          </DialogDescription>
        </DialogHeader>
        <form
          id="form-cancelar"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label="Motivo do cancelamento" htmlFor="cc-motivo">
            <Input
              id="cc-motivo"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              required
              minLength={5}
              maxLength={300}
              placeholder="Ex.: lançada em duplicidade"
            />
          </Field>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={fechar} disabled={m.isPending}>
            Voltar
          </Button>
          <Button type="submit" form="form-cancelar" variant="destructive" disabled={m.isPending}>
            Cancelar conta
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
