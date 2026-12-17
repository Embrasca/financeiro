import { cn } from "@/lib/utils";
import { iniciais } from "@/lib/dominio/formatos";
import type { CorAvatar } from "@/lib/perfil.functions";

export const COR_AVATAR: Record<CorAvatar, { rotulo: string; classe: string }> = {
  azul: { rotulo: "Azul", classe: "bg-primary text-primary-foreground" },
  verde: { rotulo: "Verde", classe: "bg-emerald-600 text-white" },
  roxo: { rotulo: "Roxo", classe: "bg-violet-600 text-white" },
  laranja: { rotulo: "Laranja", classe: "bg-orange-500 text-white" },
  rosa: { rotulo: "Rosa", classe: "bg-pink-500 text-white" },
  vermelho: { rotulo: "Vermelho", classe: "bg-red-600 text-white" },
  cinza: { rotulo: "Cinza", classe: "bg-slate-500 text-white" },
  ciano: { rotulo: "Ciano", classe: "bg-cyan-600 text-white" },
};

/** Bolinha do usuário: foto, ou iniciais sobre a cor escolhida (padrão: azul). */
export function AvatarUsuario({
  nome,
  cor,
  foto,
  className,
}: {
  nome: string;
  cor?: CorAvatar | null;
  foto?: string | null;
  className?: string;
}) {
  if (foto) {
    return (
      <img src={foto} alt={nome} className={cn("size-10 rounded-full object-cover", className)} />
    );
  }
  return (
    <div
      className={cn(
        "size-10 rounded-full grid place-items-center font-display font-semibold",
        COR_AVATAR[cor ?? "azul"].classe,
        className,
      )}
    >
      {iniciais(nome)}
    </div>
  );
}
