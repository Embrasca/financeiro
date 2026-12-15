/**
 * Cadastros › Clientes e fornecedores (um cadastro só, com filtros).
 * Ler: todos os perfis financeiros. Incluir/alterar: financeiro (também no RLS).
 * Sem exclusão: quem não é mais usado é desativado.
 *
 * "Empresa" e "Pessoa" são a visão da tela; no banco o documento define o resto:
 *   CNPJ + não-MEI → empresa · CPF → pessoa · CNPJ + MEI → pessoa (microempreendedor).
 * Sem documento o cadastro fica incompleto (nasce assim na importação da planilha).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { interpretarDocumento } from "@/lib/dominio/parceiro";
import { comPerfil } from "@/lib/middleware";
import { ErroApp, naoEncontrado } from "@/lib/server/erros";

export const PAPEIS = ["fornecedor", "cliente", "ambos"] as const;
export type Papel = (typeof PAPEIS)[number];
export const ROTULO_PAPEL: Record<Papel, string> = {
  fornecedor: "Fornecedor",
  cliente: "Cliente",
  ambos: "Cliente e fornecedor",
};

export const TIPOS_PIX = ["cpf", "cnpj", "email", "telefone", "aleatoria"] as const;
export type TipoPix = (typeof TIPOS_PIX)[number];
export const ROTULO_PIX: Record<TipoPix, string> = {
  cpf: "CPF",
  cnpj: "CNPJ",
  email: "E-mail",
  telefone: "Telefone",
  aleatoria: "Chave aleatória",
};

export type Classe = "empresa" | "pessoa" | "sem_documento";

export interface Parceiro {
  id: string;
  razao_social: string;
  nome_fantasia: string | null;
  cpf_cnpj: string | null;
  tipo_pessoa: "fisica" | "juridica" | null;
  mei: boolean;
  classe: Classe;
  papel: Papel;
  email: string | null;
  telefone: string | null;
  banco: string | null;
  agencia: string | null;
  conta: string | null;
  pix_tipo: TipoPix | null;
  pix_chave: string | null;
  ativo: boolean;
  /** Dados bancários mudaram e ainda não foram confirmados por um aprovador. */
  bancario_pendente: boolean;
  /** Quem alterou os dados bancários (para não deixar a mesma pessoa confirmar). */
  bancario_alterado_por: string | null;
}

export const listarParceiros = createServerFn({ method: "GET" })
  .middleware([comPerfil("financeiro.ler")])
  .handler(async ({ context }) =>
    context.banco(async (c) => {
      const { rows } = await c.query<Parceiro>(
        `SELECT p.id, p.razao_social, p.nome_fantasia, p.cpf_cnpj, p.tipo_pessoa, p.mei,
                CASE WHEN p.cpf_cnpj IS NULL THEN 'sem_documento'
                     WHEN p.tipo_pessoa = 'fisica' OR p.mei THEN 'pessoa'
                     ELSE 'empresa' END AS classe,
                p.papel, p.email, p.telefone, p.banco, p.agencia, p.conta,
                p.pix_tipo, p.pix_chave, p.ativo,
                EXISTS (SELECT 1 FROM parceiros_historico_bancario h
                        WHERE h.parceiro_id = p.id AND h.confirmado_em IS NULL) AS bancario_pendente,
                p.dados_bancarios_alterados_por::text AS bancario_alterado_por
         FROM parceiros p
         ORDER BY p.ativo DESC, lower(p.razao_social)`,
      );
      return rows;
    }),
  );

const vazioParaNulo = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullable();

const campos = z.object({
  id: z.string().uuid().optional(),
  razao_social: z.string().trim().min(2, "Informe o nome (mínimo 2 letras).").max(200),
  nome_fantasia: vazioParaNulo(200),
  tipo: z.enum(["empresa", "pessoa"]),
  documento: z.string().trim().max(30),
  papel: z.enum(PAPEIS),
  email: vazioParaNulo(200),
  telefone: vazioParaNulo(30),
  banco: vazioParaNulo(80),
  agencia: vazioParaNulo(20),
  conta: vazioParaNulo(30),
  pix_tipo: z
    .enum(TIPOS_PIX)
    .nullable()
    .or(z.literal("").transform(() => null)),
  pix_chave: vazioParaNulo(140),
  ativo: z.boolean(),
});

export const salvarParceiro = createServerFn({ method: "POST" })
  .middleware([comPerfil("parceiros.editar")])
  .validator((d: unknown) => campos.parse(d))
  .handler(async ({ data, context }) => {
    if ((data.pix_tipo === null) !== (data.pix_chave === null))
      throw new ErroApp("Informe o tipo e a chave do PIX juntos, ou deixe os dois em branco.");
    const doc = interpretarDocumento(data.tipo, data.documento);
    return context.banco(async (c) => {
      const valores = [
        data.razao_social,
        data.nome_fantasia,
        doc.cpf_cnpj,
        doc.tipo_pessoa,
        doc.mei,
        data.papel,
        data.email,
        data.telefone,
        data.banco,
        data.agencia,
        data.conta,
        data.pix_tipo,
        data.pix_chave,
        data.ativo,
      ];
      if (!data.id) {
        const { rows } = await c.query<{ id: string }>(
          `INSERT INTO parceiros (razao_social, nome_fantasia, cpf_cnpj, tipo_pessoa, mei, papel,
                                  email, telefone, banco, agencia, conta, pix_tipo, pix_chave, ativo)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
          valores,
        );
        return { id: rows[0]!.id };
      }
      const r = await c.query(
        `UPDATE parceiros SET razao_social=$1, nome_fantasia=$2, cpf_cnpj=$3, tipo_pessoa=$4, mei=$5,
                papel=$6, email=$7, telefone=$8, banco=$9, agencia=$10, conta=$11,
                pix_tipo=$12, pix_chave=$13, ativo=$14
         WHERE id = $15`,
        [...valores, data.id],
      );
      if (!r.rowCount) throw naoEncontrado();
      return { id: data.id };
    });
  });

/** O aprovador confirma a alteração dos dados bancários (nunca quem alterou: trigger EMB06). */
export const confirmarDadosBancarios = createServerFn({ method: "POST" })
  .middleware([comPerfil("dados_bancarios.confirmar")])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) =>
    context.banco(async (c) => {
      const r = await c.query(
        `UPDATE parceiros_historico_bancario SET confirmado_em = now()
         WHERE parceiro_id = $1 AND confirmado_em IS NULL`,
        [data.id],
      );
      if (!r.rowCount) throw naoEncontrado();
      return { confirmadas: r.rowCount };
    }),
  );
