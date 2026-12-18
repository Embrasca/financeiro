import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CalendarClock, Pause, Pencil, Play, Plus, RefreshCw } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/campos";
import { ComboSelect } from "@/components/combo-select";
import { CabecalhoPagina, Carregando, ErroCarregamento, Vazio } from "@/components/estados";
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
import { deBanco, formatar } from "@/lib/dominio/dinheiro";
import { exigirAcao } from "@/lib/guarda-rota";
import { opcoesTituloReceber } from "@/lib/receber.functions";
import {
  alternarModeloRecorrente,
  gerarRecorrentesAgora,
  listarModelosRecorrentes,
  salvarModeloRecorrente,
  type ModeloRecorrente,
} from "@/lib/recorrentes.functions";
import { opcoesTituloPagar } from "@/lib/titulos.functions";
import { useUsuario } from "@/lib/usuario";

export const Route = createFileRoute("/_authenticated/titulos/recorrentes")({
  beforeLoad: exigirAcao("financeiro.ler"),
  head: () => ({ meta: [{ title: "Contas recorrentes — Embrasca Financeiro" }] }),
  component: Recorrentes,
});

const SELECT = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm";
const mesDe = (iso: string | null) => (iso ? iso.slice(0, 7) : "");
const rotuloMes = (iso: string) => {
  const [a, m] = iso.split("-");
  return `${m}/${a}`;
};

interface Form {
  id?: string;
  natureza: "pagar" | "receber";
  parceiro_id: string;
  descricao: string;
  categoria_id: string;
  dia_vencimento: string;
  valor: string;
  valor_a_definir: boolean;
  data_inicio: string;
  data_fim: string;
  ativo: boolean;
}

const novo = (): Form => ({
  natureza: "pagar",
  parceiro_id: "",
  descricao: "",
  categoria_id: "",
  dia_vencimento: "10",
  valor: "",
  valor_a_definir: false,
  data_inicio: new Date().toISOString().slice(0, 7),
  data_fim: "",
  ativo: true,
});

function Recorrentes() {
  const listar = useServerFn(listarModelosRecorrentes);
  const q = useQuery({ queryKey: ["recorrentes"], queryFn: () => listar() });
  const { pode } = useUsuario();
  const editavel = pode("titulos.editar");
  const qc = useQueryClient();
  const [editando, setEditando] = useState<Form | null>(null);
  const alternar = useServerFn(alternarModeloRecorrente);
  const gerar = useServerFn(gerarRecorrentesAgora);

  const atualizar = async () => {
    await qc.invalidateQueries({ queryKey: ["recorrentes"] });
    await qc.invalidateQueries({ queryKey: ["titulos"] });
  };
  const pausar = useMutation({
    mutationFn: (m: ModeloRecorrente) => alternar({ data: { id: m.id, ativo: !m.ativo } }),
    onSuccess: async () => {
      toast.success("Modelo atualizado.");
      await atualizar();
    },
    onError: (e) => toast.error(e.message),
  });
  const gerarAgora = useMutation({
    mutationFn: () => gerar(),
    onSuccess: async (r) => {
      toast.success(
        r.geradas > 0 ? `${r.geradas} conta(s) criada(s).` : "Nada a criar: tudo em dia.",
      );
      await atualizar();
    },
    onError: (e) => toast.error(e.message),
  });

  if (q.isLoading) return <Carregando />;
  if (q.isError) return <ErroCarregamento erro={q.error} tentarDeNovo={() => void q.refetch()} />;
  const lista = q.data ?? [];

  return (
    <div className="space-y-5">
      <CabecalhoPagina
        titulo="Contas recorrentes"
        subtitulo="Cadastre uma vez o que se repete todo mês (aluguel, internet, mensalidade). O sistema cria a conta do mês e a do próximo sozinho, sempre que alguém abre as telas de contas."
        icone={CalendarClock}
        acoes={
          editavel ? (
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => gerarAgora.mutate()}
                disabled={gerarAgora.isPending}
              >
                <RefreshCw className="size-4 mr-1" /> Gerar contas agora
              </Button>
              <Button size="sm" onClick={() => setEditando(novo())}>
                <Plus className="size-4 mr-1" /> Novo modelo
              </Button>
            </div>
          ) : undefined
        }
      />
      {lista.length === 0 ? (
        <Vazio
          titulo="Nenhum modelo ainda"
          descricao="Crie o primeiro: por exemplo, o aluguel do escritório."
        />
      ) : (
        <div className="rounded-lg border overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-muted-foreground">
              <tr>
                <th className="p-3">Descrição</th>
                <th className="p-3">Tipo</th>
                <th className="p-3">Fornecedor / cliente</th>
                <th className="p-3">Dia</th>
                <th className="p-3 text-right">Valor</th>
                <th className="p-3">Período</th>
                <th className="p-3">Situação</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody>
              {lista.map((m) => (
                <tr key={m.id} className={`border-t ${m.ativo ? "" : "opacity-60"}`}>
                  <td className="p-3 font-medium">
                    {m.descricao}
                    <div className="text-xs font-normal text-muted-foreground">
                      {m.categoria} · {m.geradas} conta(s) gerada(s)
                    </div>
                  </td>
                  <td className="p-3">
                    <Badge variant={m.natureza === "receber" ? "sucesso" : "secondary"}>
                      {m.natureza === "receber" ? "Receber" : "Pagar"}
                    </Badge>
                  </td>
                  <td className="p-3">{m.parceiro}</td>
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
                              natureza: m.natureza,
                              parceiro_id: m.parceiro_id,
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
                              data_inicio: mesDe(m.data_inicio),
                              data_fim: mesDe(m.data_fim),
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
      <p className="text-xs text-muted-foreground">
        Alterar um modelo vale para os meses ainda não criados; contas já criadas não mudam
        (edite-as nas telas de contas). Pausar para de criar contas novas e não apaga nada. Se você
        cancelar uma conta criada pelo modelo, ela não volta.
      </p>
      {editando && (
        <DialogoModelo inicial={editando} fechar={() => setEditando(null)} aoSalvar={atualizar} />
      )}
    </div>
  );
}

function DialogoModelo({
  inicial,
  fechar,
  aoSalvar,
}: {
  inicial: Form;
  fechar: () => void;
  aoSalvar: () => Promise<void>;
}) {
  const salvar = useServerFn(salvarModeloRecorrente);
  const pagar = useServerFn(opcoesTituloPagar);
  const receber = useServerFn(opcoesTituloReceber);
  const op = useQuery({
    queryKey: ["recorrentes-opcoes"],
    queryFn: async () => ({ pagar: await pagar(), receber: await receber() }),
  });
  const [f, setF] = useState<Form>(inicial);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const opcoes = op.data?.[f.natureza];
  const m = useMutation({
    mutationFn: () => salvar({ data: { ...f, valor_a_definir: f.valor_a_definir } }),
    onSuccess: async (r) => {
      toast.success(
        r.geradas > 0 ? `Modelo salvo. ${r.geradas} conta(s) criada(s).` : "Modelo salvo.",
      );
      await aoSalvar();
      fechar();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(a) => !a && !m.isPending && fechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{f.id ? "Editar modelo" : "Novo modelo recorrente"}</DialogTitle>
          <DialogDescription>
            O sistema cria uma conta “prevista” por mês, a partir do mês de início.
          </DialogDescription>
        </DialogHeader>
        <form
          id="form-modelo"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label="Tipo" htmlFor="rc-tipo">
            <select
              id="rc-tipo"
              className={SELECT}
              value={f.natureza}
              disabled={!!f.id}
              onChange={(e) =>
                setF({
                  ...f,
                  natureza: e.target.value as Form["natureza"],
                  parceiro_id: "",
                  categoria_id: "",
                })
              }
            >
              <option value="pagar">Conta a pagar (despesa)</option>
              <option value="receber">Conta a receber (receita)</option>
            </select>
          </Field>
          <Field label="Descrição" htmlFor="rc-desc">
            <Input
              id="rc-desc"
              required
              minLength={2}
              maxLength={200}
              value={f.descricao}
              onChange={(e) => set("descricao", e.target.value)}
              placeholder="Ex.: Aluguel do escritório"
            />
          </Field>
          <Field label={f.natureza === "pagar" ? "Fornecedor" : "Cliente"} htmlFor="rc-parceiro">
            <ComboSelect
              id="rc-parceiro"
              valor={f.parceiro_id}
              opcoes={opcoes?.parceiros ?? []}
              aoEscolher={(v) => set("parceiro_id", v)}
              vazio="Cadastre em Clientes e fornecedores."
            />
          </Field>
          <Field label="Categoria" htmlFor="rc-cat">
            <ComboSelect
              id="rc-cat"
              valor={f.categoria_id}
              opcoes={opcoes?.categorias ?? []}
              aoEscolher={(v) => set("categoria_id", v)}
              vazio="Categoria não encontrada."
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field
              label="Dia do vencimento"
              htmlFor="rc-dia"
              hint="Dia 31 vira o último dia dos meses menores."
            >
              <Input
                id="rc-dia"
                type="number"
                min={1}
                max={31}
                required
                value={f.dia_vencimento}
                onChange={(e) => set("dia_vencimento", e.target.value)}
              />
            </Field>
            <Field label="Valor (R$)" htmlFor="rc-valor">
              <InputDinheiro
                id="rc-valor"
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
            Valor a definir (preencho quando a conta chegar, ex.: energia)
          </label>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Começa em" htmlFor="rc-ini">
              <Input
                id="rc-ini"
                type="month"
                required
                value={f.data_inicio}
                onChange={(e) => set("data_inicio", e.target.value)}
              />
            </Field>
            <Field label="Termina em" htmlFor="rc-fim" hint="Opcional.">
              <Input
                id="rc-fim"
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
          <Button type="submit" form="form-modelo" disabled={m.isPending}>
            {m.isPending ? "Salvando…" : "Salvar modelo"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
