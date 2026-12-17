import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Building2, Pencil, Plus, Search, ShieldAlert } from "lucide-react";
import { useEffect, useState } from "react";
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
import { ContatosParceiro, LogoMini, LogoParceiro } from "@/components/parceiro-extras";
import { formatarDocumento } from "@/lib/dominio/documento";
import { exigirAcao } from "@/lib/guarda-rota";
import {
  confirmarDadosBancarios,
  consultarCnpj,
  listarParceiros,
  PAPEIS,
  ROTULO_PAPEL,
  ROTULO_PIX,
  salvarParceiro,
  TIPOS_PIX,
  type Classe,
  type Papel,
  type Parceiro,
  type TipoPix,
} from "@/lib/parceiros.functions";
import { useUsuario } from "@/lib/usuario";

export const Route = createFileRoute("/_authenticated/cadastros/parceiros")({
  beforeLoad: exigirAcao("financeiro.ler"),
  validateSearch: (b: Record<string, unknown>): { acao?: "novo"; filtro?: "sem_documento" } => ({
    ...(b.acao === "novo" ? { acao: "novo" as const } : {}),
    ...(b.filtro === "sem_documento" ? { filtro: "sem_documento" as const } : {}),
  }),
  head: () => ({ meta: [{ title: "Clientes e fornecedores — Embrasca Financeiro" }] }),
  component: Parceiros,
});

type Filtro = "todos" | Classe | "inativos";

const FILTROS: { id: Filtro; rotulo: string }[] = [
  { id: "todos", rotulo: "Todos" },
  { id: "empresa", rotulo: "Empresas" },
  { id: "pessoa", rotulo: "Pessoas (inclui MEI)" },
  { id: "sem_documento", rotulo: "Sem documento" },
  { id: "inativos", rotulo: "Inativos" },
];

interface Formulario {
  id?: string;
  razao_social: string;
  nome_fantasia: string;
  tipo: "empresa" | "pessoa";
  documento: string;
  papel: Papel;
  email: string;
  telefone: string;
  banco: string;
  agencia: string;
  conta: string;
  pix_tipo: TipoPix | "";
  pix_chave: string;
  ativo: boolean;
  cep: string;
  logradouro: string;
  numero_endereco: string;
  complemento: string;
  bairro: string;
  cidade: string;
  uf: string;
  site: string;
  segmento: string;
  porte: string;
  inscricao_estadual: string;
  inscricao_municipal: string;
  observacoes: string;
  logo_anexo_id: string | null;
}

const VAZIO: Formulario = {
  razao_social: "",
  nome_fantasia: "",
  tipo: "empresa",
  documento: "",
  papel: "fornecedor",
  email: "",
  telefone: "",
  banco: "",
  agencia: "",
  conta: "",
  pix_tipo: "",
  pix_chave: "",
  ativo: true,
  cep: "",
  logradouro: "",
  numero_endereco: "",
  complemento: "",
  bairro: "",
  cidade: "",
  uf: "",
  site: "",
  segmento: "",
  porte: "",
  inscricao_estadual: "",
  inscricao_municipal: "",
  observacoes: "",
  logo_anexo_id: null,
};

const SELECT = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm";

function rotuloClasse(p: Parceiro) {
  if (p.classe === "sem_documento") return { texto: "Sem documento", variante: "aviso" as const };
  if (p.classe === "empresa") return { texto: "Empresa", variante: "info" as const };
  return { texto: p.mei ? "Pessoa · MEI" : "Pessoa", variante: "secondary" as const };
}

function Parceiros() {
  const listar = useServerFn(listarParceiros);
  const q = useQuery({ queryKey: ["parceiros"], queryFn: () => listar() });
  const { pode, id: meuId } = useUsuario();
  const editavel = pode("parceiros.editar");
  const confirma = pode("dados_bancarios.confirmar");
  const busca0 = Route.useSearch();
  const navegar = useNavigate();
  const [filtro, setFiltro] = useState<Filtro>(busca0.filtro ?? "todos");
  const [busca, setBusca] = useState("");
  const [editando, setEditando] = useState<Formulario | null>(() =>
    busca0.acao === "novo" && editavel ? { ...VAZIO } : null,
  );
  useEffect(() => {
    // Atalhos do Painel: abrem o cadastro novo ou o filtro pedido e limpam o endereço.
    if (!busca0.acao && !busca0.filtro) return;
    void navegar({ to: "/cadastros/parceiros", search: {}, replace: true });
  }, [busca0.acao, busca0.filtro, navegar]);

  const todos = q.data ?? [];
  const termo = busca.trim().toLowerCase();
  const termoDoc = busca.replace(/\D/g, "");
  const lista = todos.filter((p) => {
    if (filtro === "inativos" ? p.ativo : !p.ativo && filtro !== "todos") return false;
    if (filtro !== "todos" && filtro !== "inativos" && p.classe !== filtro) return false;
    if (!termo) return true;
    return (
      p.razao_social.toLowerCase().includes(termo) ||
      (p.nome_fantasia ?? "").toLowerCase().includes(termo) ||
      (termoDoc.length >= 3 && (p.cpf_cnpj ?? "").includes(termoDoc))
    );
  });
  const contagem = (f: Filtro) =>
    f === "todos"
      ? todos.filter((p) => p.ativo).length
      : f === "inativos"
        ? todos.filter((p) => !p.ativo).length
        : todos.filter((p) => p.ativo && p.classe === f).length;
  const incompletos = contagem("sem_documento");

  return (
    <div className="space-y-6">
      <CabecalhoPagina
        titulo="Clientes e fornecedores"
        subtitulo="Um cadastro só para empresas e pessoas. Use os filtros para ver só um tipo. MEI aparece como pessoa, com CNPJ."
        icone={Building2}
        acoes={
          editavel && (
            <Button onClick={() => setEditando({ ...VAZIO })}>
              <Plus className="size-4 mr-1.5" /> Novo cadastro
            </Button>
          )
        }
      />

      {incompletos > 0 && (
        <div className="rounded-2xl border border-warning/40 bg-warning-soft p-4 text-sm">
          <strong>{incompletos}</strong> {incompletos === 1 ? "cadastro está" : "cadastros estão"}{" "}
          sem CPF/CNPJ. Complete quando tiver o documento; enquanto isso eles já podem ser usados
          nas contas.
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {FILTROS.map((f) => (
          <Button
            key={f.id}
            size="sm"
            variant={filtro === f.id ? "default" : "outline"}
            onClick={() => setFiltro(f.id)}
          >
            {f.rotulo} <span className="ml-1.5 opacity-70 num">{contagem(f.id)}</span>
          </Button>
        ))}
        <div className="relative ml-auto w-full sm:w-72">
          <Search className="size-4 absolute left-3 top-2.5 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Buscar por nome ou CPF/CNPJ"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            aria-label="Buscar cadastro"
          />
        </div>
      </div>

      {q.isLoading && <Carregando />}
      {q.isError && <ErroCarregamento erro={q.error} tentarDeNovo={() => q.refetch()} />}
      {q.data && lista.length === 0 && (
        <Vazio
          titulo="Nenhum cadastro encontrado"
          descricao={
            todos.length === 0 && editavel ? "Cadastre o primeiro em “Novo cadastro”." : undefined
          }
        />
      )}
      {lista.length > 0 && (
        <div className="rounded-2xl border border-border bg-card shadow-soft overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground border-b">
              <tr>
                <th className="text-left p-3">Nome</th>
                <th className="text-left p-3">Tipo</th>
                <th className="text-left p-3">CPF/CNPJ</th>
                <th className="text-left p-3">Papel</th>
                <th className="text-left p-3">Contato</th>
                <th className="text-left p-3">Dados bancários</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody>
              {lista.map((p) => {
                const cl = rotuloClasse(p);
                const temBanco = !!(p.banco || p.conta || p.pix_chave);
                return (
                  <tr key={p.id} className={`border-t ${p.ativo ? "" : "opacity-50"}`}>
                    <td className="p-3">
                      <div className="flex items-center gap-3">
                        <LogoMini
                          logoId={p.logo_anexo_id}
                          nome={p.razao_social}
                          className="size-9"
                        />
                        <div>
                          <div className="font-medium">{p.razao_social}</div>
                          {p.nome_fantasia && (
                            <div className="text-xs text-muted-foreground">{p.nome_fantasia}</div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="p-3">
                      <Badge variant={cl.variante}>{cl.texto}</Badge>
                    </td>
                    <td className="p-3 data">
                      {p.cpf_cnpj ? formatarDocumento(p.cpf_cnpj) : <span>—</span>}
                    </td>
                    <td className="p-3">{ROTULO_PAPEL[p.papel]}</td>
                    <td className="p-3 text-muted-foreground">
                      {[p.email, p.telefone].filter(Boolean).join(" · ") || "—"}
                    </td>
                    <td className="p-3">
                      {p.bancario_pendente ? (
                        <div className="space-y-1">
                          <Badge variant="perigo" className="pulso-perigo">
                            <ShieldAlert className="size-3 mr-1" /> Alterado: aguardando confirmação
                          </Badge>
                          {confirma && p.bancario_alterado_por !== meuId && (
                            <ConfirmarBancario id={p.id} />
                          )}
                        </div>
                      ) : temBanco ? (
                        <Badge variant="sucesso">Cadastrados</Badge>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="p-3 text-right">
                      {editavel && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setEditando(paraFormulario(p))}
                        >
                          <Pencil className="size-4 mr-1" /> Editar
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {editando && <DialogoParceiro inicial={editando} fechar={() => setEditando(null)} />}
    </div>
  );
}

function paraFormulario(p: Parceiro): Formulario {
  return {
    id: p.id,
    razao_social: p.razao_social,
    nome_fantasia: p.nome_fantasia ?? "",
    tipo: p.classe === "empresa" ? "empresa" : p.classe === "pessoa" ? "pessoa" : "empresa",
    documento: p.cpf_cnpj ? formatarDocumento(p.cpf_cnpj) : "",
    papel: p.papel,
    email: p.email ?? "",
    telefone: p.telefone ?? "",
    banco: p.banco ?? "",
    agencia: p.agencia ?? "",
    conta: p.conta ?? "",
    pix_tipo: p.pix_tipo ?? "",
    pix_chave: p.pix_chave ?? "",
    ativo: p.ativo,
    cep: p.cep ?? "",
    logradouro: p.logradouro ?? "",
    numero_endereco: p.numero_endereco ?? "",
    complemento: p.complemento ?? "",
    bairro: p.bairro ?? "",
    cidade: p.cidade ?? "",
    uf: p.uf ?? "",
    site: p.site ?? "",
    segmento: p.segmento ?? "",
    porte: p.porte ?? "",
    inscricao_estadual: p.inscricao_estadual ?? "",
    inscricao_municipal: p.inscricao_municipal ?? "",
    observacoes: p.observacoes ?? "",
    logo_anexo_id: p.logo_anexo_id,
  };
}

function ConfirmarBancario({ id }: { id: string }) {
  const confirmar = useServerFn(confirmarDadosBancarios);
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: () => confirmar({ data: { id } }),
    onSuccess: async () => {
      toast.success("Dados bancários confirmados.");
      await qc.invalidateQueries({ queryKey: ["parceiros"] });
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Button size="sm" variant="outline" onClick={() => m.mutate()} disabled={m.isPending}>
      Confirmar alteração
    </Button>
  );
}

function DialogoParceiro({ inicial, fechar }: { inicial: Formulario; fechar: () => void }) {
  const salvar = useServerFn(salvarParceiro);
  const qc = useQueryClient();
  const [f, setF] = useState<Formulario>(inicial);
  const m = useMutation({
    mutationFn: () => {
      const { logo_anexo_id: _logo, ...resto } = f;
      return salvar({ data: { ...resto, pix_tipo: f.pix_tipo || null } });
    },
    onSuccess: async () => {
      toast.success(inicial.id ? "Cadastro atualizado." : "Cadastro criado.");
      await qc.invalidateQueries({ queryKey: ["parceiros"] });
      fechar();
    },
    onError: (e) => toast.error(e.message),
  });
  const set = <K extends keyof Formulario>(k: K, v: Formulario[K]) => setF({ ...f, [k]: v });
  const consultar = useServerFn(consultarCnpj);
  const busca = useMutation({
    mutationFn: () => consultar({ data: { cnpj: f.documento } }),
    onSuccess: (d) => {
      // Só preenche o que está vazio: nunca apaga o que a pessoa já digitou.
      const novo = { ...f, tipo: "empresa" as const };
      const preencher = <K extends keyof Formulario>(k: K, v: string) => {
        if (!f[k] && v) (novo as Record<string, unknown>)[k] = v;
      };
      preencher("razao_social", d.razao_social);
      preencher("nome_fantasia", d.nome_fantasia);
      preencher("cep", d.cep);
      preencher("logradouro", d.logradouro);
      preencher("numero_endereco", d.numero_endereco);
      preencher("complemento", d.complemento);
      preencher("bairro", d.bairro);
      preencher("cidade", d.cidade);
      preencher("uf", d.uf);
      preencher("email", d.email);
      preencher("telefone", d.telefone);
      preencher("porte", d.porte);
      preencher("segmento", d.segmento);
      setF(novo);
      toast.success(
        d.situacao
          ? `Dados preenchidos. Situação na Receita: ${d.situacao}.`
          : "Dados preenchidos.",
      );
    },
    onError: (e) => toast.error(e.message),
  });
  const soDigitos = f.documento.replace(/[^0-9A-Za-z]/g, "");
  const ehMei = f.tipo === "pessoa" && soDigitos.length === 14;

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && fechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{inicial.id ? "Editar cadastro" : "Novo cadastro"}</DialogTitle>
          <DialogDescription>
            Cadastros não são excluídos: desmarque “Ativo” para parar de usar.
          </DialogDescription>
        </DialogHeader>
        <form
          id="form-parceiro"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <Field label="Tipo" htmlFor="par-tipo">
              <select
                id="par-tipo"
                className={SELECT}
                value={f.tipo}
                onChange={(e) => set("tipo", e.target.value as Formulario["tipo"])}
              >
                <option value="empresa">Empresa</option>
                <option value="pessoa">Pessoa</option>
              </select>
            </Field>
            <Field label="Papel" htmlFor="par-papel">
              <select
                id="par-papel"
                className={SELECT}
                value={f.papel}
                onChange={(e) => set("papel", e.target.value as Papel)}
              >
                {PAPEIS.map((p) => (
                  <option key={p} value={p}>
                    {ROTULO_PAPEL[p]}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Nome ou razão social" htmlFor="par-nome">
            <Input
              id="par-nome"
              value={f.razao_social}
              onChange={(e) => set("razao_social", e.target.value)}
              required
              minLength={2}
              maxLength={200}
            />
          </Field>
          <Field label="Nome fantasia" htmlFor="par-fantasia" hint="Opcional.">
            <Input
              id="par-fantasia"
              value={f.nome_fantasia}
              onChange={(e) => set("nome_fantasia", e.target.value)}
              maxLength={200}
            />
          </Field>
          <Field
            label="CPF ou CNPJ"
            htmlFor="par-doc"
            hint={
              ehMei
                ? "CNPJ de pessoa: será marcado como MEI."
                : "Pode ficar em branco por enquanto; complete depois. Empresa usa CNPJ; pessoa usa CPF (ou CNPJ, se for MEI)."
            }
          >
            <div className="flex gap-2">
              <Input
                id="par-doc"
                value={f.documento}
                onChange={(e) => set("documento", e.target.value)}
                inputMode="text"
                maxLength={30}
              />
              {soDigitos.length === 14 && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busca.isPending}
                  onClick={() => busca.mutate()}
                >
                  {busca.isPending ? "Buscando…" : "Buscar por CNPJ"}
                </Button>
              )}
            </div>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="E-mail" htmlFor="par-email">
              <Input
                id="par-email"
                type="email"
                value={f.email}
                onChange={(e) => set("email", e.target.value)}
                maxLength={200}
              />
            </Field>
            <Field label="Telefone" htmlFor="par-tel">
              <Input
                id="par-tel"
                value={f.telefone}
                onChange={(e) => set("telefone", e.target.value)}
                maxLength={30}
              />
            </Field>
          </div>

          {inicial.id && (
            <LogoParceiro
              parceiroId={inicial.id}
              logoId={f.logo_anexo_id}
              nome={f.razao_social}
              aoMudar={(id) => setF({ ...f, logo_anexo_id: id })}
            />
          )}
          <fieldset className="rounded-xl border border-border p-3 space-y-3">
            <legend className="px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Endereço
            </legend>
            <div className="grid grid-cols-3 gap-3">
              <Field label="CEP" htmlFor="par-cep">
                <Input
                  id="par-cep"
                  value={f.cep}
                  maxLength={12}
                  onChange={(e) => set("cep", e.target.value)}
                />
              </Field>
              <div className="col-span-2">
                <Field label="Logradouro" htmlFor="par-log">
                  <Input
                    id="par-log"
                    value={f.logradouro}
                    maxLength={200}
                    onChange={(e) => set("logradouro", e.target.value)}
                  />
                </Field>
              </div>
              <Field label="Número" htmlFor="par-num">
                <Input
                  id="par-num"
                  value={f.numero_endereco}
                  maxLength={20}
                  onChange={(e) => set("numero_endereco", e.target.value)}
                />
              </Field>
              <Field label="Complemento" htmlFor="par-comp">
                <Input
                  id="par-comp"
                  value={f.complemento}
                  maxLength={100}
                  onChange={(e) => set("complemento", e.target.value)}
                />
              </Field>
              <Field label="Bairro" htmlFor="par-bairro">
                <Input
                  id="par-bairro"
                  value={f.bairro}
                  maxLength={100}
                  onChange={(e) => set("bairro", e.target.value)}
                />
              </Field>
              <div className="col-span-2">
                <Field label="Cidade" htmlFor="par-cidade">
                  <Input
                    id="par-cidade"
                    value={f.cidade}
                    maxLength={100}
                    onChange={(e) => set("cidade", e.target.value)}
                  />
                </Field>
              </div>
              <Field label="UF" htmlFor="par-uf">
                <Input
                  id="par-uf"
                  value={f.uf}
                  maxLength={2}
                  onChange={(e) => set("uf", e.target.value.toUpperCase())}
                />
              </Field>
            </div>
          </fieldset>
          <fieldset className="rounded-xl border border-border p-3 space-y-3">
            <legend className="px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Dados da empresa
            </legend>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Site" htmlFor="par-site" hint="Opcional.">
                <Input
                  id="par-site"
                  value={f.site}
                  maxLength={200}
                  onChange={(e) => set("site", e.target.value)}
                />
              </Field>
              <Field label="Segmento" htmlFor="par-seg" hint="Ex.: Concessão de rodovias.">
                <Input
                  id="par-seg"
                  value={f.segmento}
                  maxLength={100}
                  onChange={(e) => set("segmento", e.target.value)}
                />
              </Field>
              <Field label="Porte" htmlFor="par-porte" hint="Ex.: Demais, ME, EPP.">
                <Input
                  id="par-porte"
                  value={f.porte}
                  maxLength={40}
                  onChange={(e) => set("porte", e.target.value)}
                />
              </Field>
              <Field label="Inscrição estadual" htmlFor="par-ie" hint="Opcional.">
                <Input
                  id="par-ie"
                  value={f.inscricao_estadual}
                  maxLength={30}
                  onChange={(e) => set("inscricao_estadual", e.target.value)}
                />
              </Field>
              <Field label="Inscrição municipal" htmlFor="par-im" hint="Opcional.">
                <Input
                  id="par-im"
                  value={f.inscricao_municipal}
                  maxLength={30}
                  onChange={(e) => set("inscricao_municipal", e.target.value)}
                />
              </Field>
            </div>
            <Field label="Observações" htmlFor="par-obs" hint="Anotações internas.">
              <Input
                id="par-obs"
                value={f.observacoes}
                maxLength={2000}
                onChange={(e) => set("observacoes", e.target.value)}
              />
            </Field>
          </fieldset>
          {inicial.id ? (
            <ContatosParceiro parceiroId={inicial.id} editavel />
          ) : (
            <p className="text-xs text-muted-foreground">
              Contatos e logo podem ser adicionados depois de salvar o cadastro.
            </p>
          )}

          <fieldset className="rounded-xl border border-border p-3 space-y-3">
            <legend className="px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Dados bancários
            </legend>
            <p className="text-xs text-muted-foreground">
              Se estes dados mudarem depois, um aprovador precisa confirmar a alteração (proteção
              contra golpe do PIX trocado).
            </p>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Banco" htmlFor="par-banco">
                <Input
                  id="par-banco"
                  value={f.banco}
                  onChange={(e) => set("banco", e.target.value)}
                  maxLength={80}
                />
              </Field>
              <Field label="Agência" htmlFor="par-ag">
                <Input
                  id="par-ag"
                  value={f.agencia}
                  onChange={(e) => set("agencia", e.target.value)}
                  maxLength={20}
                />
              </Field>
              <Field label="Conta" htmlFor="par-conta">
                <Input
                  id="par-conta"
                  value={f.conta}
                  onChange={(e) => set("conta", e.target.value)}
                  maxLength={30}
                />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Tipo de chave PIX" htmlFor="par-pixtipo">
                <select
                  id="par-pixtipo"
                  className={SELECT}
                  value={f.pix_tipo}
                  onChange={(e) => set("pix_tipo", e.target.value as TipoPix | "")}
                >
                  <option value="">Sem PIX</option>
                  {TIPOS_PIX.map((t) => (
                    <option key={t} value={t}>
                      {ROTULO_PIX[t]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Chave PIX" htmlFor="par-pix">
                <Input
                  id="par-pix"
                  value={f.pix_chave}
                  onChange={(e) => set("pix_chave", e.target.value)}
                  maxLength={140}
                  disabled={!f.pix_tipo}
                />
              </Field>
            </div>
          </fieldset>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={f.ativo}
              onChange={(e) => set("ativo", e.target.checked)}
            />
            Ativo (aparece para uso nas contas)
          </label>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={fechar} disabled={m.isPending}>
            Cancelar
          </Button>
          <Button type="submit" form="form-parceiro" disabled={m.isPending}>
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
