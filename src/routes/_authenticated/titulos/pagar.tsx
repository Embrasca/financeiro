import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  CalendarClock,
  CircleDollarSign,
  FileUp,
  HelpCircle,
  Pencil,
  Plus,
  Receipt,
  X,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/campos";
import { CabecalhoPagina, Carregando, ErroCarregamento, Vazio } from "@/components/estados";
import { ImportarContas } from "@/components/importar-contas";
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
import { useCompetencia } from "@/lib/competencia-context";
import { rotuloCompetencia } from "@/lib/dominio/competencia";
import { deBanco, deTexto, formatar } from "@/lib/dominio/dinheiro";
import { formatarData } from "@/lib/dominio/formatos";
import { exigirAcao } from "@/lib/guarda-rota";
import {
  cancelarTituloPagar,
  listarTitulosPagar,
  opcoesTituloPagar,
  salvarTituloPagar,
  type SituacaoTitulo,
  type Titulo,
} from "@/lib/titulos.functions";
import { useUsuario } from "@/lib/usuario";

export const Route = createFileRoute("/_authenticated/titulos/pagar")({
  beforeLoad: exigirAcao("financeiro.ler"),
  head: () => ({ meta: [{ title: "Contas a pagar — Embrasca Financeiro" }] }),
  component: ContasAPagar,
});

type Filtro = "abertas" | "vencida" | "paga" | "cancelada" | "todas";
const FILTROS: { id: Filtro; rotulo: string }[] = [
  { id: "abertas", rotulo: "Em aberto" },
  { id: "vencida", rotulo: "Vencidas" },
  { id: "paga", rotulo: "Pagas" },
  { id: "cancelada", rotulo: "Canceladas" },
  { id: "todas", rotulo: "Todas" },
];

const SITUACAO: Record<
  SituacaoTitulo,
  { rotulo: string; variante: "info" | "perigo" | "sucesso" | "secondary" }
> = {
  prevista: { rotulo: "A vencer", variante: "info" },
  vencida: { rotulo: "Vencida", variante: "perigo" },
  paga: { rotulo: "Paga", variante: "sucesso" },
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

const SELECT = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm";
const centavos = (t: Titulo) => deBanco(t.valor_bruto);

function ContasAPagar() {
  const listar = useServerFn(listarTitulosPagar);
  const q = useQuery({ queryKey: ["titulos", "pagar"], queryFn: () => listar() });
  const { pode } = useUsuario();
  const editavel = pode("titulos.editar");
  const { competencia } = useCompetencia();
  const [filtro, setFiltro] = useState<Filtro>("abertas");
  const [todosOsMeses, setTodosOsMeses] = useState(false);
  const [editando, setEditando] = useState<Formulario | null>(null);
  const [cancelando, setCancelando] = useState<Titulo | null>(null);
  const [importando, setImportando] = useState(false);

  const doMes = (q.data ?? []).filter((t) => todosOsMeses || t.competencia === competencia);
  const lista = doMes.filter((t) =>
    filtro === "todas"
      ? true
      : filtro === "abertas"
        ? t.situacao === "prevista" || t.situacao === "vencida"
        : t.situacao === filtro,
  );
  const soma = (xs: Titulo[]) => xs.reduce((a, t) => a + centavos(t), 0);
  const abertas = doMes.filter((t) => t.situacao === "prevista" || t.situacao === "vencida");
  const vencidas = doMes.filter((t) => t.situacao === "vencida");
  const aVencer = doMes.filter((t) => t.situacao === "prevista");
  const aDefinir = abertas.filter((t) => t.valor_a_definir);
  const contagem = (f: Filtro) =>
    f === "todas"
      ? doMes.length
      : f === "abertas"
        ? abertas.length
        : doMes.filter((t) => t.situacao === f).length;

  return (
    <div className="space-y-6">
      <CabecalhoPagina
        titulo="Contas a pagar"
        subtitulo={
          todosOsMeses
            ? "Todas as competências."
            : `Competência ${rotuloCompetencia(competencia)} (muda no seletor do topo).`
        }
        icone={Receipt}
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
          label="Total em aberto"
          value={formatar(soma(abertas))}
          icon={CircleDollarSign}
          caption={`${abertas.length} contas`}
        />
        <KpiCard
          label="Vencidas"
          value={formatar(soma(vencidas))}
          icon={AlertTriangle}
          accent="warning"
          caption={`${vencidas.length} contas`}
        />
        <KpiCard
          label="A vencer"
          value={formatar(soma(aVencer))}
          icon={CalendarClock}
          accent="info"
          caption={`${aVencer.length} contas`}
        />
        <KpiCard
          label="Valor a definir"
          value={String(aDefinir.length)}
          icon={HelpCircle}
          accent="success"
          caption="contas sem valor ainda"
        />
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
            onChange={(e) => setTodosOsMeses(e.target.checked)}
          />
          Ver todos os meses
        </label>
      </div>

      {q.isLoading && <Carregando />}
      {q.isError && <ErroCarregamento erro={q.error} tentarDeNovo={() => q.refetch()} />}
      {q.data && lista.length === 0 && (
        <Vazio
          titulo="Nenhuma conta aqui"
          descricao={
            editavel
              ? "Use “Nova conta” ou “Importar planilha” para cadastrar as contas do mês."
              : undefined
          }
        />
      )}
      {lista.length > 0 && (
        <div className="rounded-2xl border border-border bg-card shadow-soft overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground border-b">
              <tr>
                <th className="text-left p-3">Vencimento</th>
                <th className="text-left p-3">Fornecedor e descrição</th>
                <th className="text-left p-3">Categoria</th>
                <th className="text-right p-3">Valor</th>
                <th className="text-left p-3">Situação</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody>
              {lista.map((t) => {
                const s = SITUACAO[t.situacao];
                return (
                  <tr key={t.id} className="border-t">
                    <td className="p-3 data">{formatarData(t.vencimento)}</td>
                    <td className="p-3">
                      <div className="font-medium">{t.parceiro}</div>
                      <div className="text-xs text-muted-foreground">
                        {t.descricao}
                        {t.numero_documento && ` · doc. ${t.numero_documento}`}
                      </div>
                    </td>
                    <td className="p-3 text-muted-foreground">{t.categoria}</td>
                    <td className="p-3 num">
                      {t.valor_a_definir ? (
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
                      {t.situacao === "cancelada" && t.motivo_cancelamento && (
                        <div className="text-xs text-muted-foreground mt-1">
                          {t.motivo_cancelamento}
                        </div>
                      )}
                    </td>
                    <td className="p-3 text-right whitespace-nowrap">
                      {editavel && t.situacao_gravada === "prevista" && (
                        <>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setEditando(paraFormulario(t))}
                          >
                            <Pencil className="size-4 mr-1" /> Editar
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setCancelando(t)}>
                            <X className="size-4 mr-1" /> Cancelar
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

      {editando && <DialogoConta inicial={editando} fechar={() => setEditando(null)} />}
      {cancelando && <DialogoCancelar titulo={cancelando} fechar={() => setCancelando(null)} />}
      {importando && (
        <ImportarContas competencia={competencia} fechar={() => setImportando(false)} />
      )}
    </div>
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

function DialogoConta({ inicial, fechar }: { inicial: Formulario; fechar: () => void }) {
  const salvar = useServerFn(salvarTituloPagar);
  const opcoes = useServerFn(opcoesTituloPagar);
  const qo = useQuery({ queryKey: ["titulos-opcoes"], queryFn: () => opcoes() });
  const qc = useQueryClient();
  const [f, setF] = useState<Formulario>(inicial);
  const m = useMutation({
    mutationFn: () => {
      if (!f.valor_a_definir) deTexto(f.valor); // valida o formato antes de enviar
      return salvar({ data: f });
    },
    onSuccess: async () => {
      toast.success(inicial.id ? "Conta atualizada." : "Conta cadastrada.");
      await qc.invalidateQueries({ queryKey: ["titulos"] });
      fechar();
    },
    onError: (e) => toast.error(e.message),
  });
  const set = <K extends keyof Formulario>(k: K, v: Formulario[K]) => setF({ ...f, [k]: v });
  const semConta = qo.data?.categorias.find((c) => c.id === f.categoria_id)?.sem_conta;

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && fechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{inicial.id ? "Editar conta a pagar" : "Nova conta a pagar"}</DialogTitle>
          <DialogDescription>
            Fornecedor, descrição, categoria, vencimento e valor são obrigatórios. A competência é o
            mês do vencimento.
          </DialogDescription>
        </DialogHeader>
        <form
          id="form-conta"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field
            label="Fornecedor"
            htmlFor="ct-parceiro"
            hint={
              qo.data && qo.data.parceiros.length === 0
                ? "Nenhum fornecedor cadastrado. Cadastre em Clientes e fornecedores ou use a importação."
                : undefined
            }
          >
            <select
              id="ct-parceiro"
              className={SELECT}
              value={f.parceiro_id}
              onChange={(e) => set("parceiro_id", e.target.value)}
              required
            >
              <option value="">Escolher…</option>
              {qo.data?.parceiros.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Descrição" htmlFor="ct-desc">
            <Input
              id="ct-desc"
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
            <select
              id="ct-cat"
              className={SELECT}
              value={f.categoria_id}
              onChange={(e) => set("categoria_id", e.target.value)}
              required
            >
              <option value="">Escolher…</option>
              {qo.data?.categorias.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </select>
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
              <Input
                id="ct-valor"
                inputMode="decimal"
                className="text-right num"
                value={f.valor_a_definir ? "" : f.valor}
                placeholder={f.valor_a_definir ? "a definir" : "0,00"}
                disabled={f.valor_a_definir}
                onChange={(e) => set("valor", e.target.value)}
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
            Valor a definir (completo depois)
          </label>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Nº do documento" htmlFor="ct-doc" hint="Opcional (nota, boleto).">
              <Input
                id="ct-doc"
                value={f.numero_documento}
                onChange={(e) => set("numero_documento", e.target.value)}
                maxLength={60}
              />
            </Field>
            <Field label="Centro de custo" htmlFor="ct-centro" hint="Opcional.">
              <select
                id="ct-centro"
                className={SELECT}
                value={f.centro_custo_id}
                onChange={(e) => set("centro_custo_id", e.target.value)}
                disabled={!qo.data || qo.data.centros.length === 0}
              >
                <option value="">Nenhum</option>
                {qo.data?.centros.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.rotulo}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={fechar} disabled={m.isPending}>
            Cancelar
          </Button>
          <Button type="submit" form="form-conta" disabled={m.isPending}>
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DialogoCancelar({ titulo, fechar }: { titulo: Titulo; fechar: () => void }) {
  const cancelar = useServerFn(cancelarTituloPagar);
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
