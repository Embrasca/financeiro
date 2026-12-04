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
          value="—"
          caption="Disponível na Fase 2 (contas bancárias e baixas)"
          icon={Landmark}
        />
        <KpiCard
          label="A pagar em 7 dias"
          value="—"
          caption="Disponível na Fase 2"
          icon={ArrowUpRight}
          accent="warning"
        />
        <KpiCard
          label="A receber em 7 dias"
          value="—"
          caption="Disponível na Fase 2"
          icon={ArrowDownLeft}
          accent="success"
        />
        <KpiCard
          label="Pendências"
          value="—"
          caption="Sem comprovante, não conciliadas, aprovações"
          icon={AlertTriangle}
          accent="info"
        />
      </section>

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
