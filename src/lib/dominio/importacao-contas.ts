/**
 * Leitor do texto colado (ou do CSV enviado) de uma planilha de contas.
 *
 * Reconhece as planilhas da Embrasca: colunas separadas por TAB (colar do Excel)
 * ou por ";" (CSV brasileiro). Por linha:
 *   [data ou dia do mês] · descrição (discriminação) · valor em R$
 * Títulos ("GERAL NOV/26"), cabeçalhos, "TOTAL" e "SALDO" são ignorados.
 * Linha com descrição mas sem valor entra como "valor a definir".
 */
import { deTexto, type Centavos } from "./dinheiro";

export interface LinhaLida {
  /** Nº da linha no texto original (a partir de 1). */
  linha: number;
  descricao: string;
  /** AAAA-MM-DD, ou null quando a planilha não traz data. */
  vencimento: string | null;
  /** Centavos, ou null quando a planilha não traz valor (valor a definir). */
  valor: Centavos | null;
}

export interface LinhaIgnorada {
  linha: number;
  texto: string;
  motivo: string;
}

const IGNORAR =
  /^(total|subtotal|saldo|data|discrimina[cç][aã]o|descri[cç][aã]o|valor|geral|mensais)\b/i;
const DATA_COMPLETA = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/;
const DIA = /^\d{1,2}$/;
const DATA_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const DINHEIRO = /^(?:R\$\s?)?-?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?$/;

const pad = (n: number) => String(n).padStart(2, "0");

function dataExiste(a: number, m: number, d: number) {
  const x = new Date(Date.UTC(a, m - 1, d));
  return x.getUTCFullYear() === a && x.getUTCMonth() === m - 1 && x.getUTCDate() === d;
}

/** "15/12/2026", "15/12", "15" ou "2026-12-15" → AAAA-MM-DD (ou null). */
export function lerData(celula: string, ref: { ano: number; mes: number }): string | null {
  const t = celula.trim();
  const iso = DATA_ISO.exec(t);
  if (iso) return dataExiste(+iso[1]!, +iso[2]!, +iso[3]!) ? t : null;
  const c = DATA_COMPLETA.exec(t);
  if (c) {
    const d = +c[1]!;
    const m = +c[2]!;
    let a = ref.ano;
    if (c[3]) a = c[3].length === 2 ? 2000 + +c[3] : +c[3];
    return dataExiste(a, m, d) ? `${a}-${pad(m)}-${pad(d)}` : null;
  }
  if (DIA.test(t)) {
    const d = +t;
    if (d < 1 || d > 31) return null;
    // Dia do mês: se o mês não tem esse dia (ex.: 30 em fevereiro), usa o último.
    const ultimo = new Date(Date.UTC(ref.ano, ref.mes, 0)).getUTCDate();
    return `${ref.ano}-${pad(ref.mes)}-${pad(Math.min(d, ultimo))}`;
  }
  return null;
}

function celulas(linha: string): string[] {
  const sep = linha.includes("\t") ? "\t" : linha.includes(";") ? ";" : null;
  const bruto = sep ? linha.split(sep) : [linha];
  return bruto.map((c) =>
    c
      .trim()
      .replace(/^"(.*)"$/, "$1")
      .trim(),
  );
}

const RESUMO_UMA_CELULA =
  /^(?:(\d{1,2}(?:\/\d{1,2}(?:\/\d{2,4})?)?)\s+)?(.*?\D)\s+((?:R\$\s?)?-?\d[\d.]*,\d{2})$/;

export function lerPlanilha(
  texto: string,
  ref: { ano: number; mes: number },
): { linhas: LinhaLida[]; ignoradas: LinhaIgnorada[] } {
  const linhas: LinhaLida[] = [];
  const ignoradas: LinhaIgnorada[] = [];

  texto.split(/\r?\n/).forEach((original, i) => {
    const n = i + 1;
    if (original.trim() === "") return;
    let cels = celulas(original).filter((c) => c !== "");
    if (cels.length === 1) {
      const m = RESUMO_UMA_CELULA.exec(cels[0]!);
      if (m) cels = [m[1], m[2], m[3]].filter((c): c is string => !!c);
    }

    // Data: só a primeira célula vale, e só se houver outra coisa na linha.
    let vencimento: string | null = null;
    let resto = cels;
    if (
      cels.length >= 2 &&
      (DATA_COMPLETA.test(cels[0]!) || DIA.test(cels[0]!) || DATA_ISO.test(cels[0]!))
    ) {
      vencimento = lerData(cels[0]!, ref);
      resto = cels.slice(1);
    }

    // Descrição: a maior célula com letras. Valor: a última célula com cara de dinheiro.
    const comLetras = resto.filter((c) => !DINHEIRO.test(c) && /[A-Za-zÀ-ÿ]/.test(c));
    const descricao = [...comLetras].sort((a, b) => b.length - a.length)[0];
    const candidatas = resto.filter((c) => c !== descricao && DINHEIRO.test(c));
    const celulaValor = candidatas[candidatas.length - 1];

    if (!descricao) {
      ignoradas.push({ linha: n, texto: original.trim(), motivo: "Sem descrição." });
      return;
    }
    // Linha solta, sem separador, data nem valor: costuma ser título da planilha.
    const semSeparador = !original.includes("\t") && !original.includes(";");
    if (semSeparador && !vencimento && !celulaValor) {
      ignoradas.push({
        linha: n,
        texto: original.trim(),
        motivo: "Parece título (sem data nem valor).",
      });
      return;
    }
    if (IGNORAR.test(descricao)) {
      ignoradas.push({ linha: n, texto: original.trim(), motivo: "Título, total ou cabeçalho." });
      return;
    }

    let valor: Centavos | null = null;
    if (celulaValor) {
      try {
        valor = deTexto(celulaValor);
      } catch {
        valor = null;
      }
      if (valor !== null && valor < 0) {
        ignoradas.push({ linha: n, texto: original.trim(), motivo: "Valor negativo." });
        return;
      }
      if (valor === 0) valor = null;
    }
    linhas.push({ linha: n, descricao: descricao.replace(/\s+/g, " "), vencimento, valor });
  });

  return { linhas, ignoradas };
}

/** Normaliza nomes para comparar (sem acento, minúsculas, espaços únicos). */
export function normalizarNome(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Palavras com 3+ letras (para sugerir categoria pela descrição). */
export function palavras(s: string): string[] {
  return normalizarNome(s)
    .split(" ")
    .filter((p) => p.length >= 3);
}

/** Melhor categoria pelo nome: fração das palavras da categoria que aparecem na descrição. */
export function sugerirCategoria<T extends { id: string; nome: string }>(
  descricao: string,
  categorias: T[],
): T | null {
  const palavrasDescricao = new Set(palavras(descricao));
  let melhor: { c: T; nota: number } | null = null;
  for (const c of categorias) {
    const ps = palavras(c.nome);
    if (ps.length === 0) continue;
    const nota = ps.filter((p) => palavrasDescricao.has(p)).length / ps.length;
    if (nota > 0 && (!melhor || nota > melhor.nota)) melhor = { c, nota };
  }
  return melhor ? melhor.c : null;
}
