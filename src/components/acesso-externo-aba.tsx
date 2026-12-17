import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Ban, Check, Plus, UserPlus, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/campos";
import { Carregando, ErroCarregamento } from "@/components/estados";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatar, deBanco } from "@/lib/dominio/dinheiro";
import { formatarData } from "@/lib/dominio/formatos";
import {
  alterarAcesso,
  convidarAcesso,
  decidirPedidoCusto,
  listarAcessos,
  listarPedidosCusto,
  revogarAcesso,
  type AcessoLinha,
} from "@/lib/externo.functions";

const PERMISSOES = [
  { chave: "ver_valores", texto: "Ver valores (contrato e itens)" },
  { chave: "atualizar_andamento", texto: "Atualizar o andamento dos itens" },
  { chave: "anexar_documentos", texto: "Anexar documentos" },
  { chave: "lancar_custos", texto: "Lançar custos (o Financeiro aprova antes)" },
] as const;
type Chave = (typeof PERMISSOES)[number]["chave"];

const daquiA = (dias: number) => new Date(Date.now() + dias * 864e5).toISOString().slice(0, 10);

export function AcessoExternoAba({ contratoId }: { contratoId: string }) {
  const listar = useServerFn(listarAcessos);
  const listarPed = useServerFn(listarPedidosCusto);
  const revogar = useServerFn(revogarAcesso);
  const decidir = useServerFn(decidirPedidoCusto);
  const qc = useQueryClient();
  const [dialogo, setDialogo] = useState<AcessoLinha | "novo" | null>(null);
  const [recusar, setRecusar] = useState<string | null>(null);
  const [motivo, setMotivo] = useState("");

  const acessos = useQuery({
    queryKey: ["acessos", contratoId],
    queryFn: () => listar({ data: { contrato_id: contratoId } }),
  });
  const pedidos = useQuery({
    queryKey: ["pedidos-custo", contratoId],
    queryFn: () => listarPed({ data: { contrato_id: contratoId } }),
  });
  const recarregar = async () => {
    await qc.invalidateQueries({ queryKey: ["acessos", contratoId] });
    await qc.invalidateQueries({ queryKey: ["pedidos-custo", contratoId] });
  };
  const revogarM = useMutation({
    mutationFn: (id: string) => revogar({ data: { id } }),
    onSuccess: async () => {
      toast.success("Acesso revogado. A pessoa perde o acesso na hora.");
      await recarregar();
    },
    onError: (e) => toast.error(e.message),
  });
  const decidirM = useMutation({
    mutationFn: (v: { id: string; decisao: "aprovado" | "recusado"; motivo?: string }) =>
      decidir({ data: { id: v.id, decisao: v.decisao, motivo: v.motivo ?? "" } }),
    onSuccess: async () => {
      setRecusar(null);
      setMotivo("");
      await recarregar();
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-border bg-card p-5 shadow-soft space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-display font-semibold">
              Quem de fora acessa este contrato
            </h2>
            <p className="text-sm text-muted-foreground">
              A pessoa entra com a conta Microsoft dela e vê somente este contrato, até a data de
              validade. Você pode revogar quando quiser.
            </p>
          </div>
          <Button onClick={() => setDialogo("novo")}>
            <UserPlus className="size-4 mr-1" /> Dar acesso
          </Button>
        </div>

        <p className="rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground">
          <strong>Passo do TI:</strong> antes do primeiro acesso, a pessoa precisa ser convidada
          como “convidado” no Entra ID (portal do Azure › Usuários › Convidar usuário externo), com
          o mesmo e-mail informado aqui.
        </p>

        {acessos.isLoading ? (
          <Carregando />
        ) : acessos.isError ? (
          <ErroCarregamento erro={acessos.error} tentarDeNovo={() => acessos.refetch()} />
        ) : acessos.data!.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Ninguém de fora tem acesso a este contrato.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {acessos.data!.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{a.nome}</span>
                    <Badge
                      variant={a.situacao === "ativo" ? "default" : "secondary"}
                      className={a.situacao === "ativo" ? "" : "opacity-70"}
                    >
                      {a.situacao === "ativo"
                        ? "Ativo"
                        : a.situacao === "vencido"
                          ? "Vencido"
                          : "Revogado"}
                    </Badge>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {a.email} · válido até {formatarData(a.valido_ate)}
                    {a.ultimo_login_em
                      ? ` · último acesso ${formatarData(a.ultimo_login_em.slice(0, 10))}`
                      : " · ainda não entrou"}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {PERMISSOES.filter((p) => a[p.chave]).map((p) => (
                      <Badge key={p.chave} variant="outline" className="font-normal">
                        {p.texto.split(" (")[0]}
                      </Badge>
                    ))}
                    {PERMISSOES.every((p) => !a[p.chave]) && (
                      <Badge variant="outline" className="font-normal">
                        Só consulta
                      </Badge>
                    )}
                  </div>
                </div>
                {a.situacao !== "revogado" && (
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => setDialogo(a)}>
                      Alterar
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={revogarM.isPending}
                      onClick={() => {
                        if (confirm(`Revogar o acesso de ${a.nome}? Ela perde o acesso na hora.`))
                          revogarM.mutate(a.id);
                      }}
                    >
                      <Ban className="size-4 mr-1" /> Revogar
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-border bg-card p-5 shadow-soft space-y-4">
        <div>
          <h2 className="text-lg font-display font-semibold">Pedidos de custo</h2>
          <p className="text-sm text-muted-foreground">
            Custos informados por quem tem acesso externo. Só viram conta a pagar depois da sua
            aprovação.
          </p>
        </div>
        {pedidos.isLoading ? (
          <Carregando />
        ) : pedidos.isError ? (
          <ErroCarregamento erro={pedidos.error} tentarDeNovo={() => pedidos.refetch()} />
        ) : pedidos.data!.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum pedido de custo até agora.</p>
        ) : (
          <ul className="divide-y divide-border">
            {pedidos.data!.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <div className="font-medium">
                    {p.descricao} · {formatar(deBanco(p.valor))}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {p.pedido_por ?? "—"} · despesa em {formatarData(p.data_despesa)}
                    {p.motivo_decisao ? ` · motivo: ${p.motivo_decisao}` : ""}
                  </div>
                </div>
                {p.situacao === "pendente" ? (
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      disabled={decidirM.isPending}
                      onClick={() => decidirM.mutate({ id: p.id, decisao: "aprovado" })}
                    >
                      <Check className="size-4 mr-1" /> Aprovar
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setRecusar(p.id)}>
                      <X className="size-4 mr-1" /> Recusar
                    </Button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <Badge variant={p.situacao === "aprovado" ? "default" : "secondary"}>
                      {p.situacao === "aprovado" ? "Aprovado" : "Recusado"}
                    </Badge>
                    {p.situacao === "aprovado" && (
                      <Button asChild size="sm" variant="outline">
                        <Link to="/titulos/pagar" search={{ acao: "nova", contrato: contratoId }}>
                          <Plus className="size-4 mr-1" /> Lançar conta a pagar
                        </Link>
                      </Button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {dialogo && (
        <DialogoAcesso
          contratoId={contratoId}
          acesso={dialogo === "novo" ? null : dialogo}
          onClose={() => setDialogo(null)}
          onSalvo={recarregar}
        />
      )}

      <Dialog open={!!recusar} onOpenChange={(o) => !o && setRecusar(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Recusar pedido de custo</DialogTitle>
            <DialogDescription>Informe o motivo; a pessoa verá a recusa.</DialogDescription>
          </DialogHeader>
          <Input
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Ex.: sem nota fiscal"
            maxLength={300}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRecusar(null)}>
              Voltar
            </Button>
            <Button
              disabled={!motivo.trim() || decidirM.isPending}
              onClick={() => decidirM.mutate({ id: recusar!, decisao: "recusado", motivo })}
            >
              Recusar pedido
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DialogoAcesso({
  contratoId,
  acesso,
  onClose,
  onSalvo,
}: {
  contratoId: string;
  acesso: AcessoLinha | null;
  onClose: () => void;
  onSalvo: () => Promise<void>;
}) {
  const convidar = useServerFn(convidarAcesso);
  const alterar = useServerFn(alterarAcesso);
  const [nome, setNome] = useState(acesso?.nome ?? "");
  const [email, setEmail] = useState(acesso?.email ?? "");
  const [validade, setValidade] = useState(acesso?.valido_ate ?? daquiA(90));
  const [perm, setPerm] = useState<Record<Chave, boolean>>({
    ver_valores: acesso?.ver_valores ?? false,
    atualizar_andamento: acesso?.atualizar_andamento ?? true,
    anexar_documentos: acesso?.anexar_documentos ?? true,
    lancar_custos: acesso?.lancar_custos ?? false,
  });
  const m = useMutation({
    mutationFn: async () => {
      if (acesso) await alterar({ data: { id: acesso.id, valido_ate: validade, ...perm } });
      else
        await convidar({
          data: { contrato_id: contratoId, nome, email, valido_ate: validade, ...perm },
        });
    },
    onSuccess: async () => {
      toast.success(acesso ? "Acesso atualizado." : "Acesso concedido.");
      await onSalvo();
      onClose();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{acesso ? "Alterar acesso" : "Dar acesso externo ao contrato"}</DialogTitle>
          <DialogDescription>
            A pessoa vê só este contrato. Por padrão, ela não vê valores.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Field label="Nome">
            <Input value={nome} onChange={(e) => setNome(e.target.value)} disabled={!!acesso} />
          </Field>
          <Field label="E-mail (conta Microsoft convidada)">
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={!!acesso}
            />
          </Field>
          <Field label="Acesso válido até">
            <Input type="date" value={validade} onChange={(e) => setValidade(e.target.value)} />
          </Field>
          <div className="space-y-2">
            <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              O que a pessoa pode fazer
            </div>
            {PERMISSOES.map((p) => (
              <label key={p.chave} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={perm[p.chave]}
                  onCheckedChange={(v) => setPerm((x) => ({ ...x, [p.chave]: v === true }))}
                />
                {p.texto}
              </label>
            ))}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            disabled={m.isPending || (!acesso && (!nome.trim() || !email.trim()))}
            onClick={() => m.mutate()}
          >
            {acesso ? "Salvar" : "Dar acesso"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
