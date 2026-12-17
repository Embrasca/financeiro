/**
 * Documentos no SharePoint: site "FINANCEIRO", biblioteca própria do sistema
 * ("Sistema Financeiro", ou o nome em GRAPH_LIBRARY — DECISOES D39). A biblioteca
 * padrão do site (Documentos Compartilhados, com as pastas 01_…10_ da empresa)
 * nunca é usada.
 * Estrutura (raiz da biblioteca do sistema):
 *   AAAA/MM - Mês/{Contas a Pagar, Contas a Receber, Extratos Bancários,
 *                  Impostos e Guias, Folha e Encargos, Fechamento}
 *   _Entrada   (caixa de entrada alimentada pelo Power Automate)
 *   _Backups   (backups criptografados)
 * Nenhum link de compartilhamento é criado. Item ids nunca vão ao navegador.
 */
import type { Consulta } from "@/integrations/db/banco.server";
import { pastaDoMes, partesCompetencia } from "@/lib/dominio/competencia";
import { ambiente } from "@/lib/server/env.server";
import { type Biblioteca, escolherBiblioteca } from "./biblioteca";
import { ErroGraph, graph, graphJson, idDoSite } from "./graph.server";

export const TIPOS_PASTA = {
  contas_pagar: "Contas a Pagar",
  contas_receber: "Contas a Receber",
  extratos: "Extratos Bancários",
  impostos: "Impostos e Guias",
  folha: "Folha e Encargos",
  fechamento: "Fechamento",
  contratos: "Contratos",
} as const;
export type TipoPasta = keyof typeof TIPOS_PASTA;

export const PASTA_ENTRADA = "_Entrada";
export const PASTA_BACKUPS = "_Backups";
export const PASTA_TESTES = "_Testes";

/** Colunas de metadados criadas na biblioteca. */
export const COLUNAS_METADADOS = [
  "NumeroTitulo",
  "TipoDocumento",
  "Valor",
  "Competencia",
  "CNPJ",
  "Situacao",
] as const;
export type Metadados = Partial<Record<(typeof COLUNAS_METADADOS)[number], string>>;

const LIMITE_SIMPLES = 4 * 1024 * 1024; // até 4 MB: PUT .../content
const PEDACO = 10 * 320 * 1024; // upload session: múltiplos de 320 KiB

export const BIBLIOTECA_PADRAO = "Sistema Financeiro";
export const nomeDaBiblioteca = () => ambiente().GRAPH_LIBRARY ?? BIBLIOTECA_PADRAO;

let driveCache: { chave: string; drive: string } | undefined;
async function idDaBiblioteca(): Promise<string> {
  const site = idDoSite();
  const nome = nomeDaBiblioteca();
  const chave = `${site}|${nome}`;
  if (driveCache?.chave === chave) return driveCache.drive;
  const r = await graphJson<{ value: Biblioteca[] }>(
    `/sites/${encodeURIComponent(site)}/drives?$select=id,name,webUrl`,
  );
  const b = escolherBiblioteca(r.value, nome);
  if (!b) {
    throw new ErroGraph(404, "biblioteca_nao_encontrada");
  }
  driveCache = { chave, drive: b.id };
  return b.id;
}

const codificar = (caminho: string) => caminho.split("/").map(encodeURIComponent).join("/");

export function caminhoDaPasta(competencia: string, tipo: TipoPasta): string {
  const { ano } = partesCompetencia(competencia);
  return `${ano}/${pastaDoMes(competencia)}/${TIPOS_PASTA[tipo]}`;
}

async function buscarItem(drive: string, caminho: string): Promise<string | null> {
  try {
    const j = await graphJson<{ id: string }>(
      `/drives/${drive}/root:/${codificar(caminho)}?$select=id,folder`,
    );
    return j.id;
  } catch (e) {
    if (e instanceof ErroGraph && e.status === 404) return null;
    throw e;
  }
}

async function criarFilha(drive: string, paiId: string | null, nome: string): Promise<string> {
  const destino = paiId
    ? `/drives/${drive}/items/${paiId}/children`
    : `/drives/${drive}/root/children`;
  try {
    const j = await graphJson<{ id: string }>(destino, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: nome, folder: {}, "@microsoft.graph.conflictBehavior": "fail" }),
    });
    return j.id;
  } catch (e) {
    if (e instanceof ErroGraph && e.status === 409) {
      // Criada em paralelo por outra requisição.
      const existente = paiId
        ? await graphJson<{ id: string }>(
            `/drives/${drive}/items/${paiId}:/${encodeURIComponent(nome)}?$select=id`,
          )
        : await graphJson<{ id: string }>(
            `/drives/${drive}/root:/${encodeURIComponent(nome)}?$select=id`,
          );
      return existente.id;
    }
    throw e;
  }
}

/**
 * Garante a pasta (e as intermediárias), usando o cache `pastas_sharepoint`.
 * Retorna o id interno da pasta (tabela) e o item id do Graph (só servidor).
 */
export async function garantirPasta(
  banco: Consulta,
  caminho: string,
  meta: { ano?: number; mes?: number; tipo?: string } = {},
): Promise<{ id: string; graphItemId: string }> {
  const cache = await banco.query<{ id: string; graph_item_id: string }>(
    "SELECT id, graph_item_id FROM pastas_sharepoint WHERE caminho = $1",
    [caminho],
  );
  if (cache.rows[0]) return { id: cache.rows[0].id, graphItemId: cache.rows[0].graph_item_id };

  const drive = await idDaBiblioteca();
  const partes = caminho.split("/");
  let paiId: string | null = null;
  for (let i = 0; i < partes.length; i++) {
    const parcial = partes.slice(0, i + 1).join("/");
    paiId = (await buscarItem(drive, parcial)) ?? (await criarFilha(drive, paiId, partes[i]!));
  }
  const ins = await banco.query<{ id: string; graph_item_id: string }>(
    `INSERT INTO pastas_sharepoint (caminho, ano, mes, tipo, graph_item_id)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (caminho) DO UPDATE SET graph_item_id = EXCLUDED.graph_item_id
     RETURNING id, graph_item_id`,
    [caminho, meta.ano ?? null, meta.mes ?? null, meta.tipo ?? null, paiId],
  );
  return { id: ins.rows[0]!.id, graphItemId: ins.rows[0]!.graph_item_id };
}

/** Cria as pastas de um mês (+ _Entrada, _Backups e _Testes). Retorna quantas pastas garantiu. */
export async function criarEstruturaDoMes(
  banco: Consulta,
  ano: number,
  mes: number,
): Promise<{ pastas: number }> {
  let pastas = 0;
  for (const especial of [PASTA_ENTRADA, PASTA_BACKUPS, PASTA_TESTES]) {
    await garantirPasta(banco, especial, { tipo: especial });
    pastas++;
  }
  const comp = `${ano}-${String(mes).padStart(2, "0")}-01`;
  for (const tipo of Object.keys(TIPOS_PASTA) as TipoPasta[]) {
    await garantirPasta(banco, caminhoDaPasta(comp, tipo), { ano, mes, tipo });
    pastas++;
  }
  return { pastas };
}

interface ItemGraph {
  id: string;
  name: string;
  size: number;
}

async function enviarSimples(
  drive: string,
  pastaItem: string,
  nome: string,
  bytes: Uint8Array<ArrayBuffer>,
  mime: string,
) {
  return graphJson<ItemGraph>(
    `/drives/${drive}/items/${pastaItem}:/${encodeURIComponent(nome)}:/content?@microsoft.graph.conflictBehavior=fail`,
    { method: "PUT", headers: { "content-type": mime }, body: bytes },
  );
}

async function enviarPorSessao(
  drive: string,
  pastaItem: string,
  nome: string,
  bytes: Uint8Array<ArrayBuffer>,
) {
  const sessao = await graphJson<{ uploadUrl: string }>(
    `/drives/${drive}/items/${pastaItem}:/${encodeURIComponent(nome)}:/createUploadSession`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ item: { "@microsoft.graph.conflictBehavior": "fail" } }),
    },
  );
  // A uploadUrl já é pré-autorizada: NÃO enviar o cabeçalho Authorization.
  let ultimo: Response | undefined;
  for (let inicio = 0; inicio < bytes.length; inicio += PEDACO) {
    const fim = Math.min(inicio + PEDACO, bytes.length);
    ultimo = await fetch(sessao.uploadUrl, {
      method: "PUT",
      headers: { "content-range": `bytes ${inicio}-${fim - 1}/${bytes.length}` },
      body: bytes.subarray(inicio, fim),
    });
    if (!ultimo.ok && ultimo.status !== 202) {
      await fetch(sessao.uploadUrl, { method: "DELETE" }).catch(() => {});
      throw new ErroGraph(ultimo.status, "upload_session");
    }
  }
  if (!ultimo || (ultimo.status !== 200 && ultimo.status !== 201))
    throw new ErroGraph(500, "upload_incompleto");
  return (await ultimo.json()) as ItemGraph;
}

/** Envia o arquivo; em conflito de nome, acrescenta um sufixo do hash. */
export async function enviarArquivo(p: {
  pastaGraphId: string;
  nome: string;
  bytes: Uint8Array<ArrayBuffer>;
  mime: string;
  sha256: string;
}): Promise<{ itemId: string; nomeFinal: string }> {
  const drive = await idDaBiblioteca();
  const tentar = async (nome: string) =>
    p.bytes.length <= LIMITE_SIMPLES
      ? enviarSimples(drive, p.pastaGraphId, nome, p.bytes, p.mime)
      : enviarPorSessao(drive, p.pastaGraphId, nome, p.bytes);
  try {
    const item = await tentar(p.nome);
    return { itemId: item.id, nomeFinal: item.name };
  } catch (e) {
    if (!(e instanceof ErroGraph) || e.status !== 409) throw e;
    const i = p.nome.lastIndexOf(".");
    const alternativo = `${p.nome.slice(0, i)}_${p.sha256.slice(0, 8)}${p.nome.slice(i)}`;
    const item = await tentar(alternativo);
    return { itemId: item.id, nomeFinal: item.name };
  }
}

/** Preenche as colunas de metadados (melhor esforço: falha não desfaz o upload). */
export async function definirMetadados(itemId: string, campos: Metadados): Promise<boolean> {
  const drive = await idDaBiblioteca();
  const limpos = Object.fromEntries(
    Object.entries(campos).filter(([, v]) => v != null && v !== ""),
  );
  if (Object.keys(limpos).length === 0) return true;
  try {
    await graph(`/drives/${drive}/items/${itemId}/listItem/fields`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(limpos),
    });
    return true;
  } catch {
    return false;
  }
}

/** Cria as colunas de metadados na biblioteca (exige permissão 'manage' no site). */
export async function criarColunasMetadados(): Promise<{ criadas: number; falhas: number }> {
  const drive = await idDaBiblioteca();
  const lista = await graphJson<{ id: string }>(`/drives/${drive}/list?$select=id`);
  const existentes = await graphJson<{ value: { name: string }[] }>(
    `/sites/${encodeURIComponent(idDoSite())}/lists/${lista.id}/columns?$select=name`,
  );
  const nomes = new Set(existentes.value.map((c) => c.name));
  let criadas = 0;
  let falhas = 0;
  for (const coluna of COLUNAS_METADADOS) {
    if (nomes.has(coluna)) continue;
    try {
      await graph(`/sites/${encodeURIComponent(idDoSite())}/lists/${lista.id}/columns`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: coluna, displayName: coluna, text: {} }),
      });
      criadas++;
    } catch {
      falhas++;
    }
  }
  return { criadas, falhas };
}

/**
 * Baixa o conteúdo como stream. O Graph responde 302 para uma URL pré-autorizada;
 * seguimos manualmente para não reenviar o token a outro host.
 */
export async function baixarArquivo(itemId: string): Promise<ReadableStream<Uint8Array>> {
  const drive = await idDaBiblioteca();
  const r = await graph(`/drives/${drive}/items/${itemId}/content`, { redirect: "manual" });
  if (r.status === 302) {
    const destino = r.headers.get("location");
    if (!destino) throw new ErroGraph(502, "sem_location");
    const arquivo = await fetch(destino);
    if (!arquivo.ok || !arquivo.body) throw new ErroGraph(arquivo.status, "download");
    return arquivo.body;
  }
  if (!r.body) throw new ErroGraph(502, "sem_corpo");
  return r.body;
}

/** Teste de acesso para a tela de Integrações e /api/saude. */
export async function testarAcesso(): Promise<{ site: string; biblioteca: string }> {
  const site = await graphJson<{ displayName: string }>(
    `/sites/${encodeURIComponent(idDoSite())}?$select=displayName`,
  );
  const drive = await idDaBiblioteca();
  await graphJson<{ id: string }>(`/drives/${drive}/root?$select=id`);
  return { site: site.displayName, biblioteca: nomeDaBiblioteca() };
}
