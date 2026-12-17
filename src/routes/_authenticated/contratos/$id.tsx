import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  FileSignature,
  FilePlus2,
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
import { Carregando, ErroCarregamento } from "@/components/estados";
import { AcessoExternoAba } from "@/components/acesso-externo-aba";
import { LogoClicavel } from "@/components/parceiro-extras";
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
  assinarAditivo,
  itemVigente,
  ROTULO_SITUACAO_ADITIVO,
  salvarAditivo,
  salvarAjuste,
  salvarItem,
  salvarRubrica,
  TIPOS_CUSTO,
  type Aditivo,
  type Ajuste,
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
    valor_total: paraCampo(c.valor_original),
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
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-center gap-4">
          <LogoClicavel
            parceiroId={c.parceiro_id}
            logoId={c.cliente_logo_id}
            nome={c.cliente}
            editavel={pode("parceiros.editar")}
          />
          <div>
            <h1 className="text-3xl font-display font-semibold tracking-tight">
              {c.cliente} · {c.nome}
            </h1>
            <p className="text-muted-foreground mt-0.5">
              {c.numero ? `Contrato nº ${c.numero} · ` : ""}Vigência {formatarData(c.inicio)} →{" "}
              {c.fim ? formatarData(c.fim) : "sem fim"} · {ROTULO_SITUACAO_CONTRATO[c.situacao]}
            </p>
          </div>
        </div>
        {editavel && (
          <Button variant="outline" onClick={() => setEditando(true)}>
            <Pencil className="size-4 mr-1" /> Editar contrato
          </Button>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Valor do contrato"
          value={formatar(r.valor_contrato)}
          icon={FileSignature}
          caption={
            r.valor_aditivos !== 0
              ? `Original ${formatar(r.valor_original)} + aditivos ${formatar(r.valor_aditivos)}`
              : `${d.itens.filter(itemVigente).length} itens`
          }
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
          <TabsTrigger value="aditivos">
            Aditivos{d.aditivos.length > 0 ? ` (${d.aditivos.length})` : ""}
          </TabsTrigger>
          <TabsTrigger value="custos">Custos</TabsTrigger>
          <TabsTrigger value="documentos">Documentos</TabsTrigger>
          {pode("acesso_externo.gerenciar") && (
            <TabsTrigger value="externo">Acesso externo</TabsTrigger>
          )}
        </TabsList>
        <TabsContent value="resumo" className="space-y-6">
          <Resumo d={d} />
          <GraficoMensal d={d} />
        </TabsContent>
        <TabsContent value="itens">
          <ItensEFaturamento d={d} editavel={editavel} />
        </TabsContent>
        <TabsContent value="aditivos">
          <Aditivos d={d} editavel={editavel} />
        </TabsContent>
        <TabsContent value="custos">
          <Custos d={d} editavel={editavel} />
        </TabsContent>
        {pode("acesso_externo.gerenciar") && (
          <TabsContent value="externo">
            <AcessoExternoAba contratoId={d.contrato.id} />
          </TabsContent>
        )}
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
        {d.itens.filter(itemVigente).length === 0 ? (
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

  const ativos = d.itens.filter(itemVigente);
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
        {(() => {
          const soOriginais = d.itens
            .filter((i) => i.ativo && i.aditivo_id === null)
            .reduce((a, i) => a + deBanco(i.valor), 0);
          if (soOriginais === 0) return null;
          const dif = d.resumo.valor_original - soOriginais;
          return (
            <p className="text-xs text-muted-foreground">
              Itens do contrato original: {formatar(soOriginais)} de{" "}
              {formatar(d.resumo.valor_original)}
              {dif > 0
                ? ` (faltam ${formatar(dif)} para detalhar)`
                : dif < 0
                  ? ` (passam ${formatar(-dif)} do valor)`
                  : " (tudo detalhado)"}
              .
            </p>
          );
        })()}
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
                      {editavel && itemVigente(i) && i.situacao === "nao_faturado" && (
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
  aditivoId,
  fechar,
  aoSalvar,
}: {
  contratoId: string;
  inicial: Partial<Item>;
  /** Item novo acrescentado por este aditivo (em negociação). */
  aditivoId?: string;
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
    mutationFn: () =>
      salvar({ data: { id: inicial.id, contrato_id: contratoId, aditivo_id: aditivoId, ...f } }),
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
                <th className="text-left p-2">Origem</th>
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
                  <td className="p-2 text-muted-foreground">
                    {r.aditivo_numero ? `${r.aditivo_numero}º aditivo` : "Contrato original"}
                  </td>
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
  aditivoId,
  fechar,
}: {
  contratoId: string;
  inicial: Partial<Rubrica>;
  /** Rubrica nova que pertence a este aditivo. */
  aditivoId?: string;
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
    mutationFn: () =>
      salvar({ data: { id: inicial.id, contrato_id: contratoId, aditivo_id: aditivoId, ...f } }),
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
  entidade = "contrato",
  tipoDocumento = "CONTRATO",
  titulo = "Documento do contrato",
}: {
  id: string;
  editavel: boolean;
  nome: string;
  cliente: string;
  inicio: string;
  entidade?: "contrato" | "aditivo";
  tipoDocumento?: string;
  titulo?: string;
}) {
  const listar = useServerFn(listarAnexos);
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["anexos", entidade, id],
    queryFn: () => listar({ data: { entidade, entidadeId: id } }),
  });
  const arquivo = useRef<HTMLInputElement>(null);
  const m = useMutation({
    mutationFn: async (arq: File) =>
      enviarAnexo(arq, {
        entidade,
        entidade_id: id,
        tipo_documento: tipoDocumento,
        tipo_pasta: "contratos",
        competencia: `${inicio.slice(0, 7)}-01`,
        data: inicio,
        parceiro: cliente,
        descricao: nome,
      }),
    onSuccess: async () => {
      toast.success("Documento anexado.");
      if (arquivo.current) arquivo.current.value = "";
      await qc.invalidateQueries({ queryKey: ["anexos", entidade, id] });
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <section className="rounded-xl border border-border bg-card p-5 shadow-soft space-y-3">
      <h2 className="font-display font-semibold">{titulo}</h2>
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

/* --------------------------------- aditivos --------------------------------- */

function Aditivos({ d, editavel }: { d: DetalheContrato; editavel: boolean }) {
  const qc = useQueryClient();
  const [novo, setNovo] = useState<Partial<Aditivo> | null>(null);
  const recarregar = async () => {
    await qc.invalidateQueries({ queryKey: ["contrato", d.contrato.id] });
    await qc.invalidateQueries({ queryKey: ["contratos"] });
  };
  const r = d.resumo;
  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-border bg-card p-5 shadow-soft space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display font-semibold">Aditivos</h2>
            <p className="text-xs text-muted-foreground">
              Um aditivo pode acrescentar itens, mudar valor ou prazo de itens e prorrogar a
              vigência. Só passa a valer quando for assinado.
            </p>
          </div>
          {editavel && (
            <Button onClick={() => setNovo({})}>
              <FilePlus2 className="size-4 mr-1" /> Novo aditivo
            </Button>
          )}
        </div>
        <dl className="grid gap-3 sm:grid-cols-3 text-sm">
          <div className="rounded-md bg-muted/50 p-3">
            <dt className="text-xs text-muted-foreground">Contrato original</dt>
            <dd className="num font-semibold">{formatar(r.valor_original)}</dd>
          </div>
          <div className="rounded-md bg-muted/50 p-3">
            <dt className="text-xs text-muted-foreground">Aditivos assinados</dt>
            <dd className="num font-semibold">
              {r.valor_aditivos > 0 ? "+ " : ""}
              {formatar(r.valor_aditivos)}
            </dd>
          </div>
          <div className="rounded-md bg-primary/10 p-3">
            <dt className="text-xs text-muted-foreground">Valor atual</dt>
            <dd className="num font-semibold">{formatar(r.valor_contrato)}</dd>
          </div>
        </dl>
      </section>

      {d.aditivos.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum aditivo registrado neste contrato.</p>
      ) : (
        d.aditivos.map((ad) => (
          <CartaoAditivo key={ad.id} d={d} ad={ad} editavel={editavel} aoMudar={recarregar} />
        ))
      )}
      {novo && (
        <DialogoAditivo
          contratoId={d.contrato.id}
          inicial={novo}
          fechar={() => setNovo(null)}
          aoSalvar={recarregar}
        />
      )}
    </div>
  );
}

function CartaoAditivo({
  d,
  ad,
  editavel,
  aoMudar,
}: {
  d: DetalheContrato;
  ad: Aditivo;
  editavel: boolean;
  aoMudar: () => Promise<void>;
}) {
  const aberto = ad.situacao === "em_negociacao";
  const [editar, setEditar] = useState(false);
  const [item, setItem] = useState<Partial<Item> | null>(null);
  const [ajuste, setAjuste] = useState<Partial<Ajuste> | null>(null);
  const [assinar, setAssinar] = useState(false);
  const [rubrica, setRubrica] = useState<Partial<Rubrica> | null>(null);
  const custos = d.rubricas.filter((r) => r.aditivo_id === ad.id);
  const novos = d.itens.filter((i) => i.aditivo_id === ad.id);
  const ajustes = ad.ajustes.filter((a) => a.ativo);
  return (
    <section className="rounded-xl border border-border bg-card p-5 shadow-soft space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-display font-semibold">
            {ad.numero}º aditivo{" "}
            <Badge variant={aberto ? "outline" : "default"}>
              {ROTULO_SITUACAO_ADITIVO[ad.situacao]}
            </Badge>
          </h3>
          <p className="text-sm">{ad.descricao}</p>
          <p className="text-xs text-muted-foreground">
            {ad.data_assinatura ? `Assinado em ${formatarData(ad.data_assinatura)}. ` : ""}
            {ad.novo_fim
              ? ad.fim_anterior || ad.situacao === "assinado"
                ? `Vigência: ${ad.fim_anterior ? formatarData(ad.fim_anterior) : "sem fim"} → ${formatarData(ad.novo_fim)}. `
                : `Novo fim da vigência: ${formatarData(ad.novo_fim)}. `
              : ""}
            Efeito no valor: {ad.efeito_valor > 0 ? "+ " : ""}
            {formatar(ad.efeito_valor)}
            {aberto ? " (previsto)" : ""}.
          </p>
        </div>
        {editavel && aberto && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => setEditar(true)}>
              <Pencil className="size-4 mr-1" /> Editar
            </Button>
            <Button size="sm" variant="outline" onClick={() => setItem({})}>
              <Plus className="size-4 mr-1" /> Item novo
            </Button>
            <Button size="sm" variant="outline" onClick={() => setAjuste({})}>
              <Plus className="size-4 mr-1" /> Ajuste de item
            </Button>
            <Button size="sm" onClick={() => setAssinar(true)}>
              Assinar aditivo
            </Button>
          </div>
        )}
      </div>

      {novos.length > 0 && (
        <div>
          <h4 className="text-xs font-medium uppercase tracking-wider text-muted-foreground mb-1">
            Itens acrescentados
          </h4>
          <ul className="text-sm space-y-1">
            {novos.map((i) => (
              <li key={i.id} className={`flex items-center gap-2 ${i.ativo ? "" : "opacity-50"}`}>
                <span className="flex-1">
                  {i.nome}
                  {i.prazo && (
                    <span className="text-xs text-muted-foreground">
                      {" "}
                      · prazo {formatarData(i.prazo)}
                    </span>
                  )}
                </span>
                <span className="num">{formatar(deBanco(i.valor))}</span>
                {editavel && aberto && (
                  <Button size="sm" variant="ghost" onClick={() => setItem(i)}>
                    <Pencil className="size-4" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {ajustes.length > 0 && (
        <div>
          <h4 className="text-xs font-medium uppercase tracking-wider text-muted-foreground mb-1">
            Itens alterados
          </h4>
          <ul className="text-sm space-y-1">
            {ajustes.map((a) => {
              const antes = a.valor_anterior ?? a.valor_item;
              const prazoAntes = a.prazo_anterior ?? a.prazo_item;
              return (
                <li key={a.id} className="flex items-center gap-2">
                  <span className="flex-1">
                    {a.item_nome}
                    {a.prazo_novo && (
                      <span className="text-xs text-muted-foreground">
                        {" "}
                        · prazo {prazoAntes ? formatarData(prazoAntes) : "sem prazo"} →{" "}
                        {formatarData(a.prazo_novo)}
                      </span>
                    )}
                  </span>
                  {a.valor_novo && (
                    <span className="num">
                      {formatar(deBanco(antes))} → {formatar(deBanco(a.valor_novo))}
                    </span>
                  )}
                  {editavel && aberto && (
                    <Button size="sm" variant="ghost" onClick={() => setAjuste(a)}>
                      <Pencil className="size-4" />
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <div>
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-medium uppercase tracking-wider text-muted-foreground mb-1">
            Custos deste aditivo
          </h4>
          {editavel && (
            <div className="flex gap-1">
              <Button size="sm" variant="ghost" onClick={() => setRubrica({})}>
                <Plus className="size-4 mr-1" /> Rubrica de custo
              </Button>
              <Button asChild size="sm" variant="ghost">
                <Link to="/titulos/pagar" search={{ acao: "nova", contrato: d.contrato.id }}>
                  <Plus className="size-4 mr-1" /> Novo custo
                </Link>
              </Button>
            </div>
          )}
        </div>
        {custos.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nenhum custo previsto para este aditivo. Cadastre uma rubrica (prestador, software,
            overhead…) e, ao lançar a conta a pagar, escolha a rubrica “· {ad.numero}º aditivo”.
          </p>
        ) : (
          <ul className="text-sm space-y-1">
            {custos.map((r) => (
              <li key={r.id} className={`flex items-center gap-2 ${r.ativo ? "" : "opacity-50"}`}>
                <span className="flex-1">
                  {r.descricao}
                  <span className="text-xs text-muted-foreground">
                    {" "}
                    · {ROTULO_TIPO_CUSTO[r.tipo]}
                  </span>
                </span>
                <span className="num text-muted-foreground">
                  previsto {formatar(deBanco(r.valor_previsto))}
                </span>
                <span className="num">realizado {formatar(deBanco(r.realizado))}</span>
                {editavel && (
                  <Button size="sm" variant="ghost" onClick={() => setRubrica(r)}>
                    <Pencil className="size-4" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {rubrica && (
        <DialogoRubrica
          contratoId={d.contrato.id}
          aditivoId={ad.id}
          inicial={rubrica}
          fechar={() => setRubrica(null)}
        />
      )}
      {novos.length === 0 && ajustes.length === 0 && !ad.novo_fim && (
        <p className="text-sm text-muted-foreground">
          Este aditivo ainda não tem itens, ajustes nem prorrogação.
        </p>
      )}

      <Anexo
        id={ad.id}
        editavel={editavel}
        nome={`${ad.numero}º aditivo · ${d.contrato.nome}`}
        cliente={d.contrato.cliente}
        inicio={ad.data_assinatura ?? d.contrato.inicio}
        entidade="aditivo"
        tipoDocumento="ADITIVO"
        titulo="Documento do aditivo"
      />

      {editar && (
        <DialogoAditivo
          contratoId={d.contrato.id}
          inicial={ad}
          fechar={() => setEditar(false)}
          aoSalvar={aoMudar}
        />
      )}
      {item && (
        <DialogoItem
          contratoId={d.contrato.id}
          aditivoId={ad.id}
          inicial={item}
          fechar={() => setItem(null)}
          aoSalvar={aoMudar}
        />
      )}
      {ajuste && (
        <DialogoAjuste
          d={d}
          ad={ad}
          inicial={ajuste}
          fechar={() => setAjuste(null)}
          aoSalvar={aoMudar}
        />
      )}
      {assinar && (
        <DialogoAssinar ad={ad} d={d} fechar={() => setAssinar(false)} aoSalvar={aoMudar} />
      )}
    </section>
  );
}

function DialogoAditivo({
  contratoId,
  inicial,
  fechar,
  aoSalvar,
}: {
  contratoId: string;
  inicial: Partial<Aditivo>;
  fechar: () => void;
  aoSalvar: () => Promise<void>;
}) {
  const salvar = useServerFn(salvarAditivo);
  const [f, setF] = useState({
    descricao: inicial.descricao ?? "",
    novo_fim: inicial.novo_fim ?? "",
  });
  const m = useMutation({
    mutationFn: () => salvar({ data: { id: inicial.id, contrato_id: contratoId, ...f } }),
    onSuccess: async () => {
      toast.success("Aditivo salvo.");
      await aoSalvar();
      fechar();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(a) => !a && !m.isPending && fechar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {inicial.id ? `Editar ${inicial.numero}º aditivo` : "Novo aditivo"}
          </DialogTitle>
          <DialogDescription>
            Depois de criar, acrescente itens ou ajustes. Ele só passa a valer quando for assinado.
          </DialogDescription>
        </DialogHeader>
        <form
          id="form-aditivo"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field
            label="Descrição"
            htmlFor="ad-desc"
            hint="Ex.: Prorrogação por 6 meses e novo relatório."
          >
            <Input
              id="ad-desc"
              required
              maxLength={500}
              value={f.descricao}
              onChange={(e) => setF({ ...f, descricao: e.target.value })}
            />
          </Field>
          <Field
            label="Nova data de fim da vigência"
            htmlFor="ad-fim"
            hint="Só se o aditivo prorroga o contrato."
          >
            <Input
              id="ad-fim"
              type="date"
              value={f.novo_fim}
              onChange={(e) => setF({ ...f, novo_fim: e.target.value })}
            />
          </Field>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={fechar} disabled={m.isPending}>
            Cancelar
          </Button>
          <Button type="submit" form="form-aditivo" disabled={m.isPending}>
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DialogoAjuste({
  d,
  ad,
  inicial,
  fechar,
  aoSalvar,
}: {
  d: DetalheContrato;
  ad: Aditivo;
  inicial: Partial<Ajuste>;
  fechar: () => void;
  aoSalvar: () => Promise<void>;
}) {
  const salvar = useServerFn(salvarAjuste);
  const candidatos = d.itens.filter(itemVigente);
  const [f, setF] = useState({
    item_id: inicial.item_id ?? "",
    valor_novo: inicial.valor_novo ? paraCampo(inicial.valor_novo) : "",
    prazo_novo: inicial.prazo_novo ?? "",
    ativo: inicial.ativo ?? true,
  });
  const item = candidatos.find((i) => i.id === f.item_id);
  const m = useMutation({
    mutationFn: () =>
      salvar({ data: { id: inicial.id, contrato_id: d.contrato.id, aditivo_id: ad.id, ...f } }),
    onSuccess: async () => {
      toast.success("Ajuste salvo.");
      await aoSalvar();
      fechar();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(a) => !a && !m.isPending && fechar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{inicial.id ? "Editar ajuste de item" : "Ajuste de item"}</DialogTitle>
          <DialogDescription>
            Muda o valor e/ou o prazo de um item que já existe. Só vale depois de assinar o aditivo.
          </DialogDescription>
        </DialogHeader>
        <form
          id="form-ajuste"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label="Item" htmlFor="aj-item">
            <select
              id="aj-item"
              className={SELECT_CLASSE}
              required
              disabled={!!inicial.id}
              value={f.item_id}
              onChange={(e) => setF({ ...f, item_id: e.target.value })}
            >
              <option value="">Escolher…</option>
              {candidatos.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.nome} · {formatar(deBanco(i.valor))}
                  {i.situacao !== "nao_faturado" ? ` (${ROTULO_SITUACAO_ITEM[i.situacao]})` : ""}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field
              label="Novo valor (R$)"
              htmlFor="aj-valor"
              hint={
                item && item.situacao !== "nao_faturado"
                  ? "Item já faturado: só o prazo pode mudar."
                  : "Deixe em branco para não mudar."
              }
            >
              <InputDinheiro
                id="aj-valor"
                valor={f.valor_novo}
                aoMudar={(v) => setF({ ...f, valor_novo: v })}
              />
            </Field>
            <Field label="Novo prazo" htmlFor="aj-prazo" hint="Deixe em branco para não mudar.">
              <Input
                id="aj-prazo"
                type="date"
                value={f.prazo_novo}
                onChange={(e) => setF({ ...f, prazo_novo: e.target.value })}
              />
            </Field>
          </div>
          {inicial.id && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={f.ativo}
                onChange={(e) => setF({ ...f, ativo: e.target.checked })}
              />
              Ajuste ativo (desmarque para descartar)
            </label>
          )}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={fechar} disabled={m.isPending}>
            Cancelar
          </Button>
          <Button type="submit" form="form-ajuste" disabled={m.isPending}>
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DialogoAssinar({
  d,
  ad,
  fechar,
  aoSalvar,
}: {
  d: DetalheContrato;
  ad: Aditivo;
  fechar: () => void;
  aoSalvar: () => Promise<void>;
}) {
  const assinar = useServerFn(assinarAditivo);
  const [data, setData] = useState("");
  const m = useMutation({
    mutationFn: () =>
      assinar({ data: { id: ad.id, contrato_id: d.contrato.id, data_assinatura: data } }),
    onSuccess: async () => {
      toast.success(`${ad.numero}º aditivo assinado: valores e prazos atualizados.`);
      await aoSalvar();
      fechar();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(a) => !a && !m.isPending && fechar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Assinar {ad.numero}º aditivo</DialogTitle>
          <DialogDescription>
            Ao assinar, o valor do contrato muda em {ad.efeito_valor > 0 ? "+ " : ""}
            {formatar(ad.efeito_valor)}
            {ad.novo_fim ? ` e a vigência vai até ${formatarData(ad.novo_fim)}` : ""}. Depois de
            assinado, o aditivo não pode mais ser alterado.
          </DialogDescription>
        </DialogHeader>
        <form
          id="form-assinar"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label="Data de assinatura" htmlFor="as-data">
            <Input
              id="as-data"
              type="date"
              required
              value={data}
              onChange={(e) => setData(e.target.value)}
            />
          </Field>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={fechar} disabled={m.isPending}>
            Voltar
          </Button>
          <Button type="submit" form="form-assinar" disabled={m.isPending}>
            Assinar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
