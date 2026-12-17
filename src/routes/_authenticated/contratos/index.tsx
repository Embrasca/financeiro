import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { FileSignature, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/campos";
import { ComboSelect } from "@/components/combo-select";
import { CabecalhoPagina, Carregando, ErroCarregamento, Vazio } from "@/components/estados";
import { DialogoParceiroRapido } from "@/components/dialogo-parceiro-rapido";
import { InputDinheiro } from "@/components/input-dinheiro";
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
  listarContratos,
  opcoesContrato,
  ROTULO_SITUACAO_CONTRATO,
  salvarContrato,
} from "@/lib/contratos.functions";
import { deBanco, formatar } from "@/lib/dominio/dinheiro";
import { formatarData } from "@/lib/dominio/formatos";
import { exigirAcao } from "@/lib/guarda-rota";
import { apagarRascunho, guardarRascunho, lerRascunho, useAvisoAoSair } from "@/lib/rascunho";
import { useUsuario } from "@/lib/usuario";

export const Route = createFileRoute("/_authenticated/contratos/")({
  beforeLoad: exigirAcao("financeiro.ler"),
  head: () => ({ meta: [{ title: "Contratos — Embrasca Financeiro" }] }),
  component: Contratos,
});

function Contratos() {
  const listar = useServerFn(listarContratos);
  const q = useQuery({ queryKey: ["contratos"], queryFn: () => listar() });
  const { pode } = useUsuario();
  const [novo, setNovo] = useState(false);

  return (
    <div className="space-y-6">
      <CabecalhoPagina
        titulo="Contratos"
        subtitulo="Cada contrato com um cliente: quanto vamos receber, quanto já entrou e quanto custa entregar."
        icone={FileSignature}
        acoes={
          pode("titulos.editar") && (
            <Button onClick={() => setNovo(true)}>
              <Plus className="size-4 mr-1" /> Novo contrato
            </Button>
          )
        }
      />
      {q.isPending ? (
        <Carregando />
      ) : q.isError ? (
        <ErroCarregamento erro={q.error} tentarDeNovo={() => q.refetch()} />
      ) : q.data.length === 0 ? (
        <Vazio
          titulo="Nenhum contrato ainda"
          descricao="Cadastre o primeiro contrato para acompanhar o que entra e o que sai dele."
        />
      ) : (
        <div className="rounded-xl border border-border bg-card shadow-soft overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs uppercase tracking-wider text-muted-foreground">
              <tr className="border-b border-border">
                <th className="text-left p-3">Contrato</th>
                <th className="text-left p-3">Vigência</th>
                <th className="text-right p-3">Valor</th>
                <th className="text-right p-3">Recebido</th>
                <th className="text-right p-3">A receber</th>
                <th className="text-right p-3">Custos</th>
                <th className="text-left p-3">Situação</th>
              </tr>
            </thead>
            <tbody>
              {q.data.map((c) => (
                <tr key={c.id} className="border-b border-border last:border-0 hover:bg-muted/40">
                  <td className="p-3">
                    <Link
                      to="/contratos/$id"
                      params={{ id: c.id }}
                      className="font-medium text-primary hover:underline"
                    >
                      {c.cliente} · {c.nome}
                    </Link>
                    {c.numero && <div className="text-xs text-muted-foreground">Nº {c.numero}</div>}
                  </td>
                  <td className="p-3 whitespace-nowrap">
                    {formatarData(c.inicio)} → {c.fim ? formatarData(c.fim) : "sem fim"}
                  </td>
                  <td className="p-3 text-right num">{formatar(deBanco(c.valor_total))}</td>
                  <td className="p-3 text-right num">{formatar(deBanco(c.recebido))}</td>
                  <td className="p-3 text-right num">{formatar(deBanco(c.a_receber))}</td>
                  <td className="p-3 text-right num">
                    {formatar(deBanco(c.custos_realizados))}
                    <div className="text-xs text-muted-foreground">
                      de {formatar(deBanco(c.custos_previstos))} previstos
                    </div>
                  </td>
                  <td className="p-3">
                    <Badge variant={c.situacao === "em_andamento" ? "default" : "secondary"}>
                      {ROTULO_SITUACAO_CONTRATO[c.situacao]}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {novo && <DialogoContrato fechar={() => setNovo(false)} />}
    </div>
  );
}

export interface FormContrato {
  id?: string;
  parceiro_id: string;
  nome: string;
  numero: string;
  valor_total: string;
  inicio: string;
  fim: string;
  situacao: "em_andamento" | "suspenso" | "encerrado";
  observacao: string;
  parcelas: number;
  primeiro_vencimento: string;
}

const CHAVE_RASCUNHO = "contrato-novo";
const SELECT_CLASSE = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm";

export const CONTRATO_VAZIO: FormContrato = {
  parceiro_id: "",
  nome: "",
  numero: "",
  valor_total: "",
  inicio: "",
  fim: "",
  situacao: "em_andamento",
  observacao: "",
  parcelas: 0,
  primeiro_vencimento: "",
};

/** Cadastro/edição do contrato. Ao criar, pode já gerar o plano de parcelas (editável depois). */
export function DialogoContrato({
  inicial = CONTRATO_VAZIO,
  fechar,
}: {
  inicial?: FormContrato;
  fechar: () => void;
}) {
  const opcoes = useServerFn(opcoesContrato);
  const qc = useQueryClient();
  const nav = useNavigate();
  const clientes = useQuery({ queryKey: ["opcoes-contrato"], queryFn: () => opcoes() });
  const salvar = useServerFn(salvarContrato);
  const editando = !!inicial.id;
  // Contrato novo: se sobrou um rascunho (aba fechada sem querer), ele volta preenchido.
  const [f, setF] = useState<FormContrato>(() => {
    if (editando) return inicial;
    const guardado = lerRascunho<FormContrato>(CHAVE_RASCUNHO);
    return guardado ? { ...inicial, ...guardado, id: undefined } : inicial;
  });
  const [recuperado] = useState(() => !editando && lerRascunho(CHAVE_RASCUNHO) !== null);
  const alterado = JSON.stringify(f) !== JSON.stringify(inicial);
  useAvisoAoSair(alterado);
  const set = <K extends keyof FormContrato>(k: K, v: FormContrato[K]) => {
    const novo = { ...f, [k]: v };
    setF(novo);
    if (!editando) guardarRascunho(CHAVE_RASCUNHO, novo);
  };
  const tentarFechar = () => {
    if (alterado && !window.confirm("Há alterações não salvas. Sair mesmo assim?")) return;
    fechar();
  };
  const [pedido, setPedido] = useState<{
    nome: string;
    resolver: (id: string | null) => void;
  } | null>(null);

  const m = useMutation({
    mutationFn: () =>
      salvar({
        data: {
          ...f,
          id: f.id,
          primeiro_vencimento: f.parcelas > 0 ? f.primeiro_vencimento : "",
        },
      }),
    onSuccess: async (r) => {
      apagarRascunho(CHAVE_RASCUNHO);
      toast.success(editando ? "Contrato atualizado." : "Contrato criado.");
      await qc.invalidateQueries({ queryKey: ["contratos"] });
      await qc.invalidateQueries({ queryKey: ["contrato", r.id] });
      fechar();
      if (!editando) void nav({ to: "/contratos/$id", params: { id: r.id } });
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <>
      <Dialog open onOpenChange={(a) => !a && !m.isPending && tentarFechar()}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editando ? "Editar contrato" : "Novo contrato"}</DialogTitle>
            <DialogDescription>
              O contrato é a base: depois você acompanha parcelas a receber e custos na página dele.
            </DialogDescription>
            {recuperado && (
              <p className="text-xs text-muted-foreground">Rascunho anterior recuperado.</p>
            )}
          </DialogHeader>
          <form
            id="form-contrato"
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              m.mutate();
            }}
          >
            <Field label="Cliente" hint="Quem contratou. Cadastre em Clientes e fornecedores.">
              <ComboSelect
                valor={f.parceiro_id}
                opcoes={clientes.data ?? []}
                aoEscolher={(id) => set("parceiro_id", id)}
                aoCriar={(nome) =>
                  new Promise<string | null>((resolver) => setPedido({ nome, resolver }))
                }
                rotuloCriar="Adicionar cliente"
                placeholder="Buscar ou cadastrar cliente… (ex.: Arteris Fluminense)"
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field
                label="Nome / objeto"
                htmlFor="ct-nome"
                hint="Ex.: Gestão ambiental da obra X."
              >
                <Input
                  id="ct-nome"
                  required
                  maxLength={160}
                  value={f.nome}
                  onChange={(e) => set("nome", e.target.value)}
                />
              </Field>
              <Field label="Número do contrato" htmlFor="ct-num" hint="Opcional.">
                <Input
                  id="ct-num"
                  maxLength={60}
                  value={f.numero}
                  onChange={(e) => set("numero", e.target.value)}
                />
              </Field>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Valor total (R$)" htmlFor="ct-valor" hint="Valor cheio do contrato.">
                <InputDinheiro
                  id="ct-valor"
                  valor={f.valor_total}
                  aoMudar={(v) => set("valor_total", v)}
                />
              </Field>
              <Field label="Início" htmlFor="ct-ini">
                <Input
                  id="ct-ini"
                  type="date"
                  required
                  value={f.inicio}
                  onChange={(e) => set("inicio", e.target.value)}
                />
              </Field>
              <Field label="Fim" htmlFor="ct-fim" hint="Opcional.">
                <Input
                  id="ct-fim"
                  type="date"
                  value={f.fim}
                  onChange={(e) => set("fim", e.target.value)}
                />
              </Field>
            </div>
            <Field label="Situação" htmlFor="ct-sit">
              <select
                id="ct-sit"
                className={SELECT_CLASSE}
                value={f.situacao}
                onChange={(e) => set("situacao", e.target.value as FormContrato["situacao"])}
              >
                {Object.entries(ROTULO_SITUACAO_CONTRATO).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            {!editando && (
              <div className="grid grid-cols-2 gap-3 rounded-md bg-muted/50 p-3">
                <Field
                  label="Gerar parcelas mensais"
                  htmlFor="ct-parc"
                  hint="0 = não gerar agora. Você poderá editar cada parcela depois."
                >
                  <Input
                    id="ct-parc"
                    type="number"
                    min={0}
                    max={120}
                    value={f.parcelas}
                    onChange={(e) => set("parcelas", Number(e.target.value) || 0)}
                  />
                </Field>
                <Field label="Primeiro vencimento" htmlFor="ct-pv">
                  <Input
                    id="ct-pv"
                    type="date"
                    disabled={f.parcelas === 0}
                    required={f.parcelas > 0}
                    value={f.primeiro_vencimento}
                    onChange={(e) => set("primeiro_vencimento", e.target.value)}
                  />
                </Field>
              </div>
            )}
            <Field label="Observações" htmlFor="ct-obs" hint="Opcional.">
              <Input
                id="ct-obs"
                maxLength={1000}
                value={f.observacao}
                onChange={(e) => set("observacao", e.target.value)}
              />
            </Field>
          </form>
          <DialogFooter>
            <Button variant="outline" onClick={tentarFechar} disabled={m.isPending}>
              Cancelar
            </Button>
            <Button type="submit" form="form-contrato" disabled={m.isPending}>
              {m.isPending ? "Salvando…" : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {pedido && (
        <DialogoParceiroRapido
          nome={pedido.nome}
          papel="cliente"
          concluir={async (id) => {
            if (id) await qc.invalidateQueries({ queryKey: ["opcoes-contrato"] });
            pedido.resolver(id);
            setPedido(null);
          }}
        />
      )}
    </>
  );
}
