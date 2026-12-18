import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { FileUp } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/campos";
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
import { Textarea } from "@/components/ui/textarea";
import { deTexto } from "@/lib/dominio/dinheiro";
import { lerPlanilha, normalizarNome } from "@/lib/dominio/importacao-contas";
import { partesCompetencia } from "@/lib/dominio/competencia";
import {
  importarTitulosReceber,
  opcoesTituloReceber,
  previaImportacaoReceber,
} from "@/lib/receber.functions";
import {
  importarTitulosPagar,
  opcoesTituloPagar,
  previaImportacaoPagar,
} from "@/lib/titulos.functions";

interface Linha {
  chave: number;
  incluir: boolean;
  descricao: string;
  fornecedor: string;
  categoria_id: string;
  vencimento: string;
  /** Veio da "data padrão" (a planilha não trazia data). */
  dataPadrao: boolean;
  valor: string;
  duplicada: boolean;
}

const SELECT = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm";

const mascarar = (centavos: number) =>
  (centavos / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function ultimoDiaDoMes(competencia: string) {
  const { ano, mes } = partesCompetencia(competencia);
  const d = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  return `${ano}-${String(mes).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function valorEmCentavos(texto: string): number | null | "invalido" {
  if (texto.trim() === "") return null;
  try {
    const c = deTexto(texto);
    return c > 0 ? c : null;
  } catch {
    return "invalido";
  }
}

export function ImportarContas({
  competencia,
  fechar,
  natureza = "pagar",
}: {
  competencia: string;
  fechar: () => void;
  natureza?: "pagar" | "receber";
}) {
  const receber = natureza === "receber";
  const opcoes = useServerFn(receber ? opcoesTituloReceber : opcoesTituloPagar);
  const previa = useServerFn(receber ? previaImportacaoReceber : previaImportacaoPagar);
  const importar = useServerFn(receber ? importarTitulosReceber : importarTitulosPagar);
  const rotParceiro = receber ? "cliente" : "fornecedor";
  const qc = useQueryClient();
  const qo = useQuery({ queryKey: ["titulos-opcoes", natureza], queryFn: () => opcoes() });

  const [texto, setTexto] = useState("");
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [ignoradas, setIgnoradas] = useState(0);
  const [dataPadrao, setDataPadrao] = useState(() => ultimoDiaDoMes(competencia));

  const nomesCadastrados = useMemo(
    () => new Set((qo.data?.parceiros ?? []).map((p) => normalizarNome(p.nome))),
    [qo.data],
  );

  const ler = useMutation({
    mutationFn: async () => {
      const { linhas: lidas, ignoradas: ign } = lerPlanilha(texto, partesCompetencia(competencia));
      if (lidas.length === 0)
        throw new Error("Não encontrei nenhuma conta no texto. Confira se copiou as linhas.");
      if (lidas.length > 400) throw new Error("Máximo de 400 linhas por importação.");
      const sugestoes = await previa({
        data: {
          linhas: lidas.map((l) => ({ chave: l.linha, descricao: l.descricao, valor: l.valor })),
        },
      });
      const porChave = new Map(sugestoes.map((s) => [s.chave, s]));
      const nomePorId = new Map((qo.data?.parceiros ?? []).map((p) => [p.id, p.nome]));
      setIgnoradas(ign.length);
      return lidas.map<Linha>((l) => {
        const s = porChave.get(l.linha);
        return {
          chave: l.linha,
          incluir: !s?.possivel_duplicada,
          descricao: l.descricao,
          fornecedor: (s?.parceiro_id && nomePorId.get(s.parceiro_id)) || l.descricao,
          categoria_id: s?.categoria_id ?? "",
          vencimento: l.vencimento ?? dataPadrao,
          dataPadrao: l.vencimento === null,
          valor: l.valor === null ? "" : mascarar(l.valor),
          duplicada: !!s?.possivel_duplicada,
        };
      });
    },
    onSuccess: setLinhas,
    onError: (e) => toast.error(e.message),
  });

  const gravar = useMutation({
    mutationFn: async () => {
      const marcadas = (linhas ?? []).filter((l) => l.incluir);
      if (marcadas.length === 0) throw new Error("Nenhuma linha marcada para importar.");
      const idPorNome = new Map(
        (qo.data?.parceiros ?? []).map((p) => [normalizarNome(p.nome), p.id]),
      );
      const payload = marcadas.map((l) => {
        const valor = valorEmCentavos(l.valor);
        if (valor === "invalido") throw new Error(`Valor inválido em “${l.descricao}”.`);
        if (!l.categoria_id) throw new Error(`Escolha a categoria de “${l.descricao}”.`);
        if (!l.vencimento) throw new Error(`Informe o vencimento de “${l.descricao}”.`);
        if (l.fornecedor.trim().length < 2)
          throw new Error(`Informe o ${rotParceiro} de “${l.descricao}”.`);
        const id = idPorNome.get(normalizarNome(l.fornecedor)) ?? null;
        return {
          descricao: l.descricao,
          vencimento: l.vencimento,
          valor,
          parceiro_id: id,
          parceiro_novo: id ? null : l.fornecedor.trim(),
          categoria_id: l.categoria_id,
        };
      });
      return importar({ data: { linhas: payload } });
    },
    onSuccess: async (r) => {
      toast.success(
        `${r.criados} contas importadas` +
          (r.parceirosNovos
            ? ` e ${r.parceirosNovos} ${receber ? "clientes" : "fornecedores"} novos criados.`
            : "."),
      );
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["titulos"] }),
        qc.invalidateQueries({ queryKey: ["titulos-opcoes"] }),
        qc.invalidateQueries({ queryKey: ["parceiros"] }),
      ]);
      fechar();
    },
    onError: (e) => toast.error(e.message),
  });

  const mudar = (chave: number, p: Partial<Linha>) =>
    setLinhas((ls) => ls!.map((l) => (l.chave === chave ? { ...l, ...p } : l)));

  const resumo = useMemo(() => {
    const m = (linhas ?? []).filter((l) => l.incluir);
    const novos = new Set(
      m
        .filter((l) => l.fornecedor.trim() && !nomesCadastrados.has(normalizarNome(l.fornecedor)))
        .map((l) => normalizarNome(l.fornecedor)),
    );
    return {
      total: m.length,
      novos: novos.size,
      semValor: m.filter((l) => l.valor.trim() === "").length,
      semCategoria: m.filter((l) => !l.categoria_id).length,
    };
  }, [linhas, nomesCadastrados]);

  function lerArquivo(arquivo: File | undefined) {
    if (!arquivo) return;
    if (arquivo.size > 1_000_000) return toast.error("Arquivo grande demais (máximo 1 MB).");
    void arquivo.text().then(setTexto);
  }

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && fechar()}>
      <DialogContent className="max-w-6xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Importar contas da planilha</DialogTitle>
          <DialogDescription>
            {linhas
              ? "Confira cada linha antes de gravar. Nada é salvo até você confirmar."
              : "Copie as linhas da planilha (data ou dia, discriminação e valor) e cole abaixo, ou envie um arquivo CSV."}
          </DialogDescription>
        </DialogHeader>

        {!linhas && (
          <div className="space-y-4">
            <Field label="Cole aqui as linhas da planilha" htmlFor="imp-texto">
              <Textarea
                id="imp-texto"
                rows={12}
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                placeholder={"Folha PJ\tR$ 25.000,00\nAluguel\tR$ 2.500,00"}
                className="font-mono text-xs"
              />
            </Field>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <label className="inline-flex items-center gap-2 cursor-pointer text-primary">
                <FileUp className="size-4" /> Ou enviar arquivo CSV/TXT
                <input
                  type="file"
                  accept=".csv,.tsv,.txt,text/csv,text/plain"
                  className="sr-only"
                  onChange={(e) => lerArquivo(e.target.files?.[0])}
                />
              </label>
              <span className="text-xs text-muted-foreground">
                Arquivo Excel (.xlsx): abra a planilha, copie as linhas e cole aqui.
              </span>
            </div>
          </div>
        )}

        {linhas && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-secondary/50 p-3">
              <Field label="Data padrão (linhas sem data)" htmlFor="imp-padrao">
                <Input
                  id="imp-padrao"
                  type="date"
                  value={dataPadrao}
                  onChange={(e) => setDataPadrao(e.target.value)}
                />
              </Field>
              <Button
                variant="outline"
                onClick={() =>
                  setLinhas((ls) =>
                    ls!.map((l) => (l.dataPadrao ? { ...l, vencimento: dataPadrao } : l)),
                  )
                }
              >
                Aplicar às linhas sem data
              </Button>
              <p className="text-xs text-muted-foreground max-w-md">
                As linhas sem data na planilha começam com esta data (campo marcado em amarelo).
                Ajuste uma a uma o que for diferente.
              </p>
            </div>

            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-sm">
                <thead className="text-xs text-muted-foreground border-b">
                  <tr>
                    <th className="p-2 w-8" />
                    <th className="text-left p-2">Descrição</th>
                    <th className="text-left p-2">{receber ? "Cliente" : "Fornecedor"}</th>
                    <th className="text-left p-2">Categoria</th>
                    <th className="text-left p-2">Vencimento</th>
                    <th className="text-left p-2">Valor (R$)</th>
                    <th className="text-left p-2">Avisos</th>
                  </tr>
                </thead>
                <tbody>
                  {linhas.map((l) => {
                    const novo =
                      l.fornecedor.trim() && !nomesCadastrados.has(normalizarNome(l.fornecedor));
                    return (
                      <tr key={l.chave} className={`border-t ${l.incluir ? "" : "opacity-50"}`}>
                        <td className="p-2">
                          <input
                            type="checkbox"
                            className="size-4 accent-primary"
                            checked={l.incluir}
                            aria-label={`Importar ${l.descricao}`}
                            onChange={(e) => mudar(l.chave, { incluir: e.target.checked })}
                          />
                        </td>
                        <td className="p-2 min-w-48">
                          <Input
                            value={l.descricao}
                            maxLength={200}
                            onChange={(e) => mudar(l.chave, { descricao: e.target.value })}
                          />
                        </td>
                        <td className="p-2 min-w-48">
                          <Input
                            list="imp-fornecedores"
                            value={l.fornecedor}
                            maxLength={200}
                            onChange={(e) => mudar(l.chave, { fornecedor: e.target.value })}
                          />
                        </td>
                        <td className="p-2 min-w-44">
                          <select
                            className={`${SELECT} ${l.incluir && !l.categoria_id ? "border-destructive" : ""}`}
                            value={l.categoria_id}
                            aria-label={`Categoria de ${l.descricao}`}
                            onChange={(e) => mudar(l.chave, { categoria_id: e.target.value })}
                          >
                            <option value="">Escolher…</option>
                            {qo.data?.categorias.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.nome}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2">
                          <Input
                            type="date"
                            value={l.vencimento}
                            className={l.dataPadrao ? "bg-warning-soft" : ""}
                            aria-label={`Vencimento de ${l.descricao}`}
                            onChange={(e) =>
                              mudar(l.chave, { vencimento: e.target.value, dataPadrao: false })
                            }
                          />
                        </td>
                        <td className="p-2 w-36">
                          <InputDinheiro
                            valor={l.valor}
                            placeholder="a definir"
                            aria-label={`Valor de ${l.descricao}`}
                            aoMudar={(v) => mudar(l.chave, { valor: v })}
                          />
                        </td>
                        <td className="p-2 space-x-1 whitespace-nowrap">
                          {novo && <Badge variant="info">{rotParceiro} novo</Badge>}
                          {l.valor.trim() === "" && <Badge variant="aviso">valor a definir</Badge>}
                          {l.duplicada && <Badge variant="perigo">possível duplicada</Badge>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <datalist id="imp-fornecedores">
                {qo.data?.parceiros.map((p) => (
                  <option key={p.id} value={p.nome} />
                ))}
              </datalist>
            </div>

            <p className="text-sm text-muted-foreground">
              <strong>{resumo.total}</strong> contas marcadas · {resumo.novos}{" "}
              {receber ? "clientes" : "fornecedores"} novos (criados sem CPF/CNPJ) ·{" "}
              {resumo.semValor} sem valor
              {resumo.semCategoria > 0 && (
                <span className="text-destructive"> · {resumo.semCategoria} sem categoria</span>
              )}
              {ignoradas > 0 && ` · ${ignoradas} linhas de título/total ignoradas`}
            </p>
          </div>
        )}

        <DialogFooter>
          {linhas && (
            <Button variant="outline" onClick={() => setLinhas(null)} disabled={gravar.isPending}>
              Voltar
            </Button>
          )}
          <Button variant="outline" onClick={fechar} disabled={gravar.isPending}>
            Cancelar
          </Button>
          {!linhas ? (
            <Button
              onClick={() => ler.mutate()}
              disabled={ler.isPending || texto.trim() === "" || !qo.data}
            >
              Ler planilha
            </Button>
          ) : (
            <Button
              onClick={() => gravar.mutate()}
              disabled={gravar.isPending || resumo.total === 0}
            >
              Importar {resumo.total} contas
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
