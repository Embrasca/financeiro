import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Landmark, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/campos";
import { CabecalhoPagina, Carregando, ErroCarregamento, Vazio } from "@/components/estados";
import { InfoTip } from "@/components/info-tip";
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
  listarContasBancarias,
  ROTULO_TIPO_CONTA,
  salvarContaBancaria,
  TIPOS_CONTA_BANCARIA,
  type ContaBancaria,
  type TipoContaBancaria,
} from "@/lib/baixas.functions";
import { deBanco, formatar } from "@/lib/dominio/dinheiro";
import { formatarData } from "@/lib/dominio/formatos";
import { exigirAcao } from "@/lib/guarda-rota";
import { useUsuario } from "@/lib/usuario";

export const Route = createFileRoute("/_authenticated/cadastros/contas-bancarias")({
  beforeLoad: exigirAcao("financeiro.ler"),
  head: () => ({ meta: [{ title: "Contas bancárias — Embrasca Financeiro" }] }),
  component: ContasBancarias,
});

interface Formulario {
  id?: string;
  nome: string;
  banco: string;
  agencia: string;
  conta: string;
  tipo: TipoContaBancaria;
  saldo_inicial: string;
  data_corte: string;
  ativa: boolean;
}

const hoje = () => new Date().toISOString().slice(0, 10);
const vazio = (): Formulario => ({
  nome: "",
  banco: "",
  agencia: "",
  conta: "",
  tipo: "corrente",
  saldo_inicial: "",
  data_corte: hoje(),
  ativa: true,
});

const SELECT = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm";

function paraFormulario(c: ContaBancaria): Formulario {
  const centavos = deBanco(c.saldo_inicial);
  return {
    id: c.id,
    nome: c.nome,
    banco: c.banco,
    agencia: c.agencia ?? "",
    conta: c.conta ?? "",
    tipo: c.tipo,
    saldo_inicial: (centavos / 100).toLocaleString("pt-BR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }),
    data_corte: c.data_corte,
    ativa: c.ativa,
  };
}

function ContasBancarias() {
  const listar = useServerFn(listarContasBancarias);
  const q = useQuery({ queryKey: ["contas-bancarias"], queryFn: () => listar() });
  const { pode } = useUsuario();
  const editavel = pode("contas_bancarias.editar");
  const [editando, setEditando] = useState<Formulario | null>(null);
  const lista = q.data ?? [];

  return (
    <div className="space-y-6">
      <CabecalhoPagina
        titulo="Contas bancárias"
        subtitulo="De onde sai (ou entra) o dinheiro. É a conta escolhida ao registrar um pagamento."
        icone={Landmark}
        acoes={
          editavel && (
            <Button onClick={() => setEditando(vazio())}>
              <Plus className="size-4 mr-1.5" /> Nova conta bancária
            </Button>
          )
        }
      />
      {q.isLoading && <Carregando />}
      {q.isError && <ErroCarregamento erro={q.error} tentarDeNovo={() => q.refetch()} />}
      {q.data && lista.length === 0 && (
        <Vazio
          titulo="Nenhuma conta bancária"
          descricao={editavel ? "Cadastre a primeira em “Nova conta bancária”." : undefined}
        />
      )}
      {lista.length > 0 && (
        <div className="rounded-2xl border border-border bg-card shadow-soft overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground border-b">
              <tr>
                <th className="text-left p-3">Nome</th>
                <th className="text-left p-3">Banco</th>
                <th className="text-left p-3">Agência / conta</th>
                <th className="text-left p-3">Tipo</th>
                <th className="text-right p-3">
                  Saldo inicial{" "}
                  <InfoTip>
                    Saldo do dia da “data do saldo”. Os pagamentos registrados depois dessa data
                    entram a partir dele (o saldo atual chega com a conciliação).
                  </InfoTip>
                </th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody>
              {lista.map((c) => (
                <tr key={c.id} className={`border-t ${c.ativa ? "" : "opacity-50"}`}>
                  <td className="p-3 font-medium">
                    {c.nome}
                    {!c.ativa && (
                      <Badge variant="secondary" className="ml-2">
                        inativa
                      </Badge>
                    )}
                  </td>
                  <td className="p-3">{c.banco}</td>
                  <td className="p-3 text-muted-foreground">
                    {[c.agencia, c.conta].filter(Boolean).join(" / ") || "—"}
                  </td>
                  <td className="p-3">{ROTULO_TIPO_CONTA[c.tipo]}</td>
                  <td className="p-3 text-right num">
                    {formatar(deBanco(c.saldo_inicial))}
                    <div className="text-xs text-muted-foreground">
                      em {formatarData(c.data_corte)}
                    </div>
                  </td>
                  <td className="p-3 text-right">
                    {editavel && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditando(paraFormulario(c))}
                      >
                        <Pencil className="size-4 mr-1" /> Editar
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editando && <DialogoConta inicial={editando} fechar={() => setEditando(null)} />}
    </div>
  );
}

function DialogoConta({ inicial, fechar }: { inicial: Formulario; fechar: () => void }) {
  const salvar = useServerFn(salvarContaBancaria);
  const qc = useQueryClient();
  const [f, setF] = useState(inicial);
  const set = <K extends keyof Formulario>(k: K, v: Formulario[K]) => setF({ ...f, [k]: v });
  const m = useMutation({
    mutationFn: () => salvar({ data: f }),
    onSuccess: async () => {
      toast.success(inicial.id ? "Conta bancária atualizada." : "Conta bancária cadastrada.");
      await qc.invalidateQueries({ queryKey: ["contas-bancarias"] });
      await qc.invalidateQueries({ queryKey: ["opcoes-baixa"] });
      fechar();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(a) => !a && fechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{inicial.id ? "Editar conta bancária" : "Nova conta bancária"}</DialogTitle>
          <DialogDescription>
            A conta contábil correspondente fica pendente até o contador indicar.
          </DialogDescription>
        </DialogHeader>
        <form
          id="form-banco"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field
            label="Nome"
            htmlFor="cb-nome"
            hint="Como a equipe reconhece: ex. Sicoob Corrente."
          >
            <Input
              id="cb-nome"
              value={f.nome}
              onChange={(e) => set("nome", e.target.value)}
              required
              minLength={2}
              maxLength={80}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Banco" htmlFor="cb-banco">
              <Input
                id="cb-banco"
                value={f.banco}
                onChange={(e) => set("banco", e.target.value)}
                required
                minLength={2}
                maxLength={80}
              />
            </Field>
            <Field label="Tipo" htmlFor="cb-tipo">
              <select
                id="cb-tipo"
                className={SELECT}
                value={f.tipo}
                onChange={(e) => set("tipo", e.target.value as TipoContaBancaria)}
              >
                {TIPOS_CONTA_BANCARIA.map((t) => (
                  <option key={t} value={t}>
                    {ROTULO_TIPO_CONTA[t]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Agência" htmlFor="cb-ag">
              <Input
                id="cb-ag"
                value={f.agencia}
                onChange={(e) => set("agencia", e.target.value)}
                maxLength={40}
              />
            </Field>
            <Field label="Conta" htmlFor="cb-conta">
              <Input
                id="cb-conta"
                value={f.conta}
                onChange={(e) => set("conta", e.target.value)}
                maxLength={40}
              />
            </Field>
            <Field label="Saldo inicial (R$)" htmlFor="cb-saldo">
              <Input
                id="cb-saldo"
                inputMode="decimal"
                className="text-right num"
                placeholder="0,00"
                value={f.saldo_inicial}
                onChange={(e) => set("saldo_inicial", e.target.value)}
              />
            </Field>
            <Field label="Data do saldo" htmlFor="cb-data">
              <Input
                id="cb-data"
                type="date"
                value={f.data_corte}
                onChange={(e) => set("data_corte", e.target.value)}
                required
              />
            </Field>
          </div>
          {inicial.id && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={f.ativa}
                onChange={(e) => set("ativa", e.target.checked)}
              />
              Conta ativa (desmarque para parar de usar em novos pagamentos)
            </label>
          )}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={fechar} disabled={m.isPending}>
            Cancelar
          </Button>
          <Button type="submit" form="form-banco" disabled={m.isPending}>
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
