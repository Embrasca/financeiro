import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  FileSignature,
  FileText,
  HandCoins,
  Pencil,
  Plus,
  Receipt,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/campos";
import { DialogoBaixa } from "@/components/dialogo-baixa";
import { CabecalhoPagina, Carregando, ErroCarregamento } from "@/components/estados";
import { InputDinheiro } from "@/components/input-dinheiro";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { listarAnexos } from "@/lib/anexos.functions";
import {
  cancelarParcela,
  detalheContrato,
  editarMedicao,
  faturarItens,
  ROTULO_SITUACAO_CONTRATO,
  ROTULO_SITUACAO_ITEM,
  ROTULO_TIPO_CUSTO,
  salvarItem,
  salvarRubrica,
  TIPOS_CUSTO,
  type DetalheContrato,
  type Item,
  type Parcela,
  type Rubrica,
  type SituacaoItem,
} from "@/lib/contratos.functions";
import { deBanco, formatar } from "@/lib/dominio/dinheiro";
import { formatarData } from "@/lib/dominio/formatos";
import { exigirAcao } from "@/lib/guarda-rota";
import { ACCEPT_UPLOAD, enviarAnexo } from "@/lib/upload";
import { useUsuario } from "@/lib/usuario";
import { DialogoContrato, type FormContrato } from "./index";

export const Route = createFileRoute("/_authenticated/contratos/$id")({
  beforeLoad: exigirAcao("financeiro.ler"),
  head: () => ({ meta: [{ title: "Contrato — Embrasca Financeiro" }] }),
  component: PaginaContrato,
});

const SELECT_CLASSE = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm";
const ROTULO_SITUACAO: Record<string, string> = {
  prevista: "A receber",
  vencida: "Atrasada",
  paga: "Recebida",
  cancelada: "Cancelada",
};
const ROTULO_SITUACAO_PAGAR: Record<string, string> = {
  prevista: "A pagar",
  vencida: "Atrasada",
  paga: "Paga",
  cancelada: "Cancelada",
};

/** Texto "1234.50" do banco → "1.234,50" para preencher o campo de valor. */
const paraCampo = (v: string) =>
  deBanco(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function PaginaContrato() {
  const { id } = Route.useParams();
  const detalhe = useServerFn(detalheContrato);
  const q = useQuery({ queryKey: ["contrato", id], queryFn: () => detalhe({ data: { id } }) });
  const { pode } = useUsuario();
  const [editando, setEditando] = useState(false);

  if (q.isPending) return <Carregando />;
  if (q.isError) return <ErroCarregamento erro={q.error} tentarDeNovo={() => q.refetch()} />;
  const d = q.data;
  const c = d.contrato;
  const editavel = pode("titulos.editar");
  const r = d.resumo;

  const inicial: FormContrato = {
    id: c.id,
    parceiro_id: c.parceiro_id,
    nome: c.nome,
    numero: c.numero ?? "",
    valor_total: paraCampo(c.valor_total),
    inicio: c.inicio,
    fim: c.fim ?? "",
    situacao: c.situacao,
    observacao: c.observacao ?? "",
  };

  return (
    <div className="space-y-6">
      <Link
        to="/contratos"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> Todos os contratos
      </Link>
      <CabecalhoPagina
        titulo={`${c.cliente} · ${c.nome}`}
        subtitulo={`${c.numero ? `Contrato nº ${c.numero} · ` : ""}Vigência ${formatarData(c.inicio)} → ${c.fim ? formatarData(c.fim) : "sem fim"} · ${ROTULO_SITUACAO_CONTRATO[c.situacao]}`}
        icone={FileSignature}
        acoes={
          editavel && (
            <Button variant="outline" onClick={() => setEditando(true)}>
              <Pencil className="size-4 mr-1" /> Editar contrato
            </Button>
          )
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Valor do contrato"
          value={formatar(r.valor_contrato)}
          icon={FileSignature}
          caption={`${d.itens.filter((i) => i.ativo).length} itens`}
        />
        <KpiCard
          label="Faturado"
          value={formatar(r.faturado + r.pago)}
          icon={Receipt}
          accent="info"
          caption={`A faturar: ${formatar(r.nao_faturado)}`}
        />
        <KpiCard
          label="Recebido"
          value={formatar(r.recebido)}
          icon={HandCoins}
          accent="success"
          caption={`Aguardando pagamento: ${formatar(r.a_receber)}`}
        />
        <KpiCard
          label="Resultado até agora"
          value={formatar(r.margem_atual)}
          icon={r.margem_atual >= 0 ? TrendingUp : Wallet}
          accent={r.margem_atual >= 0 ? "success" : "warning"}
          caption={`Custos realizados: ${formatar(r.custos_pagos)}`}
        />
      </div>

      <Tabs defaultValue="resumo" className="space-y-4">
        <TabsList>
          <TabsTrigger value="resumo">Resumo</TabsTrigger>
          <TabsTrigger value="itens">Itens e faturamento</TabsTrigger>
          <TabsTrigger value="custos">Custos</TabsTrigger>
          <TabsTrigger value="documentos">Documentos</TabsTrigger>
        </TabsList>
        <TabsContent value="resumo" className="space-y-6">
          <Resumo d={d} />
          <GraficoMensal d={d} />
        </TabsContent>
        <TabsContent value="itens">
          <ItensEFaturamento d={d} editavel={editavel} />
        </TabsContent>
        <TabsContent value="custos">
          <Custos d={d} editavel={editavel} />
        </TabsContent>
        <TabsContent value="documentos">
          <Anexo
            id={c.id}
            editavel={editavel}
            nome={c.nome}
            cliente={c.cliente}
            inicio={c.inicio}
          />
        </TabsContent>
      </Tabs>
      {editando && <DialogoContrato inicial={inicial} fechar={() => setEditando(false)} />}
    </div>
  );
}

/* ------------------------------- resumo -------------------------------- */

function Resumo({ d }: { d: DetalheContrato }) {
  const r = d.resumo;
  const total = Math.max(1, r.nao_faturado + r.faturado + r.pago);
  const linhas: { rotulo: string; valor: number; cor: string }[] = [
    { rotulo: "Não faturado", valor: r.nao_faturado, cor: "bg-muted-foreground/40" },
    { rotulo: "Faturado (aguardando pagamento)", valor: r.faturado, cor: "bg-chart-2" },
    { rotulo: "Pago", valor: r.pago, cor: "bg-success" },
  ];
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="rounded-xl border border-border bg-card p-5 shadow-soft space-y-3">
        <h2 className="font-display font-semibold">Andamento dos itens</h2>
        {d.itens.filter((i) => i.ativo).length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Cadastre os itens do contrato na aba “Itens e faturamento”.
          </p>
        ) : (
          <>
            <div className="flex h-3 overflow-hidden rounded-full bg-muted">
              {linhas.map((l) => (
                <div
                  key={l.rotulo}
                  className={l.cor}
                  style={{ width: `${(l.valor / total) * 100}%` }}
                />
              ))}
            </div>
            <ul className="space-y-1 text-sm">
              {linhas.map((l) => (
                <li key={l.rotulo} className="flex items-center gap-2">
                  <i className={`size-2.5 rounded-sm ${l.cor}`} />
                  <span className="flex-1">{l.rotulo}</span>
                  <span className="num">{formatar(l.valor)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      <section className="rounded-xl border border-border bg-card p-5 shadow-soft space-y-2">
        <h2 className="font-display font-semibold">Entra x sai</h2>
        <dl className="text-sm space-y-1">
          {[
            ["Valor do contrato", r.valor_contrato],
            ["Custos previstos", r.custos_previstos],
            ["Resultado previsto", r.margem_prevista],
            ["Recebido até agora", r.recebido],
            ["Custos realizados", r.custos_pagos],
            ["Custos ainda a pagar", r.custos_a_pagar],
            ["Resultado até agora", r.margem_atual],
          ].map(([rotulo, valor]) => (
            <div key={rotulo as string} className="flex justify-between gap-3">
              <dt className="text-muted-foreground">{rotulo as string}</dt>
              <dd className="num font-medium">{formatar(valor as number)}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}

/* ----------------------- gráfico receita x custo por mês ----------------------- */

function GraficoMensal({ d }: { d: DetalheContrato }) {
  const meses = useMemo(() => {
    const m = new Map<string, { receita: number; custo: number }>();
    const pega = (iso: string) => {
      const k = iso.slice(0, 7);
      if (!m.has(k)) m.set(k, { receita: 0, custo: 0 });
      return m.get(k)!;
    };
    for (const p of d.parcelas)
      if (p.situacao !== "cancelada")
        pega(p.data_pagamento ?? p.vencimento).receita += deBanco(p.valor_pago ?? p.valor_bruto);
    for (const x of d.custos)
      if (x.situacao !== "cancelada" && !x.valor_a_definir)
        pega(x.vencimento).custo += deBanco(x.valor_bruto);
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [d]);
  const maior = Math.max(1, ...meses.flatMap(([, v]) => [v.receita, v.custo]));

  return (
    <section className="rounded-xl border border-border bg-card p-5 shadow-soft space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-display font-semibold">Mês a mês: o que entra e o que sai</h2>
        <div className="flex gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-1">
            <i className="size-2.5 rounded-sm bg-primary" /> Receita
          </span>
          <span className="flex items-center gap-1">
            <i className="size-2.5 rounded-sm bg-warning" /> Custo
          </span>
        </div>
      </div>
      {meses.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Ainda não há parcelas nem custos com data para mostrar.
        </p>
      ) : (
        <div className="flex items-end gap-3 overflow-x-auto pb-1" style={{ minHeight: 160 }}>
          {meses.map(([mes, v]) => (
            <div key={mes} className="flex flex-col items-center gap-1 min-w-14">
              <div className="flex items-end gap-1 h-32">
                <div
                  className="w-5 rounded-t bg-primary"
                  style={{ height: `${(v.receita / maior) * 100}%` }}
                  title={`Receita: ${formatar(v.receita)}`}
                />
                <div
                  className="w-5 rounded-t bg-warning"
                  style={{ height: `${(v.custo / maior) * 100}%` }}
                  title={`Custo: ${formatar(v.custo)}`}
                />
              </div>
              <span className="text-xs text-muted-foreground">
                {mes.slice(5)}/{mes.slice(2, 4)}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/* ------------------------- itens e faturamento (medição) ------------------------- */

const COR_SITUACAO_ITEM: Record<SituacaoItem, "secondary" | "default" | "outline"> = {
  nao_faturado: "outline",
  faturado: "secondary",
  pago: "default",
};

function ItensEFaturamento({ d, editavel }: { d: DetalheContrato; editavel: boolean }) {
  const { pode } = useUsuario();
  const [edit, setEdit] = useState<Partial<Item> | null>(null);
  const [escolhidos, setEscolhidos] = useState<Set<string>>(new Set());
  const [faturar, setFaturar] = useState(false);
  const [receber, setReceber] = useState<Parcela | null>(null);
  const [editarMed, setEditarMed] = useState<Parcela | null>(null);
  const [cancelar, setCancelar] = useState<Parcela | null>(null);
  const [motivo, setMotivo] = useState("");
  const cancelarFn = useServerFn(cancelarParcela);
  const qc = useQueryClient();
  const recarregar = async () => {
    await qc.invalidateQueries({ queryKey: ["contrato", d.contrato.id] });
    await qc.invalidateQueries({ queryKey: ["contratos"] });
  };
  const cancela = useMutation({
    mutationFn: (v: { id: string; motivo: string }) => cancelarFn({ data: v }),
    onSuccess: async () => {
      toast.success("Medição cancelada: os itens voltaram para “Não faturado”.");
      setCancelar(null);
      setMotivo("");
      await recarregar();
    },
    onError: (e) => toast.error(e.message),
  });

  const ativos = d.itens.filter((i) => i.ativo);
  const livres = ativos.filter((i) => i.situacao === "nao_faturado");
  const selecionados = livres.filter((i) => escolhidos.has(i.id));
  const totalSel = selecionados.reduce((a, i) => a + deBanco(i.valor), 0);
  const alternar = (id: string) => {
    const n = new Set(escolhidos);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setEscolhidos(n);
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-border bg-card p-5 shadow-soft space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display font-semibold">Itens do contrato</h2>
            <p className="text-xs text-muted-foreground">
              Cada entrega com seu valor. Para cobrar, marque os itens da medição e clique em
              “Faturar”: o sistema cria a conta a receber com a soma.
            </p>
          </div>
          {editavel && (
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setEdit({})}>
                <Plus className="size-4 mr-1" /> Item
              </Button>
              <Button disabled={selecionados.length === 0} onClick={() => setFaturar(true)}>
                <Receipt className="size-4 mr-1" /> Faturar
                {selecionados.length > 0 && ` ${selecionados.length} · ${formatar(totalSel)}`}
              </Button>
            </div>
          )}
        </div>
        {d.itens.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nenhum item ainda. Cadastre as entregas do contrato (ex.: “Diagnóstico”, “Plano de
            ação”) com o valor de cada uma.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs uppercase tracking-wider text-muted-foreground">
                <tr className="border-b border-border">
                  <th className="p-2 w-8" />
                  <th className="text-left p-2">Item</th>
                  <th className="text-left p-2">Prazo</th>
                  <th className="text-right p-2">Valor</th>
                  <th className="text-left p-2">Situação</th>
                  <th className="p-2" />
                </tr>
              </thead>
              <tbody>
                {d.itens.map((i) => (
                  <tr
                    key={i.id}
                    className={`border-b border-border last:border-0 ${i.ativo ? "" : "opacity-50"}`}
                  >
                    <td className="p-2">
                      {editavel && i.ativo && i.situacao === "nao_faturado" && (
                        <input
                          type="checkbox"
                          aria-label={`Incluir ${i.nome} na medição`}
                          checked={escolhidos.has(i.id)}
                          onChange={() => alternar(i.id)}
                        />
                      )}
                    </td>
                    <td className="p-2">
                      {i.nome}
                      {!i.ativo && (
                        <span className="text-xs text-muted-foreground"> · inativo</span>
                      )}
                      {i.descricao && (
                        <div className="text-xs text-muted-foreground">{i.descricao}</div>
                      )}
                    </td>
                    <td className="p-2 whitespace-nowrap">
                      {i.prazo ? formatarData(i.prazo) : "—"}
                    </td>
                    <td className="p-2 text-right num">{formatar(deBanco(i.valor))}</td>
                    <td className="p-2">
                      <Badge variant={COR_SITUACAO_ITEM[i.situacao]}>
                        {ROTULO_SITUACAO_ITEM[i.situacao]}
                      </Badge>
                    </td>
                    <td className="p-2 text-right">
                      {editavel && (
                        <Button size="sm" variant="ghost" onClick={() => setEdit(i)}>
                          <Pencil className="size-4" />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-xl border border-border bg-card p-5 shadow-soft space-y-3">
        <div>
          <h2 className="font-display font-semibold">Medições (contas a receber)</h2>
          <p className="text-xs text-muted-foreground">
            Cada medição reúne os itens faturados juntos. Ao registrar o recebimento, os itens ficam
            “Pagos”.
          </p>
        </div>
        {d.parcelas.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma medição faturada ainda.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs uppercase tracking-wider text-muted-foreground">
                <tr className="border-b border-border">
                  <th className="text-left p-2">Medição</th>
                  <th className="text-left p-2">Vencimento</th>
                  <th className="text-right p-2">Valor</th>
                  <th className="text-left p-2">Situação</th>
                  <th className="p-2" />
                </tr>
              </thead>
              <tbody>
                {d.parcelas.map((p) => {
                  const aberta = p.situacao === "prevista" || p.situacao === "vencida";
                  return (
                    <tr key={p.id} className="border-b border-border last:border-0">
                      <td className="p-2">
                        {p.numero_documento ? `NF ${p.numero_documento}` : "Sem nota informada"}
                        <div className="text-xs text-muted-foreground">
                          {p.itens.length ? p.itens.join(", ") : p.descricao}
                        </div>
                      </td>
                      <td className="p-2 whitespace-nowrap">
                        {formatarData(p.vencimento)}
                        {p.situacao === "vencida" && (
                          <div className="text-xs text-destructive">
                            {p.dias_atraso} dias de atraso
                          </div>
                        )}
                      </td>
                      <td className="p-2 text-right num">
                        {formatar(deBanco(p.valor_pago ?? p.valor_bruto))}
                      </td>
                      <td className="p-2">
                        <Badge variant={p.situacao === "vencida" ? "destructive" : "secondary"}>
                          {ROTULO_SITUACAO[p.situacao]}
                        </Badge>
                      </td>
                      <td className="p-2 text-right whitespace-nowrap">
                        {aberta && pode("baixas.editar") && (
                          <Button size="sm" variant="outline" onClick={() => setReceber(p)}>
                            <HandCoins className="size-4 mr-1" /> Receber
                          </Button>
                        )}
                        {aberta && editavel && (
                          <>
                            <Button size="sm" variant="ghost" onClick={() => setEditarMed(p)}>
                              <Pencil className="size-4" />
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setCancelar(p)}>
                              Cancelar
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
      </section>

      {edit && (
        <DialogoItem
          contratoId={d.contrato.id}
          inicial={edit}
          fechar={() => setEdit(null)}
          aoSalvar={recarregar}
        />
      )}
      {faturar && (
        <DialogoFaturar
          contratoId={d.contrato.id}
          itens={selecionados}
          total={totalSel}
          fechar={() => setFaturar(false)}
          aoConcluir={async () => {
            setEscolhidos(new Set());
            await recarregar();
          }}
        />
      )}
      {editarMed && (
        <DialogoMedicao
          medicao={editarMed}
          fechar={() => setEditarMed(null)}
          aoSalvar={recarregar}
        />
      )}
      {receber && (
        <DialogoBaixa
          natureza="receber"
          titulo={{
            id: receber.id,
            parceiro: d.contrato.cliente,
            descricao: receber.itens.join(", ") || receber.descricao,
            vencimento: receber.vencimento,
            valor: deBanco(receber.valor_bruto),
            numero_documento: receber.numero_documento ?? d.contrato.numero,
          }}
          fechar={() => setReceber(null)}
        />
      )}
      {cancelar && (
        <Dialog open onOpenChange={(a) => !a && setCancelar(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Cancelar medição</DialogTitle>
              <DialogDescription>
                {cancelar.itens.join(", ") || cancelar.descricao}. Os itens voltam para “Não
                faturado”.
              </DialogDescription>
            </DialogHeader>
            <Field label="Motivo" htmlFor="cp-mot" hint="Mínimo 5 letras.">
              <Input
                id="cp-mot"
                maxLength={300}
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
              />
            </Field>
            <DialogFooter>
              <Button variant="outline" onClick={() => setCancelar(null)}>
                Voltar
              </Button>
              <Button
                disabled={cancela.isPending}
                onClick={() => cancela.mutate({ id: cancelar.id, motivo })}
              >
                Cancelar medição
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function DialogoItem({
  contratoId,
  inicial,
  fechar,
  aoSalvar,
}: {
  contratoId: string;
  inicial: Partial<Item>;
  fechar: () => void;
  aoSalvar: () => Promise<void>;
}) {
  const salvar = useServerFn(salvarItem);
  const [f, setF] = useState({
    nome: inicial.nome ?? "",
    descricao: inicial.descricao ?? "",
    valor: inicial.valor ? paraCampo(inicial.valor) : "",
    prazo: inicial.prazo ?? "",
    ativo: inicial.ativo ?? true,
  });
  const m = useMutation({
    mutationFn: () => salvar({ data: { id: inicial.id, contrato_id: contratoId, ...f } }),
    onSuccess: async () => {
      toast.success("Item salvo.");
      await aoSalvar();
      fechar();
    },
    onError: (e) => toast.error(e.message),
  });
  const travado = !!inicial.id && inicial.situacao !== "nao_faturado";
  return (
    <Dialog open onOpenChange={(a) => !a && !m.isPending && fechar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{inicial.id ? "Editar item" : "Novo item do contrato"}</DialogTitle>
          <DialogDescription>
            Uma entrega ou produto do contrato, com o valor combinado para ele.
          </DialogDescription>
        </DialogHeader>
        <form
          id="form-item"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label="Nome do item" htmlFor="it-nome" hint="Ex.: Diagnóstico de maturidade.">
            <Input
              id="it-nome"
              required
              maxLength={160}
              value={f.nome}
              onChange={(e) => setF({ ...f, nome: e.target.value })}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field
              label="Valor (R$)"
              htmlFor="it-valor"
              hint={travado ? "Já faturado: cancele a medição para mudar." : undefined}
            >
              <InputDinheiro
                id="it-valor"
                valor={f.valor}
                aoMudar={(v) => setF({ ...f, valor: v })}
                disabled={travado}
              />
            </Field>
            <Field label="Prazo de entrega" htmlFor="it-prazo" hint="Opcional.">
              <Input
                id="it-prazo"
                type="date"
                value={f.prazo}
                onChange={(e) => setF({ ...f, prazo: e.target.value })}
              />
            </Field>
          </div>
          <Field label="Descrição" htmlFor="it-desc" hint="Opcional.">
            <Input
              id="it-desc"
              maxLength={500}
              value={f.descricao}
              onChange={(e) => setF({ ...f, descricao: e.target.value })}
            />
          </Field>
          {inicial.id && !travado && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={f.ativo}
                onChange={(e) => setF({ ...f, ativo: e.target.checked })}
              />
              Item ativo
            </label>
          )}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={fechar} disabled={m.isPending}>
            Cancelar
          </Button>
          <Button type="submit" form="form-item" disabled={m.isPending}>
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DialogoFaturar({
  contratoId,
  itens,
  total,
  fechar,
  aoConcluir,
}: {
  contratoId: string;
  itens: Item[];
  total: number;
  fechar: () => void;
  aoConcluir: () => Promise<void>;
}) {
  const faturar = useServerFn(faturarItens);
  const [f, setF] = useState({ numero_documento: "", vencimento: "" });
  const m = useMutation({
    mutationFn: () =>
      faturar({ data: { contrato_id: contratoId, item_ids: itens.map((i) => i.id), ...f } }),
    onSuccess: async () => {
      toast.success("Medição faturada. A conta a receber foi criada.");
      await aoConcluir();
      fechar();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(a) => !a && !m.isPending && fechar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Faturar medição</DialogTitle>
          <DialogDescription>
            Será criada uma conta a receber com a soma destes itens.
          </DialogDescription>
        </DialogHeader>
        <ul className="text-sm space-y-1 rounded-md bg-muted/50 p-3">
          {itens.map((i) => (
            <li key={i.id} className="flex justify-between gap-3">
              <span>{i.nome}</span>
              <span className="num">{formatar(deBanco(i.valor))}</span>
            </li>
          ))}
          <li className="flex justify-between gap-3 border-t border-border pt-1 font-semibold">
            <span>Total da medição</span>
            <span className="num">{formatar(total)}</span>
          </li>
        </ul>
        <form
          id="form-faturar"
          className="grid grid-cols-2 gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label="Nº da nota fiscal" htmlFor="fa-nf" hint="Opcional; pode informar depois.">
            <Input
              id="fa-nf"
              maxLength={60}
              value={f.numero_documento}
              onChange={(e) => setF({ ...f, numero_documento: e.target.value })}
            />
          </Field>
          <Field label="Vencimento" htmlFor="fa-venc">
            <Input
              id="fa-venc"
              type="date"
              required
              value={f.vencimento}
              onChange={(e) => setF({ ...f, vencimento: e.target.value })}
            />
          </Field>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={fechar} disabled={m.isPending}>
            Cancelar
          </Button>
          <Button type="submit" form="form-faturar" disabled={m.isPending}>
            Faturar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DialogoMedicao({
  medicao,
  fechar,
  aoSalvar,
}: {
  medicao: Parcela;
  fechar: () => void;
  aoSalvar: () => Promise<void>;
}) {
  const editar = useServerFn(editarMedicao);
  const [f, setF] = useState({
    numero_documento: medicao.numero_documento ?? "",
    vencimento: medicao.vencimento,
  });
  const m = useMutation({
    mutationFn: () => editar({ data: { id: medicao.id, ...f } }),
    onSuccess: async () => {
      toast.success("Medição atualizada.");
      await aoSalvar();
      fechar();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(a) => !a && !m.isPending && fechar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Editar medição</DialogTitle>
          <DialogDescription>
            Nota fiscal e vencimento. O valor é sempre a soma dos itens.
          </DialogDescription>
        </DialogHeader>
        <form
          id="form-medicao"
          className="grid grid-cols-2 gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label="Nº da nota fiscal" htmlFor="me-nf">
            <Input
              id="me-nf"
              maxLength={60}
              value={f.numero_documento}
              onChange={(e) => setF({ ...f, numero_documento: e.target.value })}
            />
          </Field>
          <Field label="Vencimento" htmlFor="me-venc">
            <Input
              id="me-venc"
              type="date"
              required
              value={f.vencimento}
              onChange={(e) => setF({ ...f, vencimento: e.target.value })}
            />
          </Field>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={fechar} disabled={m.isPending}>
            Cancelar
          </Button>
          <Button type="submit" form="form-medicao" disabled={m.isPending}>
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* --------------------------------- custos --------------------------------- */

function Custos({ d, editavel }: { d: DetalheContrato; editavel: boolean }) {
  const [rubrica, setRubrica] = useState<Partial<Rubrica> | null>(null);
  return (
    <section className="rounded-xl border border-border bg-card p-5 shadow-soft space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display font-semibold">O que sai deste contrato</h2>
          <p className="text-xs text-muted-foreground">
            Rubricas são os tipos de custo previstos (prestadores, softwares, overhead…). Overhead
            "rateado" é custo interno: entra no resultado sem gerar conta a pagar.
          </p>
        </div>
        {editavel && (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setRubrica({})}>
              <Plus className="size-4 mr-1" /> Rubrica
            </Button>
            <Button asChild>
              <Link to="/titulos/pagar" search={{ acao: "nova", contrato: d.contrato.id }}>
                <Plus className="size-4 mr-1" /> Novo custo
              </Link>
            </Button>
          </div>
        )}
      </div>

      {d.rubricas.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhuma rubrica de custo cadastrada.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs uppercase tracking-wider text-muted-foreground">
              <tr className="border-b border-border">
                <th className="text-left p-2">Rubrica</th>
                <th className="text-left p-2">Tipo</th>
                <th className="text-right p-2">Previsto</th>
                <th className="text-right p-2">Realizado</th>
                <th className="text-right p-2">A pagar</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {d.rubricas.map((r) => (
                <tr
                  key={r.id}
                  className={`border-b border-border last:border-0 ${r.ativo ? "" : "opacity-50"}`}
                >
                  <td className="p-2">
                    {r.descricao}
                    {r.rateio && <span className="text-xs text-muted-foreground"> · rateio</span>}
                    {!r.ativo && <span className="text-xs text-muted-foreground"> · inativa</span>}
                  </td>
                  <td className="p-2">{ROTULO_TIPO_CUSTO[r.tipo]}</td>
                  <td className="p-2 text-right num">{formatar(deBanco(r.valor_previsto))}</td>
                  <td className="p-2 text-right num">{formatar(deBanco(r.realizado))}</td>
                  <td className="p-2 text-right num">{formatar(deBanco(r.a_pagar))}</td>
                  <td className="p-2 text-right">
                    {editavel && (
                      <Button size="sm" variant="ghost" onClick={() => setRubrica(r)}>
                        <Pencil className="size-4" />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div>
        <h3 className="text-sm font-medium mb-2">Contas a pagar ligadas a este contrato</h3>
        {d.custos.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma conta a pagar ligada ainda.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <tbody>
                {d.custos.map((x) => (
                  <tr key={x.id} className="border-b border-border last:border-0">
                    <td className="p-2">
                      {x.parceiro}
                      <div className="text-xs text-muted-foreground">
                        {x.descricao}
                        {x.rubrica ? ` · ${x.rubrica}` : ""}
                      </div>
                    </td>
                    <td className="p-2 whitespace-nowrap">{formatarData(x.vencimento)}</td>
                    <td className="p-2 text-right num">
                      {x.valor_a_definir ? "A definir" : formatar(deBanco(x.valor_bruto))}
                    </td>
                    <td className="p-2">
                      <Badge variant={x.situacao === "vencida" ? "destructive" : "secondary"}>
                        {ROTULO_SITUACAO_PAGAR[x.situacao]}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {rubrica && (
        <DialogoRubrica
          contratoId={d.contrato.id}
          inicial={rubrica}
          fechar={() => setRubrica(null)}
        />
      )}
    </section>
  );
}

function DialogoRubrica({
  contratoId,
  inicial,
  fechar,
}: {
  contratoId: string;
  inicial: Partial<Rubrica>;
  fechar: () => void;
}) {
  const salvar = useServerFn(salvarRubrica);
  const qc = useQueryClient();
  const [f, setF] = useState({
    tipo: inicial.tipo ?? ("prestador" as Rubrica["tipo"]),
    descricao: inicial.descricao ?? "",
    valor_previsto: inicial.valor_previsto ? paraCampo(inicial.valor_previsto) : "",
    rateio: inicial.rateio ?? false,
    ativo: inicial.ativo ?? true,
  });
  const m = useMutation({
    mutationFn: () => salvar({ data: { id: inicial.id, contrato_id: contratoId, ...f } }),
    onSuccess: async () => {
      toast.success("Rubrica salva.");
      await qc.invalidateQueries({ queryKey: ["contrato", contratoId] });
      await qc.invalidateQueries({ queryKey: ["contratos"] });
      fechar();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(a) => !a && !m.isPending && fechar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{inicial.id ? "Editar rubrica" : "Nova rubrica de custo"}</DialogTitle>
          <DialogDescription>
            Um tipo de custo previsto para este contrato, como "Prestador de topografia" ou
            "Overhead".
          </DialogDescription>
        </DialogHeader>
        <form
          id="form-rubrica"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <Field label="Tipo" htmlFor="rb-tipo">
              <select
                id="rb-tipo"
                className={SELECT_CLASSE}
                value={f.tipo}
                onChange={(e) => {
                  const tipo = e.target.value as Rubrica["tipo"];
                  setF({ ...f, tipo, rateio: tipo === "overhead" ? true : f.rateio });
                }}
              >
                {TIPOS_CUSTO.map((t) => (
                  <option key={t} value={t}>
                    {ROTULO_TIPO_CUSTO[t]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Valor previsto (R$)" htmlFor="rb-valor">
              <InputDinheiro
                id="rb-valor"
                valor={f.valor_previsto}
                aoMudar={(v) => setF({ ...f, valor_previsto: v })}
              />
            </Field>
          </div>
          <Field label="Descrição" htmlFor="rb-desc">
            <Input
              id="rb-desc"
              required
              maxLength={160}
              value={f.descricao}
              onChange={(e) => setF({ ...f, descricao: e.target.value })}
            />
          </Field>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={f.rateio}
              onChange={(e) => setF({ ...f, rateio: e.target.checked })}
            />
            <span>
              Custo interno (rateio): conta no resultado pelo valor previsto, sem criar conta a
              pagar.
            </span>
          </label>
          {inicial.id && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={f.ativo}
                onChange={(e) => setF({ ...f, ativo: e.target.checked })}
              />
              Rubrica ativa
            </label>
          )}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={fechar} disabled={m.isPending}>
            Cancelar
          </Button>
          <Button type="submit" form="form-rubrica" disabled={m.isPending}>
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------ anexo do contrato ------------------------------ */

function Anexo({
  id,
  editavel,
  nome,
  cliente,
  inicio,
}: {
  id: string;
  editavel: boolean;
  nome: string;
  cliente: string;
  inicio: string;
}) {
  const listar = useServerFn(listarAnexos);
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["anexos", "contrato", id],
    queryFn: () => listar({ data: { entidade: "contrato", entidadeId: id } }),
  });
  const arquivo = useRef<HTMLInputElement>(null);
  const m = useMutation({
    mutationFn: async (arq: File) =>
      enviarAnexo(arq, {
        entidade: "contrato",
        entidade_id: id,
        tipo_documento: "CONTRATO",
        tipo_pasta: "contratos",
        competencia: `${inicio.slice(0, 7)}-01`,
        data: inicio,
        parceiro: cliente,
        descricao: nome,
      }),
    onSuccess: async () => {
      toast.success("Contrato anexado.");
      if (arquivo.current) arquivo.current.value = "";
      await qc.invalidateQueries({ queryKey: ["anexos", "contrato", id] });
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <section className="rounded-xl border border-border bg-card p-5 shadow-soft space-y-3">
      <h2 className="font-display font-semibold">Documento do contrato</h2>
      {q.data?.length ? (
        <ul className="space-y-1 text-sm">
          {q.data.map((a) => (
            <li key={a.id} className="flex items-center gap-2">
              <FileText className="size-4 text-muted-foreground" />
              <a className="text-primary hover:underline" href={`/api/anexos/${a.id}`}>
                {a.nome_original}
              </a>
              <span className="text-xs text-muted-foreground">
                {formatarData(a.criado_em.slice(0, 10))}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Nenhum arquivo anexado.</p>
      )}
      {editavel && (
        <input
          ref={arquivo}
          type="file"
          accept={ACCEPT_UPLOAD}
          disabled={m.isPending}
          className="block w-full text-sm"
          onChange={(e) => {
            const arq = e.target.files?.[0];
            if (arq) m.mutate(arq);
          }}
        />
      )}
    </section>
  );
}
