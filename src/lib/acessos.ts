/** Explica, em português, os motivos técnicos registrados nas tentativas de login. */
export function explicarMotivo(motivo: string | null): { texto: string; acao?: string } | null {
  if (!motivo) return null;
  if (motivo === "provedor:access_denied")
    return {
      texto: "A Microsoft recusou ou a pessoa cancelou o login.",
      acao: "Veja os Logs de entrada do aplicativo no Entra.",
    };
  if (motivo.startsWith("provedor:"))
    return {
      texto: `A Microsoft informou um erro (${motivo.slice(9)}).`,
      acao: "Veja os Logs de entrada do aplicativo no Entra.",
    };
  if (motivo === "state_invalido")
    return {
      texto: "O login demorou mais de 10 minutos ou foi aberto em outra aba/navegador.",
      acao: "Peça para tentar de novo, numa única aba.",
    };
  if (motivo === "sem_mfa")
    return {
      texto: "Entrou sem o segundo fator (Authenticator).",
      acao: "Confira a política de Acesso Condicional.",
    };
  if (motivo === "nao_cadastrado")
    return {
      texto: "Conta Microsoft da Embrasca válida, mas a pessoa não está cadastrada no sistema.",
      acao: "Se ela deve entrar, cadastre o e-mail em Administração › Usuários e perfis.",
    };
  if (motivo === "outra_conta")
    return {
      texto:
        "O e-mail já está ligado a outra conta Microsoft (ex.: conta recriada no Microsoft 365).",
      acao: "Em Usuários e perfis, use “Desvincular conta Microsoft” e peça para entrar de novo.",
    };
  if (motivo === "inativo")
    return {
      texto: "Cadastro desativado.",
      acao: "Reative em Usuários e perfis, se for o caso.",
    };
  if (motivo === "sem_perfil" || motivo === "sem_funcao_atribuida")
    return {
      texto: "Cadastrada no sistema, mas sem nenhum perfil.",
      acao: "Em Usuários e perfis, marque Financeiro, Aprovador, Contador ou TI.",
    };
  if (motivo === "troca_de_codigo_falhou")
    return {
      texto: "Não foi possível concluir o login com a Microsoft.",
      acao: "Verifique se o segredo do aplicativo venceu ou foi trocado.",
    };
  if (motivo.startsWith("token_invalido"))
    return {
      texto: "Resposta da Microsoft inválida ou expirada.",
      acao: "Verifique o relógio do servidor e o ID do aplicativo.",
    };
  if (motivo === "nonce_divergente")
    return { texto: "Resposta de login não corresponde a esta tentativa (possível repetição)." };
  if (motivo === "tenant_divergente")
    return { texto: "Conta de outra organização Microsoft (não é da Embrasca)." };
  if (motivo === "erro_interno")
    return { texto: "Erro interno do sistema.", acao: "Veja os logs do servidor." };
  return { texto: motivo };
}
