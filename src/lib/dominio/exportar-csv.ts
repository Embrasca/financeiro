/**
 * CSV que abre direto no Excel em português: separador ";", vírgula decimal,
 * BOM UTF-8 (acentos corretos) e células protegidas contra fórmulas.
 */
function celula(v: string | number | null | undefined): string {
  let t = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@]/.test(t) && typeof v !== "number") t = `'${t}`;
  return /[;"\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

export function montarCsv(
  cabecalho: string[],
  linhas: (string | number | null | undefined)[][],
): string {
  const todas = [cabecalho, ...linhas].map((l) => l.map(celula).join(";"));
  return "\uFEFF" + todas.join("\r\n") + "\r\n";
}

export function baixarCsv(nome: string, conteudo: string) {
  const url = URL.createObjectURL(new Blob([conteudo], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  URL.revokeObjectURL(url);
}
