/**
 * Regras de aprovação e de alerta editáveis na tela Administração › Regras e limites.
 * Ficam na tabela `configuracoes` (migração 0003). Só a TI altera (RLS);
 * toda alteração de regra de aprovação gera alerta crítico ao aprovador e à TI
 * e fica na auditoria.
 */
import { deBanco, deTexto, formatar, paraBanco } from "@/lib/dominio/dinheiro";

export type TipoRegra = "dinheiro" | "dias" | "hora" | "quantidade";

export interface DefinicaoRegra {
  chave: string;
  rotulo: string;
  tipo: TipoRegra;
  grupo: "aprovacao" | "alerta";
  ajuda: string;
}

export const REGRAS: readonly DefinicaoRegra[] = [
  {
    chave: "aprovacao.limite_valor",
    rotulo: "Valor-limite de aprovação",
    tipo: "dinheiro",
    grupo: "aprovacao",
    ajuda: "Pagamentos acima deste valor só podem ser baixados depois de aprovados.",
  },
  {
    chave: "aprovacao.dias_parceiro_novo",
    rotulo: "Parceiro novo (dias)",
    tipo: "dias",
    grupo: "aprovacao",
    ajuda: "Pagamento a fornecedor cadastrado há menos dias que isto exige aprovação.",
  },
  {
    chave: "aprovacao.dias_dados_bancarios",
    rotulo: "Dados bancários alterados (dias)",
    tipo: "dias",
    grupo: "aprovacao",
    ajuda: "Pagamento a fornecedor que mudou banco ou PIX há menos dias que isto exige aprovação.",
  },
  {
    chave: "alerta.horario_inicio",
    rotulo: "Início do horário comercial",
    tipo: "hora",
    grupo: "alerta",
    ajuda: "Lançamentos fora do horário comercial geram alerta.",
  },
  {
    chave: "alerta.horario_fim",
    rotulo: "Fim do horário comercial",
    tipo: "hora",
    grupo: "alerta",
    ajuda: "Lançamentos fora do horário comercial geram alerta.",
  },
  {
    chave: "alerta.falhas_login",
    rotulo: "Falhas de login para alerta",
    tipo: "quantidade",
    grupo: "alerta",
    ajuda: "Quantas tentativas de login com falha em 15 minutos geram alerta.",
  },
] as const;

export const CHAVES_REGRAS = REGRAS.map((r) => r.chave) as [string, ...string[]];

export function definicao(chave: string): DefinicaoRegra {
  const d = REGRAS.find((r) => r.chave === chave);
  if (!d) throw new Error("Regra desconhecida.");
  return d;
}

/** Valor guardado (JSON) → texto para mostrar e editar na tela. */
export function paraTela(tipo: TipoRegra, valor: unknown): string {
  if (valor === null || valor === undefined) return "";
  if (tipo === "dinheiro") return formatar(deBanco(String(valor)));
  return String(valor);
}

/**
 * Texto digitado → valor JSON a gravar. Lança Error com mensagem para o usuário.
 * Limites: dinheiro de R$ 0,01 a R$ 100.000.000,00; dias 0–365; quantidade 1–100; hora HH:MM.
 */
export function deTela(tipo: TipoRegra, texto: string): unknown {
  const t = texto.trim();
  if (tipo === "dinheiro") {
    let c: number;
    try {
      c = deTexto(t);
    } catch {
      throw new Error("Informe um valor em reais, por exemplo 10.000,00.");
    }
    if (c < 1 || c > 10_000_000_000)
      throw new Error("O valor deve ficar entre R$ 0,01 e R$ 100 milhões.");
    return paraBanco(c);
  }
  if (tipo === "hora") {
    const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(t);
    if (!m) throw new Error("Informe a hora no formato HH:MM, por exemplo 07:00.");
    return t;
  }
  if (!/^\d+$/.test(t)) throw new Error("Informe um número inteiro.");
  const n = Number(t);
  if (tipo === "dias" && n > 365) throw new Error("Use de 0 a 365 dias.");
  if (tipo === "quantidade" && (n < 1 || n > 100)) throw new Error("Use de 1 a 100.");
  return n;
}
