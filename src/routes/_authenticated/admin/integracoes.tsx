import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  CheckCircle2,
  Download,
  FolderTree,
  HardDrive,
  Loader2,
  RefreshCw,
  Columns3,
  Upload,
  XCircle,
} from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { CabecalhoPagina, Carregando, ErroCarregamento } from "@/components/estados";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { listarAnexos } from "@/lib/anexos.functions";
import { competenciaDe } from "@/lib/dominio/competencia";
import { formatarDataHora } from "@/lib/dominio/formatos";
import { exigirAcao } from "@/lib/guarda-rota";
import {
  criarColunas,
  criarEstruturaMes,
  statusIntegracoes,
  testarSharepoint,
} from "@/lib/integracoes.functions";
import { ACCEPT_UPLOAD, enviarAnexo } from "@/lib/upload";

export const Route = createFileRoute("/_authenticated/admin/integracoes")({
  beforeLoad: exigirAcao("admin.ver"),
  head: () => ({ meta: [{ title: "Integrações — Embrasca Financeiro" }] }),
  component: Integracoes,
});

const ROTINAS: Record<string, string> = {
  caixa_entrada: "Caixa de entrada",
  alertas: "Alertas",
  resumo_semanal: "Resumo semanal",
  backup: "Backup",
  restauracao: "Teste de restauração",
  teste_integracao: "Teste de integração",
};

function Info({ rotulo, valor, ok }: { rotulo: string; valor: string; ok?: boolean }) {
  return (
    <div>
      <div className="text-xs uppercase tracking-wider text-muted-foreground">{rotulo}</div>
      <div className="font-medium flex items-center gap-1.5">
        {ok !== undefined &&
          (ok ? (
            <CheckCircle2 className="size-4 text-success" />
          ) : (
            <XCircle className="size-4 text-muted-foreground" />
          ))}
        {valor}
      </div>
    </div>
  );
}

function Integracoes() {
  const status = useServerFn(statusIntegracoes);
  const testar = useServerFn(testarSharepoint);
  const estrutura = useServerFn(criarEstruturaMes);
  const colunas = useServerFn(criarColunas);
  const listar = useServerFn(listarAnexos);
  const qc = useQueryClient();

  const q = useQuery({ queryKey: ["integracoes"], queryFn: () => status() });
  const testes = useQuery({
    queryKey: ["anexos", "teste_integracao"],
    queryFn: () => listar({ data: { entidade: "teste_integracao" } }),
  });
  const atualizar = () => qc.invalidateQueries({ queryKey: ["integracoes"] });

  const teste = useMutation({
    mutationFn: () => testar(),
    onSuccess: (r) => toast.success(`Acesso OK: site "${r.site}", biblioteca "${r.biblioteca}".`),
    onError: (e) => toast.error(e.message),
    onSettled: atualizar,
  });
  const cols = useMutation({
    mutationFn: () => colunas(),
    onSuccess: (r) =>
      r.falhas > 0
        ? toast.warning(
            `${r.criadas} coluna(s) criada(s), ${r.falhas} falha(s). Verifique a permissão "manage" no site.`,
          )
        : toast.success(`Colunas de metadados conferidas (${r.criadas} criada(s)).`),
    onError: (e) => toast.error(e.message),
    onSettled: atualizar,
  });

  const [progresso, setProgresso] = useState<number | null>(null);
  const criarAno = async () => {
    const ano = Number(competenciaDe().slice(0, 4));
    setProgresso(0);
    try {
      let total = 0;
      for (let mes = 1; mes <= 12; mes++) {
        total += (await estrutura({ data: { ano, mes } })).pastas;
        setProgresso(Math.round((mes / 12) * 100));
      }
      toast.success(`Estrutura de ${ano} conferida (${total} verificações de pasta).`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao criar a estrutura.");
    } finally {
      setProgresso(null);
      atualizar();
    }
  };

  const arquivo = useRef<HTMLInputElement>(null);
  const envio = useMutation({
    mutationFn: (f: File) =>
      enviarAnexo(f, {
        entidade: "teste_integracao",
        tipo_documento: "TESTE",
        tipo_pasta: "testes",
        competencia: competenciaDe(),
        data: new Date().toISOString().slice(0, 10),
        descricao: "teste de integracao",
      }),
    onSuccess: (r) => {
      toast.success(`Enviado como ${r.nome}${r.metadados ? "" : " (metadados pendentes)"}.`);
      qc.invalidateQueries({ queryKey: ["anexos", "teste_integracao"] });
      atualizar();
    },
    onError: (e) => toast.error(e.message),
    onSettled: () => {
      if (arquivo.current) arquivo.current.value = "";
    },
  });

  const ocupado = teste.isPending || cols.isPending || progresso !== null || envio.isPending;
  const d = q.data;

  return (
    <div className="max-w-5xl space-y-6">
      <CabecalhoPagina
        titulo="Integrações"
        subtitulo="Microsoft Entra ID e SharePoint (site Financeiro). Nenhum segredo é exibido aqui."
        icone={HardDrive}
      />
      {q.isLoading && <Carregando />}
      {q.isError && <ErroCarregamento erro={q.error} tentarDeNovo={() => q.refetch()} />}
      {d && (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            <Card className="rounded-2xl shadow-soft">
              <CardHeader className="flex-row items-center justify-between">
                <CardTitle className="text-base">Microsoft Entra ID</CardTitle>
                <Badge variant={d.entra.configurado ? "default" : "secondary"}>
                  {d.entra.configurado ? "configurado" : "pendente"}
                </Badge>
              </CardHeader>
              <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
                <Info
                  rotulo="Login OIDC"
                  valor={d.entra.configurado ? "Configurado" : "Faltam variáveis"}
                  ok={d.entra.configurado}
                />
                <Info
                  rotulo="Grupos mapeados"
                  valor={`${d.entra.grupos} de 4`}
                  ok={d.entra.grupos === 4}
                />
              </CardContent>
            </Card>
            <Card className="rounded-2xl shadow-soft">
              <CardHeader className="flex-row items-center justify-between">
                <CardTitle className="text-base">SharePoint (Graph)</CardTitle>
                <Badge variant={d.sharepoint.configurado ? "default" : "secondary"}>
                  {d.sharepoint.configurado ? "configurado" : "pendente"}
                </Badge>
              </CardHeader>
              <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
                <Info
                  rotulo="Site"
                  valor={
                    d.sharepoint.configurado ? "GRAPH_SITE_ID definido" : "Falta GRAPH_SITE_ID"
                  }
                  ok={d.sharepoint.configurado}
                />
                <Info rotulo="Pastas em cache" valor={String(d.pastas)} />
                <Info rotulo="Anexos registrados" valor={String(d.anexos)} />
                <Info
                  rotulo="Alertas"
                  valor={
                    [d.alertas.teams && "Teams", d.alertas.email && "e-mail"]
                      .filter(Boolean)
                      .join(" e ") || "só no sino"
                  }
                />
              </CardContent>
            </Card>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button onClick={() => teste.mutate()} disabled={ocupado || !d.sharepoint.configurado}>
              {teste.isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <RefreshCw className="size-4" />
              )}
              <span className="ml-2">Testar acesso</span>
            </Button>
            <Button
              variant="outline"
              onClick={criarAno}
              disabled={ocupado || !d.sharepoint.configurado}
            >
              <FolderTree className="size-4" />
              <span className="ml-2">Recriar estrutura de pastas do ano</span>
            </Button>
            <Button
              variant="outline"
              onClick={() => cols.mutate()}
              disabled={ocupado || !d.sharepoint.configurado}
            >
              <Columns3 className="size-4" />
              <span className="ml-2">Criar colunas de metadados</span>
            </Button>
          </div>
          {progresso !== null && <Progress value={progresso} />}

          <Card className="rounded-2xl shadow-soft">
            <CardHeader>
              <CardTitle className="text-base">Teste de envio e download</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <p className="text-muted-foreground">
                Envia um arquivo para a pasta <code>_Testes</code> do site Financeiro e baixa pela
                rota protegida. Aceita PDF, XML, JPG, PNG, OFX e CSV até 20 MB (o conteúdo é
                conferido, não só a extensão).
              </p>
              <input
                ref={arquivo}
                type="file"
                accept={ACCEPT_UPLOAD}
                className="hidden"
                onChange={(e) => e.target.files?.[0] && envio.mutate(e.target.files[0])}
              />
              <Button
                variant="outline"
                onClick={() => arquivo.current?.click()}
                disabled={ocupado || !d.sharepoint.configurado}
              >
                {envio.isPending ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Upload className="size-4" />
                )}
                <span className="ml-2">Enviar arquivo de teste</span>
              </Button>
              {(testes.data ?? []).length > 0 && (
                <ul className="divide-y divide-border rounded-lg border">
                  {testes.data!.map((a) => (
                    <li key={a.id} className="p-2 flex items-center gap-3">
                      <span className="flex-1 truncate" title={a.nome_original}>
                        {a.nome_armazenado}
                      </span>
                      <span className="text-xs text-muted-foreground num">
                        {(a.tamanho / 1024).toFixed(0)} KB
                      </span>
                      <span className="text-xs text-muted-foreground data">
                        {formatarDataHora(a.criado_em)}
                      </span>
                      <Button asChild size="sm" variant="ghost">
                        <a href={`/api/anexos/${a.id}`}>
                          <Download className="size-4" />
                        </a>
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card className="rounded-2xl shadow-soft">
            <CardHeader>
              <CardTitle className="text-base">Últimas execuções</CardTitle>
            </CardHeader>
            <CardContent className="text-sm">
              {d.execucoes.length === 0 ? (
                <p className="text-muted-foreground">Nenhuma execução registrada ainda.</p>
              ) : (
                <table className="w-full">
                  <thead className="text-xs text-muted-foreground">
                    <tr>
                      <th className="text-left py-1">Rotina</th>
                      <th className="text-left">Início</th>
                      <th className="text-left">Situação</th>
                      <th className="text-left">Mensagem</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.execucoes.map((e) => (
                      <tr key={e.rotina} className="border-t">
                        <td className="py-1.5 pr-2">{ROTINAS[e.rotina] ?? e.rotina}</td>
                        <td className="pr-2 data">{formatarDataHora(e.inicio)}</td>
                        <td className="pr-2">
                          <Badge
                            variant={
                              e.status === "sucesso"
                                ? "default"
                                : e.status === "falha"
                                  ? "destructive"
                                  : "secondary"
                            }
                          >
                            {e.status === "em_andamento" ? "em andamento" : e.status}
                          </Badge>
                        </td>
                        <td className="text-muted-foreground truncate max-w-xs">
                          {e.mensagem ?? "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
