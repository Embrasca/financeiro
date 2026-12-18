import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, FileText, Paperclip, Pencil, Plus } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/campos";
import { Carregando, ErroCarregamento } from "@/components/estados";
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
import { formatarData } from "@/lib/dominio/formatos";
import { ACCEPT_UPLOAD, enviarAnexo } from "@/lib/upload";
import {
  atualizarAndamento,
  detalheExterno,
  pedirCusto,
  ROTULO_ENTREGA,
  SITUACOES_ENTREGA,
  type DocumentoExterno,
  type ItemExterno,
} from "@/lib/externo.functions";

export const Route = createFileRoute("/_authenticated/externo/$id")({
  head: () => ({ meta: [{ title: "Contrato — Embrasca" }] }),
  component: ContratoExterno,
});

const SELECT =
  "h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function ContratoExterno() {
  const { id } = Route.useParams();
  const detalhe = useServerFn(detalheExterno);
  const q = useQuery({
    queryKey: ["externo", "contrato", id],
    queryFn: () => detalhe({ data: { id } }),
  });
  const [item, setItem] = useState<ItemExterno | null>(null);
  const [custo, setCusto] = useState(false);
  if (q.isPending) return <Carregando />;
  if (q.isError) return <ErroCarregamento erro={q.error} tentarDeNovo={() => q.refetch()} />;
  const { contrato: c, acesso, itens, aditivos, pedidos, documentos } = q.data;
  const entregues = itens.filter((i) => i.entrega_situacao === "entregue").length;

  return (
    <>
      <Link
        to="/externo"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline"
      >
        <ArrowLeft className="size-4" /> Meus contratos
      </Link>
      <div>
        <h1 className="text-3xl font-display font-semibold tracking-tight">
          {c.cliente} · {c.nome}
        </h1>
        <p className="text-muted-foreground mt-1">
          {c.numero ? `Contrato nº ${c.numero} · ` : ""}Vigência {formatarData(c.inicio)} →{" "}
          {c.fim ? formatarData(c.fim) : "sem fim"}
          {c.valor_total ? ` · Valor atual ${formatar(deBanco(c.valor_total))}` : ""}
        </p>
        <p className="text-xs text-muted-foreground mt-1">
          Seu acesso vale até {formatarData(acesso.valido_ate)}.
        </p>
      </div>

      <section className="rounded-2xl border border-border bg-card p-5 shadow-soft space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-display font-semibold">Itens do contrato</h2>
          <span className="text-sm text-muted-foreground">
            {entregues} de {itens.length} entregues
          </span>
        </div>
        {itens.length === 0 ? (
          <p className="text-sm text-muted-foreground">Este contrato ainda não tem itens.</p>
        ) : (
          <ul className="divide-y divide-border">
            {itens.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="space-y-0.5">
                  <div className="font-medium">
                    {i.nome}
                    {i.aditivo_numero ? (
                      <span className="ml-2 text-xs text-muted-foreground">
                        · Aditivo nº {i.aditivo_numero}
                      </span>
                    ) : null}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {i.prazo ? `Prazo ${formatarData(i.prazo)}` : "Sem prazo"}
                    {i.valor ? ` · ${formatar(deBanco(i.valor))}` : ""}
                    {i.entrega_data ? ` · entregue em ${formatarData(i.entrega_data)}` : ""}
                  </div>
                  {i.entrega_obs && <div className="text-xs">{i.entrega_obs}</div>}
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={i.entrega_situacao === "entregue" ? "default" : "secondary"}>
                    {ROTULO_ENTREGA[i.entrega_situacao]}
                  </Badge>
                  {acesso.atualizar_andamento && (
                    <Button size="sm" variant="outline" onClick={() => setItem(i)}>
                      <Pencil className="size-4 mr-1" /> Atualizar
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {aditivos.length > 0 && (
        <section className="rounded-2xl border border-border bg-card p-5 shadow-soft space-y-2">
          <h2 className="text-lg font-display font-semibold">Aditivos assinados</h2>
          {aditivos.map((a) => (
            <div key={a.numero} className="text-sm">
              <strong>Aditivo nº {a.numero}</strong> — {a.descricao}
              <span className="text-muted-foreground">
                {a.data_assinatura ? ` · assinado em ${formatarData(a.data_assinatura)}` : ""}
                {a.novo_fim ? ` · novo fim ${formatarData(a.novo_fim)}` : ""}
              </span>
            </div>
          ))}
        </section>
      )}

      {acesso.lancar_custos && (
        <section className="rounded-2xl border border-border bg-card p-5 shadow-soft space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-display font-semibold">Custos que você informou</h2>
              <p className="text-sm text-muted-foreground">
                A Embrasca confere cada pedido antes de aprová-lo.
              </p>
            </div>
            <Button onClick={() => setCusto(true)}>
              <Plus className="size-4 mr-1" /> Informar custo
            </Button>
          </div>
          {pedidos.length === 0 ? (
            <p className="text-sm text-muted-foreground">Você ainda não informou nenhum custo.</p>
          ) : (
            <ul className="divide-y divide-border">
              {pedidos.map((p) => (
                <li
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
                >
                  <div>
                    <div className="font-medium">
                      {p.descricao} · {formatar(deBanco(p.valor))}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Despesa em {formatarData(p.data_despesa)}
                      {p.motivo_decisao ? ` · ${p.motivo_decisao}` : ""}
                    </div>
                  </div>
                  <Badge variant={p.situacao === "aprovado" ? "default" : "secondary"}>
                    {p.situacao === "pendente"
                      ? "Aguardando"
                      : p.situacao === "aprovado"
                        ? "Aprovado"
                        : "Recusado"}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {(acesso.anexar_documentos || documentos.length > 0) && (
        <Documentos
          contratoId={id}
          cliente={c.cliente}
          podeEnviar={acesso.anexar_documentos}
          documentos={documentos}
        />
      )}

      {item && <DialogoAndamento item={item} contratoId={id} onClose={() => setItem(null)} />}
      {custo && <DialogoCusto contratoId={id} onClose={() => setCusto(false)} />}
    </>
  );
}

function DialogoAndamento({
  item,
  contratoId,
  onClose,
}: {
  item: ItemExterno;
  contratoId: string;
  onClose: () => void;
}) {
  const salvar = useServerFn(atualizarAndamento);
  const qc = useQueryClient();
  const [situacao, setSituacao] = useState(item.entrega_situacao);
  const [data, setData] = useState(item.entrega_data ?? "");
  const [obs, setObs] = useState(item.entrega_obs ?? "");
  const m = useMutation({
    mutationFn: () => salvar({ data: { item_id: item.id, situacao, data, obs } }),
    onSuccess: async () => {
      toast.success("Andamento atualizado.");
      await qc.invalidateQueries({ queryKey: ["externo", "contrato", contratoId] });
      onClose();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{item.nome}</DialogTitle>
          <DialogDescription>Informe em que pé está este item.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Field label="Situação">
            <select
              className={SELECT}
              value={situacao}
              onChange={(e) => setSituacao(e.target.value as typeof situacao)}
            >
              {SITUACOES_ENTREGA.map((s) => (
                <option key={s} value={s}>
                  {ROTULO_ENTREGA[s]}
                </option>
              ))}
            </select>
          </Field>
          {situacao === "entregue" && (
            <Field label="Data da entrega" hint="Vazio = hoje.">
              <Input type="date" value={data} onChange={(e) => setData(e.target.value)} />
            </Field>
          )}
          <Field label="Observação (opcional)">
            <Input value={obs} onChange={(e) => setObs(e.target.value)} maxLength={500} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={m.isPending} onClick={() => m.mutate()}>
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DialogoCusto({ contratoId, onClose }: { contratoId: string; onClose: () => void }) {
  const pedir = useServerFn(pedirCusto);
  const qc = useQueryClient();
  const [descricao, setDescricao] = useState("");
  const [valor, setValor] = useState("");
  const [data, setData] = useState(new Date().toISOString().slice(0, 10));
  const m = useMutation({
    mutationFn: () =>
      pedir({ data: { contrato_id: contratoId, descricao, valor, data_despesa: data } }),
    onSuccess: async () => {
      toast.success("Pedido enviado. A Embrasca vai conferir.");
      await qc.invalidateQueries({ queryKey: ["externo", "contrato", contratoId] });
      onClose();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Informar custo</DialogTitle>
          <DialogDescription>O custo só é pago depois que a Embrasca aprovar.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Field label="Descrição">
            <Input
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
              maxLength={200}
            />
          </Field>
          <Field label="Valor (R$)">
            <InputDinheiro valor={valor} aoMudar={setValor} />
          </Field>
          <Field label="Data da despesa">
            <Input type="date" value={data} onChange={(e) => setData(e.target.value)} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={m.isPending || !descricao.trim() || !valor} onClick={() => m.mutate()}>
            Enviar pedido
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Documentos({
  contratoId,
  cliente,
  podeEnviar,
  documentos,
}: {
  contratoId: string;
  cliente: string;
  podeEnviar: boolean;
  documentos: DocumentoExterno[];
}) {
  const qc = useQueryClient();
  const arquivo = useRef<HTMLInputElement>(null);
  const m = useMutation({
    mutationFn: (arq: File) => {
      const hoje = new Date().toISOString().slice(0, 10);
      return enviarAnexo(arq, {
        entidade: "contrato",
        entidade_id: contratoId,
        tipo_documento: "DOCEXT",
        tipo_pasta: "contratos",
        competencia: `${hoje.slice(0, 7)}-01`,
        data: hoje,
        parceiro: cliente,
        descricao: arq.name.replace(/\.[^.]+$/, "").slice(0, 80),
      });
    },
    onSuccess: async () => {
      toast.success("Documento enviado.");
      await qc.invalidateQueries({ queryKey: ["externo", "contrato", contratoId] });
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <section className="rounded-2xl border border-border bg-card p-5 shadow-soft space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-display font-semibold">Documentos</h2>
          <p className="text-sm text-muted-foreground">PDF, imagem, XML ou CSV de até 20 MB.</p>
        </div>
        {podeEnviar && (
          <>
            <Button disabled={m.isPending} onClick={() => arquivo.current?.click()}>
              <Paperclip className="size-4 mr-1" /> {m.isPending ? "Enviando…" : "Enviar documento"}
            </Button>
            <input
              ref={arquivo}
              type="file"
              accept={ACCEPT_UPLOAD}
              className="hidden"
              onChange={(e) => {
                const arq = e.target.files?.[0];
                if (arq) m.mutate(arq);
                e.target.value = "";
              }}
            />
          </>
        )}
      </div>
      {documentos.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum documento ainda.</p>
      ) : (
        <ul className="divide-y divide-border">
          {documentos.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <a
                href={`/api/anexos/${d.id}`}
                className="inline-flex items-center gap-2 font-medium text-primary hover:underline"
              >
                <FileText className="size-4" /> {d.nome}
              </a>
              <span className="text-xs text-muted-foreground">
                {d.meu ? "Enviado por você" : "Embrasca"} · {formatarData(d.criado_em.slice(0, 10))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
