import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link2Off, Pencil, UserPlus, Users } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/campos";
import { CabecalhoPagina, Carregando, ErroCarregamento, Vazio } from "@/components/estados";
import { Badge } from "@/components/ui/badge";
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
import { formatarDataHora } from "@/lib/dominio/formatos";
import { exigirAcao } from "@/lib/guarda-rota";
import { DESCRICAO_PERFIL, PERFIS, ROTULO_PERFIL, type Perfil } from "@/lib/perfis";
import { useUsuario } from "@/lib/usuario";
import {
  alterarUsuario,
  cadastrarUsuario,
  desvincularUsuario,
  listarUsuarios,
  type UsuarioCadastrado,
} from "@/lib/usuarios.functions";

export const Route = createFileRoute("/_authenticated/admin/usuarios")({
  beforeLoad: exigirAcao("usuarios.gerenciar"),
  head: () => ({ meta: [{ title: "Usuários e perfis — Embrasca Financeiro" }] }),
  component: Usuarios,
});

interface Formulario {
  id?: string;
  nome: string;
  email: string;
  perfis: Perfil[];
  administrador: boolean;
  ativo: boolean;
  vinculado: boolean;
}

const VAZIO: Formulario = {
  nome: "",
  email: "",
  perfis: [],
  administrador: false,
  ativo: true,
  vinculado: false,
};

function Usuarios() {
  const listar = useServerFn(listarUsuarios);
  const q = useQuery({ queryKey: ["usuarios"], queryFn: () => listar() });
  const [editando, setEditando] = useState<Formulario | null>(null);
  const eu = useUsuario();

  return (
    <div className="space-y-6">
      <CabecalhoPagina
        titulo="Usuários e perfis"
        subtitulo="Só entra no sistema quem está cadastrado aqui e tem conta Microsoft 365 da Embrasca com o mesmo e-mail."
        icone={Users}
        acoes={
          <Button onClick={() => setEditando({ ...VAZIO })}>
            <UserPlus className="size-4 mr-1.5" /> Novo usuário
          </Button>
        }
      />

      <div className="rounded-2xl border border-border bg-card p-4 shadow-soft text-sm text-muted-foreground space-y-1">
        <p>
          <strong className="text-foreground">Como funciona:</strong> cadastre a pessoa com o e-mail
          da conta Microsoft 365 dela e marque os perfis. No primeiro login, a conta Microsoft é
          vinculada a este cadastro.
        </p>
        <p>
          Sem cadastro (ou com o cadastro desativado), a pessoa não entra, mesmo tendo conta
          Microsoft da Embrasca. As tentativas recusadas aparecem em <em>Acessos (logins)</em>.
        </p>
      </div>

      {q.isLoading && <Carregando />}
      {q.isError && <ErroCarregamento erro={q.error} tentarDeNovo={() => q.refetch()} />}
      {q.data && q.data.length === 0 && <Vazio titulo="Nenhum usuário cadastrado" />}
      {q.data && q.data.length > 0 && (
        <div className="rounded-2xl border border-border bg-card shadow-soft overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground border-b">
              <tr>
                <th className="text-left p-3">Pessoa</th>
                <th className="text-left p-3">Perfis</th>
                <th className="text-left p-3">Conta Microsoft</th>
                <th className="text-left p-3">Último login</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody>
              {q.data.map((u) => (
                <LinhaUsuario
                  key={u.id}
                  u={u}
                  souEu={u.id === eu.id}
                  aoEditar={() =>
                    setEditando({
                      id: u.id,
                      nome: u.nome,
                      email: u.email,
                      perfis: u.perfis.filter((p): p is Perfil =>
                        (PERFIS as readonly string[]).includes(p),
                      ),
                      administrador: u.administrador,
                      ativo: u.ativo,
                      vinculado: u.vinculado,
                    })
                  }
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editando && (
        <DialogoUsuario
          inicial={editando}
          souEu={editando.id === eu.id}
          aoFechar={() => setEditando(null)}
        />
      )}
    </div>
  );
}

function LinhaUsuario({
  u,
  souEu,
  aoEditar,
}: {
  u: UsuarioCadastrado;
  souEu: boolean;
  aoEditar: () => void;
}) {
  return (
    <tr className={`border-t align-top ${u.ativo ? "" : "opacity-60"}`}>
      <td className="p-3">
        <div className="font-medium">
          {u.nome} {souEu && <span className="text-xs text-muted-foreground">(você)</span>}
        </div>
        <div className="text-xs text-muted-foreground">{u.email}</div>
      </td>
      <td className="p-3">
        <div className="flex flex-wrap gap-1">
          {!u.ativo && <Badge variant="destructive">Desativado</Badge>}
          {u.administrador && <Badge>Administrador</Badge>}
          {u.perfis.map((p) => (
            <Badge key={p} variant="secondary">
              {ROTULO_PERFIL[p as Perfil] ?? p}
            </Badge>
          ))}
          {u.ativo && !u.administrador && u.perfis.length === 0 && (
            <Badge variant="outline">Sem perfil</Badge>
          )}
        </div>
      </td>
      <td className="p-3 text-xs">
        {u.vinculado ? (
          <span>Vinculada em {formatarDataHora(u.vinculado_em)}</span>
        ) : (
          <span className="text-muted-foreground">Aguardando o primeiro login</span>
        )}
      </td>
      <td className="p-3 data text-muted-foreground">
        {u.ultimo_login_em ? formatarDataHora(u.ultimo_login_em) : "—"}
      </td>
      <td className="p-3 text-right">
        <Button size="sm" variant="outline" onClick={aoEditar}>
          <Pencil className="size-3.5 mr-1" /> Editar
        </Button>
      </td>
    </tr>
  );
}

function DialogoUsuario({
  inicial,
  souEu,
  aoFechar,
}: {
  inicial: Formulario;
  souEu: boolean;
  aoFechar: () => void;
}) {
  const [f, setF] = useState<Formulario>(inicial);
  const novo = !inicial.id;
  const qc = useQueryClient();
  const cadastrar = useServerFn(cadastrarUsuario);
  const alterar = useServerFn(alterarUsuario);
  const desvincular = useServerFn(desvincularUsuario);
  const concluir = (msg: string) => {
    toast.success(msg);
    void qc.invalidateQueries({ queryKey: ["usuarios"] });
    aoFechar();
  };

  const salvar = useMutation({
    mutationFn: async (): Promise<unknown> => {
      const dados = {
        nome: f.nome,
        email: f.email,
        perfis: f.perfis,
        administrador: f.administrador,
      };
      return novo
        ? cadastrar({ data: dados })
        : alterar({ data: { ...dados, id: inicial.id!, ativo: f.ativo } });
    },
    onSuccess: () => concluir(novo ? "Usuário cadastrado." : "Alterações salvas."),
    onError: (e) => toast.error(e.message),
  });
  const soltar = useMutation({
    mutationFn: () => desvincular({ data: { id: inicial.id! } }),
    onSuccess: () => concluir("Conta Microsoft desvinculada. Será vinculada no próximo login."),
    onError: (e) => toast.error(e.message),
  });

  const alternarPerfil = (p: Perfil, marcado: boolean) =>
    setF((x) => ({ ...x, perfis: marcado ? [...x.perfis, p] : x.perfis.filter((y) => y !== p) }));

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && aoFechar()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{novo ? "Novo usuário" : "Editar usuário"}</DialogTitle>
          <DialogDescription>
            Use o mesmo e-mail da conta Microsoft 365 da pessoa na Embrasca.
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            salvar.mutate();
          }}
        >
          <Field label="Nome" htmlFor="u-nome">
            <Input
              id="u-nome"
              value={f.nome}
              onChange={(e) => setF({ ...f, nome: e.target.value })}
              required
              maxLength={200}
            />
          </Field>
          <Field
            label="E-mail Microsoft 365"
            htmlFor="u-email"
            hint={
              inicial.vinculado
                ? "Conta já vinculada: para trocar o e-mail, desvincule primeiro."
                : "Ex.: contador@embrasca.com.br"
            }
          >
            <Input
              id="u-email"
              type="email"
              value={f.email}
              onChange={(e) => setF({ ...f, email: e.target.value })}
              required
              maxLength={320}
              disabled={inicial.vinculado}
            />
          </Field>

          <fieldset className="space-y-2">
            <legend className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Perfis
            </legend>
            {PERFIS.map((p) => (
              <label key={p} className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 mt-0.5 accent-primary"
                  checked={f.perfis.includes(p)}
                  onChange={(e) => alternarPerfil(p, e.target.checked)}
                />
                <span>
                  <span className="font-medium">{ROTULO_PERFIL[p]}</span>
                  <span className="block text-xs text-muted-foreground">{DESCRICAO_PERFIL[p]}</span>
                </span>
              </label>
            ))}
            <label className="flex items-start gap-2 text-sm pt-2 border-t">
              <input
                type="checkbox"
                className="size-4 mt-0.5 accent-primary"
                checked={f.administrador}
                disabled={souEu}
                onChange={(e) => setF({ ...f, administrador: e.target.checked })}
              />
              <span>
                <span className="font-medium">Administrador de acessos</span>
                <span className="block text-xs text-muted-foreground">
                  Cadastra pessoas e define perfis nesta tela. Não dá acesso aos dados financeiros
                  por si só.
                </span>
              </span>
            </label>
          </fieldset>

          {!novo && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={f.ativo}
                disabled={souEu}
                onChange={(e) => setF({ ...f, ativo: e.target.checked })}
              />
              Acesso ativo (desmarque para bloquear; as sessões abertas são encerradas na hora)
            </label>
          )}

          <DialogFooter className="gap-2 sm:justify-between">
            {!novo && inicial.vinculado && !souEu ? (
              <Button
                type="button"
                variant="ghost"
                disabled={soltar.isPending}
                onClick={() => {
                  if (
                    confirm(
                      "Desvincular a conta Microsoft? Use quando a conta da pessoa foi recriada no Microsoft 365. As sessões abertas serão encerradas.",
                    )
                  )
                    soltar.mutate();
                }}
              >
                <Link2Off className="size-4 mr-1.5" /> Desvincular conta Microsoft
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={aoFechar}>
                Cancelar
              </Button>
              <Button type="submit" disabled={salvar.isPending}>
                {novo ? "Cadastrar" : "Salvar"}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
