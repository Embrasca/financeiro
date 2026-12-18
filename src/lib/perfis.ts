/**
 * Perfis e matriz de ações (docs/PLANO.md §6). Usado no servidor (autoridade)
 * e no cliente (apenas para esconder botões — nunca como proteção).
 */
export const PERFIS = ["financeiro", "aprovador", "contador", "ti"] as const;
export type Perfil = (typeof PERFIS)[number];

export const ROTULO_PERFIL: Record<Perfil, string> = {
  financeiro: "Financeiro",
  aprovador: "Aprovador",
  contador: "Contador",
  ti: "TI",
};

export const DESCRICAO_PERFIL: Record<Perfil, string> = {
  financeiro: "Lança cadastros, títulos, baixas e conciliação",
  aprovador: "Aprova pagamentos e o fechamento do mês",
  contador: "Consulta, exporta e faz ajustes contábeis",
  ti: "Administra integrações; só consulta dados financeiros",
};

/**
 * Papel extra, fora dos perfis financeiros: quem cadastra pessoas e define os
 * perfis delas (tela Usuários e perfis). Vem do banco junto com os perfis.
 */
export const ADMINISTRADOR = "administrador" as const;
export type Papel = Perfil | typeof ADMINISTRADOR;

const LEITURA: Perfil[] = ["financeiro", "aprovador", "contador", "ti"];

export const ACOES = {
  "financeiro.ler": LEITURA,
  "plano_contas.editar": ["contador"],
  "categorias.editar": ["contador", "ti"],
  "centros_custo.editar": ["financeiro", "contador"],
  "parceiros.editar": ["financeiro"],
  "contas_bancarias.editar": ["financeiro"],
  "titulos.editar": ["financeiro"],
  "baixas.editar": ["financeiro"],
  "conciliacao.editar": ["financeiro"],
  "anexos.enviar": ["financeiro"],
  "anexos.baixar": LEITURA,
  "caixa_entrada.ver": ["financeiro", "ti"],
  "pagamentos.aprovar": ["aprovador"],
  "dados_bancarios.confirmar": ["aprovador"],
  "lancamentos.ajuste": ["contador"],
  "fechamento.iniciar": ["financeiro", "contador"],
  "fechamento.aprovar": ["aprovador"],
  "periodo.reabrir": ["aprovador", "contador"],
  "exportacao.gerar": ["contador"],
  "relatorios.ver": LEITURA,
  "auditoria.ver": ["aprovador", "contador", "ti"],
  "admin.ver": ["ti"],
  "admin.limites.ver": ["ti", "aprovador"],
  "admin.editar": ["ti"],
  "usuarios.gerenciar": [ADMINISTRADOR],
  "acesso_externo.gerenciar": ["financeiro"],
  "planejamento.gerenciar": ["financeiro", "aprovador"],
} as const satisfies Record<string, readonly Papel[]>;

export type Acao = keyof typeof ACOES;

export function pode(perfis: readonly string[] | undefined | null, acao: Acao): boolean {
  if (!perfis) return false;
  return (ACOES[acao] as readonly string[]).some((p) => perfis.includes(p));
}

/** Entidades que podem receber anexo (espelha o CHECK e a política RLS de `anexos`). */
export const ENTIDADES_ANEXO = [
  "titulo",
  "baixa",
  "transferencia",
  "extrato",
  "lancamento",
  "parceiro",
  "fechamento",
  "exportacao",
  "caixa_entrada",
  "teste_integracao",
  "contrato",
  "aditivo",
] as const;
export type EntidadeAnexo = (typeof ENTIDADES_ANEXO)[number];

/** Quem envia cada tipo de anexo — mesma regra da política "anexos: inclusão por perfil e tipo". */
export function podeEnviarAnexo(perfis: readonly string[], entidade: EntidadeAnexo): boolean {
  const tem = (p: string) => perfis.includes(p);
  if (tem("financeiro") && !["teste_integracao", "exportacao", "fechamento"].includes(entidade))
    return true;
  if (
    (tem("contador") || tem("aprovador")) &&
    ["exportacao", "fechamento", "lancamento"].includes(entidade)
  )
    return true;
  if (tem("ti") && entidade === "teste_integracao") return true;
  return false;
}
