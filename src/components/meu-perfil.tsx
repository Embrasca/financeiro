import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ImagePlus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { AvatarUsuario, COR_AVATAR } from "@/components/avatar-usuario";
import { Field } from "@/components/campos";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { CORES_AVATAR, meuPerfil, salvarMeuPerfil, type CorAvatar } from "@/lib/perfil.functions";
import { useUsuario } from "@/lib/usuario";

/** Reduz a imagem escolhida para um JPEG quadrado de 128 px (cabe no banco). */
async function reduzirFoto(arquivo: File): Promise<string> {
  if (!arquivo.type.startsWith("image/")) throw new Error("Escolha um arquivo de imagem.");
  const bitmap = await createImageBitmap(arquivo);
  const lado = 128;
  const canvas = document.createElement("canvas");
  canvas.width = lado;
  canvas.height = lado;
  const ctx = canvas.getContext("2d")!;
  const corte = Math.min(bitmap.width, bitmap.height);
  ctx.drawImage(
    bitmap,
    (bitmap.width - corte) / 2,
    (bitmap.height - corte) / 2,
    corte,
    corte,
    0,
    0,
    lado,
    lado,
  );
  return canvas.toDataURL("image/jpeg", 0.8);
}

export function useMeuPerfil() {
  const ler = useServerFn(meuPerfil);
  return useQuery({ queryKey: ["meu-perfil"], queryFn: () => ler(), staleTime: 60_000 });
}

export function MeuPerfil({ fechar }: { fechar: () => void }) {
  const usuario = useUsuario();
  const atual = useMeuPerfil();
  if (!atual.data) {
    return (
      <Dialog open onOpenChange={(a) => !a && fechar()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Meu perfil</DialogTitle>
            <DialogDescription>Carregando…</DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <Formulario inicial={atual.data} nome={usuario.nome} email={usuario.email} fechar={fechar} />
  );
}

function Formulario({
  inicial,
  nome,
  email,
  fechar,
}: {
  inicial: {
    funcao: string | null;
    telefone: string | null;
    avatar_cor: CorAvatar | null;
    avatar_foto: string | null;
  };
  nome: string;
  email: string;
  fechar: () => void;
}) {
  const salvar = useServerFn(salvarMeuPerfil);
  const qc = useQueryClient();
  const entrada = useRef<HTMLInputElement>(null);
  const [funcao, setFuncao] = useState(inicial.funcao ?? "");
  const [telefone, setTelefone] = useState(inicial.telefone ?? "");
  const [cor, setCor] = useState<CorAvatar | null>(inicial.avatar_cor);
  const [foto, setFoto] = useState<string | null>(inicial.avatar_foto);

  const m = useMutation({
    mutationFn: () => salvar({ data: { funcao, telefone, avatar_cor: cor, avatar_foto: foto } }),
    onSuccess: async () => {
      toast.success("Perfil atualizado.");
      await qc.invalidateQueries({ queryKey: ["meu-perfil"] });
      fechar();
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <Dialog open onOpenChange={(a) => !a && fechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Meu perfil</DialogTitle>
          <DialogDescription>
            Nome e e-mail vêm da sua conta Microsoft e não podem ser mudados aqui.
          </DialogDescription>
        </DialogHeader>
        <form
          id="form-perfil"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <div className="flex items-center gap-4">
            <AvatarUsuario nome={nome} cor={cor} foto={foto} className="size-16 text-xl" />
            <div className="flex flex-wrap gap-2">
              <input
                ref={entrada}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const arquivo = e.target.files?.[0];
                  e.target.value = "";
                  if (!arquivo) return;
                  try {
                    setFoto(await reduzirFoto(arquivo));
                  } catch (erro) {
                    toast.error(
                      erro instanceof Error ? erro.message : "Não foi possível ler a imagem.",
                    );
                  }
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => entrada.current?.click()}
              >
                <ImagePlus className="size-4 mr-1.5" /> Enviar foto
              </Button>
              {foto && (
                <Button type="button" variant="ghost" size="sm" onClick={() => setFoto(null)}>
                  <Trash2 className="size-4 mr-1.5" /> Remover foto
                </Button>
              )}
            </div>
          </div>

          {!foto && (
            <Field label="Cor do avatar">
              <div className="flex flex-wrap gap-2">
                {CORES_AVATAR.map((c) => (
                  <button
                    key={c}
                    type="button"
                    title={COR_AVATAR[c].rotulo}
                    aria-label={COR_AVATAR[c].rotulo}
                    aria-pressed={(cor ?? "azul") === c}
                    onClick={() => setCor(c)}
                    className={`size-8 rounded-full ${COR_AVATAR[c].classe} ring-offset-2 ring-offset-background ${
                      (cor ?? "azul") === c ? "ring-2 ring-foreground" : ""
                    }`}
                  />
                ))}
              </div>
            </Field>
          )}

          <Field label="Nome" htmlFor="pf-nome">
            <Input id="pf-nome" value={nome} disabled />
          </Field>
          <Field label="E-mail" htmlFor="pf-email">
            <Input id="pf-email" value={email} disabled />
          </Field>
          <Field label="Função na equipe" htmlFor="pf-funcao">
            <Input
              id="pf-funcao"
              maxLength={60}
              placeholder="Ex.: Analista financeiro"
              value={funcao}
              onChange={(e) => setFuncao(e.target.value)}
            />
          </Field>
          <Field label="Telefone / WhatsApp" htmlFor="pf-tel">
            <Input
              id="pf-tel"
              inputMode="tel"
              maxLength={30}
              placeholder="(62) 99999-0000"
              value={telefone}
              onChange={(e) => setTelefone(e.target.value)}
            />
          </Field>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={fechar} disabled={m.isPending}>
            Cancelar
          </Button>
          <Button type="submit" form="form-perfil" disabled={m.isPending}>
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
