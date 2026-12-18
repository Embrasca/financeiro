import { useState } from "react";
import { InputDinheiro } from "@/components/input-dinheiro";
import { Input } from "@/components/ui/input";

/** Texto que vira campo ao clicar: Enter ou sair do campo grava, Esc cancela. */
export function TextoEditavel({
  tipo,
  valor,
  exibir,
  alinhar,
  aoSalvar,
}: {
  tipo: "date" | "text";
  valor: string;
  exibir: React.ReactNode;
  alinhar?: "right";
  aoSalvar: (v: string) => unknown;
}) {
  const [editando, setEditando] = useState(false);
  const [v, setV] = useState(valor);
  if (!editando)
    return (
      <button
        type="button"
        title="Clique para editar"
        className={`rounded px-1 py-0.5 hover:bg-accent ${alinhar === "right" ? "text-right w-full" : "text-left"}`}
        onClick={() => {
          setV(valor);
          setEditando(true);
        }}
      >
        {exibir}
      </button>
    );
  const concluir = () => {
    setEditando(false);
    if (v !== valor) void aoSalvar(v);
  };
  if (alinhar === "right")
    return (
      <InputDinheiro
        autoFocus
        valor={v}
        aoMudar={setV}
        className="h-8 w-36 ml-auto"
        onBlur={concluir}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setV(valor);
            setEditando(false);
          }
        }}
      />
    );
  return (
    <Input
      autoFocus
      type={tipo}
      value={v}
      inputMode={tipo === "text" ? "decimal" : undefined}
      className={`h-8 w-36 ${alinhar === "right" ? "ml-auto text-right num" : ""}`}
      onChange={(e) => setV(e.target.value)}
      onBlur={concluir}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          setV(valor);
          setEditando(false);
        }
      }}
    />
  );
}
