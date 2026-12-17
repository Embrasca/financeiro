import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Building2, Camera, Pencil, Plus } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/campos";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  definirLogo,
  listarContatos,
  salvarContato,
  type Contato,
} from "@/lib/parceiros.functions";
import { enviarAnexo } from "@/lib/upload";

/** Logo da empresa (como no CRM): envia a imagem e passa a mostrá-la no cadastro. */
export function LogoParceiro({
  parceiroId,
  logoId,
  nome,
  aoMudar,
}: {
  parceiroId: string;
  logoId: string | null;
  nome: string;
  aoMudar: (anexoId: string) => void;
}) {
  const definir = useServerFn(definirLogo);
  const qc = useQueryClient();
  const arquivo = useRef<HTMLInputElement>(null);
  const m = useMutation({
    mutationFn: async (arq: File) => {
      const hoje = new Date().toISOString().slice(0, 10);
      const r = await enviarAnexo(arq, {
        entidade: "parceiro",
        entidade_id: parceiroId,
        tipo_documento: "LOGO",
        tipo_pasta: "contratos",
        competencia: `${hoje.slice(0, 7)}-01`,
        data: hoje,
        parceiro: nome,
        descricao: "Logo",
      });
      await definir({ data: { parceiro_id: parceiroId, anexo_id: r.id } });
      return r.id;
    },
    onSuccess: async (id) => {
      toast.success("Logo atualizado.");
      aoMudar(id);
      await qc.invalidateQueries({ queryKey: ["parceiros"] });
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <div className="flex items-center gap-3">
      <div className="size-14 rounded-xl border border-border bg-muted grid place-items-center overflow-hidden">
        {logoId ? (
          <img
            src={`/api/anexos/${logoId}`}
            alt={`Logo de ${nome}`}
            className="size-full object-contain"
          />
        ) : (
          <Building2 className="size-6 text-muted-foreground" />
        )}
      </div>
      <div className="text-sm">
        <div className="font-medium">Logo da empresa</div>
        <input
          ref={arquivo}
          type="file"
          accept=".png,.jpg,.jpeg"
          className="block text-xs"
          disabled={m.isPending}
          onChange={(e) => {
            const arq = e.target.files?.[0];
            if (arq) m.mutate(arq);
          }}
        />
      </div>
    </div>
  );
}

/** Pessoas e decisores da empresa; o contato financeiro fica marcado. */
export function ContatosParceiro({
  parceiroId,
  editavel,
}: {
  parceiroId: string;
  editavel: boolean;
}) {
  const listar = useServerFn(listarContatos);
  const q = useQuery({
    queryKey: ["contatos", parceiroId],
    queryFn: () => listar({ data: { parceiro_id: parceiroId } }),
  });
  const [edit, setEdit] = useState<Partial<Contato> | null>(null);
  return (
    <fieldset className="rounded-xl border border-border p-3 space-y-3">
      <legend className="px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
        Contatos e decisores
      </legend>
      {q.data?.length ? (
        <ul className="space-y-1 text-sm">
          {q.data.map((c) => (
            <li key={c.id} className={`flex items-center gap-2 ${c.ativo ? "" : "opacity-50"}`}>
              <span className="font-medium">{c.nome}</span>
              <span className="text-muted-foreground">
                {[c.cargo, c.email, c.telefone].filter(Boolean).join(" · ")}
              </span>
              {c.financeiro && <Badge variant="secondary">Financeiro</Badge>}
              {editavel && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="ml-auto"
                  onClick={() => setEdit(c)}
                >
                  <Pencil className="size-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Nenhum contato cadastrado.</p>
      )}
      {editavel && !edit && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setEdit({ financeiro: false })}
        >
          <Plus className="size-4 mr-1" /> Contato
        </Button>
      )}
      {edit && <FormContato parceiroId={parceiroId} inicial={edit} fechar={() => setEdit(null)} />}
    </fieldset>
  );
}

function FormContato({
  parceiroId,
  inicial,
  fechar,
}: {
  parceiroId: string;
  inicial: Partial<Contato>;
  fechar: () => void;
}) {
  const salvar = useServerFn(salvarContato);
  const qc = useQueryClient();
  const [f, setF] = useState({
    nome: inicial.nome ?? "",
    cargo: inicial.cargo ?? "",
    email: inicial.email ?? "",
    telefone: inicial.telefone ?? "",
    financeiro: inicial.financeiro ?? false,
    ativo: inicial.ativo ?? true,
  });
  const m = useMutation({
    mutationFn: () => salvar({ data: { id: inicial.id, parceiro_id: parceiroId, ...f } }),
    onSuccess: async () => {
      toast.success("Contato salvo.");
      await qc.invalidateQueries({ queryKey: ["contatos", parceiroId] });
      fechar();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <div className="space-y-3 rounded-md bg-muted/50 p-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Nome" htmlFor="ctt-nome">
          <Input
            id="ctt-nome"
            value={f.nome}
            maxLength={160}
            onChange={(e) => setF({ ...f, nome: e.target.value })}
          />
        </Field>
        <Field label="Cargo" htmlFor="ctt-cargo" hint="Opcional.">
          <Input
            id="ctt-cargo"
            value={f.cargo}
            maxLength={100}
            onChange={(e) => setF({ ...f, cargo: e.target.value })}
          />
        </Field>
        <Field label="E-mail" htmlFor="ctt-email">
          <Input
            id="ctt-email"
            type="email"
            value={f.email}
            maxLength={200}
            onChange={(e) => setF({ ...f, email: e.target.value })}
          />
        </Field>
        <Field label="Telefone" htmlFor="ctt-tel">
          <Input
            id="ctt-tel"
            value={f.telefone}
            maxLength={30}
            onChange={(e) => setF({ ...f, telefone: e.target.value })}
          />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={f.financeiro}
          onChange={(e) => setF({ ...f, financeiro: e.target.checked })}
        />
        Contato do financeiro (recebe cobranças)
      </label>
      {inicial.id && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={f.ativo}
            onChange={(e) => setF({ ...f, ativo: e.target.checked })}
          />
          Contato ativo
        </label>
      )}
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="outline" onClick={fechar} disabled={m.isPending}>
          Cancelar
        </Button>
        <Button type="button" size="sm" onClick={() => m.mutate()} disabled={m.isPending}>
          Salvar contato
        </Button>
      </div>
    </div>
  );
}

/** Miniatura do logo (só exibe): lista de clientes, contratos etc. */
export function LogoMini({
  logoId,
  nome,
  className = "size-8",
}: {
  logoId: string | null;
  nome: string;
  className?: string;
}) {
  return (
    <span
      className={`inline-grid shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-muted ${className}`}
    >
      {logoId ? (
        <img
          src={`/api/anexos/${logoId}`}
          alt={`Logo de ${nome}`}
          className="size-full object-contain"
        />
      ) : (
        <Building2 className="size-1/2 text-muted-foreground" />
      )}
    </span>
  );
}

/** Logo clicável: passa o mouse, aparece a câmera; clica, escolhe a imagem e já troca. */
export function LogoClicavel({
  parceiroId,
  logoId,
  nome,
  editavel,
}: {
  parceiroId: string;
  logoId: string | null;
  nome: string;
  editavel: boolean;
}) {
  const definir = useServerFn(definirLogo);
  const qc = useQueryClient();
  const arquivo = useRef<HTMLInputElement>(null);
  const m = useMutation({
    mutationFn: async (arq: File) => {
      const hoje = new Date().toISOString().slice(0, 10);
      const r = await enviarAnexo(arq, {
        entidade: "parceiro",
        entidade_id: parceiroId,
        tipo_documento: "LOGO",
        tipo_pasta: "contratos",
        competencia: `${hoje.slice(0, 7)}-01`,
        data: hoje,
        parceiro: nome,
        descricao: "Logo",
      });
      await definir({ data: { parceiro_id: parceiroId, anexo_id: r.id } });
    },
    onSuccess: async () => {
      toast.success("Logo atualizado.");
      await qc.invalidateQueries({ queryKey: ["contrato"] });
      await qc.invalidateQueries({ queryKey: ["contratos"] });
      await qc.invalidateQueries({ queryKey: ["parceiros"] });
    },
    onError: (e) => toast.error(e.message),
  });
  const tamanho = "size-16";
  if (!editavel) return <LogoMini logoId={logoId} nome={nome} className={tamanho} />;
  return (
    <>
      <button
        type="button"
        title={logoId ? "Trocar logo" : "Adicionar logo"}
        disabled={m.isPending}
        onClick={() => arquivo.current?.click()}
        className={`group relative inline-grid shrink-0 place-items-center overflow-hidden rounded-xl border border-border bg-muted ${tamanho}`}
      >
        {logoId ? (
          <img
            src={`/api/anexos/${logoId}`}
            alt={`Logo de ${nome}`}
            className="size-full object-contain"
          />
        ) : (
          <Building2 className="size-7 text-muted-foreground" />
        )}
        <span className="absolute inset-0 grid place-items-center bg-foreground/55 text-background opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
          {m.isPending ? <span className="text-xs">Enviando…</span> : <Camera className="size-5" />}
        </span>
      </button>
      <input
        ref={arquivo}
        type="file"
        accept=".png,.jpg,.jpeg"
        className="hidden"
        onChange={(e) => {
          const arq = e.target.files?.[0];
          if (arq) m.mutate(arq);
          e.target.value = "";
        }}
      />
    </>
  );
}
