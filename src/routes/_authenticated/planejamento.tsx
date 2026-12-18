import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Pencil, Plus, TrendingUp } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/campos";
import { CabecalhoPagina, Carregando, ErroCarregamento, Vazio } from "@/components/estados";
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
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { deBanco, formatar } from "@/lib/dominio/dinheiro";
import { formatarData } from "@/lib/dominio/formatos";
import { exigirAcao } from "@/lib/guarda-rota";
import {
  lancarMovimento,
  listarAplicacoes,
  listarPlanos,
  movimentosDaAplicacao,
  salvarAplicacao,
  salvarFontePlano,
  salvarPlano,
  type Aplicacao,
  type FontePlano,
  type Plano,
} from "@/lib/planejamento.functions";

export const Route = createFileRoute("/_authenticated/planejamento")({
  beforeLoad: exigirAcao("planejamento.gerenciar"),
  head: () => ({ meta: [{ title: "Planejamento — Embrasca Financeiro" }] }),
  component: Planejamento,
});

const SELECT = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm";
const TIPO_PLANO = {
  reserva: "Reserva",
  compra: "Compra",
  projeto: "Projeto",
  outro: "Outro",
} as const;
const PRIORIDADE = { alta: "Alta", media: "Média", baixa: "Baixa" } as const;
const SITUACAO = {
  planejado: "Planejado",
  em_andamento: "Em andamento",
  concluido: "Concluído",
  cancelado: "Cancelado",
} as const;
const ORIGEM = {
  caixa: "Caixa atual",
  aplicacao: "Resgate de aplicação",
  receita_prevista: "Receita prevista",
  financiamento: "Financiamento",
  outro: "Outro",
} as const;
const TIPO_APLIC = {
  renda_fixa: "Renda fixa",
  fundo: "Fundo",
  conta_remunerada: "Conta remunerada",
  outro: "Outro",
} as const;

const hoje = () => new Date().toISOString().slice(0, 10);
const valorTexto = (c: number) =>
  (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const centavos = (v: string) => deBanco(v);
const cobertoDe = (p: Plano) =>
  p.fontes.filter((f) => f.ativa).reduce((a, f) => a + centavos(f.valor), 0);
const mesesAte = (iso: string) => {
  const h = new Date();
  const d = new Date(`${iso}T12:00:00`);
  return Math.max(1, (d.getFullYear() - h.getFullYear()) * 12 + d.getMonth() - h.getMonth() + 1);
};

function Planejamento() {
  return (
    <div className="space-y-5">
      <CabecalhoPagina
        titulo="Planejamento"
        subtitulo="Planos de compra e reservas (quanto custa, até quando e de onde vem o dinheiro) e a carteira de aplicações da empresa."
        icone={TrendingUp}
      />
      <Tabs defaultValue="planos">
        <TabsList>
          <TabsTrigger value="planos">Planos</TabsTrigger>
          <TabsTrigger value="carteira">Carteira de aplicações</TabsTrigger>
        </TabsList>
        <TabsContent value="planos" className="space-y-5 pt-4">
          <AbaPlanos />
        </TabsContent>
        <TabsContent value="carteira" className="space-y-5 pt-4">
          <AbaCarteira />
        </TabsContent>
      </Tabs>
    </div>
  );
}

// ---------------------------------------------------------------- Planos
interface FormPlano {
  id?: string;
  nome: string;
  tipo: Plano["tipo"];
  valor_alvo: string;
  data_alvo: string;
  prioridade: Plano["prioridade"];
  situacao: Plano["situacao"];
  observacao: string;
}

function AbaPlanos() {
  const listar = useServerFn(listarPlanos);
  const q = useQuery({ queryKey: ["planos"], queryFn: () => listar() });
  const [plano, setPlano] = useState<FormPlano | null>(null);
  const [fonte, setFonte] = useState<{ plano: Plano; fonte?: FontePlano } | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);

  if (q.isLoading) return <Carregando />;
  if (q.isError) return <ErroCarregamento erro={q.error} tentarDeNovo={() => void q.refetch()} />;
  const planos = q.data ?? [];
  const ativos = planos.filter((p) => p.situacao === "planejado" || p.situacao === "em_andamento");
  const alvo = ativos.reduce((a, p) => a + centavos(p.valor_alvo), 0);
  const coberto = ativos.reduce((a, p) => a + Math.min(cobertoDe(p), centavos(p.valor_alvo)), 0);

  // Quanto precisa estar em caixa até cada data (soma do que ainda falta, em ordem de prazo).
  const faltas = ativos
    .map((p) => ({ p, falta: Math.max(0, centavos(p.valor_alvo) - cobertoDe(p)) }))
    .filter((x) => x.falta > 0);
  const caixaNecessario = faltas.map((x, i) => ({
    ...x,
    acumulado: faltas.slice(0, i + 1).reduce((a, y) => a + y.falta, 0),
  }));

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <div className="grid flex-1 gap-3 sm:grid-cols-3">
          <KpiCard
            label="Total dos planos em andamento"
            value={formatar(alvo)}
            icon={TrendingUp}
            accent="primary"
          />
          <KpiCard
            label="Já tem de onde sair"
            value={formatar(coberto)}
            icon={TrendingUp}
            accent="success"
          />
          <KpiCard
            label="Ainda falta levantar"
            value={formatar(alvo - coberto)}
            icon={TrendingUp}
            accent="warning"
          />
        </div>
      </div>
      <div className="flex justify-end">
        <Button
          size="sm"
          onClick={() =>
            setPlano({
              nome: "",
              tipo: "compra",
              valor_alvo: "",
              data_alvo: "",
              prioridade: "media",
              situacao: "planejado",
              observacao: "",
            })
          }
        >
          <Plus className="size-4 mr-1" /> Novo plano
        </Button>
      </div>

      {planos.length === 0 ? (
        <Vazio
          titulo="Nenhum plano ainda"
          descricao="Crie o primeiro: por exemplo, a compra de um equipamento ou a reserva de caixa."
        />
      ) : (
        <div className="space-y-3">
          {planos.map((p) => {
            const alvoP = centavos(p.valor_alvo);
            const cob = cobertoDe(p);
            const falta = Math.max(0, alvoP - cob);
            const pct = Math.min(100, Math.round((cob / alvoP) * 100));
            const encerrado = p.situacao === "concluido" || p.situacao === "cancelado";
            return (
              <div
                key={p.id}
                className={`rounded-xl border bg-card p-4 ${encerrado ? "opacity-60" : ""}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="font-medium">
                      {p.nome} <Badge variant="secondary">{TIPO_PLANO[p.tipo]}</Badge>{" "}
                      <Badge variant={p.prioridade === "alta" ? "perigo" : "info"}>
                        Prioridade {PRIORIDADE[p.prioridade].toLowerCase()}
                      </Badge>{" "}
                      <Badge variant={p.situacao === "concluido" ? "sucesso" : "secondary"}>
                        {SITUACAO[p.situacao]}
                      </Badge>
                    </div>
                    <div className="text-sm text-muted-foreground">
                      Até {formatarData(p.data_alvo)} · custa {formatar(alvoP)}
                      {p.observacao ? ` · ${p.observacao}` : ""}
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setAberto(aberto === p.id ? null : p.id)}
                    >
                      {aberto === p.id
                        ? "Esconder fontes"
                        : `Fontes (${p.fontes.filter((f) => f.ativa).length})`}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setPlano({
                          id: p.id,
                          nome: p.nome,
                          tipo: p.tipo,
                          valor_alvo: valorTexto(alvoP),
                          data_alvo: p.data_alvo,
                          prioridade: p.prioridade,
                          situacao: p.situacao,
                          observacao: p.observacao ?? "",
                        })
                      }
                    >
                      <Pencil className="size-4 mr-1" /> Editar
                    </Button>
                  </div>
                </div>
                <div className="mt-3 flex items-center gap-3">
                  <Progress value={pct} className="flex-1" />
                  <span className="text-sm num w-12 text-right">{pct}%</span>
                </div>
                <div className="mt-1 text-sm">
                  Coberto <strong className="num">{formatar(cob)}</strong> · falta{" "}
                  <strong className="num">{formatar(falta)}</strong>
                  {!encerrado && falta > 0 && (
                    <span className="text-muted-foreground">
                      {" "}
                      · guardar cerca de {formatar(Math.ceil(falta / mesesAte(p.data_alvo)))} por
                      mês até a data
                    </span>
                  )}
                  {cob > alvoP && (
                    <span className="text-muted-foreground"> · sobra {formatar(cob - alvoP)}</span>
                  )}
                </div>
                {aberto === p.id && (
                  <div className="mt-3 border-t pt-3">
                    {p.fontes.length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        Nenhuma fonte ainda: de onde vai sair esse dinheiro?
                      </p>
                    ) : (
                      <ul className="divide-y text-sm">
                        {p.fontes.map((f) => (
                          <li
                            key={f.id}
                            className={`flex items-center justify-between gap-3 py-2 ${f.ativa ? "" : "opacity-50 line-through"}`}
                          >
                            <span>
                              <Badge variant="secondary">{ORIGEM[f.origem]}</Badge> {f.descricao}
                              {f.data_prevista && (
                                <span className="text-muted-foreground">
                                  {" "}
                                  · {formatarData(f.data_prevista)}
                                </span>
                              )}
                            </span>
                            <span className="flex items-center gap-2">
                              <span className="num">{formatar(centavos(f.valor))}</span>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setFonte({ plano: p, fonte: f })}
                              >
                                <Pencil className="size-4" />
                              </Button>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      className="mt-2"
                      onClick={() => setFonte({ plano: p })}
                    >
                      <Plus className="size-4 mr-1" /> Adicionar fonte
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {caixaNecessario.length > 0 && (
        <section className="rounded-xl border bg-card p-4">
          <h3 className="font-display font-semibold">Quanto precisa estar em caixa</h3>
          <p className="text-sm text-muted-foreground">
            O que ainda falta levantar, somando os planos em ordem de prazo.
          </p>
          <table className="mt-2 w-full text-sm">
            <tbody>
              {caixaNecessario.map(({ p, falta, acumulado: ac }) => (
                <tr key={p.id} className="border-t">
                  <td className="py-2">Até {formatarData(p.data_alvo)}</td>
                  <td className="py-2">{p.nome}</td>
                  <td className="py-2 num text-right">{formatar(falta)}</td>
                  <td className="py-2 num text-right font-medium">{formatar(ac)} acumulado</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {plano && <DialogoPlano inicial={plano} fechar={() => setPlano(null)} />}
      {fonte && (
        <DialogoFonte plano={fonte.plano} fonte={fonte.fonte} fechar={() => setFonte(null)} />
      )}
    </>
  );
}

function DialogoPlano({ inicial, fechar }: { inicial: FormPlano; fechar: () => void }) {
  const salvar = useServerFn(salvarPlano);
  const qc = useQueryClient();
  const [f, setF] = useState(inicial);
  const set = <K extends keyof FormPlano>(k: K, v: FormPlano[K]) => setF((x) => ({ ...x, [k]: v }));
  const m = useMutation({
    mutationFn: () => salvar({ data: f }),
    onSuccess: async () => {
      toast.success("Plano salvo.");
      await qc.invalidateQueries({ queryKey: ["planos"] });
      fechar();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(a) => !a && !m.isPending && fechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{f.id ? "Editar plano" : "Novo plano"}</DialogTitle>
          <DialogDescription>
            O que a empresa quer ter ou comprar, quanto custa e até quando.
          </DialogDescription>
        </DialogHeader>
        <form
          id="form-plano"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label="Nome" htmlFor="pl-nome">
            <Input
              id="pl-nome"
              required
              minLength={2}
              maxLength={120}
              value={f.nome}
              onChange={(e) => set("nome", e.target.value)}
              placeholder="Ex.: Compra de notebooks"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Tipo" htmlFor="pl-tipo">
              <select
                id="pl-tipo"
                className={SELECT}
                value={f.tipo}
                onChange={(e) => set("tipo", e.target.value as FormPlano["tipo"])}
              >
                {Object.entries(TIPO_PLANO).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Prioridade" htmlFor="pl-prio">
              <select
                id="pl-prio"
                className={SELECT}
                value={f.prioridade}
                onChange={(e) => set("prioridade", e.target.value as FormPlano["prioridade"])}
              >
                {Object.entries(PRIORIDADE).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Quanto custa (R$)" htmlFor="pl-valor">
              <InputDinheiro
                id="pl-valor"
                valor={f.valor_alvo}
                aoMudar={(v) => set("valor_alvo", v)}
              />
            </Field>
            <Field label="Até quando" htmlFor="pl-data">
              <Input
                id="pl-data"
                type="date"
                required
                value={f.data_alvo}
                onChange={(e) => set("data_alvo", e.target.value)}
              />
            </Field>
          </div>
          {f.id && (
            <Field label="Situação" htmlFor="pl-sit">
              <select
                id="pl-sit"
                className={SELECT}
                value={f.situacao}
                onChange={(e) => set("situacao", e.target.value as FormPlano["situacao"])}
              >
                {Object.entries(SITUACAO).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Observação" htmlFor="pl-obs" hint="Opcional.">
            <Input
              id="pl-obs"
              maxLength={500}
              value={f.observacao}
              onChange={(e) => set("observacao", e.target.value)}
            />
          </Field>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={fechar} disabled={m.isPending}>
            Cancelar
          </Button>
          <Button type="submit" form="form-plano" disabled={m.isPending}>
            {m.isPending ? "Salvando…" : "Salvar plano"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DialogoFonte({
  plano,
  fonte,
  fechar,
}: {
  plano: Plano;
  fonte?: FontePlano;
  fechar: () => void;
}) {
  const salvar = useServerFn(salvarFontePlano);
  const listarA = useServerFn(listarAplicacoes);
  const aplicacoes = useQuery({ queryKey: ["aplicacoes"], queryFn: () => listarA() });
  const qc = useQueryClient();
  const [f, setF] = useState({
    origem: fonte?.origem ?? ("caixa" as FontePlano["origem"]),
    descricao: fonte?.descricao ?? "",
    valor: fonte ? valorTexto(centavos(fonte.valor)) : "",
    data_prevista: fonte?.data_prevista ?? "",
    aplicacao_id: fonte?.aplicacao_id ?? "",
    ativa: fonte?.ativa ?? true,
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const m = useMutation({
    mutationFn: () => salvar({ data: { id: fonte?.id, plano_id: plano.id, ...f } }),
    onSuccess: async () => {
      toast.success("Fonte salva.");
      await qc.invalidateQueries({ queryKey: ["planos"] });
      fechar();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(a) => !a && !m.isPending && fechar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {fonte ? "Editar fonte" : "Nova fonte"} · {plano.nome}
          </DialogTitle>
          <DialogDescription>De onde vai sair o dinheiro deste plano.</DialogDescription>
        </DialogHeader>
        <form
          id="form-fonte"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label="Origem" htmlFor="fn-origem">
            <select
              id="fn-origem"
              className={SELECT}
              value={f.origem}
              onChange={(e) => set("origem", e.target.value as FontePlano["origem"])}
            >
              {Object.entries(ORIGEM).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          {f.origem === "aplicacao" && (
            <Field label="Aplicação" htmlFor="fn-aplic">
              <select
                id="fn-aplic"
                className={SELECT}
                value={f.aplicacao_id}
                onChange={(e) => {
                  const a = aplicacoes.data?.find((x) => x.id === e.target.value);
                  setF((x) => ({
                    ...x,
                    aplicacao_id: e.target.value,
                    descricao: x.descricao || (a ? `Resgate de ${a.nome}` : ""),
                    valor: x.valor || (a ? valorTexto(centavos(a.valor_atual)) : ""),
                  }));
                }}
              >
                <option value="">Escolher…</option>
                {aplicacoes.data
                  ?.filter((a) => a.ativa)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.nome} · {formatar(centavos(a.valor_atual))}
                    </option>
                  ))}
              </select>
            </Field>
          )}
          <Field label="Descrição" htmlFor="fn-desc">
            <Input
              id="fn-desc"
              required
              minLength={2}
              maxLength={200}
              value={f.descricao}
              onChange={(e) => set("descricao", e.target.value)}
              placeholder="Ex.: Sobra de caixa de março"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Valor (R$)" htmlFor="fn-valor">
              <InputDinheiro id="fn-valor" valor={f.valor} aoMudar={(v) => set("valor", v)} />
            </Field>
            <Field label="Quando entra" htmlFor="fn-data" hint="Opcional.">
              <Input
                id="fn-data"
                type="date"
                value={f.data_prevista}
                onChange={(e) => set("data_prevista", e.target.value)}
              />
            </Field>
          </div>
          {fonte && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={f.ativa}
                onChange={(e) => set("ativa", e.target.checked)}
              />
              Fonte ativa (desmarque para tirar do cálculo sem apagar)
            </label>
          )}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={fechar} disabled={m.isPending}>
            Cancelar
          </Button>
          <Button type="submit" form="form-fonte" disabled={m.isPending}>
            {m.isPending ? "Salvando…" : "Salvar fonte"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Carteira
interface FormAplic {
  id?: string;
  nome: string;
  tipo: Aplicacao["tipo"];
  instituicao: string;
  vencimento: string;
  ativa: boolean;
  observacao: string;
  valor_inicial: string;
  data_inicial: string;
}

function AbaCarteira() {
  const listar = useServerFn(listarAplicacoes);
  const q = useQuery({ queryKey: ["aplicacoes"], queryFn: () => listar() });
  const [edit, setEdit] = useState<FormAplic | null>(null);
  const [mov, setMov] = useState<Aplicacao | null>(null);

  if (q.isLoading) return <Carregando />;
  if (q.isError) return <ErroCarregamento erro={q.error} tentarDeNovo={() => void q.refetch()} />;
  const lista = q.data ?? [];
  const ativas = lista.filter((a) => a.ativa);
  const investido = ativas.reduce((a, x) => a + centavos(x.investido), 0);
  const atual = ativas.reduce((a, x) => a + centavos(x.valor_atual), 0);

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        <KpiCard
          label="Total investido"
          value={formatar(investido)}
          icon={TrendingUp}
          accent="primary"
        />
        <KpiCard label="Valor atual" value={formatar(atual)} icon={TrendingUp} accent="success" />
        <KpiCard
          label="Rendimento"
          value={formatar(atual - investido)}
          icon={TrendingUp}
          accent="info"
          caption={
            investido > 0
              ? `${(((atual - investido) / investido) * 100).toFixed(2).replace(".", ",")}% sobre o investido`
              : undefined
          }
        />
      </div>
      <div className="flex justify-end">
        <Button
          size="sm"
          onClick={() =>
            setEdit({
              nome: "",
              tipo: "renda_fixa",
              instituicao: "",
              vencimento: "",
              ativa: true,
              observacao: "",
              valor_inicial: "",
              data_inicial: hoje(),
            })
          }
        >
          <Plus className="size-4 mr-1" /> Nova aplicação
        </Button>
      </div>
      {lista.length === 0 ? (
        <Vazio
          titulo="Nenhuma aplicação ainda"
          descricao="Cadastre onde a empresa aplicou dinheiro (CDB, fundo, conta remunerada…)."
        />
      ) : (
        <div className="rounded-lg border overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-muted-foreground">
              <tr>
                <th className="p-3">Aplicação</th>
                <th className="p-3">Tipo</th>
                <th className="p-3 text-right">Investido</th>
                <th className="p-3 text-right">Valor atual</th>
                <th className="p-3 text-right">Rendimento</th>
                <th className="p-3">Vence</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody>
              {lista.map((a) => {
                const rend = centavos(a.valor_atual) - centavos(a.investido);
                return (
                  <tr key={a.id} className={`border-t ${a.ativa ? "" : "opacity-50"}`}>
                    <td className="p-3 font-medium">
                      {a.nome}
                      <div className="text-xs font-normal text-muted-foreground">
                        {a.instituicao ?? "—"}
                        {a.saldo_em
                          ? ` · saldo informado em ${formatarData(a.saldo_em)}`
                          : " · sem saldo informado"}
                      </div>
                    </td>
                    <td className="p-3">{TIPO_APLIC[a.tipo]}</td>
                    <td className="p-3 num text-right">{formatar(centavos(a.investido))}</td>
                    <td className="p-3 num text-right">{formatar(centavos(a.valor_atual))}</td>
                    <td className={`p-3 num text-right ${rend < 0 ? "text-destructive" : ""}`}>
                      {formatar(rend)}
                    </td>
                    <td className="p-3">{a.vencimento ? formatarData(a.vencimento) : "—"}</td>
                    <td className="p-3 text-right whitespace-nowrap">
                      <Button size="sm" variant="ghost" onClick={() => setMov(a)}>
                        Lançar / ver
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setEdit({
                            id: a.id,
                            nome: a.nome,
                            tipo: a.tipo,
                            instituicao: a.instituicao ?? "",
                            vencimento: a.vencimento ?? "",
                            ativa: a.ativa,
                            observacao: a.observacao ?? "",
                            valor_inicial: "",
                            data_inicial: "",
                          })
                        }
                      >
                        <Pencil className="size-4" />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        O valor atual é o último saldo que você informou mais os aportes e resgates depois dele. O
        rendimento é a diferença para o que foi investido. Lançamentos não são editados: se errar,
        faça um lançamento que corrija.
      </p>
      {edit && <DialogoAplicacao inicial={edit} fechar={() => setEdit(null)} />}
      {mov && <DialogoMovimentos aplicacao={mov} fechar={() => setMov(null)} />}
    </>
  );
}

function DialogoAplicacao({ inicial, fechar }: { inicial: FormAplic; fechar: () => void }) {
  const salvar = useServerFn(salvarAplicacao);
  const qc = useQueryClient();
  const [f, setF] = useState(inicial);
  const set = <K extends keyof FormAplic>(k: K, v: FormAplic[K]) => setF((x) => ({ ...x, [k]: v }));
  const m = useMutation({
    mutationFn: () => salvar({ data: f }),
    onSuccess: async () => {
      toast.success("Aplicação salva.");
      await qc.invalidateQueries({ queryKey: ["aplicacoes"] });
      fechar();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(a) => !a && !m.isPending && fechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{f.id ? "Editar aplicação" : "Nova aplicação"}</DialogTitle>
          <DialogDescription>
            Dinheiro da empresa aplicado em CDB, fundo, conta remunerada etc.
          </DialogDescription>
        </DialogHeader>
        <form
          id="form-aplic"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label="Nome" htmlFor="ap-nome">
            <Input
              id="ap-nome"
              required
              minLength={2}
              maxLength={120}
              value={f.nome}
              onChange={(e) => set("nome", e.target.value)}
              placeholder="Ex.: CDB Banco X 110% CDI"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Tipo" htmlFor="ap-tipo">
              <select
                id="ap-tipo"
                className={SELECT}
                value={f.tipo}
                onChange={(e) => set("tipo", e.target.value as FormAplic["tipo"])}
              >
                {Object.entries(TIPO_APLIC).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Instituição" htmlFor="ap-inst" hint="Opcional.">
              <Input
                id="ap-inst"
                maxLength={120}
                value={f.instituicao}
                onChange={(e) => set("instituicao", e.target.value)}
              />
            </Field>
          </div>
          {!f.id && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Valor aplicado (R$)" htmlFor="ap-valor">
                <InputDinheiro
                  id="ap-valor"
                  valor={f.valor_inicial}
                  aoMudar={(v) => set("valor_inicial", v)}
                />
              </Field>
              <Field label="Data da aplicação" htmlFor="ap-data">
                <Input
                  id="ap-data"
                  type="date"
                  required
                  value={f.data_inicial}
                  onChange={(e) => set("data_inicial", e.target.value)}
                />
              </Field>
            </div>
          )}
          <Field label="Vencimento" htmlFor="ap-venc" hint="Opcional.">
            <Input
              id="ap-venc"
              type="date"
              value={f.vencimento}
              onChange={(e) => set("vencimento", e.target.value)}
            />
          </Field>
          <Field label="Observação" htmlFor="ap-obs" hint="Opcional.">
            <Input
              id="ap-obs"
              maxLength={500}
              value={f.observacao}
              onChange={(e) => set("observacao", e.target.value)}
            />
          </Field>
          {f.id && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={f.ativa}
                onChange={(e) => set("ativa", e.target.checked)}
              />
              Aplicação ativa (desmarque quando for encerrada)
            </label>
          )}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={fechar} disabled={m.isPending}>
            Cancelar
          </Button>
          <Button type="submit" form="form-aplic" disabled={m.isPending}>
            {m.isPending ? "Salvando…" : "Salvar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DialogoMovimentos({ aplicacao, fechar }: { aplicacao: Aplicacao; fechar: () => void }) {
  const ler = useServerFn(movimentosDaAplicacao);
  const lancar = useServerFn(lancarMovimento);
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["aplicacao-movs", aplicacao.id],
    queryFn: () => ler({ data: { aplicacao_id: aplicacao.id } }),
  });
  const [f, setF] = useState({
    tipo: "saldo" as "aporte" | "resgate" | "saldo",
    data: hoje(),
    valor: "",
    observacao: "",
  });
  const m = useMutation({
    mutationFn: () => lancar({ data: { aplicacao_id: aplicacao.id, ...f } }),
    onSuccess: async () => {
      toast.success("Lançamento registrado.");
      setF((x) => ({ ...x, valor: "", observacao: "" }));
      await qc.invalidateQueries({ queryKey: ["aplicacao-movs", aplicacao.id] });
      await qc.invalidateQueries({ queryKey: ["aplicacoes"] });
    },
    onError: (e) => toast.error(e.message),
  });
  const ROTULO = { aporte: "Aporte", resgate: "Resgate", saldo: "Saldo informado" } as const;
  return (
    <Dialog open onOpenChange={(a) => !a && fechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{aplicacao.nome}</DialogTitle>
          <DialogDescription>
            Aporte = dinheiro que entrou na aplicação. Resgate = dinheiro que saiu. Saldo informado
            = o valor que aparece hoje no extrato do banco.
          </DialogDescription>
        </DialogHeader>
        <form
          id="form-mov"
          className="grid grid-cols-2 gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label="Lançamento" htmlFor="mv-tipo">
            <select
              id="mv-tipo"
              className={SELECT}
              value={f.tipo}
              onChange={(e) => setF({ ...f, tipo: e.target.value as typeof f.tipo })}
            >
              <option value="saldo">Atualizar saldo (extrato)</option>
              <option value="aporte">Aporte</option>
              <option value="resgate">Resgate</option>
            </select>
          </Field>
          <Field label="Data" htmlFor="mv-data">
            <Input
              id="mv-data"
              type="date"
              required
              value={f.data}
              onChange={(e) => setF({ ...f, data: e.target.value })}
            />
          </Field>
          <Field label={f.tipo === "saldo" ? "Valor atual (R$)" : "Valor (R$)"} htmlFor="mv-valor">
            <InputDinheiro
              id="mv-valor"
              valor={f.valor}
              aoMudar={(v) => setF({ ...f, valor: v })}
            />
          </Field>
          <Field label="Observação" htmlFor="mv-obs" hint="Opcional.">
            <Input
              id="mv-obs"
              maxLength={300}
              value={f.observacao}
              onChange={(e) => setF({ ...f, observacao: e.target.value })}
            />
          </Field>
        </form>
        <Button type="submit" form="form-mov" disabled={m.isPending}>
          {m.isPending ? "Registrando…" : "Registrar lançamento"}
        </Button>
        <ul className="divide-y text-sm">
          {q.data?.map((x) => (
            <li key={x.id} className="flex items-center justify-between py-2">
              <span>
                {formatarData(x.data)} · {ROTULO[x.tipo]}
                {x.observacao && <span className="text-muted-foreground"> · {x.observacao}</span>}
              </span>
              <span className="num">{formatar(centavos(x.valor))}</span>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="outline" onClick={fechar}>
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
