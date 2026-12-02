/** Envio de anexo pelo navegador para POST /api/anexos (multipart). */
export interface CamposAnexo {
  entidade: string;
  entidade_id?: string;
  tipo_documento: string;
  tipo_pasta: string;
  competencia: string;
  data: string;
  numero?: string;
  parceiro?: string;
  cnpj?: string;
  valor_centavos?: number;
  descricao?: string;
  situacao?: string;
}

export const LIMITE_UPLOAD = 20 * 1024 * 1024;
export const ACCEPT_UPLOAD = ".pdf,.xml,.jpg,.jpeg,.png,.ofx,.csv";

export async function enviarAnexo(
  arquivo: File,
  campos: CamposAnexo,
): Promise<{ id: string; nome: string; metadados: boolean }> {
  if (arquivo.size > LIMITE_UPLOAD) throw new Error("Arquivo maior que 20 MB.");
  const form = new FormData();
  form.append("arquivo", arquivo);
  for (const [k, v] of Object.entries(campos))
    if (v !== undefined && v !== "") form.append(k, String(v));
  const r = await fetch("/api/anexos", { method: "POST", body: form, credentials: "same-origin" });
  const corpo = (await r.json().catch(() => ({}))) as {
    erro?: string;
    id?: string;
    nome?: string;
    metadados?: boolean;
  };
  if (!r.ok) throw new Error(corpo.erro ?? "Falha no envio do arquivo.");
  return corpo as { id: string; nome: string; metadados: boolean };
}
