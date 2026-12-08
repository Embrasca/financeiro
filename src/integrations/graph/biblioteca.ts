/** Escolha da biblioteca do sistema no site do SharePoint (função pura, testável). */
export interface Biblioteca {
  id: string;
  name: string;
  webUrl?: string;
}

/**
 * Escolhe, entre as bibliotecas do site, a do sistema (pelo nome exibido ou pelo
 * nome na URL). Nunca cai na biblioteca padrão: se não existir, é erro de configuração.
 */
export function escolherBiblioteca(
  bibliotecas: readonly Biblioteca[],
  nome: string,
): Biblioteca | null {
  const alvo = nome.trim().toLowerCase();
  const daUrl = (b: Biblioteca) =>
    decodeURIComponent(b.webUrl?.split("/").pop() ?? "").toLowerCase();
  return (
    bibliotecas.find((b) => b.name.trim().toLowerCase() === alvo) ??
    bibliotecas.find((b) => daUrl(b) === alvo || daUrl(b) === alvo.replace(/\s+/g, "")) ??
    null
  );
}
