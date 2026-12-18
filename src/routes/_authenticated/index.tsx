import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  CalendarCheck,
  HardDrive,
  Landmark,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { FileUp, HelpCircle, Plus, UserPlus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { deBanco, formatar } from "@/lib/dominio/dinheiro";
import { formatarData } from "@/lib/dominio/formatos";
import { cartoesPainel } from "@/lib/fluxo-caixa.functions";
import { pendenciasPainel } from "@/lib/titulos.functions";
import { FluxoDeCaixa } from "@/components/fluxo-caixa";
import { KpiCard } from "@/components/kpi-card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { useCompetencia } from "@/lib/competencia-context";
import { MESES, partesCompetencia } from "@/lib/dominio/competencia";
import { exigirAcao } from "@/lib/guarda-rota";
import { pode, ROTULO_PERFIL, type Perfil } from "@/lib/perfis";
import { useUsuario } from "@/lib/usuario";

export const Route = createFileRoute("/_authenticated/")({
  beforeLoad: (opcoes) => {
    // Administrador de acessos sem perfil financeiro: vai direto para a tela de usuários.
    const perfis = opcoes.context.sessao.usuario?.perfis;
    if (!pode(perfis, "financeiro.ler") && pode(perfis, "usuarios.gerenciar"))
      throw redirect({ to: "/admin/usuarios" });
    return exigirAcao("financeiro.ler")(opcoes);
  },
  head: () => ({ meta: [{ title: "Painel — Embrasca Financeiro" }] }),
  component: Painel,
});

const SITUACAO_FEMININO = {
  aberto: "aberta",
  em_fechamento: "em fechamento",
  fechado: "fechada",
} as const;

function Painel() {
  const usuario = useUsuario();
  const { competencia, situacao } = useCompetencia();
  const { ano, mes } = partesCompetencia(competencia);
  const ler = useServerFn(pendenciasPainel);
  const pend = useQuery({ queryKey: ["titulos", "painel"], queryFn: () => ler() }).data;
  const lerCartoes = useServerFn(cartoesPainel);
  const cartoes = useQuery({
    queryKey: ["titulos", "painel-cartoes"],
    queryFn: () => lerCartoes(),
  }).data;
  const editaContas = usuario.pode("titulos.editar");
  const perfis = usuario.perfis
    .filter((p): p is Perfil => p in ROTULO_PERFIL)
    .map((p) => ROTULO_PERFIL[p]);

  return (
    <div className="space-y-8">
      <section className="rounded-2xl border border-border bg-card p-6 lg:p-8 shadow-soft overflow-hidden relative">
        <div
          className="absolute inset-0 opacity-[0.04] pointer-events-none"
          style={{
            backgroundImage: "radial-gradient(circle at 1px 1px, currentColor 1px, transparent 0)",
            backgroundSize: "24px 24px",
          }}
        />
        <div className="relative flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-medium px-2.5 py-1 rounded-full bg-success/15 text-success">
              <span className="size-1.5 rounded-full bg-success animate-pulse" />
              {perfis.join(" · ")} · Competência {SITUACAO_FEMININO[situacao]}
            </div>
            <h1 className="mt-3 text-3xl lg:text-4xl font-display font-semibold tracking-tight">
              {MESES[mes - 1]} de {ano}
            </h1>
            <p className="mt-1 text-muted-foreground">
              Olá, {usuario.nome.split(" ")[0]}. Este é o resumo da competência selecionada.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link to="/alertas">
                <Bell className="size-4 mr-1.5" /> Alertas
              </Link>
            </Button>
            {usuario.pode("admin.ver") && (
              <Button asChild>
                <Link to="/admin/integracoes">
                  <HardDrive className="size-4 mr-1.5" /> Integrações
                </Link>
              </Button>
            )}
          </div>
        </div>
        <div className="relative mt-6">
          <div className="text-xs text-muted-foreground mb-1">Progresso do fechamento do mês</div>
          <Progress value={0} />
          <div className="text-xs mt-1 text-muted-foreground">
            O checklist de fechamento chega na Fase 3.
          </div>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Saldo em bancos"
          value={cartoes ? formatar(deBanco(cartoes.saldo_bancos)) : "—"}
          caption={
            cartoes
              ? cartoes.qtd_contas_bancarias === 0
                ? "Cadastre uma conta bancária"
                : `Saldo do sistema em ${cartoes.qtd_contas_bancarias} ${cartoes.qtd_contas_bancarias === 1 ? "conta" : "contas"} (ainda sem conciliação)`
              : "Carregando…"
          }
          icon={Landmark}
        />
        <KpiCard
          label="A pagar em 7 dias"
          value={pend ? formatar(deBanco(pend.a_pagar_7_dias)) : "—"}
          caption={
            pend
              ? `${pend.qtd_a_pagar_7_dias} ${pend.qtd_a_pagar_7_dias === 1 ? "conta a vencer" : "contas a vencer"}`
              : "Carregando…"
          }
          icon={ArrowUpRight}
          accent="warning"
        />
        <KpiCard
          label="A receber em 7 dias"
          value={cartoes ? formatar(deBanco(cartoes.a_receber_7_dias)) : "—"}
          caption={
            cartoes
              ? `${cartoes.qtd_a_receber_7_dias} ${cartoes.qtd_a_receber_7_dias === 1 ? "conta a vencer" : "contas a vencer"}`
              : "Carregando…"
          }
          icon={ArrowDownLeft}
          accent="success"
        />
        <KpiCard
          label="Pendências"
          value={
            pend
              ? String(
                  pend.vencidas_qtd +
                    pend.a_definir_qtd +
                    pend.sem_documento_qtd +
                    pend.categorias_pendentes_qtd,
                )
              : "—"
          }
          caption="Vencidas, sem valor, sem CPF/CNPJ ou sem conta contábil"
          icon={AlertTriangle}
          accent="info"
        />
      </section>

      <FluxoDeCaixa />

      {editaContas && (
        <section className="grid gap-3 sm:grid-cols-3">
          <Button asChild size="lg" className="h-auto justify-start gap-3 py-4">
            <Link to="/titulos/pagar" search={{ acao: "nova" }}>
              <Plus className="size-5" /> Nova conta a pagar
            </Link>
          </Button>
          <Button asChild size="lg" variant="outline" className="h-auto justify-start gap-3 py-4">
            <Link to="/titulos/pagar" search={{ acao: "importar" }}>
              <FileUp className="size-5" /> Importar planilha
            </Link>
          </Button>
          <Button asChild size="lg" variant="outline" className="h-auto justify-start gap-3 py-4">
            <Link to="/cadastros/parceiros" search={{ acao: "novo" }}>
              <UserPlus className="size-5" /> Novo cliente ou fornecedor
            </Link>
          </Button>
        </section>
      )}

      {pend && (
        <section className="rounded-2xl border border-border bg-card shadow-soft p-6">
          <h2 className="font-display font-semibold text-lg">O que precisa de atenção</h2>
          {pend.vencidas_qtd +
            pend.a_definir_qtd +
            pend.sem_documento_qtd +
            pend.categorias_pendentes_qtd ===
          0 ? (
            <p className="mt-2 text-sm text-muted-foreground">Nada pendente. Tudo em dia.</p>
          ) : (
            <div className="mt-3 space-y-4">
              {pend.vencidas_qtd > 0 && (
                <div>
                  <div className="flex items-center gap-2 text-sm font-medium">
                    <AlertTriangle className="size-4 text-destructive" />
                    {pend.vencidas_qtd}{" "}
                    {pend.vencidas_qtd === 1 ? "conta vencida" : "contas vencidas"} ·{" "}
                    {formatar(deBanco(pend.vencidas_total))}
                  </div>
                  <ul className="mt-2 divide-y text-sm">
                    {pend.vencidas.map((v) => (
                      <li key={v.id} className="flex items-center justify-between gap-3 py-1.5">
                        <span className="truncate">
                          {v.parceiro} ·{" "}
                          <span className="text-muted-foreground">{v.descricao}</span>
                        </span>
                        <span className="flex shrink-0 items-center gap-2">
                          <span className="text-xs text-muted-foreground">
                            {formatarData(v.vencimento)}
                          </span>
                          <Badge variant="perigo">{v.dias_atraso}d</Badge>
                          <span className="num w-24 text-right">
                            {v.valor_a_definir ? "a definir" : formatar(deBanco(v.valor_bruto))}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                  <Button asChild variant="link" className="px-0">
                    <Link to="/titulos/pagar">Ver contas a pagar</Link>
                  </Button>
                </div>
              )}
              {pend.a_definir_qtd > 0 && (
                <div className="flex items-center gap-2 text-sm">
                  <HelpCircle className="size-4 text-amber-600" />
                  {pend.a_definir_qtd} {pend.a_definir_qtd === 1 ? "conta está" : "contas estão"}{" "}
                  com valor a definir.
                </div>
              )}
              {pend.sem_documento_qtd > 0 && (
                <div className="flex items-center gap-2 text-sm">
                  <HelpCircle className="size-4 text-amber-600" />
                  {pend.sem_documento_qtd}{" "}
                  {pend.sem_documento_qtd === 1 ? "fornecedor" : "fornecedores"} com contas em
                  aberto e sem CPF/CNPJ.
                  <Button asChild variant="link" className="h-auto p-0">
                    <Link to="/cadastros/parceiros" search={{ filtro: "sem_documento" }}>
                      Completar
                    </Link>
                  </Button>
                </div>
              )}
              {pend.categorias_pendentes_qtd > 0 && (
                <div className="flex items-center gap-2 text-sm">
                  <HelpCircle className="size-4 text-amber-600" />
                  {pend.categorias_pendentes_qtd}{" "}
                  {pend.categorias_pendentes_qtd === 1 ? "categoria" : "categorias"} em uso sem
                  conta contábil (o contador indica em Categorias).
                </div>
              )}
            </div>
          )}
        </section>
      )}

      <section className="rounded-2xl border border-border bg-card shadow-soft p-6 flex items-start gap-4">
        <div className="size-10 rounded-lg bg-primary/10 text-primary grid place-items-center shrink-0">
          <CalendarCheck className="size-5" />
        </div>
        <div className="text-sm text-muted-foreground">
          <div className="font-display font-semibold text-foreground text-base">
            Fase 1 em teste
          </div>
          Login com Microsoft, perfis, auditoria, cadastros no banco com RLS e integração com o
          SharePoint. As telas de operação (contas a pagar e receber, baixas, conciliação) chegam na
          Fase 2.
        </div>
      </section>
    </div>
  );
}
