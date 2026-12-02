/**
 * Confere extensão E conteúdo do arquivo (magic bytes) — spec §7.
 * Tipos aceitos: PDF, XML, JPG, PNG, OFX, CSV. Limite: 20 MB.
 */
import { extensaoDe, type Extensao } from "./nome-arquivo";

export const LIMITE_BYTES = 20 * 1024 * 1024;

export type Mime =
  | "application/pdf"
  | "application/xml"
  | "image/jpeg"
  | "image/png"
  | "application/x-ofx"
  | "text/csv";

const MIME: Record<Extensao, Mime> = {
  pdf: "application/pdf",
  xml: "application/xml",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  ofx: "application/x-ofx",
  csv: "text/csv",
};

const comeca = (b: Uint8Array, sig: number[], desde = 0) => sig.every((v, i) => b[desde + i] === v);

function textoInicial(b: Uint8Array, n = 2048): string | null {
  const trecho = b.subarray(0, Math.min(n, b.length));
  if (trecho.includes(0)) return null; // binário
  try {
    return new TextDecoder("utf-8", { fatal: false }).decode(trecho).replace(/^\uFEFF/, "");
  } catch {
    return null;
  }
}

function textoValidoUtf8OuLatin1(b: Uint8Array): boolean {
  // CSV/OFX bancários costumam vir em Latin-1; só recusamos binário (byte nulo).
  return !b.subarray(0, Math.min(b.length, 64 * 1024)).includes(0);
}

export type ResultadoValidacao =
  { ok: true; extensao: Extensao; mime: Mime } | { ok: false; motivo: string };

export function validarArquivo(nome: string, bytes: Uint8Array): ResultadoValidacao {
  if (bytes.length === 0) return { ok: false, motivo: "Arquivo vazio." };
  if (bytes.length > LIMITE_BYTES) return { ok: false, motivo: "Arquivo maior que 20 MB." };
  const ext = extensaoDe(nome);
  if (!ext) return { ok: false, motivo: "Tipo não aceito. Envie PDF, XML, JPG, PNG, OFX ou CSV." };

  let confere = false;
  switch (ext) {
    case "pdf":
      confere = comeca(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
      break;
    case "png":
      confere = comeca(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      break;
    case "jpg":
    case "jpeg":
      confere = comeca(bytes, [0xff, 0xd8, 0xff]);
      break;
    case "xml": {
      const t = textoInicial(bytes);
      confere = !!t && /^\s*<(\?xml|[A-Za-z])/.test(t);
      break;
    }
    case "ofx": {
      const t = textoInicial(bytes);
      confere =
        !!t && (/^\s*OFXHEADER\s*:/.test(t) || (/^\s*<\?xml/.test(t) && /<\?OFX|<OFX>/i.test(t)));
      break;
    }
    case "csv": {
      const t = textoInicial(bytes);
      confere = !!t && textoValidoUtf8OuLatin1(bytes) && /[;,\t]/.test(t.split(/\r?\n/)[0] ?? "");
      break;
    }
  }
  if (!confere) return { ok: false, motivo: "O conteúdo do arquivo não corresponde à extensão." };
  return { ok: true, extensao: ext, mime: MIME[ext] };
}
