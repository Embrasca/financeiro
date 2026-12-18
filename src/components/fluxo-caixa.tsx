import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download, HandCoins, Receipt, Scale } from "lucide-react";
import { Fragment, useState } from "react";
import { toast } from "sonner";
import { Carregando, ErroCarregamento, Vazio } from "@/components/estados";
import { KpiCard } from "@/components/kpi-card";
import { TextoEditavel } from "@/components/texto-editavel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCompetencia } from "@/lib/competencia-context";
import { rotuloCompetencia } from "@/lib/dominio/competencia";
import { deBanco, deTexto, formatar } from "@/lib/dominio/dinheiro";
import { baixarCsv, montarCsv } from "@/lib/dominio/exportar-csv";
import { formatarData } from "@/lib/dominio/formatos";
import { salvarTituloReceber } from "@/lib/receber.functions";
import { listarFluxoCaixa, type LinhaFluxo } from "@/lib/fluxo-caixa.functions";
import { salvarTituloPagar } from "@/lib/titulos.functions";
import { useUsuario } from "@/lib/usuario";

const SELECT = "h-9 rounded-md border border-input bg-background px-3 text-sm";
const SITUACAO = {
  prevista: { rotulo: "A vencer", variante: "info" },
  vencida: { rotulo: "Em atraso", variante: "perigo" },
  paga: { rotulo: "Paga", variante: "sucesso" },
  cancelada: { rotulo: "Cancelada", variante: "secondary" },
} as const;

type FiltroSit = "abertas" | "vencida" | "paga" | "cancelada" | "todas";

const aberta = (t: LinhaFluxo) => t.situacao === "prevista" || t.situacao === "vencida";
/** Quanto ainda falta pagar/receber (centavos). */
const saldoAberto = (t: LinhaFluxo) =>
  t.valor_a_definir
    ? 0
    : deBanco(t.valor_liquido ?? t.valor_bruto) - deBanco(t.valor_recebido ?? "0");
const parcial = (t: LinhaFluxo) => aberta(t) && deBanco(t.valor_recebido ?? "0") > 0;
const fmtValor = (c: number) => formatar(c).replace(/^-/, "− ");

/** Fluxo de caixa: contas a pagar e a receber juntas, com saldo projetado (fica no Painel). */
export function FluxoDeCaixa() {
  const listar = useServerFn(listarFluxoCaixa);
  const q = useQuery({ queryKey: ["titulos", "fluxo"], queryFn: () => listar() });
  const { competencia } = useCompetencia();
  const { pode } = useUsuario();
  const editavel = pode("titulos.editar");
  const qc = useQueryClient();
  const salvarPagar = useServerFn(salvarTituloPagar);
  const salvarReceber = useServerFn(salvarTituloReceber);

  const [tipo, setTipo] = useState<"todos" | "pagar" | "receber">("todos");
  const [sit, setSit] = useState<FiltroSit>("abertas");
  const [contrato, setContrato] = useState("");
  const [busca, setBusca] = useState("");
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [todosOsMeses, setTodosOsMeses] = useState(false);
  const [agrupar, setAgrupar] = useState(true);

  const periodoAtivo = !!(de || ate);
  const base = (q.data ?? []).filter((t) =>
    periodoAtivo
      ? (!de || t.vencimento >= de) && (!ate || t.vencimento <= ate)
      : todosOsMeses || t.competencia === competencia,
  );
  const termo = busca.trim().toLowerCase();
  const lista = base.filter(
    (t) =>
      (tipo === "todos" || t.natureza === tipo) &&
      (sit === "todas" ? true : sit === "abertas" ? aberta(t) : t.situacao === sit) &&
      (!contrato || (contrato === "__sem" ? !t.contrato_id : t.contrato_id === contrato)) &&
      (!termo ||
        `${t.parceiro} ${t.descricao} ${t.numero_documento ?? ""} ${t.contrato ?? ""}`
          .toLowerCase()
          .includes(termo)),
  );

  const contratos = new Map<string, string>();
  for (const t of q.data ?? [])
    if (t.contrato_id && t.contrato) contratos.set(t.contrato_id, t.contrato);

  const aReceber = lista
    .filter((t) => t.natureza === "receber" && aberta(t))
    .reduce((a, t) => a + saldoAberto(t), 0);
  const aPagar = lista
    .filter((t) => t.natureza === "pagar" && aberta(t))
    .reduce((a, t) => a + saldoAberto(t), 0);

  // Saldo projetado: acumulado do que ainda está em aberto, na ordem de vencimento.
  const acumulado = new Map<string, number>();
  let corrente = 0;
  for (const t of lista) {
    if (aberta(t)) corrente += (t.natureza === "receber" ? 1 : -1) * saldoAberto(t);
    acumulado.set(t.id, corrente);
  }

  const meses: { chave: string; linhas: LinhaFluxo[] }[] = [];
  for (const t of lista) {
    const chave = agrupar ? t.vencimento.slice(0, 7) : "";
    const ult = meses[meses.length - 1];
    if (ult && ult.chave === chave) ult.linhas.push(t);
    else meses.push({ chave, linhas: [t] });
  }
  const nomeMes = (chave: string) => rotuloCompetencia(`${chave}-01`);

  const podeEditar = (t: LinhaFluxo) =>
    editavel && t.situacao_gravada === "prevista" && t.origem !== "contrato";
  const destino = (t: LinhaFluxo) =>
    t.natureza === "pagar" ? "/titulos/pagar" : "/titulos/receber";

  async function alterar(
    t: LinhaFluxo,
    mudanca: { vencimento?: string; valor?: string },
    rotulo: string,
  ) {
    const c = deBanco(t.valor_bruto);
    const atual = {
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
      contrato_id: t.contrato_id ?? "",
      contrato_custo_id: t.contrato_custo_id ?? "",
    };
    const salvar = t.natureza === "pagar" ? salvarPagar : salvarReceber;
    const grava = (d: typeof atual) => salvar({ data: d as never });
    const novo = {
      ...atual,
      ...mudanca,
      valor_a_definir: mudanca.valor ? false : atual.valor_a_definir,
    };
    try {
      await grava(novo);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
      return;
    }
    await qc.invalidateQueries({ queryKey: ["titulos"] });
    toast.success(`${rotulo} atualizado.`, {
      action: {
        label: "Desfazer",
        onClick: async () => {
          try {
            await grava(atual);
            await qc.invalidateQueries({ queryKey: ["titulos"] });
            toast.success("Alteração desfeita.");
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "Não foi possível desfazer.");
          }
        },
      },
    });
  }

  function exportar() {
    const csv = montarCsv(
      [
        "Vencimento",
        "Tipo",
        "Cliente/Fornecedor",
        "Descrição",
        "Contrato",
        "Categoria",
        "Valor",
        "Situação",
        "Saldo projetado",
      ],
      lista.map((t) => [
        formatarData(t.vencimento),
        t.natureza === "pagar" ? "A pagar" : "A receber",
        t.parceiro,
        t.descricao,
        t.contrato ?? "",
        t.categoria,
        t.valor_a_definir
          ? "a definir"
          : (deBanco(t.valor_bruto) / 100).toFixed(2).replace(".", ","),
        SITUACAO[t.situacao].rotulo,
        ((acumulado.get(t.id) ?? 0) / 100).toFixed(2).replace(".", ","),
      ]),
    );
    baixarCsv(`fluxo-de-caixa-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  }

  if (q.isLoading) return <Carregando />;
  if (q.isError) return <ErroCarregamento erro={q.error} tentarDeNovo={() => void q.refetch()} />;

  return (
    <section className="space-y-5 rounded-2xl border border-border bg-card p-6 shadow-soft">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display font-semibold text-lg">Fluxo de caixa</h2>
          <p className="text-sm text-muted-foreground">
            {`Tudo o que entra e sai, numa lista só. ${periodoAtivo ? "Período escolhido" : todosOsMeses ? "Todos os meses" : rotuloCompetencia(competencia)}.`}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={exportar} disabled={lista.length === 0}>
          <Download className="size-4 mr-1" /> Exportar CSV
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <KpiCard
          label="A receber (em aberto)"
          value={formatar(aReceber)}
          icon={HandCoins}
          accent="success"
        />
        <KpiCard
          label="A pagar (em aberto)"
          value={formatar(aPagar)}
          icon={Receipt}
          accent="warning"
        />
        <KpiCard
          label="Saldo (receber − pagar)"
          value={fmtValor(aReceber - aPagar)}
          icon={Scale}
          accent="info"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select
          className={SELECT}
          value={tipo}
          onChange={(e) => setTipo(e.target.value as typeof tipo)}
        >
          <option value="todos">Pagar e receber</option>
          <option value="receber">Só a receber</option>
          <option value="pagar">Só a pagar</option>
        </select>
        <select
          className={SELECT}
          value={sit}
          onChange={(e) => setSit(e.target.value as FiltroSit)}
        >
          <option value="abertas">Em aberto</option>
          <option value="vencida">Em atraso</option>
          <option value="paga">Pagas / recebidas</option>
          <option value="cancelada">Canceladas</option>
          <option value="todas">Todas</option>
        </select>
        <select className={SELECT} value={contrato} onChange={(e) => setContrato(e.target.value)}>
          <option value="">Todos os contratos</option>
          <option value="__sem">Sem contrato</option>
          {[...contratos.entries()].map(([id, nome]) => (
            <option key={id} value={id}>
              {nome}
            </option>
          ))}
        </select>
        <Input
          className="h-9 w-56"
          placeholder="Buscar nome, descrição, NF…"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
        <Input
          className="h-9 w-36"
          type="date"
          value={de}
          onChange={(e) => setDe(e.target.value)}
          title="Vencimento de"
        />
        <Input
          className="h-9 w-36"
          type="date"
          value={ate}
          onChange={(e) => setAte(e.target.value)}
          title="Vencimento até"
        />
        <label className="flex items-center gap-1 text-sm">
          <input
            type="checkbox"
            checked={todosOsMeses}
            onChange={(e) => setTodosOsMeses(e.target.checked)}
          />{" "}
          Todos os meses
        </label>
        <label className="flex items-center gap-1 text-sm">
          <input type="checkbox" checked={agrupar} onChange={(e) => setAgrupar(e.target.checked)} />{" "}
          Agrupar por mês
        </label>
      </div>

      {lista.length === 0 ? (
        <Vazio titulo="Nada por aqui" descricao="Nenhuma conta com esses filtros." />
      ) : (
        <div className="rounded-lg border overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-muted-foreground">
              <tr>
                <th className="p-3">Vencimento</th>
                <th className="p-3">Tipo</th>
                <th className="p-3">Cliente / fornecedor</th>
                <th className="p-3">Contrato</th>
                <th className="p-3 text-right">Valor</th>
                <th className="p-3">Situação</th>
                <th className="p-3 text-right">Saldo projetado</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody>
              {meses.map((m) => {
                const entra = m.linhas
                  .filter((t) => t.natureza === "receber" && aberta(t))
                  .reduce((a, t) => a + saldoAberto(t), 0);
                const sai = m.linhas
                  .filter((t) => t.natureza === "pagar" && aberta(t))
                  .reduce((a, t) => a + saldoAberto(t), 0);
                return (
                  <Fragment key={m.chave || "todos"}>
                    {agrupar && (
                      <tr className="bg-muted/30">
                        <td colSpan={8} className="p-3 font-medium">
                          {nomeMes(m.chave)}
                          <span className="ml-3 text-xs font-normal text-muted-foreground">
                            a receber {formatar(entra)} · a pagar {formatar(sai)} · saldo{" "}
                            {fmtValor(entra - sai)}
                          </span>
                        </td>
                      </tr>
                    )}
                    {m.linhas.map((t) => {
                      const s = SITUACAO[t.situacao];
                      const sinal = t.natureza === "receber" ? "" : "− ";
                      const acum = acumulado.get(t.id) ?? 0;
                      return (
                        <tr key={t.id} className="border-t">
                          <td className="p-3 data">
                            {podeEditar(t) ? (
                              <TextoEditavel
                                tipo="date"
                                valor={t.vencimento}
                                exibir={formatarData(t.vencimento)}
                                aoSalvar={(v) =>
                                  v &&
                                  v !== t.vencimento &&
                                  alterar(t, { vencimento: v }, "Vencimento")
                                }
                              />
                            ) : (
                              formatarData(t.vencimento)
                            )}
                          </td>
                          <td className="p-3">
                            <Badge variant={t.natureza === "receber" ? "sucesso" : "secondary"}>
                              {t.natureza === "receber" ? "Receber" : "Pagar"}
                            </Badge>
                          </td>
                          <td className="p-3">
                            <div className="font-medium">{t.parceiro}</div>
                            <div className="text-xs text-muted-foreground">
                              {t.descricao}
                              {t.numero_documento && ` · NF ${t.numero_documento}`}
                            </div>
                          </td>
                          <td className="p-3">
                            {t.contrato_id ? (
                              <Link
                                to="/contratos/$id"
                                params={{ id: t.contrato_id }}
                                className="text-primary hover:underline"
                              >
                                {t.contrato ?? "contrato"}
                              </Link>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className="p-3 num text-right">
                            {podeEditar(t) ? (
                              <TextoEditavel
                                tipo="text"
                                valor={
                                  t.valor_a_definir
                                    ? ""
                                    : (deBanco(t.valor_bruto) / 100).toLocaleString("pt-BR", {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2,
                                      })
                                }
                                exibir={
                                  t.valor_a_definir ? (
                                    <Badge variant="aviso">a definir</Badge>
                                  ) : (
                                    `${sinal}${formatar(deBanco(t.valor_bruto))}`
                                  )
                                }
                                alinhar="right"
                                aoSalvar={(v) => {
                                  const limpo = v.trim();
                                  if (!limpo) return;
                                  try {
                                    deTexto(limpo);
                                  } catch {
                                    toast.error("Valor inválido. Use o formato 1.234,56.");
                                    return;
                                  }
                                  return alterar(t, { valor: limpo }, "Valor");
                                }}
                              />
                            ) : t.valor_a_definir ? (
                              <Badge variant="aviso">a definir</Badge>
                            ) : (
                              `${sinal}${formatar(deBanco(t.valor_bruto))}`
                            )}
                          </td>
                          <td className="p-3">
                            <Badge
                              variant={s.variante}
                              className={t.situacao === "vencida" ? "pulso-perigo" : ""}
                            >
                              {t.situacao === "paga"
                                ? t.natureza === "receber"
                                  ? "Recebida"
                                  : "Paga"
                                : s.rotulo}
                              {t.situacao === "vencida" && ` · ${t.dias_atraso}d`}
                            </Badge>
                            {parcial(t) && (
                              <div className="text-xs text-muted-foreground mt-1">
                                Parcial · saldo {formatar(saldoAberto(t))}
                              </div>
                            )}
                          </td>
                          <td
                            className={`p-3 num text-right ${acum < 0 ? "text-destructive" : ""}`}
                          >
                            {fmtValor(acum)}
                          </td>
                          <td className="p-3 text-right">
                            <Button asChild size="sm" variant="ghost">
                              <Link to={destino(t)}>Abrir</Link>
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        O saldo projetado soma o que ainda está em aberto (a receber menos a pagar) na ordem de
        vencimento. Contas já pagas ou recebidas e canceladas não entram. Para pagar, receber ou
        estornar, use o botão Abrir.
      </p>
    </section>
  );
}
