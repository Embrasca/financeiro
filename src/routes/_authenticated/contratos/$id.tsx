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
  TrendingDown,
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
import { listarAnexos } from "@/lib/anexos.functions";
import {
  cancelarParcela,
  detalheContrato,
  gerarParcelas,
  ROTULO_SITUACAO_CONTRATO,
  ROTULO_TIPO_CUSTO,
  salvarParcela,
  salvarRubrica,
  TIPOS_CUSTO,
  type DetalheContrato,
  type Parcela,
  type Rubrica,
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
    parcelas: 0,
    primeiro_vencimento: "",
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
          caption={`Parcelas planejadas: ${formatar(r.planejado_parcelas)}`}
        />
        <KpiCard
          label="Recebido"
          value={formatar(r.recebido)}
          icon={HandCoins}
          accent="success"
          caption={`Ainda a receber: ${formatar(r.a_receber)}`}
        />
        <KpiCard
          label="Custos realizados"
          value={formatar(r.custos_pagos)}
          icon={TrendingDown}
          accent="warning"
          caption={`Previstos: ${formatar(r.custos_previstos)} · a pagar: ${formatar(r.custos_a_pagar)}`}
        />
        <KpiCard
          label="Resultado até agora"
          value={formatar(r.margem_atual)}
          icon={r.margem_atual >= 0 ? TrendingUp : Wallet}
          accent={r.margem_atual >= 0 ? "success" : "warning"}
          caption={`Resultado previsto: ${formatar(r.margem_prevista)}`}
        />
      </div>

      <GraficoMensal d={d} />
      <Parcelas d={d} editavel={editavel} />
      <Custos d={d} editavel={editavel} />
      <Anexo id={c.id} editavel={editavel} nome={c.nome} cliente={c.cliente} inicio={c.inicio} />
      {editando && <DialogoContrato inicial={inicial} fechar={() => setEditando(false)} />}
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

/* ----------------------------- parcelas a receber ----------------------------- */

function Parcelas({ d, editavel }: { d: DetalheContrato; editavel: boolean }) {
  const { pode } = useUsuario();
  const [edit, setEdit] = useState<Partial<Parcela> | null>(null);
  const [receber, setReceber] = useState<Parcela | null>(null);
  const [gerar, setGerar] = useState(false);
  const [cancelar, setCancelar] = useState<Parcela | null>(null);
  const cancelarFn = useServerFn(cancelarParcela);
  const qc = useQueryClient();
  const cancela = useMutation({
    mutationFn: (v: { id: string; motivo: string }) => cancelarFn({ data: v }),
    onSuccess: async () => {
      toast.success("Parcela cancelada.");
      setCancelar(null);
      await qc.invalidateQueries({ queryKey: ["contrato", d.contrato.id] });
    },
    onError: (e) => toast.error(e.message),
  });
  const [motivo, setMotivo] = useState("");

  return (
    <section className="rounded-xl border border-border bg-card p-5 shadow-soft space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display font-semibold">Parcelas a receber</h2>
          <p className="text-xs text-muted-foreground">
            O "planejado" é o que o contrato previa. Se o recebimento real mudar, edite a parcela: o
            planejado fica guardado para comparação.
          </p>
        </div>
        {editavel && (
          <div className="flex gap-2">
            {d.parcelas.length === 0 && (
              <Button variant="outline" onClick={() => setGerar(true)}>
                Gerar plano de parcelas
              </Button>
            )}
            <Button onClick={() => setEdit({})}>
              <Plus className="size-4 mr-1" /> Parcela
            </Button>
          </div>
        )}
      </div>
      {d.parcelas.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhuma parcela cadastrada.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs uppercase tracking-wider text-muted-foreground">
              <tr className="border-b border-border">
                <th className="text-left p-2">Parcela</th>
                <th className="text-left p-2">Vencimento</th>
                <th className="text-right p-2">Valor</th>
                <th className="text-right p-2">Planejado</th>
                <th className="text-left p-2">Situação</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {d.parcelas.map((p) => {
                const mudou =
                  p.valor_planejado !== null &&
                  (deBanco(p.valor_planejado) !== deBanco(p.valor_bruto) ||
                    p.vencimento_planejado !== p.vencimento);
                const aberta = p.situacao === "prevista" || p.situacao === "vencida";
                return (
                  <tr key={p.id} className="border-b border-border last:border-0">
                    <td className="p-2">{p.descricao}</td>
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
                    <td className="p-2 text-right num text-muted-foreground">
                      {p.valor_planejado === null ? (
                        "—"
                      ) : (
                        <>
                          {formatar(deBanco(p.valor_planejado))}
                          {mudou && <div className="text-xs text-warning-foreground">alterada</div>}
                        </>
                      )}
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
                          <Button size="sm" variant="ghost" onClick={() => setEdit(p)}>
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
      {edit && (
        <DialogoParcela contratoId={d.contrato.id} inicial={edit} fechar={() => setEdit(null)} />
      )}
      {gerar && <DialogoGerar contratoId={d.contrato.id} fechar={() => setGerar(false)} />}
      {receber && (
        <DialogoBaixa
          natureza="receber"
          titulo={{
            id: receber.id,
            parceiro: d.contrato.cliente,
            descricao: receber.descricao,
            vencimento: receber.vencimento,
            valor: deBanco(receber.valor_bruto),
            numero_documento: d.contrato.numero,
          }}
          fechar={() => setReceber(null)}
        />
      )}
      {cancelar && (
        <Dialog open onOpenChange={(a) => !a && setCancelar(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Cancelar parcela</DialogTitle>
              <DialogDescription>{cancelar.descricao}</DialogDescription>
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
                Cancelar parcela
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}

function DialogoParcela({
  contratoId,
  inicial,
  fechar,
}: {
  contratoId: string;
  inicial: Partial<Parcela>;
  fechar: () => void;
}) {
  const salvar = useServerFn(salvarParcela);
  const qc = useQueryClient();
  const [f, setF] = useState({
    descricao: inicial.descricao ?? "",
    vencimento: inicial.vencimento ?? "",
    valor: inicial.valor_bruto ? paraCampo(inicial.valor_bruto) : "",
  });
  const m = useMutation({
    mutationFn: () => salvar({ data: { id: inicial.id, contrato_id: contratoId, ...f } }),
    onSuccess: async () => {
      toast.success("Parcela salva.");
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
          <DialogTitle>{inicial.id ? "Editar parcela" : "Nova parcela"}</DialogTitle>
          <DialogDescription>
            Ajuste valor ou data conforme o combinado real de recebimento.
          </DialogDescription>
        </DialogHeader>
        <form
          id="form-parcela"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label="Descrição" htmlFor="pc-desc">
            <Input
              id="pc-desc"
              required
              maxLength={200}
              value={f.descricao}
              onChange={(e) => setF({ ...f, descricao: e.target.value })}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Vencimento" htmlFor="pc-venc">
              <Input
                id="pc-venc"
                type="date"
                required
                value={f.vencimento}
                onChange={(e) => setF({ ...f, vencimento: e.target.value })}
              />
            </Field>
            <Field label="Valor (R$)" htmlFor="pc-valor">
              <InputDinheiro
                id="pc-valor"
                valor={f.valor}
                aoMudar={(v) => setF({ ...f, valor: v })}
              />
            </Field>
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={fechar} disabled={m.isPending}>
            Cancelar
          </Button>
          <Button type="submit" form="form-parcela" disabled={m.isPending}>
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DialogoGerar({ contratoId, fechar }: { contratoId: string; fechar: () => void }) {
  const gerarFn = useServerFn(gerarParcelas);
  const qc = useQueryClient();
  const [n, setN] = useState(12);
  const [primeiro, setPrimeiro] = useState("");
  const m = useMutation({
    mutationFn: () =>
      gerarFn({ data: { contrato_id: contratoId, parcelas: n, primeiro_vencimento: primeiro } }),
    onSuccess: async () => {
      toast.success("Parcelas geradas.");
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
          <DialogTitle>Gerar plano de parcelas</DialogTitle>
          <DialogDescription>
            Divide o valor do contrato em parcelas mensais iguais. Depois você edita cada uma.
          </DialogDescription>
        </DialogHeader>
        <form
          id="form-gerar"
          className="grid grid-cols-2 gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label="Quantidade" htmlFor="gp-n">
            <Input
              id="gp-n"
              type="number"
              min={1}
              max={120}
              value={n}
              onChange={(e) => setN(Number(e.target.value) || 1)}
            />
          </Field>
          <Field label="Primeiro vencimento" htmlFor="gp-v">
            <Input
              id="gp-v"
              type="date"
              required
              value={primeiro}
              onChange={(e) => setPrimeiro(e.target.value)}
            />
          </Field>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={fechar} disabled={m.isPending}>
            Cancelar
          </Button>
          <Button type="submit" form="form-gerar" disabled={m.isPending}>
            Gerar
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
