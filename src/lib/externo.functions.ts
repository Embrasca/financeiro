/**
 * Acesso externo por contrato (migração 0020).
 *
 * Financeiro: convida, altera e revoga acessos; decide os pedidos de custo.
 * Convidado (perfil "externo"): vê só os contratos liberados, sem valores se não tiver a
 * permissão, atualiza o andamento dos itens e pede custos (que o financeiro aprova).
 * As regras valem também no banco (RLS + triggers); aqui só se escolhe o que mostrar.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { deTexto, paraBanco } from "@/lib/dominio/dinheiro";
import { comExterno, comPerfil } from "@/lib/middleware";
import { ErroApp, naoEncontrado } from "@/lib/server/erros";

const uuid = z.string().uuid();
const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data.");

export const SITUACOES_ENTREGA = ["pendente", "em_andamento", "entregue"] as const;
export type SituacaoEntrega = (typeof SITUACOES_ENTREGA)[number];
export const ROTULO_ENTREGA: Record<SituacaoEntrega, string> = {
  pendente: "Pendente",
  em_andamento: "Em andamento",
  entregue: "Entregue",
};

const permissoes = {
  ver_valores: z.boolean(),
  atualizar_andamento: z.boolean(),
  anexar_documentos: z.boolean(),
  lancar_custos: z.boolean(),
};

/* ------------------------- lado do financeiro ------------------------- */

export interface AcessoLinha {
  id: string;
  nome: string;
  email: string;
  valido_ate: string;
  ver_valores: boolean;
  atualizar_andamento: boolean;
  anexar_documentos: boolean;
  lancar_custos: boolean;
  revogado_em: string | null;
  ultimo_login_em: string | null;
  situacao: "ativo" | "vencido" | "revogado";
}

export const listarAcessos = createServerFn({ method: "GET" })
  .middleware([comPerfil("acesso_externo.gerenciar")])
  .validator((d: unknown) => z.object({ contrato_id: uuid }).parse(d))
  .handler(async ({ data, context }) =>
    context.banco(async (db) => {
      const { rows } = await db.query<AcessoLinha>(
        `SELECT a.id, u.nome, u.email, a.valido_ate::text, a.ver_valores, a.atualizar_andamento,
                a.anexar_documentos, a.lancar_custos, a.revogado_em::text,
                u.ultimo_login_em::text,
                CASE WHEN a.revogado_em IS NOT NULL THEN 'revogado'
                     WHEN a.valido_ate < current_date THEN 'vencido' ELSE 'ativo' END AS situacao
         FROM contrato_acessos a JOIN usuarios u ON u.id = a.usuario_id
         WHERE a.contrato_id = $1
         ORDER BY (a.revogado_em IS NULL) DESC, a.valido_ate DESC, u.nome`,
        [data.contrato_id],
      );
      return rows;
    }),
  );

export const convidarAcesso = createServerFn({ method: "POST" })
  .middleware([comPerfil("acesso_externo.gerenciar")])
  .validator((d: unknown) =>
    z
      .object({
        contrato_id: uuid,
        nome: z.string().trim().min(2, "Informe o nome.").max(200),
        email: z.string().trim().email("E-mail inválido.").max(320),
        valido_ate: dataIso,
        ...permissoes,
      })
      .parse(d),
  )
  .handler(async ({ data, context }) =>
    context.banco(async (db) => {
      const { rows } = await db.query<{ id: string }>(
        "SELECT public.acesso_externo_convidar($1,$2,$3,$4,$5,$6,$7,$8) AS id",
        [
          data.contrato_id,
          data.nome,
          data.email,
          data.valido_ate,
          data.ver_valores,
          data.atualizar_andamento,
          data.anexar_documentos,
          data.lancar_custos,
        ],
      );
      return { id: rows[0]!.id };
    }),
  );

export const alterarAcesso = createServerFn({ method: "POST" })
  .middleware([comPerfil("acesso_externo.gerenciar")])
  .validator((d: unknown) => z.object({ id: uuid, valido_ate: dataIso, ...permissoes }).parse(d))
  .handler(async ({ data, context }) =>
    context.banco(async (db) => {
      await db.query("SELECT public.acesso_externo_alterar($1,$2,$3,$4,$5,$6)", [
        data.id,
        data.valido_ate,
        data.ver_valores,
        data.atualizar_andamento,
        data.anexar_documentos,
        data.lancar_custos,
      ]);
      return { ok: true };
    }),
  );

export const revogarAcesso = createServerFn({ method: "POST" })
  .middleware([comPerfil("acesso_externo.gerenciar")])
  .validator((d: unknown) => z.object({ id: uuid }).parse(d))
  .handler(async ({ data, context }) =>
    context.banco(async (db) => {
      await db.query("SELECT public.acesso_externo_revogar($1)", [data.id]);
      return { ok: true };
    }),
  );

export interface PedidoCusto {
  id: string;
  descricao: string;
  valor: string;
  data_despesa: string;
  situacao: "pendente" | "aprovado" | "recusado";
  motivo_decisao: string | null;
  pedido_por: string | null;
  criado_em: string;
}

const SQL_PEDIDOS = `
  SELECT p.id, p.descricao, p.valor::text, p.data_despesa::text, p.situacao,
         p.motivo_decisao, p.criado_em::text, u.nome AS pedido_por
  FROM contrato_pedidos_custo p LEFT JOIN usuarios u ON u.id = p.criado_por`;

export const listarPedidosCusto = createServerFn({ method: "GET" })
  .middleware([comPerfil("acesso_externo.gerenciar")])
  .validator((d: unknown) => z.object({ contrato_id: uuid }).parse(d))
  .handler(async ({ data, context }) =>
    context.banco(async (db) => {
      const { rows } = await db.query<PedidoCusto>(
        `${SQL_PEDIDOS} WHERE p.contrato_id = $1
         ORDER BY (p.situacao = 'pendente') DESC, p.criado_em DESC`,
        [data.contrato_id],
      );
      return rows;
    }),
  );

export const decidirPedidoCusto = createServerFn({ method: "POST" })
  .middleware([comPerfil("acesso_externo.gerenciar")])
  .validator((d: unknown) =>
    z
      .object({
        id: uuid,
        decisao: z.enum(["aprovado", "recusado"]),
        motivo: z.string().trim().max(300).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) =>
    context.banco(async (db) => {
      const { rows } = await db.query(
        `UPDATE contrato_pedidos_custo SET situacao = $2, motivo_decisao = $3
         WHERE id = $1 RETURNING contrato_id`,
        [data.id, data.decisao, data.motivo === "" ? null : data.motivo],
      );
      if (!rows[0]) throw naoEncontrado();
      return { ok: true };
    }),
  );

/* --------------------------- lado do convidado --------------------------- */

export interface ContratoExterno {
  id: string;
  nome: string;
  numero: string | null;
  cliente: string;
  inicio: string;
  fim: string | null;
  valido_ate: string;
}

export const meusContratos = createServerFn({ method: "GET" })
  .middleware([comExterno])
  .handler(async ({ context }) =>
    context.banco(async (db) => {
      const { rows } = await db.query<ContratoExterno>(
        `SELECT c.id, c.nome, c.numero, p.razao_social AS cliente, c.inicio::text, c.fim::text,
                a.valido_ate::text
         FROM contrato_acessos a
         JOIN contratos c ON c.id = a.contrato_id
         JOIN parceiros p ON p.id = c.parceiro_id
         WHERE a.usuario_id = (SELECT public.usuario_atual())
           AND a.revogado_em IS NULL AND a.valido_ate >= current_date
         ORDER BY c.nome`,
      );
      return rows;
    }),
  );

export interface ItemExterno {
  id: string;
  nome: string;
  descricao: string | null;
  prazo: string | null;
  aditivo_numero: number | null;
  entrega_situacao: SituacaoEntrega;
  entrega_data: string | null;
  entrega_obs: string | null;
  /** Só vem preenchido com a permissão "ver valores". */
  valor: string | null;
}

export interface DetalheExterno {
  contrato: {
    id: string;
    nome: string;
    numero: string | null;
    cliente: string;
    inicio: string;
    fim: string | null;
    situacao: string;
    valor_total: string | null;
  };
  acesso: { valido_ate: string } & {
    ver_valores: boolean;
    atualizar_andamento: boolean;
    anexar_documentos: boolean;
    lancar_custos: boolean;
  };
  itens: ItemExterno[];
  aditivos: {
    numero: number;
    descricao: string;
    data_assinatura: string | null;
    novo_fim: string | null;
  }[];
  pedidos: PedidoCusto[];
  documentos: DocumentoExterno[];
}

export interface DocumentoExterno {
  id: string;
  nome: string;
  tamanho: number;
  tipo_documento: string;
  criado_em: string;
  meu: boolean;
}

export const detalheExterno = createServerFn({ method: "GET" })
  .middleware([comExterno])
  .validator((d: unknown) => z.object({ id: uuid }).parse(d))
  .handler(async ({ data, context }) =>
    context.banco(async (db): Promise<DetalheExterno> => {
      const ac = await db.query<DetalheExterno["acesso"]>(
        `SELECT valido_ate::text, ver_valores, atualizar_andamento, anexar_documentos, lancar_custos
         FROM contrato_acessos
         WHERE contrato_id = $1 AND usuario_id = (SELECT public.usuario_atual())
           AND revogado_em IS NULL AND valido_ate >= current_date`,
        [data.id],
      );
      const acesso = ac.rows[0];
      if (!acesso) throw naoEncontrado();
      const c = await db.query<
        Omit<DetalheExterno["contrato"], "valor_total"> & { valor_total: string }
      >(
        `SELECT c.id, c.nome, c.numero, p.razao_social AS cliente, c.inicio::text, c.fim::text,
                c.situacao::text, c.valor_total::text
         FROM contratos c JOIN parceiros p ON p.id = c.parceiro_id WHERE c.id = $1`,
        [data.id],
      );
      if (!c.rows[0]) throw naoEncontrado();
      // O valor só sai do servidor com a permissão.
      const contrato = {
        ...c.rows[0],
        valor_total: acesso.ver_valores ? c.rows[0].valor_total : null,
      };

      const it = await db.query<ItemExterno & { valor_bruto: string }>(
        `SELECT i.id, i.nome, i.descricao, i.prazo::text, ad.numero AS aditivo_numero,
                i.entrega_situacao, i.entrega_data::text, i.entrega_obs, i.valor::text AS valor_bruto
         FROM contrato_itens i LEFT JOIN contrato_aditivos ad ON ad.id = i.aditivo_id
         WHERE i.contrato_id = $1 AND i.ativo AND (ad.id IS NULL OR ad.situacao = 'assinado')
         ORDER BY i.prazo NULLS LAST, i.nome`,
        [data.id],
      );
      const itens: ItemExterno[] = it.rows.map(({ valor_bruto, ...r }) => ({
        ...r,
        valor: acesso.ver_valores ? valor_bruto : null,
      }));

      const ad = await db.query<DetalheExterno["aditivos"][number]>(
        `SELECT numero, descricao, data_assinatura::text, novo_fim::text
         FROM contrato_aditivos WHERE contrato_id = $1 AND situacao = 'assinado' ORDER BY numero`,
        [data.id],
      );
      const pe = await db.query<PedidoCusto>(
        `${SQL_PEDIDOS} WHERE p.contrato_id = $1 AND p.criado_por = (SELECT public.usuario_atual())
         ORDER BY p.criado_em DESC`,
        [data.id],
      );
      // O banco (RLS) já separa: o convidado vê os que enviou; os do contrato/aditivos só com "ver valores".
      const dc = await db.query<DocumentoExterno>(
        `SELECT a.id, a.nome_armazenado AS nome, a.tamanho::int AS tamanho, a.tipo_documento,
                a.criado_em::text, (a.criado_por = (SELECT public.usuario_atual())) AS meu
         FROM anexos a
         WHERE a.ativo AND (
           (a.entidade = 'contrato' AND a.entidade_id = $1)
           OR (a.entidade = 'aditivo' AND a.entidade_id IN
                 (SELECT id FROM contrato_aditivos WHERE contrato_id = $1)))
         ORDER BY a.criado_em DESC LIMIT 100`,
        [data.id],
      );
      return { contrato, acesso, itens, aditivos: ad.rows, pedidos: pe.rows, documentos: dc.rows };
    }),
  );

export const atualizarAndamento = createServerFn({ method: "POST" })
  .middleware([comExterno])
  .validator((d: unknown) =>
    z
      .object({
        item_id: uuid,
        situacao: z.enum(SITUACOES_ENTREGA),
        data: z
          .string()
          .trim()
          .transform((v) => (v === "" ? null : v))
          .pipe(dataIso.nullable()),
        obs: z
          .string()
          .trim()
          .max(500)
          .transform((v) => (v === "" ? null : v)),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) =>
    context.banco(async (db) => {
      const r = await db.query(
        `UPDATE contrato_itens SET entrega_situacao = $2, entrega_data = $3, entrega_obs = $4
         WHERE id = $1`,
        [data.item_id, data.situacao, data.situacao === "entregue" ? data.data : null, data.obs],
      );
      if (!r.rowCount) throw new ErroApp("Você não tem permissão para atualizar este item.", 403);
      return { ok: true };
    }),
  );

export const pedirCusto = createServerFn({ method: "POST" })
  .middleware([comExterno])
  .validator((d: unknown) =>
    z
      .object({
        contrato_id: uuid,
        descricao: z.string().trim().min(2, "Descreva o custo.").max(200),
        valor: z
          .string()
          .trim()
          .max(30)
          .transform((v) => {
            try {
              const c = deTexto(v);
              if (c <= 0) throw new Error();
              return paraBanco(c);
            } catch {
              throw new ErroApp("Valor inválido. Use o formato 1.234,56.");
            }
          }),
        data_despesa: dataIso,
      })
      .parse(d),
  )
  .handler(async ({ data, context }) =>
    context.banco(async (db) => {
      await db.query(
        `INSERT INTO contrato_pedidos_custo (contrato_id, descricao, valor, data_despesa)
         VALUES ($1,$2,$3,$4)`,
        [data.contrato_id, data.descricao, data.valor, data.data_despesa],
      );
      return { ok: true };
    }),
  );
