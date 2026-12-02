/** Competência = primeiro dia do mês, no formato "AAAA-MM-01". Fuso da interface: America/Sao_Paulo. */
export const FUSO = "America/Sao_Paulo";

export const MESES = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
] as const;

export function competenciaValida(c: string): boolean {
  const m = /^(\d{4})-(\d{2})-01$/.exec(c);
  return !!m && Number(m[2]) >= 1 && Number(m[2]) <= 12;
}

/** Data/hora → competência no fuso de Brasília. */
export function competenciaDe(data: Date = new Date()): string {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: FUSO,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(data);
  const ano = partes.find((p) => p.type === "year")!.value;
  const mes = partes.find((p) => p.type === "month")!.value;
  return `${ano}-${mes}-01`;
}

export function partesCompetencia(c: string): { ano: number; mes: number } {
  if (!competenciaValida(c)) throw new Error("Competência inválida.");
  return { ano: Number(c.slice(0, 4)), mes: Number(c.slice(5, 7)) };
}

/** "2026-12-01" → "12/2026" */
export function rotuloCompetencia(c: string): string {
  const { ano, mes } = partesCompetencia(c);
  return `${String(mes).padStart(2, "0")}/${ano}`;
}

/** "2026-12-01" → "12 - Dezembro" (nome de pasta no SharePoint) */
export function pastaDoMes(c: string): string {
  const { mes } = partesCompetencia(c);
  return `${String(mes).padStart(2, "0")} - ${MESES[mes - 1]}`;
}

export function deslocarCompetencia(c: string, meses: number): string {
  const { ano, mes } = partesCompetencia(c);
  const total = ano * 12 + (mes - 1) + meses;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}-01`;
}
