/**
 * POST /api/anexos — envio de documento (multipart/form-data).
 * Sessão + perfil + CSRF (start.ts) + rate limit + 20 MB + extensão e magic bytes.
 * O arquivo vai para o SharePoint; aqui fica só a referência. Nenhum item id
 * ou link do SharePoint é devolvido ao navegador.
 */
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
  caminhoDaPasta,
  definirMetadados,
  enviarArquivo,
  garantirPasta,
  PASTA_TESTES,
  TIPOS_PASTA,
  type TipoPasta,
} from "@/integrations/graph/sharepoint.server";
import { competenciaValida, partesCompetencia } from "@/lib/dominio/competencia";
import { LIMITE_BYTES, validarArquivo } from "@/lib/dominio/magic-bytes";
import { nomePadronizado } from "@/lib/dominio/nome-arquivo";
import { formatar } from "@/lib/dominio/dinheiro";
import { ENTIDADES_ANEXO, podeEnviarAnexo } from "@/lib/perfis";
import { ErroApp, semPermissao } from "@/lib/server/erros";
import { dentroDoLimite, respostaLimite } from "@/lib/server/limite.server";
import { log } from "@/lib/server/log.server";
import { respostaErro, sessaoDaRequisicao } from "@/lib/server/middleware.server";

const campos = z.object({
  entidade: z.enum(ENTIDADES_ANEXO),
  entidade_id: z.uuid().optional(),
  tipo_documento: z.string().regex(/^[A-Z0-9_]{2,20}$/),
  tipo_pasta: z.enum([...(Object.keys(TIPOS_PASTA) as [TipoPasta, ...TipoPasta[]]), "testes"]),
  competencia: z.string().refine(competenciaValida, "Competência inválida"),
  data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  numero: z.string().max(60).optional(),
  parceiro: z.string().max(200).optional(),
  cnpj: z.string().max(20).optional(),
  valor_centavos: z.coerce
    .number()
    .int()
    .min(-99_999_999_999_999)
    .max(99_999_999_999_999)
    .optional(),
  descricao: z.string().max(200).optional(),
  situacao: z.string().max(40).optional(),
});

async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const Route = createFileRoute("/api/anexos/")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const sessao = await sessaoDaRequisicao(request);
          if (!sessao) return Response.json({ erro: "Sessão expirada." }, { status: 401 });
          if (!(await dentroDoLimite("LIMITE_UPLOAD", sessao.usuario.id))) return respostaLimite();

          const tamanhoDeclarado = Number(request.headers.get("content-length") ?? "0");
          if (tamanhoDeclarado > LIMITE_BYTES + 64 * 1024) {
            return Response.json({ erro: "Arquivo maior que 20 MB." }, { status: 413 });
          }

          const form = await request.formData();
          const dadosBrutos = Object.fromEntries(
            [...form.entries()].filter(
              ([k, v]) => k !== "arquivo" && typeof v === "string" && v !== "",
            ),
          );
          const dados = campos.safeParse(dadosBrutos);
          if (!dados.success) throw new ErroApp("Dados do documento inválidos.");
          const d = dados.data;

          if (sessao.usuario.perfis.includes("externo")) {
            // Convidado: só documentos do próprio contrato, na pasta de contratos.
            // Quem pode qual contrato é decidido pelo banco (RLS) ao gravar.
            if (d.entidade !== "contrato" || !d.entidade_id || d.tipo_pasta !== "contratos") {
              throw semPermissao();
            }
          } else if (!podeEnviarAnexo(sessao.usuario.perfis, d.entidade)) throw semPermissao();
          const arquivo = form.get("arquivo");
          if (!(arquivo instanceof File)) throw new ErroApp("Selecione um arquivo.");
          if ((d.tipo_pasta === "testes") !== (d.entidade === "teste_integracao")) {
            throw new ErroApp("Pasta incompatível com o tipo de documento.");
          }

          const bytes = new Uint8Array(await arquivo.arrayBuffer());
          const validacao = validarArquivo(arquivo.name, bytes);
          if (!validacao.ok) throw new ErroApp(validacao.motivo, 415);

          const sha256 = await sha256Hex(bytes);
          const nome = nomePadronizado({
            data: d.data,
            tipo: d.tipo_documento,
            numero: d.numero,
            parceiro: d.parceiro,
            valor: d.valor_centavos ?? null,
            descricao: d.descricao,
            extensao: validacao.extensao,
          });

          const resultado = await sessao.banco(async (c) => {
            const { ano, mes } = partesCompetencia(d.competencia);
            const caminho =
              d.tipo_pasta === "testes"
                ? PASTA_TESTES
                : caminhoDaPasta(d.competencia, d.tipo_pasta);
            const pasta = await garantirPasta(c, caminho, { ano, mes, tipo: d.tipo_pasta });
            const { itemId, nomeFinal } = await enviarArquivo({
              pastaGraphId: pasta.graphItemId,
              nome,
              bytes,
              mime: validacao.mime,
              sha256,
            });
            const { rows } = await c.query<{ id: string }>(
              `INSERT INTO anexos (entidade, entidade_id, tipo_documento, competencia, pasta_id, graph_item_id,
                                   nome_original, nome_armazenado, tamanho, sha256, mime)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
              [
                d.entidade,
                d.entidade_id ?? null,
                d.tipo_documento,
                d.competencia,
                pasta.id,
                itemId,
                arquivo.name.slice(0, 255),
                nomeFinal,
                bytes.length,
                sha256,
                validacao.mime,
              ],
            );
            const metadadosOk = await definirMetadados(itemId, {
              NumeroTitulo: d.numero,
              TipoDocumento: d.tipo_documento,
              Valor: d.valor_centavos != null ? formatar(d.valor_centavos) : undefined,
              Competencia: d.competencia.slice(0, 7),
              CNPJ: d.cnpj,
              Situacao: d.situacao,
            });
            if (metadadosOk) {
              await c.query("UPDATE anexos SET metadados_sincronizados = true WHERE id = $1", [
                rows[0]!.id,
              ]);
            }
            return {
              id: rows[0]!.id,
              nome: nomeFinal,
              tamanho: bytes.length,
              metadados: metadadosOk,
            };
          });

          log("info", "anexo_enviado", { anexo: resultado.id, tamanho: resultado.tamanho });
          return Response.json(resultado, {
            status: 201,
            headers: { "cache-control": "no-store" },
          });
        } catch (e) {
          return respostaErro(e);
        }
      },
    },
  },
});
