/**
 * Dinheiro em CENTAVOS INTEIROS (docs/DECISOES.md D08). Nunca some floats.
 * Banco: numeric(14,2) ⇄ string "1234.56".
 */
export type Centavos = number;

const LIMITE = 99_999_999_999_999; // numeric(14,2) → 12 dígitos inteiros + 2 decimais

function validar(c: number): Centavos {
  if (!Number.isSafeInteger(c)) throw new Error("Valor monetário inválido.");
  if (Math.abs(c) > LIMITE) throw new Error("Valor monetário fora do limite.");
  return c;
}

/** "1234.56" | "-0.5" | "10" (formato do Postgres) → centavos. */
export function deBanco(valor: string | number): Centavos {
  const s = String(valor).trim();
  const m = /^(-)?(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) throw new Error(`Valor monetário inválido: ${s}`);
  const [, sinal, inteiro, frac = ""] = m;
  const c = Number(inteiro) * 100 + Number(frac.padEnd(2, "0"));
  return validar(sinal ? -c : c);
}

/** centavos → "1234.56" (parâmetro para numeric). */
export function paraBanco(c: Centavos): string {
  validar(c);
  const neg = c < 0;
  const abs = Math.abs(c);
  const s = `${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
  return neg ? `-${s}` : s;
}

/** Entrada digitada em pt-BR: "1.234,56", "1234,5", "R$ 10" → centavos. */
export function deTexto(texto: string): Centavos {
  const limpo = texto.replace(/R\$\s?/i, "").replace(/\s/g, "");
  const m = /^(-)?(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{1,2}))?$/.exec(limpo);
  if (!m) throw new Error("Valor inválido. Use o formato 1.234,56.");
  const [, sinal, inteiro, frac = ""] = m;
  const c = Number(inteiro!.replace(/\./g, "")) * 100 + Number(frac.padEnd(2, "0"));
  return validar(sinal ? -c : c);
}

const fmt = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
/** centavos → "R$ 1.234,56" */
export function formatar(c: Centavos): string {
  validar(c);
  return fmt.format(c / 100).replace(/[\u00a0\u202f]/g, " ");
}

export function somar(...valores: Centavos[]): Centavos {
  return validar(valores.reduce((a, b) => a + b, 0));
}

/** Divide um total em n parcelas; a diferença de arredondamento vai na última. */
export function dividir(total: Centavos, n: number): Centavos[] {
  if (!Number.isInteger(n) || n < 1 || n > 360) throw new Error("Número de parcelas inválido.");
  const base = Math.trunc(total / n);
  const partes = Array.from({ length: n }, () => base);
  partes[n - 1] = total - base * (n - 1);
  return partes;
}
