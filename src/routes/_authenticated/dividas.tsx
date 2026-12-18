import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Landmark, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/campos";
import { ComboSelect } from "@/components/combo-select";
import { DialogoParceiroRapido } from "@/components/dialogo-parceiro-rapido";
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
import { deBanco, deTexto, formatar } from "@/lib/dominio/dinheiro";
import { formatarData } from "@/lib/dominio/formatos";
import { exigirAcao } from "@/lib/guarda-rota";
import {
  gerarPlanoDivida,
  listarDividas,
  parcelasDaDivida,
  salvarDivida,
  type Divida,
} from "@/lib/dividas.functions";
import { opcoesTituloPagar } from "@/lib/titulos.functions";
import { useUsuario } from "@/lib/usuario";

export const Route = createFileRoute("/_authenticated/dividas")({
  beforeLoad: exigirAcao("financeiro.ler"),
  head: () => ({ meta: [{ title: "Dívidas — Embrasca Financeiro" }] }),
  component: Dividas,
});

const SELECT = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm";
const TIPO = {
  imposto: "Imposto",
  banco: "Banco",
  fornecedor: "Fornecedor",
  outro: "Outro",
} as const;
const valorTexto = (c: number) =>
  (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

interface Form {
  id?: string;
  nome: string;
  tipo: Divida["tipo"];
  parceiro_id: string;
  categoria_id: string;
  valor_total: string;
  ativa: boolean;
  observacao: string;
}

function Dividas() {
  const listar = useServerFn(listarDividas);
  const q = useQuery({ queryKey: ["dividas"], queryFn: () => listar() });
  const { pode } = useUsuario();
  const editavel = pode("titulos.editar");
  const [editando, setEditando] = useState<Form | null>(null);
  const [plano, setPlano] = useState<Divida | null>(null);
  const [aberta, setAberta] = useState<string | null>(null);

  if (q.isLoading) return <Carregando />;
  if (q.isError) return <ErroCarregamento erro={q.error} tentarDeNovo={() => void q.refetch()} />;
  const lista = q.data ?? [];
  const ativas = lista.filter((d) => d.ativa);
  const saldo = ativas.reduce((a, d) => a + deBanco(d.saldo_devedor), 0);
  const semPlano = ativas.filter((d) => d.parcelas_qtd === 0);

  return (
    <div className="space-y-5">
      <CabecalhoPagina
        titulo="Dívidas"
        subtitulo="Impostos atrasados, bancos e fornecedores: o valor total da dívida e o plano de parcelamento. As parcelas viram contas a pagar."
        icone={Landmark}
        acoes={
          editavel ? (
            <Button
              size="sm"
              onClick={() =>
                setEditando({
                  nome: "",
                  tipo: "imposto",
                  parceiro_id: "",
                  categoria_id: "",
                  valor_total: "",
                  ativa: true,
                  observacao: "",
                })
              }
            >
              <Plus className="size-4 mr-1" /> Nova dívida
            </Button>
          ) : undefined
        }
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <KpiCard
          label="Saldo devedor total"
          value={formatar(saldo)}
          icon={Landmark}
          accent="warning"
          caption={`${ativas.length} ${ativas.length === 1 ? "dívida ativa" : "dívidas ativas"}`}
        />
        <KpiCard
          label="Sem plano de parcelamento"
          value={String(semPlano.length)}
          icon={Landmark}
          accent="info"
          caption="Só têm o valor total"
        />
        <KpiCard
          label="Parcelas em aberto"
          value={String(ativas.reduce((a, d) => a + d.parcelas_qtd - d.parcelas_pagas, 0))}
          icon={Landmark}
          accent="primary"
        />
      </div>
      {lista.length === 0 ? (
        <Vazio
          titulo="Nenhuma dívida cadastrada"
          descricao="Cadastre, por exemplo, os impostos federais atrasados ou o empréstimo do banco."
        />
      ) : (
        <div className="space-y-3">
          {lista.map((d) => {
            const total = d.valor_total ? deBanco(d.valor_total) : null;
            const parcelado = deBanco(d.parcelado_total);
            const pct =
              d.parcelas_qtd > 0 ? Math.round((d.parcelas_pagas / d.parcelas_qtd) * 100) : 0;
            return (
              <div
                key={d.id}
                className={`rounded-xl border bg-card p-4 ${d.ativa ? "" : "opacity-60"}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="font-medium">
                      {d.nome} <Badge variant="secondary">{TIPO[d.tipo]}</Badge>{" "}
                      {!d.ativa && <Badge variant="secondary">Encerrada</Badge>}
                    </div>
                    <div className="text-sm text-muted-foreground">
                      Credor: {d.credor} · valor total{" "}
                      {total === null ? "a definir" : formatar(total)}
                      {d.observacao ? ` · ${d.observacao}` : ""}
                    </div>
                  </div>
                  <div className="flex gap-1">
                    {editavel && d.ativa && d.parcelas_qtd === 0 && (
                      <Button size="sm" variant="outline" onClick={() => setPlano(d)}>
                        Criar plano de parcelamento
                      </Button>
                    )}
                    {d.parcelas_qtd > 0 && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setAberta(aberta === d.id ? null : d.id)}
                      >
                        {aberta === d.id
                          ? "Esconder parcelas"
                          : `Parcelas (${d.parcelas_pagas}/${d.parcelas_qtd})`}
                      </Button>
                    )}
                    {editavel && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setEditando({
                            id: d.id,
                            nome: d.nome,
                            tipo: d.tipo,
                            parceiro_id: d.parceiro_id,
                            categoria_id: d.categoria_id,
                            valor_total: total === null ? "" : valorTexto(total),
                            ativa: d.ativa,
                            observacao: d.observacao ?? "",
                          })
                        }
                      >
                        <Pencil className="size-4 mr-1" /> Editar
                      </Button>
                    )}
                  </div>
                </div>
                {d.parcelas_qtd > 0 && (
                  <div className="mt-3 flex items-center gap-3">
                    <Progress value={pct} className="flex-1" />
                    <span className="text-sm num w-12 text-right">{pct}%</span>
                  </div>
                )}
                <div className="mt-1 text-sm">
                  Saldo devedor{" "}
                  <strong className="num">{formatar(deBanco(d.saldo_devedor))}</strong>
                  {d.parcelas_qtd > 0 && total !== null && (
                    <span className="text-muted-foreground">
                      {" "}
                      · parcelado {formatar(parcelado)}
                      {parcelado > total ? ` (encargos de ${formatar(parcelado - total)})` : ""}
                    </span>
                  )}
                </div>
                {aberta === d.id && <Parcelas id={d.id} />}
              </div>
            );
          })}
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Sem plano, o saldo devedor é o valor total. Com plano, é a soma das parcelas ainda não
        pagas. Pague cada parcela em Contas a pagar. Para renegociar, cancele as parcelas em aberto
        (com motivo) e crie um novo plano.
      </p>
      {editando && <DialogoDivida inicial={editando} fechar={() => setEditando(null)} />}
      {plano && <DialogoPlano divida={plano} fechar={() => setPlano(null)} />}
    </div>
  );
}

function Parcelas({ id }: { id: string }) {
  const ler = useServerFn(parcelasDaDivida);
  const q = useQuery({
    queryKey: ["divida-parcelas", id],
    queryFn: () => ler({ data: { divida_id: id } }),
  });
  if (q.isLoading) return <Carregando />;
  return (
    <ul className="mt-3 divide-y border-t text-sm">
      {q.data?.map((p) => (
        <li key={p.id} className="flex items-center justify-between py-2">
          <span>
            Parcela {p.numero} · vence {formatarData(p.vencimento)}
          </span>
          <span className="flex items-center gap-3">
            <span className="num">{formatar(deBanco(p.valor_bruto))}</span>
            <Badge
              variant={
                p.situacao === "paga"
                  ? "sucesso"
                  : p.situacao === "cancelada"
                    ? "secondary"
                    : "info"
              }
            >
              {p.situacao === "paga"
                ? "Paga"
                : p.situacao === "cancelada"
                  ? "Cancelada"
                  : "Em aberto"}
            </Badge>
          </span>
        </li>
      ))}
    </ul>
  );
}

function DialogoDivida({ inicial, fechar }: { inicial: Form; fechar: () => void }) {
  const salvar = useServerFn(salvarDivida);
  const opcoes = useServerFn(opcoesTituloPagar);
  const qc = useQueryClient();
  const op = useQuery({ queryKey: ["titulos-opcoes", "pagar"], queryFn: () => opcoes() });
  const [f, setF] = useState<Form>(inicial);
  const [novo, setNovo] = useState<{ nome: string; resolver: (id: string | null) => void } | null>(
    null,
  );
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const m = useMutation({
    mutationFn: () => salvar({ data: f }),
    onSuccess: async () => {
      toast.success("Dívida salva.");
      await qc.invalidateQueries({ queryKey: ["dividas"] });
      fechar();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <>
      <Dialog open onOpenChange={(a) => !a && !m.isPending && fechar()}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{f.id ? "Editar dívida" : "Nova dívida"}</DialogTitle>
            <DialogDescription>O parcelamento é definido depois, no plano.</DialogDescription>
          </DialogHeader>
          <form
            id="form-divida"
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              m.mutate();
            }}
          >
            <Field label="Nome" htmlFor="dv-nome">
              <Input
                id="dv-nome"
                required
                minLength={2}
                maxLength={120}
                value={f.nome}
                onChange={(e) => set("nome", e.target.value)}
                placeholder="Ex.: Impostos federais atrasados"
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Tipo" htmlFor="dv-tipo">
                <select
                  id="dv-tipo"
                  className={SELECT}
                  value={f.tipo}
                  onChange={(e) => set("tipo", e.target.value as Divida["tipo"])}
                >
                  {Object.entries(TIPO).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                label="Valor total (R$)"
                htmlFor="dv-valor"
                hint="Deixe vazio se ainda não souber."
              >
                <InputDinheiro
                  id="dv-valor"
                  valor={f.valor_total}
                  aoMudar={(v) => set("valor_total", v)}
                />
              </Field>
            </div>
            <Field label="Credor" htmlFor="dv-credor">
              <ComboSelect
                id="dv-credor"
                valor={f.parceiro_id}
                opcoes={op.data?.parceiros ?? []}
                aoEscolher={(v) => set("parceiro_id", v)}
                aoCriar={(nome) =>
                  new Promise<string | null>((resolver) => setNovo({ nome, resolver }))
                }
                rotuloCriar="Cadastrar credor"
              />
            </Field>
            <Field label="Categoria das parcelas" htmlFor="dv-cat">
              <ComboSelect
                id="dv-cat"
                valor={f.categoria_id}
                opcoes={op.data?.categorias ?? []}
                aoEscolher={(v) => set("categoria_id", v)}
                vazio="Categoria não encontrada."
              />
            </Field>
            <Field label="Observação" htmlFor="dv-obs" hint="Opcional.">
              <Input
                id="dv-obs"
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
                Dívida ativa (desmarque quando for quitada ou encerrada)
              </label>
            )}
          </form>
          <DialogFooter>
            <Button variant="outline" onClick={fechar} disabled={m.isPending}>
              Cancelar
            </Button>
            <Button type="submit" form="form-divida" disabled={m.isPending}>
              {m.isPending ? "Salvando…" : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {novo && (
        <DialogoParceiroRapido
          nome={novo.nome}
          concluir={async (id) => {
            if (id) await qc.invalidateQueries({ queryKey: ["titulos-opcoes"] });
            novo.resolver(id);
            setNovo(null);
          }}
        />
      )}
    </>
  );
}

function DialogoPlano({ divida, fechar }: { divida: Divida; fechar: () => void }) {
  const gerar = useServerFn(gerarPlanoDivida);
  const qc = useQueryClient();
  const [f, setF] = useState({ parcelas: "12", valor_parcela: "", primeiro_vencimento: "" });
  const m = useMutation({
    mutationFn: () => gerar({ data: { divida_id: divida.id, ...f } }),
    onSuccess: async (r) => {
      toast.success(`${r.criadas} parcela(s) criada(s) em Contas a pagar.`);
      await qc.invalidateQueries({ queryKey: ["dividas"] });
      await qc.invalidateQueries({ queryKey: ["titulos"] });
      fechar();
    },
    onError: (e) => toast.error(e.message),
  });
  const n = Number(f.parcelas) || 0;
  const parcela = (() => {
    try {
      return f.valor_parcela.trim() ? deTexto(f.valor_parcela) : 0;
    } catch {
      return 0;
    }
  })();
  const total = n * parcela;
  const base = divida.valor_total ? deBanco(divida.valor_total) : null;
  return (
    <Dialog open onOpenChange={(a) => !a && !m.isPending && fechar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Plano de parcelamento · {divida.nome}</DialogTitle>
          <DialogDescription>
            O sistema cria uma conta a pagar por mês, no mesmo dia do 1º vencimento.
          </DialogDescription>
        </DialogHeader>
        <form
          id="form-plano-div"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <Field label="Nº de parcelas" htmlFor="pd-n">
              <Input
                id="pd-n"
                type="number"
                min={1}
                max={240}
                required
                value={f.parcelas}
                onChange={(e) => setF({ ...f, parcelas: e.target.value })}
              />
            </Field>
            <Field label="Valor de cada parcela (R$)" htmlFor="pd-v">
              <InputDinheiro
                id="pd-v"
                valor={f.valor_parcela}
                aoMudar={(v) => setF({ ...f, valor_parcela: v })}
              />
            </Field>
          </div>
          <Field label="1º vencimento" htmlFor="pd-d">
            <Input
              id="pd-d"
              type="date"
              required
              value={f.primeiro_vencimento}
              onChange={(e) => setF({ ...f, primeiro_vencimento: e.target.value })}
            />
          </Field>
          {total > 0 && (
            <div className="rounded-md bg-muted px-3 py-2 text-sm">
              Total parcelado <strong className="num">{formatar(total)}</strong>
              {base !== null && total !== base && (
                <span className="text-muted-foreground">
                  {" "}
                  ·{" "}
                  {total > base
                    ? `encargos de ${formatar(total - base)}`
                    : `${formatar(base - total)} abaixo do valor total`}
                </span>
              )}
            </div>
          )}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={fechar} disabled={m.isPending}>
            Cancelar
          </Button>
          <Button type="submit" form="form-plano-div" disabled={m.isPending}>
            {m.isPending ? "Criando…" : "Criar parcelas"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
