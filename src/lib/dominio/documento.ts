/**
 * CPF e CNPJ (incluindo CNPJ alfanumérico, vigente desde julho/2026).
 * Espelha public.documento_valido() do banco.
 */
export function normalizarDocumento(doc: string): string {
  return doc.toUpperCase().replace(/[^0-9A-Z]/g, "");
}

function cpfValido(d: string): boolean {
  if (!/^\d{11}$/.test(d) || /^(\d)\1{10}$/.test(d)) return false;
  const dig = (n: number) => {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += Number(d[i]) * (n + 1 - i);
    const r = (soma * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dig(9) === Number(d[9]) && dig(10) === Number(d[10]);
}

const P1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
const P2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

function cnpjValido(d: string): boolean {
  if (!/^[0-9A-Z]{12}\d{2}$/.test(d) || /^(.)\1{13}$/.test(d)) return false;
  const dv = (pesos: number[]) => {
    let soma = 0;
    pesos.forEach((p, i) => (soma += (d.charCodeAt(i) - 48) * p));
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(P1) === Number(d[12]) && dv(P2) === Number(d[13]);
}

export type TipoDocumento = "cpf" | "cnpj";

export function validarDocumento(doc: string): {
  valido: boolean;
  tipo?: TipoDocumento;
  normalizado: string;
} {
  const n = normalizarDocumento(doc);
  if (n.length === 11) return { valido: cpfValido(n), tipo: "cpf", normalizado: n };
  if (n.length === 14) return { valido: cnpjValido(n), tipo: "cnpj", normalizado: n };
  return { valido: false, normalizado: n };
}

export function formatarDocumento(doc: string): string {
  const n = normalizarDocumento(doc);
  if (n.length === 11) return `${n.slice(0, 3)}.${n.slice(3, 6)}.${n.slice(6, 9)}-${n.slice(9)}`;
  if (n.length === 14)
    return `${n.slice(0, 2)}.${n.slice(2, 5)}.${n.slice(5, 8)}/${n.slice(8, 12)}-${n.slice(12)}`;
  return n;
}
