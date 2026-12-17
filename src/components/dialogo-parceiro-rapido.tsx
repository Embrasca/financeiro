import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/campos";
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
import { criarFornecedorRapido } from "@/lib/titulos.functions";

const SELECT_CLASSE = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm";

/** "Adicionar fornecedor" dentro da conta: só o essencial; o resto se completa em Clientes e fornecedores. */
export function DialogoParceiroRapido({
  nome: nomeInicial,
  papel = "fornecedor",
  concluir,
}: {
  nome: string;
  papel?: "fornecedor" | "cliente";
  concluir: (id: string | null) => void | Promise<void>;
}) {
  const criar = useServerFn(criarFornecedorRapido);
  const rotulo = papel === "cliente" ? "cliente" : "fornecedor";
  const [nome, setNome] = useState(nomeInicial);
  const [tipo, setTipo] = useState<"empresa" | "pessoa">("empresa");
  const [documento, setDocumento] = useState("");
  const m = useMutation({
    mutationFn: () => criar({ data: { nome, tipo, documento, papel } }),
    onSuccess: async (r) => {
      toast.success(
        r.existia
          ? `“${r.nome}” já estava cadastrado: foi escolhido.`
          : documento.trim()
            ? `${rotulo[0]!.toUpperCase()}${rotulo.slice(1)} “${r.nome}” cadastrado.`
            : `${rotulo[0]!.toUpperCase()}${rotulo.slice(1)} “${r.nome}” cadastrado sem CPF/CNPJ. Complete em Clientes e fornecedores.`,
      );
      await concluir(r.id);
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(a) => !a && !m.isPending && void concluir(null)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Novo {rotulo}</DialogTitle>
          <DialogDescription>
            Só o essencial. Dados de contato e bancários ficam em Cadastros › Clientes e
            fornecedores.
          </DialogDescription>
        </DialogHeader>
        <form
          id="form-forn-rapido"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation();
            m.mutate();
          }}
        >
          <Field label="Nome ou razão social" htmlFor="fr-nome">
            <Input
              id="fr-nome"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              required
              minLength={2}
              maxLength={120}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Tipo" htmlFor="fr-tipo" hint="MEI: escolha Pessoa e informe o CNPJ.">
              <select
                id="fr-tipo"
                className={SELECT_CLASSE}
                value={tipo}
                onChange={(e) => setTipo(e.target.value as "empresa" | "pessoa")}
              >
                <option value="empresa">Empresa</option>
                <option value="pessoa">Pessoa (CPF ou MEI)</option>
              </select>
            </Field>
            <Field label="CPF ou CNPJ" htmlFor="fr-doc" hint="Pode deixar para depois.">
              <Input
                id="fr-doc"
                inputMode="numeric"
                placeholder="Ex.: 00.000.000/0001-00"
                value={documento}
                onChange={(e) => setDocumento(e.target.value)}
                maxLength={30}
              />
            </Field>
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => void concluir(null)} disabled={m.isPending}>
            Cancelar
          </Button>
          <Button type="submit" form="form-forn-rapido" disabled={m.isPending}>
            Cadastrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
