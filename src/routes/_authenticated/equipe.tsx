import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Pause, Pencil, Play, Plus, Users } from "lucide-react";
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
import { deBanco, formatar } from "@/lib/dominio/dinheiro";
import { exigirAcao } from "@/lib/guarda-rota";
import {
  alternarModeloRecorrente,
  listarEquipe,
  salvarMembroEquipe,
  type MembroEquipe,
  type Vinculo,
} from "@/lib/recorrentes.functions";
import { opcoesTituloPagar } from "@/lib/titulos.functions";
import { useUsuario } from "@/lib/usuario";

export const Route = createFileRoute("/_authenticated/equipe")({
  beforeLoad: exigirAcao("financeiro.ler"),
  head: () => ({ meta: [{ title: "Equipe — Embrasca Financeiro" }] }),
  component: Equipe,
});

const SELECT = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm";
const VINCULO: Record<Vinculo, string> = {
  pj: "Prestador PJ",
  clt: "Colaborador CLT",
  juridico: "Jurídico",
  outro: "Outro",
};
const rotuloMes = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

interface Form {
  id?: string;
  parceiro_id: string;
  vinculo: Vinculo;
  funcao: string;
  descricao: string;
  categoria_id: string;
  dia_vencimento: string;
  valor: string;
  valor_a_definir: boolean;
  data_inicio: string;
  data_fim: string;
  contrato_id: string;
  ativo: boolean;
}
const novo = (): Form => ({
  parceiro_id: "",
  vinculo: "pj",
  funcao: "",
  descricao: "Prestação de serviços",
  categoria_id: "",
  dia_vencimento: "10",
  valor: "",
  valor_a_definir: false,
  data_inicio: new Date().toISOString().slice(0, 7),
  data_fim: "",
  contrato_id: "",
  ativo: true,
});

function Equipe() {
  const listar = useServerFn(listarEquipe);
  const q = useQuery({ queryKey: ["equipe"], queryFn: () => listar() });
  const { pode } = useUsuario();
  const editavel = pode("titulos.editar");
  const qc = useQueryClient();
  const alternar = useServerFn(alternarModeloRecorrente);
  const [editando, setEditando] = useState<Form | null>(null);
  const atualizar = async () => {
    await qc.invalidateQueries({ queryKey: ["equipe"] });
    await qc.invalidateQueries({ queryKey: ["titulos"] });
  };
  const pausar = useMutation({
    mutationFn: (m: MembroEquipe) => alternar({ data: { id: m.id, ativo: !m.ativo } }),
    onSuccess: async () => {
      toast.success("Cadastro atualizado.");
      await atualizar();
    },
    onError: (e) => toast.error(e.message),
  });

  if (q.isLoading) return <Carregando />;
  if (q.isError) return <ErroCarregamento erro={q.error} tentarDeNovo={() => void q.refetch()} />;
  const lista = q.data ?? [];
  const ativos = lista.filter((m) => m.ativo);
  const soma = (xs: MembroEquipe[]) => xs.reduce((a, m) => a + deBanco(m.valor_bruto), 0);
  const porContrato = new Map<string, number>();
  for (const m of ativos)
    porContrato.set(
      m.contrato ?? "Sem contrato",
      (porContrato.get(m.contrato ?? "Sem contrato") ?? 0) + deBanco(m.valor_bruto),
    );

  return (
    <div className="space-y-5">
      <CabecalhoPagina
        titulo="Equipe"
        subtitulo="Prestadores e colaboradores, um por um, com o custo mensal de cada um. O sistema gera a conta a pagar de cada mês e soma os totais."
        icone={Users}
        acoes={
          editavel ? (
            <Button size="sm" onClick={() => setEditando(novo())}>
              <Plus className="size-4 mr-1" /> Nova pessoa
            </Button>
          ) : undefined
        }
      />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Custo mensal da equipe"
          value={formatar(soma(ativos))}
          icon={Users}
          accent="primary"
          caption={`${ativos.length} ${ativos.length === 1 ? "pessoa ativa" : "pessoas ativas"}`}
        />
        {(["pj", "clt", "juridico"] as Vinculo[]).map((v) => {
          const xs = ativos.filter((m) => m.vinculo === v);
          return (
            <KpiCard
              key={v}
              label={VINCULO[v]}
              value={formatar(soma(xs))}
              icon={Users}
              accent="info"
              caption={`${xs.length} ${xs.length === 1 ? "pessoa" : "pessoas"}`}
            />
          );
        })}
      </div>
      {lista.length === 0 ? (
        <Vazio
          titulo="Ninguém cadastrado"
          descricao="Cadastre cada prestador ou colaborador com o valor mensal dele."
        />
      ) : (
        <div className="rounded-lg border overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-muted-foreground">
              <tr>
                <th className="p-3">Pessoa</th>
                <th className="p-3">Vínculo</th>
                <th className="p-3">Contrato</th>
                <th className="p-3">Dia</th>
                <th className="p-3 text-right">Valor mensal</th>
                <th className="p-3">Período</th>
                <th className="p-3">Situação</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody>
              {lista.map((m) => (
                <tr key={m.id} className={`border-t ${m.ativo ? "" : "opacity-60"}`}>
                  <td className="p-3 font-medium">
                    {m.pessoa}
                    <div className="text-xs font-normal text-muted-foreground">
                      {m.funcao ?? m.descricao} · {m.categoria}
                    </div>
                  </td>
                  <td className="p-3">
                    <Badge variant="secondary">{VINCULO[m.vinculo]}</Badge>
                  </td>
                  <td className="p-3">
                    {m.contrato ?? <span className="text-muted-foreground">—</span>}
                  </td>
                  <td className="p-3">dia {m.dia_vencimento}</td>
                  <td className="p-3 num text-right">
                    {m.valor_a_definir ? (
                      <Badge variant="aviso">a definir</Badge>
                    ) : (
                      formatar(deBanco(m.valor_bruto))
                    )}
                  </td>
                  <td className="p-3">
                    {rotuloMes(m.data_inicio)} → {m.data_fim ? rotuloMes(m.data_fim) : "sem fim"}
                  </td>
                  <td className="p-3">
                    <Badge variant={m.ativo ? "sucesso" : "secondary"}>
                      {m.ativo ? "Ativo" : "Pausado"}
                    </Badge>
                  </td>
                  <td className="p-3 text-right whitespace-nowrap">
                    {editavel && (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setEditando({
                              id: m.id,
                              parceiro_id: m.parceiro_id,
                              vinculo: m.vinculo,
                              funcao: m.funcao ?? "",
                              descricao: m.descricao,
                              categoria_id: m.categoria_id,
                              dia_vencimento: String(m.dia_vencimento),
                              valor: m.valor_a_definir
                                ? ""
                                : (deBanco(m.valor_bruto) / 100).toLocaleString("pt-BR", {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2,
                                  }),
                              valor_a_definir: m.valor_a_definir,
                              data_inicio: m.data_inicio.slice(0, 7),
                              data_fim: m.data_fim?.slice(0, 7) ?? "",
                              contrato_id: m.contrato_id ?? "",
                              ativo: m.ativo,
                            })
                          }
                        >
                          <Pencil className="size-4 mr-1" /> Editar
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => pausar.mutate(m)}
                          disabled={pausar.isPending}
                        >
                          {m.ativo ? (
                            <Pause className="size-4 mr-1" />
                          ) : (
                            <Play className="size-4 mr-1" />
                          )}
                          {m.ativo ? "Pausar" : "Retomar"}
                        </Button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {porContrato.size > 0 && (
        <section className="rounded-xl border bg-card p-4">
          <h3 className="font-display font-semibold">Custo mensal por contrato</h3>
          <table className="mt-2 w-full text-sm">
            <tbody>
              {[...porContrato.entries()].map(([nome, v]) => (
                <tr key={nome} className="border-t">
                  <td className="py-2">{nome}</td>
                  <td className="py-2 num text-right">{formatar(v)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <p className="text-xs text-muted-foreground">
        Cada pessoa ativa gera uma conta a pagar por mês (a do mês e a do próximo). Alterar o valor
        vale para os meses ainda não gerados. O 13º, férias e rescisões são lançados como conta
        avulsa em Contas a pagar.
      </p>
      {editando && (
        <DialogoMembro inicial={editando} fechar={() => setEditando(null)} aoSalvar={atualizar} />
      )}
    </div>
  );
}

function DialogoMembro({
  inicial,
  fechar,
  aoSalvar,
}: {
  inicial: Form;
  fechar: () => void;
  aoSalvar: () => Promise<void>;
}) {
  const salvar = useServerFn(salvarMembroEquipe);
  const opcoes = useServerFn(opcoesTituloPagar);
  const qc = useQueryClient();
  const op = useQuery({ queryKey: ["titulos-opcoes", "pagar"], queryFn: () => opcoes() });
  const [f, setF] = useState<Form>(inicial);
  const [novaPessoa, setNovaPessoa] = useState<{
    nome: string;
    resolver: (id: string | null) => void;
  } | null>(null);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const m = useMutation({
    mutationFn: () => salvar({ data: f }),
    onSuccess: async (r) => {
      toast.success(r.geradas > 0 ? `Salvo. ${r.geradas} conta(s) criada(s).` : "Salvo.");
      await aoSalvar();
      fechar();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <>
      <Dialog open onOpenChange={(a) => !a && !m.isPending && fechar()}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{f.id ? "Editar pessoa" : "Nova pessoa da equipe"}</DialogTitle>
            <DialogDescription>
              O sistema cria a conta a pagar dela todo mês, a partir do mês de início.
            </DialogDescription>
          </DialogHeader>
          <form
            id="form-membro"
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              m.mutate();
            }}
          >
            <Field label="Pessoa ou empresa" htmlFor="eq-pessoa">
              <ComboSelect
                id="eq-pessoa"
                valor={f.parceiro_id}
                opcoes={op.data?.parceiros ?? []}
                aoEscolher={(v) => set("parceiro_id", v)}
                aoCriar={(nome) =>
                  new Promise<string | null>((resolver) => setNovaPessoa({ nome, resolver }))
                }
                rotuloCriar="Cadastrar pessoa"
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Vínculo" htmlFor="eq-vinc">
                <select
                  id="eq-vinc"
                  className={SELECT}
                  value={f.vinculo}
                  onChange={(e) => set("vinculo", e.target.value as Vinculo)}
                >
                  {Object.entries(VINCULO).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Função" htmlFor="eq-func" hint="Opcional.">
                <Input
                  id="eq-func"
                  maxLength={120}
                  value={f.funcao}
                  onChange={(e) => set("funcao", e.target.value)}
                  placeholder="Ex.: Analista"
                />
              </Field>
            </div>
            <Field label="Descrição da conta" htmlFor="eq-desc">
              <Input
                id="eq-desc"
                required
                minLength={2}
                maxLength={200}
                value={f.descricao}
                onChange={(e) => set("descricao", e.target.value)}
              />
            </Field>
            <Field label="Categoria" htmlFor="eq-cat">
              <ComboSelect
                id="eq-cat"
                valor={f.categoria_id}
                opcoes={op.data?.categorias ?? []}
                aoEscolher={(v) => set("categoria_id", v)}
                vazio="Categoria não encontrada."
              />
            </Field>
            <Field
              label="Contrato"
              htmlFor="eq-contrato"
              hint="Opcional. O custo entra nos custos reais desse contrato."
            >
              <select
                id="eq-contrato"
                className={SELECT}
                value={f.contrato_id}
                onChange={(e) => set("contrato_id", e.target.value)}
              >
                <option value="">Sem contrato</option>
                {op.data?.contratos.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Dia do pagamento" htmlFor="eq-dia">
                <Input
                  id="eq-dia"
                  type="number"
                  min={1}
                  max={31}
                  required
                  value={f.dia_vencimento}
                  onChange={(e) => set("dia_vencimento", e.target.value)}
                />
              </Field>
              <Field label="Valor mensal (R$)" htmlFor="eq-valor">
                <InputDinheiro
                  id="eq-valor"
                  valor={f.valor}
                  aoMudar={(v) => set("valor", v)}
                  disabled={f.valor_a_definir}
                />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={f.valor_a_definir}
                onChange={(e) => set("valor_a_definir", e.target.checked)}
              />
              Valor a definir
            </label>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Começa em" htmlFor="eq-ini">
                <Input
                  id="eq-ini"
                  type="month"
                  required
                  value={f.data_inicio}
                  onChange={(e) => set("data_inicio", e.target.value)}
                />
              </Field>
              <Field label="Termina em" htmlFor="eq-fim" hint="Opcional.">
                <Input
                  id="eq-fim"
                  type="month"
                  value={f.data_fim}
                  onChange={(e) => set("data_fim", e.target.value)}
                />
              </Field>
            </div>
          </form>
          <DialogFooter>
            <Button variant="outline" onClick={fechar} disabled={m.isPending}>
              Cancelar
            </Button>
            <Button type="submit" form="form-membro" disabled={m.isPending}>
              {m.isPending ? "Salvando…" : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {novaPessoa && (
        <DialogoParceiroRapido
          nome={novaPessoa.nome}
          concluir={async (id) => {
            if (id) await qc.invalidateQueries({ queryKey: ["titulos-opcoes"] });
            novaPessoa.resolver(id);
            setNovaPessoa(null);
          }}
        />
      )}
    </>
  );
}
