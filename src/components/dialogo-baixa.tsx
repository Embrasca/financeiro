import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/campos";
import { InputDinheiro } from "@/components/input-dinheiro";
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
import { opcoesBaixa, registrarBaixa } from "@/lib/baixas.functions";
import { deTexto, formatar } from "@/lib/dominio/dinheiro";
import { formatarData } from "@/lib/dominio/formatos";
import { ACCEPT_UPLOAD, enviarAnexo } from "@/lib/upload";

const SELECT_CLASSE = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm";

export interface TituloBaixa {
  id: string;
  parceiro: string;
  descricao: string;
  vencimento: string;
  /** Pagar: valor da conta. Receber: saldo ainda em aberto (centavos). */
  valor: number;
  numero_documento: string | null;
}

/** Registrar pagamento ("pagar", comprovante obrigatório) ou recebimento ("receber": parcial, retenções e comprovante opcional). */
export function DialogoBaixa({
  titulo,
  natureza,
  fechar,
}: {
  titulo: TituloBaixa;
  natureza: "pagar" | "receber";
  fechar: () => void;
}) {
  const opcoes = useServerFn(opcoesBaixa);
  const qb = useQuery({ queryKey: ["opcoes-baixa"], queryFn: () => opcoes() });
  const registrar = useServerFn(registrarBaixa);
  const qc = useQueryClient();
  const arquivo = useRef<HTMLInputElement>(null);
  // O id da baixa nasce aqui: o comprovante é enviado já apontando para ele (e não é reenviado numa nova tentativa).
  const [baixaId] = useState(() => crypto.randomUUID());
  const anexoEnviado = useRef<string | null>(null);
  const [f, setF] = useState({
    data_efetiva: new Date().toISOString().slice(0, 10),
    conta_bancaria_id: "",
    juros: "",
    multa: "",
    desconto: "",
    valor_recebido: "",
    retencoes: "",
    observacao: "",
  });
  const set = (k: keyof typeof f, v: string) => setF({ ...f, [k]: v });
  const recebendo = natureza === "receber";
  const parte = (t: string) => {
    try {
      return t.trim() ? deTexto(t) : 0;
    } catch {
      return 0;
    }
  };
  const recebido = recebendo && f.valor_recebido.trim() ? parte(f.valor_recebido) : titulo.valor;
  const principal = recebendo ? recebido : titulo.valor;
  const retido = recebendo ? parte(f.retencoes) : 0;
  const total = principal + parte(f.juros) + parte(f.multa) - parte(f.desconto);

  const noCaixa = total - retido;
  const m = useMutation({
    mutationFn: async () => {
      const arq = arquivo.current?.files?.[0];
      if (!anexoEnviado.current && (arq || !recebendo)) {
        if (!arq) throw new Error("Envie o comprovante.");
        const r = await enviarAnexo(arq, {
          entidade: "baixa",
          entidade_id: baixaId,
          tipo_documento: "COMPROVANTE",
          tipo_pasta: recebendo ? "contas_receber" : "contas_pagar",
          competencia: `${f.data_efetiva.slice(0, 7)}-01`,
          data: f.data_efetiva,
          numero: titulo.numero_documento ?? undefined,
          parceiro: titulo.parceiro,
          valor_centavos: total,
          descricao: titulo.descricao,
        });
        anexoEnviado.current = r.id;
      }
      return registrar({
        data: {
          id: baixaId,
          titulo_id: titulo.id,
          data_efetiva: f.data_efetiva,
          conta_bancaria_id: f.conta_bancaria_id,
          valor_principal: recebendo ? f.valor_recebido : "",
          retencoes: recebendo ? f.retencoes : "",
          juros: f.juros,
          multa: f.multa,
          desconto: f.desconto,
          observacao: f.observacao,
          comprovante_anexo_id: anexoEnviado.current,
        },
      });
    },
    onSuccess: async () => {
      toast.success(recebendo ? "Recebimento registrado." : "Pagamento registrado.");
      await qc.invalidateQueries({ queryKey: ["titulos"] });
      await qc.invalidateQueries({ queryKey: ["contrato"] });
      await qc.invalidateQueries({ queryKey: ["contratos"] });
      fechar();
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <Dialog open onOpenChange={(a) => !a && !m.isPending && fechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{recebendo ? "Registrar recebimento" : "Registrar pagamento"}</DialogTitle>
          <DialogDescription>
            {titulo.parceiro} · {titulo.descricao}. Vencimento {formatarData(titulo.vencimento)}. O
            lançamento não pode ser editado depois: confira os dados.
            {recebendo ? " Se errar, use Estornar." : " Anexe o comprovante."}
          </DialogDescription>
        </DialogHeader>
        <form
          id="form-pagar"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!f.conta_bancaria_id) {
              toast.error("Escolha a conta bancária.");
              return;
            }
            m.mutate();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <Field
              label={recebendo ? "Data do recebimento" : "Data do pagamento"}
              htmlFor="pg-data"
            >
              <Input
                id="pg-data"
                type="date"
                required
                value={f.data_efetiva}
                onChange={(e) => set("data_efetiva", e.target.value)}
              />
            </Field>
            <Field
              label="Conta bancária"
              htmlFor="pg-banco"
              hint={
                qb.data && qb.data.length === 0 ? "Cadastre uma em Contas bancárias." : undefined
              }
            >
              <select
                id="pg-banco"
                className={SELECT_CLASSE}
                required
                value={f.conta_bancaria_id}
                onChange={(e) => set("conta_bancaria_id", e.target.value)}
              >
                <option value="">Escolher…</option>
                {qb.data?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {recebendo ? (
            <Field
              label="Valor recebido (R$)"
              htmlFor="pg-valor"
              hint={`Saldo em aberto: ${formatar(titulo.valor)}. Deixe vazio para receber tudo; digite menos para um recebimento parcial.`}
            >
              <InputDinheiro
                id="pg-valor"
                valor={f.valor_recebido}
                aoMudar={(v) => set("valor_recebido", v)}
              />
            </Field>
          ) : (
            <Field label="Valor da conta">
              <div className="h-9 rounded-md border border-input bg-muted px-3 text-sm leading-9 text-right num">
                {formatar(principal)}
              </div>
            </Field>
          )}
          {recebendo ? (
            <Field
              label="Retenções (R$)"
              htmlFor="pg-ret"
              hint="Impostos retidos pelo cliente: quitam a conta, mas não entram dinheiro no banco."
            >
              <InputDinheiro id="pg-ret" valor={f.retencoes} aoMudar={(v) => set("retencoes", v)} />
            </Field>
          ) : null}
          <div className="grid grid-cols-3 gap-3">
            <Field label="Juros (R$)" htmlFor="pg-juros">
              <InputDinheiro id="pg-juros" valor={f.juros} aoMudar={(v) => set("juros", v)} />
            </Field>
            <Field label="Multa (R$)" htmlFor="pg-multa">
              <InputDinheiro id="pg-multa" valor={f.multa} aoMudar={(v) => set("multa", v)} />
            </Field>
            <Field label="Desconto (R$)" htmlFor="pg-desc">
              <InputDinheiro id="pg-desc" valor={f.desconto} aoMudar={(v) => set("desconto", v)} />
            </Field>
          </div>
          <div className="flex items-center justify-between rounded-md bg-muted px-3 py-2 text-sm">
            <span>{recebendo ? "Total recebido" : "Total pago"}</span>
            <strong className="num">{formatar(total)}</strong>
          </div>
          {recebendo && retido > 0 ? (
            <div className="flex items-center justify-between rounded-md bg-muted px-3 py-2 text-sm">
              <span>Entra no banco</span>
              <strong className="num">{formatar(noCaixa)}</strong>
            </div>
          ) : null}
          <Field
            label="Comprovante"
            htmlFor="pg-arq"
            hint={`${recebendo ? "Opcional" : "Obrigatório"}. PDF, JPG ou PNG, até 20 MB. Fica guardado no SharePoint.`}
          >
            <input
              id="pg-arq"
              ref={arquivo}
              type="file"
              accept={ACCEPT_UPLOAD}
              required={!recebendo}
              className="block w-full text-sm"
            />
          </Field>
          <Field label="Observação" htmlFor="pg-obs" hint="Opcional.">
            <Input
              id="pg-obs"
              maxLength={300}
              value={f.observacao}
              onChange={(e) => set("observacao", e.target.value)}
            />
          </Field>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={fechar} disabled={m.isPending}>
            Cancelar
          </Button>
          <Button type="submit" form="form-pagar" disabled={m.isPending || total <= 0}>
            {m.isPending
              ? "Registrando…"
              : recebendo
                ? "Registrar recebimento"
                : "Registrar pagamento"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
