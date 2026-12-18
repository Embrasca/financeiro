import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  ArrowUpDown,
  Download,
  History,
  CircleDollarSign,
  HandCoins,
  Undo2,
  FileUp,
  Pencil,
  Plus,
  Users,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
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
import { DialogoBaixa } from "@/components/dialogo-baixa";
import { DialogoParceiroRapido as DialogoFornecedorRapido } from "@/components/dialogo-parceiro-rapido";
import { baixasDoTitulo, estornarBaixa } from "@/lib/baixas.functions";
import { useCompetencia } from "@/lib/competencia-context";
import { rotuloCompetencia } from "@/lib/dominio/competencia";
import { deBanco, deTexto, formatar } from "@/lib/dominio/dinheiro";
import { baixarCsv, montarCsv } from "@/lib/dominio/exportar-csv";
import { formatarData, formatarDataHora } from "@/lib/dominio/formatos";
import { exigirAcao } from "@/lib/guarda-rota";
import {
  cancelarTituloReceber,
  listarTitulosReceber,
  opcoesTituloReceber,
  salvarTituloReceber,
} from "@/lib/receber.functions";
import {
  criarCentroRapido,
  historicoTitulo,
  type EventoHistorico,
  type SituacaoTitulo,
  type Titulo,
} from "@/lib/titulos.functions";
import { apagarRascunho, guardarRascunho, lerRascunho, useAvisoAoSair } from "@/lib/rascunho";
import { useUsuario } from "@/lib/usuario";

export const Route = createFileRoute("/_authenticated/titulos/receber")({
  beforeLoad: exigirAcao("financeiro.ler"),
  validateSearch: (b: Record<string, unknown>): { acao?: "nova" | "importar" } => ({
    ...(b.acao === "nova" || b.acao === "importar" ? { acao: b.acao } : {}),
  }),
  head: () => ({ meta: [{ title: "Contas a receber — Embrasca Financeiro" }] }),
  component: ContasAReceber,
});

type Filtro = "abertas" | "vencida" | "paga" | "cancelada" | "todas";
const FILTROS: { id: Filtro; rotulo: string }[] = [
  { id: "abertas", rotulo: "Em aberto" },
  { id: "vencida", rotulo: "Vencidas" },
  { id: "paga", rotulo: "Recebidas" },
  { id: "cancelada", rotulo: "Canceladas" },
  { id: "todas", rotulo: "Todas" },
];

type Ordem = "venc_asc" | "venc_desc" | "valor_desc" | "cliente";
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
  cliente: {
    rotulo: "Cliente (A–Z)",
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
  paga: { rotulo: "Recebida", variante: "sucesso" },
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
  const opcoes = useServerFn(opcoesTituloReceber);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["titulos-opcoes", "receber"], queryFn: () => opcoes() });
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
        papel="cliente"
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

function ContasAReceber() {
  const listar = useServerFn(listarTitulosReceber);
  const q = useQuery({ queryKey: ["titulos", "receber"], queryFn: () => listar() });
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
  const [estornando, setEstornando] = useState<Titulo | null>(null);
  const [importando, setImportando] = useState(acao === "importar" && editavel);
  useEffect(() => {
    if (acao) void navegar({ to: "/titulos/receber", search: {}, replace: true });
  }, [acao, navegar]);
  const op = useOpcoes();
  const salvarFn = useServerFn(salvarTituloReceber);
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
      ["Vencimento", "Cliente", "Descrição", "Documento", "Categoria", "Valor", "Situação"],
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
    baixarCsv(`contas-a-receber-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  }
  const soma = (xs: Titulo[]) => xs.reduce((a, t) => a + centavos(t), 0);
  const podeEditar = (t: Titulo) =>
    editavel && t.situacao_gravada === "prevista" && t.origem !== "contrato";
  const abertas = doMes.filter((t) => t.situacao === "prevista" || t.situacao === "vencida");
  const vencidas = doMes.filter((t) => t.situacao === "vencida");
  const recebidas = doMes.filter((t) => t.situacao === "paga");
  // Recebido = tudo o que entrou (inclusive parcial) nas contas do período.
  const somaRecebido = doMes.reduce((a, t) => a + (t.valor_pago ? deBanco(t.valor_pago) : 0), 0);
  const recebidoDe = (t: Titulo) => (t.valor_recebido ? deBanco(t.valor_recebido) : 0);
  const saldoDe = (t: Titulo) =>
    (t.valor_liquido ? deBanco(t.valor_liquido) : centavos(t)) - recebidoDe(t);
  const totaisCliente = new Map<string, number>();
  for (const t of abertas)
    totaisCliente.set(t.parceiro, (totaisCliente.get(t.parceiro) ?? 0) + centavos(t));
  const porCliente = [...totaisCliente.entries()]
    .map(([nome, total]) => ({ nome, total }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 3);
  const contagem = (f: Filtro) =>
    f === "todas"
      ? doMes.length
      : f === "abertas"
        ? abertas.length
        : doMes.filter((t) => t.situacao === f).length;

  return (
    <div className="space-y-6">
      <CabecalhoPagina
        titulo="Contas a receber"
        subtitulo={
          todosOsMeses
            ? "Todas as competências."
            : `Competência ${rotuloCompetencia(competencia)} (muda no seletor do topo).`
        }
        icone={HandCoins}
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
          label="A receber"
          value={formatar(soma(abertas))}
          icon={CircleDollarSign}
          caption={`${abertas.length} contas em aberto`}
        />
        <KpiCard
          label="Em atraso"
          value={formatar(soma(vencidas))}
          icon={AlertTriangle}
          accent="warning"
          caption={`${vencidas.length} contas vencidas`}
        />
        <KpiCard
          label="Recebido"
          value={formatar(somaRecebido)}
          icon={HandCoins}
          accent="success"
          caption={`${recebidas.length} contas · previsto ${formatar(soma(doMes.filter((t) => t.situacao !== "cancelada")))}`}
        />
        <div className="rounded-2xl border border-border bg-card p-5 shadow-soft">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Users className="size-4" /> Quem mais deve
          </div>
          {porCliente.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">Nada em aberto.</p>
          ) : (
            <ul className="mt-2 space-y-1 text-sm">
              {porCliente.map((c) => (
                <li key={c.nome} className="flex justify-between gap-3">
                  <span className="truncate">{c.nome}</span>
                  <span className="num font-medium">{formatar(c.total)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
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
              ? "Use “Nova conta” ou “Importar planilha”. As medições dos contratos aparecem aqui sozinhas."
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
                <th className="text-left p-3">Cliente e descrição</th>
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
                    “Vencida” é uma conta a vencer cuja data já passou. “Recebida” só aparece depois
                    do registro do recebimento.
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
                            v !== t.parceiro_id && alterar(t, { parceiro_id: v }, "Cliente")
                          }
                          aoCriar={op.criarFornecedor}
                          rotuloCriar="Adicionar cliente"
                          className="h-7 border-transparent bg-transparent px-1 font-medium hover:border-input"
                        />
                      ) : (
                        <div className="font-medium">{t.parceiro}</div>
                      )}
                      <div className="text-xs text-muted-foreground px-1">
                        {t.descricao}
                        {t.numero_documento && ` · NF ${t.numero_documento}`}
                        {t.contrato_id && (
                          <>
                            {" · "}
                            <Link
                              to="/contratos/$id"
                              params={{ id: t.contrato_id }}
                              className="text-primary hover:underline"
                            >
                              {t.contrato ?? "contrato"}
                            </Link>
                          </>
                        )}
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
                      {t.situacao !== "paga" && t.situacao !== "cancelada" && recebidoDe(t) > 0 && (
                        <div className="text-xs text-muted-foreground mt-1">
                          <Badge variant="aviso">Parcial</Badge> Recebido {formatar(recebidoDe(t))}{" "}
                          · saldo {formatar(saldoDe(t))}
                        </div>
                      )}
                      {t.situacao === "paga" && t.data_pagamento && (
                        <div className="text-xs text-muted-foreground mt-1">
                          Recebida em {formatarData(t.data_pagamento)}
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
                            <HandCoins className="size-4 mr-1" /> Receber
                          </Button>
                        )}
                      {pode("baixas.editar") && recebidoDe(t) > 0 && t.situacao !== "cancelada" && (
                        <Button size="sm" variant="ghost" onClick={() => setEstornando(t)}>
                          <Undo2 className="size-4 mr-1" /> Estornar
                        </Button>
                      )}
                      {editavel &&
                        t.situacao_gravada === "prevista" &&
                        t.origem === "contrato" &&
                        t.contrato_id && (
                          <Button asChild size="sm" variant="ghost">
                            <Link to="/contratos/$id" params={{ id: t.contrato_id }}>
                              Gerir no contrato
                            </Link>
                          </Button>
                        )}
                      {editavel && t.situacao_gravada === "prevista" && t.origem !== "contrato" && (
                        <>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setEditando(paraFormulario(t))}
                          >
                            <Pencil className="size-4 mr-1" /> Editar
                          </Button>
                          {recebidoDe(t) === 0 && (
                            <Button size="sm" variant="ghost" onClick={() => setCancelando(t)}>
                              <X className="size-4 mr-1" /> Cancelar
                            </Button>
                          )}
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
      {pagando && (
        <DialogoBaixa
          natureza="receber"
          titulo={{
            id: pagando.id,
            parceiro: pagando.parceiro,
            descricao: pagando.descricao,
            vencimento: pagando.vencimento,
            valor: saldoDe(pagando),
            numero_documento: pagando.numero_documento,
          }}
          fechar={() => setPagando(null)}
        />
      )}
      {estornando && <DialogoEstornos titulo={estornando} fechar={() => setEstornando(null)} />}
      {cancelando && <DialogoCancelar titulo={cancelando} fechar={() => setCancelando(null)} />}
      {importando && (
        <ImportarContas
          natureza="receber"
          competencia={competencia}
          fechar={() => setImportando(false)}
        />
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
  parceiro_id: { rotulo: "Cliente", id: true },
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

const CHAVE_RASCUNHO = "conta-receber-nova";

function DialogoConta({ inicial, fechar }: { inicial: Formulario; fechar: () => void }) {
  const salvar = useServerFn(salvarTituloReceber);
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
            <DialogTitle>
              {inicial.id ? "Editar conta a receber" : "Nova conta a receber"}
            </DialogTitle>
            <DialogDescription>
              Cliente, descrição, categoria, vencimento e valor são obrigatórios. A competência é o
              mês do vencimento. Se o cliente não existir, digite o nome e use “Adicionar cliente”.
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
                toast.error("Escolha o cliente e a categoria.");
                return;
              }
              m.mutate();
            }}
          >
            <Field label="Cliente" htmlFor="ct-parceiro">
              <ComboSelect
                id="ct-parceiro"
                valor={f.parceiro_id}
                opcoes={op.dados?.parceiros ?? []}
                aoEscolher={(v) => set("parceiro_id", v)}
                aoCriar={async (nome) => {
                  const id = await op.criarFornecedor(nome);
                  return id;
                }}
                rotuloCriar="Adicionar cliente"
                placeholder="Buscar ou cadastrar cliente… (ex.: Concessionária Rodovia)"
              />
            </Field>
            <Field label="Descrição" htmlFor="ct-desc">
              <Input
                id="ct-desc"
                placeholder="Ex.: Consultoria ambiental, dezembro"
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
              <Field label="Nº da nota fiscal" htmlFor="ct-doc" hint="Opcional.">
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
  const cancelar = useServerFn(cancelarTituloReceber);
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

/** Lista os recebimentos da conta e permite estornar um (o registro original nunca é apagado). */
function DialogoEstornos({ titulo, fechar }: { titulo: Titulo; fechar: () => void }) {
  const listar = useServerFn(baixasDoTitulo);
  const estornar = useServerFn(estornarBaixa);
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["baixas-titulo", titulo.id],
    queryFn: () => listar({ data: { titulo_id: titulo.id } }),
  });
  const [alvo, setAlvo] = useState<string | null>(null);
  const [motivo, setMotivo] = useState("");
  const m = useMutation({
    mutationFn: () => estornar({ data: { baixa_id: alvo ?? "", motivo } }),
    onSuccess: async () => {
      toast.success("Recebimento estornado. A conta voltou a ficar em aberto.");
      await qc.invalidateQueries({ queryKey: ["titulos"] });
      await qc.invalidateQueries({ queryKey: ["contrato"] });
      await qc.invalidateQueries({ queryKey: ["contratos"] });
      fechar();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(aberto) => !aberto && !m.isPending && fechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Estornar recebimento</DialogTitle>
          <DialogDescription>
            {titulo.parceiro} · {titulo.descricao}. O estorno desfaz o recebimento, mas o registro
            original e o motivo ficam guardados.
          </DialogDescription>
        </DialogHeader>
        {q.isLoading ? <Carregando /> : null}
        <ul className="space-y-2">
          {q.data?.map((b) => (
            <li key={b.id} className="rounded-md border p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span>
                  {formatarData(b.data_efetiva)} · {b.conta_bancaria}
                  <br />
                  <strong className="num">{formatar(deBanco(b.valor_principal))}</strong>
                  {deBanco(b.retencoes) > 0 && ` (retenções ${formatar(deBanco(b.retencoes))})`}
                </span>
                {b.estornada ? (
                  <Badge variant="aviso">Estornado</Badge>
                ) : (
                  <Button size="sm" variant="outline" onClick={() => setAlvo(b.id)}>
                    Estornar
                  </Button>
                )}
              </div>
              {b.estornada && b.motivo_estorno && (
                <div className="text-xs text-muted-foreground mt-1">{b.motivo_estorno}</div>
              )}
            </li>
          ))}
        </ul>
        {alvo && (
          <form
            id="form-estorno"
            onSubmit={(e) => {
              e.preventDefault();
              m.mutate();
            }}
          >
            <Field label="Motivo do estorno" htmlFor="es-motivo">
              <Input
                id="es-motivo"
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                required
                minLength={5}
                maxLength={300}
                placeholder="Ex.: valor lançado errado"
              />
            </Field>
          </form>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={fechar} disabled={m.isPending}>
            Fechar
          </Button>
          {alvo && (
            <Button type="submit" form="form-estorno" variant="destructive" disabled={m.isPending}>
              Confirmar estorno
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
