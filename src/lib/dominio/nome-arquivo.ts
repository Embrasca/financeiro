/**
 * Nome padronizado no SharePoint:
 *   AAAA-MM-DD_TIPO_DOC-NUMERO_Parceiro_Valor_descricao.ext
 * Sem acentos e sem caracteres inválidos para o SharePoint/OneDrive.
 */
import type { Centavos } from "./dinheiro";

export const EXTENSOES = ["pdf", "xml", "jpg", "jpeg", "png", "ofx", "csv"] as const;
export type Extensao = (typeof EXTENSOES)[number];

/** Remove acentos e tudo que não for [A-Za-z0-9-]; espaços viram hífen. */
export function limparSegmento(texto: string, max = 40): string {
  const s = texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, max)
    .replace(/-$/, "");
  return s || "x";
}

function valorNoNome(c: Centavos): string {
  const abs = Math.abs(c);
  return `${c < 0 ? "-" : ""}${Math.trunc(abs / 100)},${String(abs % 100).padStart(2, "0")}`;
}

export function extensaoDe(nome: string): Extensao | null {
  const ext = nome.toLowerCase().split(".").pop() ?? "";
  return (EXTENSOES as readonly string[]).includes(ext) ? (ext as Extensao) : null;
}

export interface DadosNome {
  data: string; // AAAA-MM-DD
  tipo: string; // ex.: NF, BOLETO, COMPROVANTE, EXTRATO
  numero?: string | null;
  parceiro?: string | null;
  valor?: Centavos | null;
  descricao?: string | null;
  extensao: Extensao;
}

export function nomePadronizado(d: DadosNome): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.data)) throw new Error("Data inválida para o nome do arquivo.");
  const ext = d.extensao === "jpeg" ? "jpg" : d.extensao;
  const partes = [
    d.data,
    limparSegmento(d.tipo, 20).toUpperCase(),
    `DOC-${limparSegmento(d.numero ?? "SN", 30)}`,
    limparSegmento(d.parceiro ?? "sem-parceiro", 40),
    d.valor == null ? "sem-valor" : valorNoNome(d.valor),
    limparSegmento(d.descricao ?? "documento", 40).toLowerCase(),
  ];
  return `${partes.join("_")}.${ext}`;
}
