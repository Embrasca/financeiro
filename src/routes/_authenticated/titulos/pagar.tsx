import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  ArrowUpDown,
  Download,
  History,
  CalendarClock,
  CircleDollarSign,
  HandCoins,
  FileUp,
  HelpCircle,
  Pencil,
  Plus,
  Receipt,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/campos";
import { CabecalhoPagina, Carregando, ErroCarregamento, Vazio } from "@/components/estados";
import { ComboSelect } from "@/components/combo-select";
import { ImportarContas } from "@/components/importar-contas";
import { InputDinheiro } from "@/components/input-dinheiro";
import { InfoTip } from "@/components/info-tip";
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
import { opcoesBaixa, registrarBaixa } from "@/lib/baixas.functions";
import { ACCEPT_UPLOAD, enviarAnexo } from "@/lib/upload";
import { useCompetencia } from "@/lib/competencia-context";
import { rotuloCompetencia } from "@/lib/dominio/competencia";
import { deBanco, deTexto, formatar } from "@/lib/dominio/dinheiro";
import { baixarCsv, montarCsv } from "@/lib/dominio/exportar-csv";
import { formatarData, formatarDataHora } from "@/lib/dominio/formatos";
import { exigirAcao } from "@/lib/guarda-rota";
import {
  cancelarTituloPagar,
  criarCentroRapido,
  criarFornecedorRapido,
  historicoTitulo,
  type EventoHistorico,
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
  validateSearch: (b: Record<string, unknown>): { acao?: "nova" | "importar" } =>
    b.acao === "nova" || b.acao === "importar" ? { acao: b.acao } : {},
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

type Ordem = "venc_asc" | "venc_desc" | "valor_desc" | "fornecedor";
const ORDENS: Record<Ordem, { rotulo: string; comparar: (a: Titulo, b: Titulo) => number }> = {
  venc_asc: {
    rotulo: "Vencimento (mais próximo)",
    comparar: (a, b) => a.vencimento.localeCompare(b.vencimento),
  },
  venc_desc: {
    rotulo: "Vencimento (mais distante)",
    comparar: (a, b) => b.vencimento.localeCompare(a.vencimento),
  },
  valor_desc: { rotulo: "Maior valor", comparar: (a, b) => centavos(b) - centavos(a) },
  fornecedor: {
    rotulo: "Fornecedor (A–Z)",
    comparar: (a, b) => a.parceiro.localeCompare(b.parceiro, "pt-BR"),
  },
};

const dataIso = (d: Date) => d.toISOString().slice(0, 10);
const somarDias = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return dataIso(d);
};
const ATALHOS_PERIODO: { rotulo: string; faixa: () => [string, string] }[] = [
  { rotulo: "Hoje", faixa: () => [somarDias(0), somarDias(0)] },
  { rotulo: "Próximos 7 dias", faixa: () => [somarDias(0), somarDias(7)] },
  { rotulo: "Próximos 30 dias", faixa: () => [somarDias(0), somarDias(30)] },
  {
    rotulo: "Este mês",
    faixa: () => {
      const h = new Date();
      return [
        dataIso(new Date(h.getFullYear(), h.getMonth(), 1)),
        dataIso(new Date(h.getFullYear(), h.getMonth() + 1, 0)),
      ];
    },
  },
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
  const novoCentro = useServerFn(criarCentroRapido);
  const recarregar = () => qc.invalidateQueries({ queryKey: ["titulos-opcoes"] });
  const [pedido, setPedido] = useState<{
    nome: string;
    resolver: (id: string | null) => void;
  } | null>(null);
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
    /** Abre o mini-formulário; devolve o id do fornecedor criado (ou null se cancelou). */
    criarFornecedor: (nome: string) =>
      new Promise<string | null>((resolver) => setPedido({ nome, resolver })),
    dialogoFornecedor: pedido ? (
      <DialogoFornecedorRapido
        nome={pedido.nome}
        concluir={async (id) => {
          if (id) await recarregar();
          pedido.resolver(id);
          setPedido(null);
        }}
      />
    ) : null,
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
  // Atalhos do Painel (?acao=nova|importar) abrem a janela pedida já na entrada da tela.
  const { acao } = Route.useSearch();
  const navegar = useNavigate();
  const [editando, setEditando] = useState<Formulario | null>(() =>
    acao === "nova" && editavel ? { ...VAZIO } : null,
  );
  const [cancelando, setCancelando] = useState<Titulo | null>(null);
  const [pagando, setPagando] = useState<Titulo | null>(null);
  const [importando, setImportando] = useState(acao === "importar" && editavel);
  useEffect(() => {
    if (acao) void navegar({ to: "/titulos/pagar", search: {}, replace: true });
  }, [acao, navegar]);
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

  const [ordem, setOrdem] = useState<Ordem>("venc_asc");
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const periodoAtivo = !!(de || ate);
  const doMes = (q.data ?? []).filter((t) =>
    periodoAtivo
      ? (!de || t.vencimento >= de) && (!ate || t.vencimento <= ate)
      : todosOsMeses || t.competencia === competencia,
  );
  const lista = doMes
    .filter((t) =>
      filtro === "todas"
        ? true
        : filtro === "abertas"
          ? t.situacao === "prevista" || t.situacao === "vencida"
          : t.situacao === filtro,
    )
    .sort(ORDENS[ordem].comparar);

  function exportar() {
    const csv = montarCsv(
      ["Vencimento", "Fornecedor", "Descrição", "Documento", "Categoria", "Valor", "Situação"],
      lista.map((t) => [
        formatarData(t.vencimento),
        t.parceiro,
        t.descricao,
        t.numero_documento,
        t.categoria,
        t.valor_a_definir ? "a definir" : (centavos(t) / 100).toFixed(2).replace(".", ","),
        SITUACAO[t.situacao].rotulo,
      ]),
    );
    baixarCsv(`contas-a-pagar-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  }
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
            disabled={periodoAtivo}
            onChange={(e) => setTodosOsMeses(e.target.checked)}
          />
          Ver todos os meses
        </label>
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card px-3 py-2">
        <label className="flex items-center gap-2 text-sm">
          <ArrowUpDown className="size-4 text-muted-foreground" />
          <select
            aria-label="Ordenar"
            className="h-8 rounded-md border border-input bg-background px-2 text-sm"
            value={ordem}
            onChange={(e) => setOrdem(e.target.value as Ordem)}
          >
            {Object.entries(ORDENS).map(([id, o]) => (
              <option key={id} value={id}>
                {o.rotulo}
              </option>
            ))}
          </select>
          {ordem !== "venc_asc" && (
            <Button size="sm" variant="ghost" onClick={() => setOrdem("venc_asc")}>
              Voltar ao padrão
            </Button>
          )}
        </label>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Vencimento de</span>
          <Input
            type="date"
            className="h-8 w-36"
            value={de}
            onChange={(e) => setDe(e.target.value)}
          />
          <span className="text-muted-foreground">até</span>
          <Input
            type="date"
            className="h-8 w-36"
            value={ate}
            onChange={(e) => setAte(e.target.value)}
          />
          <InfoTip>
            Com um período escolhido, a lista mostra todas as contas que vencem nele, em qualquer
            competência.
          </InfoTip>
          {ATALHOS_PERIODO.map((a) => (
            <Button
              key={a.rotulo}
              size="sm"
              variant="outline"
              onClick={() => {
                const [d, f] = a.faixa();
                setDe(d);
                setAte(f);
              }}
            >
              {a.rotulo}
            </Button>
          ))}
          {periodoAtivo && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setDe("");
                setAte("");
              }}
            >
              Limpar período
            </Button>
          )}
        </div>
        <Button
          size="sm"
          variant="outline"
          className="ml-auto"
          onClick={exportar}
          disabled={lista.length === 0}
        >
          <Download className="size-4 mr-1.5" /> Exportar CSV
        </Button>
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
                <th className="text-left p-3">
                  Vencimento{" "}
                  <InfoTip>
                    A competência (mês contábil da conta) é sempre o mês do vencimento. Clique na
                    data para mudar.
                  </InfoTip>
                </th>
                <th className="text-left p-3">Fornecedor e descrição</th>
                <th className="text-left p-3">Categoria</th>
                <th className="text-right p-3">
                  Valor{" "}
                  <InfoTip>
                    “A definir” é uma conta já prevista, mas sem valor fechado. Clique no valor da
                    linha para completar depois.
                  </InfoTip>
                </th>
                <th className="text-left p-3">
                  Situação{" "}
                  <InfoTip>
                    “Vencida” é uma conta a vencer cuja data já passou. “Paga” só aparece depois do
                    registro do pagamento (próxima etapa).
                  </InfoTip>
                </th>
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
                          vazio="Categoria não encontrada. Peça ao contador ou à TI para cadastrar."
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
                      {t.situacao === "paga" && t.data_pagamento && (
                        <div className="text-xs text-muted-foreground mt-1">
                          Paga em {formatarData(t.data_pagamento)}
                          {t.valor_pago && ` · ${formatar(deBanco(t.valor_pago))}`}
                        </div>
                      )}
                      {t.situacao === "cancelada" && t.motivo_cancelamento && (
                        <div className="text-xs text-muted-foreground mt-1">
                          {t.motivo_cancelamento}
                        </div>
                      )}
                    </td>
                    <td className="p-3 text-right whitespace-nowrap">
                      {pode("baixas.editar") &&
                        t.situacao_gravada === "prevista" &&
                        !t.valor_a_definir && (
                          <Button size="sm" variant="ghost" onClick={() => setPagando(t)}>
                            <HandCoins className="size-4 mr-1" /> Pagar
                          </Button>
                        )}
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
      {op.dialogoFornecedor}
      {pagando && <DialogoPagar titulo={pagando} fechar={() => setPagando(null)} />}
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
  if (alinhar === "right")
    return (
      <InputDinheiro
        autoFocus
        valor={v}
        aoMudar={setV}
        className="h-8 w-36 ml-auto"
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

const CAMPOS_HISTORICO: Record<string, { rotulo: string; id?: boolean }> = {
  parceiro_id: { rotulo: "Fornecedor", id: true },
  descricao: { rotulo: "Descrição" },
  numero_documento: { rotulo: "Nº do documento" },
  categoria_id: { rotulo: "Categoria", id: true },
  centro_custo_id: { rotulo: "Centro de custo", id: true },
  vencimento: { rotulo: "Vencimento" },
  valor_bruto: { rotulo: "Valor" },
  valor_a_definir: { rotulo: "Valor a definir" },
  situacao: { rotulo: "Situação" },
  motivo_cancelamento: { rotulo: "Motivo do cancelamento" },
};

function textoCampo(campo: string, v: string | number | boolean | null | undefined) {
  if (v === null || v === undefined || v === "") return "vazio";
  if (typeof v === "boolean") return v ? "sim" : "não";
  if (campo === "vencimento") return formatarData(String(v));
  if (campo === "valor_bruto") return formatar(deBanco(String(v)));
  return String(v);
}

function descreverEvento(e: EventoHistorico): string[] {
  if (e.acao === "inclusao") return ["Conta cadastrada."];
  const mudancas: string[] = [];
  for (const [campo, def] of Object.entries(CAMPOS_HISTORICO)) {
    const a = e.antes?.[campo] ?? null;
    const d = e.depois?.[campo] ?? null;
    if (a === d) continue;
    mudancas.push(
      def.id
        ? `${def.rotulo} alterado.`
        : `${def.rotulo}: ${textoCampo(campo, a)} → ${textoCampo(campo, d)}`,
    );
  }
  return mudancas.length ? mudancas : ["Atualização sem mudança visível."];
}

function HistoricoConta({ id }: { id: string }) {
  const ler = useServerFn(historicoTitulo);
  const [aberto, setAberto] = useState(false);
  const q = useQuery({
    queryKey: ["titulos", "historico", id],
    queryFn: () => ler({ data: { id } }),
    enabled: aberto,
  });
  return (
    <div className="rounded-lg border border-border">
      <button
        type="button"
        className="flex w-full items-center gap-2 px-3 py-2 text-sm font-medium"
        onClick={() => setAberto(!aberto)}
      >
        <History className="size-4" /> Histórico de alterações
      </button>
      {aberto && (
        <ul className="space-y-2 border-t px-3 py-2 text-xs">
          {q.isLoading && <li className="text-muted-foreground">Carregando…</li>}
          {q.data?.map((e, i) => (
            <li key={i}>
              <div className="text-muted-foreground">
                {formatarDataHora(e.quando)} · {e.quem}
              </div>
              {descreverEvento(e).map((linha) => (
                <div key={linha}>{linha}</div>
              ))}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const SELECT_CLASSE = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm";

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
    <>
      {op.dialogoFornecedor}
      <Dialog open onOpenChange={(aberto) => !aberto && tentarFechar()}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{inicial.id ? "Editar conta a pagar" : "Nova conta a pagar"}</DialogTitle>
            <DialogDescription>
              Fornecedor, descrição, categoria, vencimento e valor são obrigatórios. A competência é
              o mês do vencimento. Se o fornecedor ou a categoria não existir, digite o nome e use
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
                placeholder="Buscar ou cadastrar fornecedor… (ex.: Imobiliária Central)"
              />
            </Field>
            <Field label="Descrição" htmlFor="ct-desc">
              <Input
                id="ct-desc"
                placeholder="Ex.: Aluguel da sala, dezembro"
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
                vazio="Categoria não encontrada. Peça ao contador ou à TI para cadastrar."
                placeholder="Buscar ou escolher categoria…"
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
                <InputDinheiro
                  id="ct-valor"
                  valor={f.valor_a_definir ? "" : f.valor}
                  placeholder={f.valor_a_definir ? "a definir" : "0,00"}
                  disabled={f.valor_a_definir}
                  aoMudar={(v) => set("valor", v)}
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
              Valor a definir (completo depois){" "}
              <InfoTip>Use quando a conta existe mas o valor ainda não foi fechado.</InfoTip>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Nº do documento" htmlFor="ct-doc" hint="Opcional (nota, boleto).">
                <Input
                  id="ct-doc"
                  placeholder="Ex.: NF 1234"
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
          {inicial.id && <HistoricoConta id={inicial.id} />}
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
    </>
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

function DialogoPagar({ titulo, fechar }: { titulo: Titulo; fechar: () => void }) {
  const opcoes = useServerFn(opcoesBaixa);
  const qb = useQuery({ queryKey: ["opcoes-baixa"], queryFn: () => opcoes() });
  const registrar = useServerFn(registrarBaixa);
  const qc = useQueryClient();
  const arquivo = useRef<HTMLInputElement>(null);
  // O id da baixa nasce aqui: o comprovante é enviado já apontando para ele (e não é reenviado numa nova tentativa).
  const [baixaId] = useState(() => crypto.randomUUID());
  const anexoEnviado = useRef<string | null>(null);
  const [f, setF] = useState({
    data_efetiva: new Date().toISOString().slice(0, 10),
    conta_bancaria_id: "",
    juros: "",
    multa: "",
    desconto: "",
    observacao: "",
  });
  const set = (k: keyof typeof f, v: string) => setF({ ...f, [k]: v });
  const principal = centavos(titulo);
  const parte = (t: string) => {
    try {
      return t.trim() ? deTexto(t) : 0;
    } catch {
      return 0;
    }
  };
  const total = principal + parte(f.juros) + parte(f.multa) - parte(f.desconto);

  const m = useMutation({
    mutationFn: async () => {
      const arq = arquivo.current?.files?.[0];
      if (!anexoEnviado.current) {
        if (!arq) throw new Error("Envie o comprovante do pagamento.");
        const r = await enviarAnexo(arq, {
          entidade: "baixa",
          entidade_id: baixaId,
          tipo_documento: "COMPROVANTE",
          tipo_pasta: "contas_pagar",
          competencia: `${f.data_efetiva.slice(0, 7)}-01`,
          data: f.data_efetiva,
          numero: titulo.numero_documento ?? undefined,
          parceiro: titulo.parceiro,
          valor_centavos: total,
          descricao: titulo.descricao,
        });
        anexoEnviado.current = r.id;
      }
      return registrar({
        data: {
          id: baixaId,
          titulo_id: titulo.id,
          data_efetiva: f.data_efetiva,
          conta_bancaria_id: f.conta_bancaria_id,
          juros: f.juros,
          multa: f.multa,
          desconto: f.desconto,
          observacao: f.observacao,
          comprovante_anexo_id: anexoEnviado.current,
        },
      });
    },
    onSuccess: async () => {
      toast.success("Pagamento registrado.");
      await qc.invalidateQueries({ queryKey: ["titulos"] });
      fechar();
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <Dialog open onOpenChange={(a) => !a && !m.isPending && fechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Registrar pagamento</DialogTitle>
          <DialogDescription>
            {titulo.parceiro} · {titulo.descricao}. Vencimento {formatarData(titulo.vencimento)}. O
            pagamento não pode ser desfeito depois: confira os dados e anexe o comprovante.
          </DialogDescription>
        </DialogHeader>
        <form
          id="form-pagar"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!f.conta_bancaria_id) {
              toast.error("Escolha a conta bancária.");
              return;
            }
            m.mutate();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <Field label="Data do pagamento" htmlFor="pg-data">
              <Input
                id="pg-data"
                type="date"
                required
                value={f.data_efetiva}
                onChange={(e) => set("data_efetiva", e.target.value)}
              />
            </Field>
            <Field
              label="Conta bancária"
              htmlFor="pg-banco"
              hint={
                qb.data && qb.data.length === 0 ? "Cadastre uma em Contas bancárias." : undefined
              }
            >
              <select
                id="pg-banco"
                className={SELECT_CLASSE}
                required
                value={f.conta_bancaria_id}
                onChange={(e) => set("conta_bancaria_id", e.target.value)}
              >
                <option value="">Escolher…</option>
                {qb.data?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Valor da conta">
            <div className="h-9 rounded-md border border-input bg-muted px-3 text-sm leading-9 text-right num">
              {formatar(principal)}
            </div>
          </Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Juros (R$)" htmlFor="pg-juros">
              <InputDinheiro id="pg-juros" valor={f.juros} aoMudar={(v) => set("juros", v)} />
            </Field>
            <Field label="Multa (R$)" htmlFor="pg-multa">
              <InputDinheiro id="pg-multa" valor={f.multa} aoMudar={(v) => set("multa", v)} />
            </Field>
            <Field label="Desconto (R$)" htmlFor="pg-desc">
              <InputDinheiro id="pg-desc" valor={f.desconto} aoMudar={(v) => set("desconto", v)} />
            </Field>
          </div>
          <div className="flex items-center justify-between rounded-md bg-muted px-3 py-2 text-sm">
            <span>Total pago</span>
            <strong className="num">{formatar(total)}</strong>
          </div>
          <Field
            label="Comprovante"
            htmlFor="pg-arq"
            hint="Obrigatório. PDF, JPG ou PNG, até 20 MB. Fica guardado no SharePoint."
          >
            <input
              id="pg-arq"
              ref={arquivo}
              type="file"
              accept={ACCEPT_UPLOAD}
              required
              className="block w-full text-sm"
            />
          </Field>
          <Field label="Observação" htmlFor="pg-obs" hint="Opcional.">
            <Input
              id="pg-obs"
              maxLength={300}
              value={f.observacao}
              onChange={(e) => set("observacao", e.target.value)}
            />
          </Field>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={fechar} disabled={m.isPending}>
            Cancelar
          </Button>
          <Button type="submit" form="form-pagar" disabled={m.isPending || total <= 0}>
            {m.isPending ? "Registrando…" : "Registrar pagamento"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** "Adicionar fornecedor" dentro da conta: só o essencial; o resto se completa em Clientes e fornecedores. */
function DialogoFornecedorRapido({
  nome: nomeInicial,
  concluir,
}: {
  nome: string;
  concluir: (id: string | null) => void | Promise<void>;
}) {
  const criar = useServerFn(criarFornecedorRapido);
  const [nome, setNome] = useState(nomeInicial);
  const [tipo, setTipo] = useState<"empresa" | "pessoa">("empresa");
  const [documento, setDocumento] = useState("");
  const m = useMutation({
    mutationFn: () => criar({ data: { nome, tipo, documento } }),
    onSuccess: async (r) => {
      toast.success(
        r.existia
          ? `“${r.nome}” já estava cadastrado: foi escolhido.`
          : documento.trim()
            ? `Fornecedor “${r.nome}” cadastrado.`
            : `Fornecedor “${r.nome}” cadastrado sem CPF/CNPJ. Complete em Clientes e fornecedores.`,
      );
      await concluir(r.id);
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(a) => !a && !m.isPending && void concluir(null)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Novo fornecedor</DialogTitle>
          <DialogDescription>
            Só o essencial. Dados de contato e bancários ficam em Cadastros › Clientes e
            fornecedores.
          </DialogDescription>
        </DialogHeader>
        <form
          id="form-forn-rapido"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation();
            m.mutate();
          }}
        >
          <Field label="Nome ou razão social" htmlFor="fr-nome">
            <Input
              id="fr-nome"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              required
              minLength={2}
              maxLength={120}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Tipo" htmlFor="fr-tipo" hint="MEI: escolha Pessoa e informe o CNPJ.">
              <select
                id="fr-tipo"
                className={SELECT_CLASSE}
                value={tipo}
                onChange={(e) => setTipo(e.target.value as "empresa" | "pessoa")}
              >
                <option value="empresa">Empresa</option>
                <option value="pessoa">Pessoa (CPF ou MEI)</option>
              </select>
            </Field>
            <Field label="CPF ou CNPJ" htmlFor="fr-doc" hint="Pode deixar para depois.">
              <Input
                id="fr-doc"
                inputMode="numeric"
                placeholder="Ex.: 00.000.000/0001-00"
                value={documento}
                onChange={(e) => setDocumento(e.target.value)}
                maxLength={30}
              />
            </Field>
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => void concluir(null)} disabled={m.isPending}>
            Cancelar
          </Button>
          <Button type="submit" form="form-forn-rapido" disabled={m.isPending}>
            Cadastrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
