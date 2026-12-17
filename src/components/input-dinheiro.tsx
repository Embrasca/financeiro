import * as React from "react";
import { Input } from "@/components/ui/input";

/** Dígitos digitados preenchem a partir dos centavos: 100050 → "1.000,50". Vazio continua vazio. */
export function formatarDigitando(texto: string): string {
  const digitos = texto.replace(/\D/g, "").replace(/^0+/, "").slice(0, 13);
  if (!digitos) return "";
  const centavos = digitos.padStart(3, "0");
  const inteiro = centavos.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${inteiro},${centavos.slice(-2)}`;
}

/** Texto já salvo/recebido (ex.: "1000" ou "1000.5") no padrão "1.000,50". */
export function normalizarDinheiro(texto: string): string {
  const t = texto.trim();
  if (!t) return "";
  const n = Number(t.replace(/\./g, "").replace(",", "."));
  if (!Number.isFinite(n)) return texto;
  return n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

type Props = Omit<React.ComponentProps<typeof Input>, "value" | "onChange" | "type"> & {
  valor: string;
  aoMudar: (texto: string) => void;
};

/** Campo de valor em reais: formata sozinho com separador de milhar e 2 casas, alinhado à direita. */
export const InputDinheiro = React.forwardRef<HTMLInputElement, Props>(
  ({ valor, aoMudar, className, placeholder = "0,00", ...resto }, ref) => (
    <Input
      ref={ref}
      inputMode="numeric"
      autoComplete="off"
      className={`text-right num ${className ?? ""}`}
      placeholder={placeholder}
      value={valor}
      onChange={(e) => aoMudar(formatarDigitando(e.target.value))}
      {...resto}
    />
  ),
);
InputDinheiro.displayName = "InputDinheiro";
