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
import { validarDocumento } from "@/lib/dominio/documento";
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
  cep: string | null;
  logradouro: string | null;
  numero_endereco: string | null;
  complemento: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
  site: string | null;
  segmento: string | null;
  porte: string | null;
  inscricao_estadual: string | null;
  inscricao_municipal: string | null;
  observacoes: string | null;
  logo_anexo_id: string | null;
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
                p.cep, p.logradouro, p.numero_endereco, p.complemento, p.bairro, p.cidade, p.uf,
                p.site, p.segmento, p.porte, p.inscricao_estadual, p.inscricao_municipal,
                p.observacoes, p.logo_anexo_id::text AS logo_anexo_id,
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
  cep: vazioParaNulo(12).transform((v) => (v ? v.replace(/\D/g, "") || null : null)),
  logradouro: vazioParaNulo(200),
  numero_endereco: vazioParaNulo(20),
  complemento: vazioParaNulo(100),
  bairro: vazioParaNulo(100),
  cidade: vazioParaNulo(100),
  uf: vazioParaNulo(2).transform((v) => (v ? v.toUpperCase() : null)),
  site: vazioParaNulo(200),
  segmento: vazioParaNulo(100),
  porte: vazioParaNulo(40),
  inscricao_estadual: vazioParaNulo(30),
  inscricao_municipal: vazioParaNulo(30),
  observacoes: vazioParaNulo(2000),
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
        data.cep,
        data.logradouro,
        data.numero_endereco,
        data.complemento,
        data.bairro,
        data.cidade,
        data.uf,
        data.site,
        data.segmento,
        data.porte,
        data.inscricao_estadual,
        data.inscricao_municipal,
        data.observacoes,
      ];
      if (!data.id) {
        const { rows } = await c.query<{ id: string }>(
          `INSERT INTO parceiros (razao_social, nome_fantasia, cpf_cnpj, tipo_pessoa, mei, papel,
                                  email, telefone, banco, agencia, conta, pix_tipo, pix_chave, ativo,
                                  cep, logradouro, numero_endereco, complemento, bairro, cidade, uf,
                                  site, segmento, porte, inscricao_estadual, inscricao_municipal, observacoes)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27)
           RETURNING id`,
          valores,
        );
        return { id: rows[0]!.id };
      }
      const r = await c.query(
        `UPDATE parceiros SET razao_social=$1, nome_fantasia=$2, cpf_cnpj=$3, tipo_pessoa=$4, mei=$5,
                papel=$6, email=$7, telefone=$8, banco=$9, agencia=$10, conta=$11,
                pix_tipo=$12, pix_chave=$13, ativo=$14,
                cep=$15, logradouro=$16, numero_endereco=$17, complemento=$18, bairro=$19, cidade=$20,
                uf=$21, site=$22, segmento=$23, porte=$24, inscricao_estadual=$25,
                inscricao_municipal=$26, observacoes=$27
         WHERE id = $28`,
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

/* ----------------------- contatos, logo e consulta de CNPJ ----------------------- */

export interface Contato {
  id: string;
  nome: string;
  cargo: string | null;
  email: string | null;
  telefone: string | null;
  financeiro: boolean;
  ativo: boolean;
}

export const listarContatos = createServerFn({ method: "GET" })
  .middleware([comPerfil("financeiro.ler")])
  .validator((d: unknown) => z.object({ parceiro_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) =>
    context.banco(async (c) => {
      const { rows } = await c.query<Contato>(
        `SELECT id, nome, cargo, email, telefone, financeiro, ativo FROM parceiro_contatos
         WHERE parceiro_id = $1 ORDER BY ativo DESC, financeiro DESC, lower(nome)`,
        [data.parceiro_id],
      );
      return rows;
    }),
  );

export const salvarContato = createServerFn({ method: "POST" })
  .middleware([comPerfil("parceiros.editar")])
  .validator((d: unknown) =>
    z
      .object({
        id: z.string().uuid().optional(),
        parceiro_id: z.string().uuid(),
        nome: z.string().trim().min(2, "Informe o nome do contato.").max(160),
        cargo: vazioParaNulo(100),
        email: vazioParaNulo(200),
        telefone: vazioParaNulo(30),
        financeiro: z.boolean(),
        ativo: z.boolean().default(true),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) =>
    context.banco(async (c) => {
      const v = [data.nome, data.cargo, data.email, data.telefone, data.financeiro, data.ativo];
      if (!data.id) {
        const { rows } = await c.query<{ id: string }>(
          `INSERT INTO parceiro_contatos (nome, cargo, email, telefone, financeiro, ativo, parceiro_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
          [...v, data.parceiro_id],
        );
        return { id: rows[0]!.id };
      }
      const r = await c.query(
        `UPDATE parceiro_contatos SET nome=$1, cargo=$2, email=$3, telefone=$4, financeiro=$5, ativo=$6
         WHERE id = $7 AND parceiro_id = $8`,
        [...v, data.id, data.parceiro_id],
      );
      if (!r.rowCount) throw naoEncontrado();
      return { id: data.id };
    }),
  );

/** Define o logo: o arquivo já foi enviado como anexo do próprio cadastro (entidade "parceiro"). */
export const definirLogo = createServerFn({ method: "POST" })
  .middleware([comPerfil("parceiros.editar")])
  .validator((d: unknown) =>
    z.object({ parceiro_id: z.string().uuid(), anexo_id: z.string().uuid() }).parse(d),
  )
  .handler(async ({ data, context }) =>
    context.banco(async (c) => {
      const ok = await c.query(
        "SELECT 1 FROM anexos WHERE id = $1 AND entidade = 'parceiro' AND entidade_id = $2 AND ativo",
        [data.anexo_id, data.parceiro_id],
      );
      if (!ok.rowCount) throw new ErroApp("Envie o arquivo do logo primeiro.");
      await c.query("UPDATE parceiros SET logo_anexo_id = $1 WHERE id = $2", [
        data.anexo_id,
        data.parceiro_id,
      ]);
      return { ok: true as const };
    }),
  );

export interface DadosCnpj {
  razao_social: string;
  nome_fantasia: string;
  cep: string;
  logradouro: string;
  numero_endereco: string;
  complemento: string;
  bairro: string;
  cidade: string;
  uf: string;
  email: string;
  telefone: string;
  porte: string;
  segmento: string;
  situacao: string;
}

/**
 * Preenche o cadastro a partir do CNPJ (dados públicos da Receita, via BrasilAPI).
 * Só o número do CNPJ sai do sistema: nenhum outro dado do cadastro é enviado.
 */
export const consultarCnpj = createServerFn({ method: "POST" })
  .middleware([comPerfil("parceiros.editar")])
  .validator((d: unknown) => z.object({ cnpj: z.string().trim().max(30) }).parse(d))
  .handler(async ({ data }): Promise<DadosCnpj> => {
    const v = validarDocumento(data.cnpj);
    if (v.tipo !== "cnpj" || !v.valido) throw new ErroApp("CNPJ inválido. Confira os números.");
    if (!/^\d{14}$/.test(v.normalizado))
      throw new ErroApp("A consulta automática ainda não aceita CNPJ com letras. Preencha à mão.");
    let r: Response;
    try {
      r = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${v.normalizado}`, {
        signal: AbortSignal.timeout(8000),
        headers: { accept: "application/json" },
      });
    } catch {
      throw new ErroApp("Não consegui consultar o CNPJ agora. Preencha à mão ou tente de novo.");
    }
    if (r.status === 404) throw new ErroApp("CNPJ não encontrado na Receita.");
    if (!r.ok)
      throw new ErroApp("A consulta de CNPJ está indisponível. Tente de novo em instantes.");
    const j = (await r.json()) as Record<string, unknown>;
    const t = (k: string) => (typeof j[k] === "string" ? (j[k] as string).trim() : "");
    const tel = t("ddd_telefone_1").replace(/\D/g, "");
    return {
      razao_social: t("razao_social"),
      nome_fantasia: t("nome_fantasia"),
      cep: t("cep").replace(/\D/g, ""),
      logradouro: [t("descricao_tipo_de_logradouro"), t("logradouro")].filter(Boolean).join(" "),
      numero_endereco: t("numero"),
      complemento: t("complemento"),
      bairro: t("bairro"),
      cidade: t("municipio"),
      uf: t("uf"),
      email: t("email").toLowerCase(),
      telefone: tel,
      porte: t("porte"),
      segmento: t("cnae_fiscal_descricao"),
      situacao: t("descricao_situacao_cadastral"),
    };
  });
