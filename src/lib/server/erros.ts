/**
 * Erros com mensagem segura para o usuário. Detalhes técnicos só no log.
 */
export class ErroApp extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = "ErroApp";
  }
}

export const naoAutenticado = () => new ErroApp("Sua sessão expirou. Entre novamente.", 401);
export const semPermissao = () => new ErroApp("Você não tem permissão para esta ação.", 403);
export const naoEncontrado = () => new ErroApp("Registro não encontrado.", 404);

/** Mensagens das regras de negócio garantidas pelo banco (SQLSTATE EMBxx). */
const MENSAGENS_BANCO: Record<string, string> = {
  EMB01: "Exclusão não permitida: use estorno ou cancelamento com motivo.",
  EMB02: "A competência está fechada: inclusão e alteração não são permitidas.",
  EMB03: "Lançamento desbalanceado: débitos e créditos precisam ser iguais.",
  EMB04: "A conta contábil precisa ser analítica e ativa.",
  EMB05: "A categoria precisa ter uma conta contábil (de-para).",
  EMB06: "Segregação de funções: quem fez a operação não pode aprová-la.",
  EMB07: "Mudança de situação do período não permitida.",
  EMB08: "A auditoria não pode ser alterada.",
  EMB09: "CPF/CNPJ inválido.",
  EMB10: "Comprovante obrigatório.",
  EMB11: "Este pagamento exige aprovação.",
  EMB12: "Seu perfil não permite esta ação.",
  EMB13: "Dados de cadastro inválidos.",
  EMB14: "Estorno inválido.",
  EMB15: "Esta conta não pode mais ser alterada (já paga ou cancelada).",
  "42501": "Você não tem permissão para esta ação.",
  "23505": "Já existe um registro com esses dados.",
  "23514": "Dados inválidos: verifique os campos informados.",
  "23503": "Registro relacionado não encontrado.",
  "23502": "Campo obrigatório não informado.",
  P0002: "Registro não encontrado.",
};

/** Converte erro do banco/código em ErroApp; desconhecidos viram mensagem genérica. */
export function traduzirErro(e: unknown): ErroApp {
  if (e instanceof ErroApp) return e;
  const codigo = (e as { code?: string })?.code;
  // Mensagens EMBxx foram escritas por nós nas migrations (sem dados sensíveis).
  if (codigo?.startsWith("EMB") && e instanceof Error && e.message) {
    return new ErroApp(e.message, 422);
  }
  if (codigo && MENSAGENS_BANCO[codigo]) {
    return new ErroApp(MENSAGENS_BANCO[codigo], codigo === "42501" ? 403 : 422);
  }
  return new ErroApp("Não foi possível concluir a operação. Tente novamente.", 500);
}
