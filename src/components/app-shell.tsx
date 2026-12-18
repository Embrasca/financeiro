import { Link, useLocation } from "@tanstack/react-router";
import {
  ArrowLeftRight,
  BookOpen,
  Building2,
  CalendarCheck,
  CheckSquare,
  FileDown,
  FileSignature,
  FileSpreadsheet,
  FolderTree,
  HandCoins,
  CalendarClock,
  TrendingUp,
  HardDrive,
  HeartPulse,
  KeyRound,
  Inbox,
  Landmark,
  LayoutDashboard,
  ListTree,
  LogOut,
  UserRound,
  Menu,
  Receipt,
  ScrollText,
  Settings2,
  ShieldCheck,
  Tags,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { Logo } from "@/components/logo";
import { NotificationsBell } from "@/components/notifications-bell";
import { SeletorCompetencia } from "@/components/seletor-competencia";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { AvatarUsuario } from "@/components/avatar-usuario";
import { MeuPerfil, useMeuPerfil } from "@/components/meu-perfil";
import { ADMINISTRADOR, ROTULO_PERFIL, type Acao, type Perfil } from "@/lib/perfis";
import { useUsuario } from "@/lib/usuario";
import { cn } from "@/lib/utils";

type ItemNav =
  | { tipo: "secao"; rotulo: string; acao?: Acao }
  | {
      tipo?: undefined;
      to: string;
      rotulo: string;
      icone: LucideIcon;
      acao?: Acao;
      emBreve?: string;
    };

// acao: a mesma regra do servidor (lib/perfis.ts). Itens "em breve" chegam nas fases 2 e 3.
const NAV: ItemNav[] = [
  { to: "/", rotulo: "Painel", icone: LayoutDashboard, acao: "financeiro.ler" },
  { tipo: "secao", rotulo: "Operação", acao: "financeiro.ler" },
  {
    to: "/titulos/pagar",
    rotulo: "Contas a pagar",
    icone: Receipt,
    acao: "financeiro.ler",
  },
  {
    to: "/contratos",
    rotulo: "Contratos",
    icone: FileSignature,
    acao: "financeiro.ler",
  },
  {
    to: "/titulos/receber",
    rotulo: "Contas a receber",
    icone: HandCoins,
    acao: "financeiro.ler",
  },
  {
    to: "/titulos/recorrentes",
    rotulo: "Contas recorrentes",
    icone: CalendarClock,
    acao: "financeiro.ler",
  },
  {
    to: "/equipe",
    rotulo: "Equipe",
    icone: Users,
    acao: "financeiro.ler",
  },
  {
    to: "/dividas",
    rotulo: "Dívidas",
    icone: Landmark,
    acao: "financeiro.ler",
  },
  {
    to: "/planejamento",
    rotulo: "Planejamento",
    icone: TrendingUp,
    acao: "planejamento.gerenciar",
  },
  {
    to: "/aprovacoes",
    rotulo: "Aprovações",
    icone: CheckSquare,
    acao: "financeiro.ler",
    emBreve: "Fase 2",
  },
  {
    to: "/bancos/conciliacao",
    rotulo: "Bancos e conciliação",
    icone: ArrowLeftRight,
    acao: "financeiro.ler",
    emBreve: "Fase 2",
  },
  {
    to: "/caixa-entrada",
    rotulo: "Caixa de entrada",
    icone: Inbox,
    acao: "caixa_entrada.ver",
    emBreve: "Fase 2",
  },
  { tipo: "secao", rotulo: "Contabilidade", acao: "financeiro.ler" },
  {
    to: "/lancamentos",
    rotulo: "Lançamentos",
    icone: BookOpen,
    acao: "financeiro.ler",
    emBreve: "Fase 2",
  },
  {
    to: "/fechamento",
    rotulo: "Fechamento do mês",
    icone: CalendarCheck,
    acao: "financeiro.ler",
    emBreve: "Fase 3",
  },
  {
    to: "/exportacoes",
    rotulo: "Exportação ao contador",
    icone: FileDown,
    acao: "financeiro.ler",
    emBreve: "Fase 3",
  },
  {
    to: "/relatorios",
    rotulo: "Relatórios",
    icone: FileSpreadsheet,
    acao: "relatorios.ver",
    emBreve: "Fase 3",
  },
  { tipo: "secao", rotulo: "Cadastros", acao: "financeiro.ler" },
  {
    to: "/cadastros/plano-de-contas",
    rotulo: "Plano de contas",
    icone: ListTree,
    acao: "financeiro.ler",
    emBreve: "Fase 2",
  },
  {
    to: "/cadastros/categorias",
    rotulo: "Categorias (de-para)",
    icone: Tags,
    acao: "financeiro.ler",
  },
  {
    to: "/cadastros/centros-de-custo",
    rotulo: "Centros de custo",
    icone: FolderTree,
    acao: "financeiro.ler",
    emBreve: "Fase 2",
  },
  {
    to: "/cadastros/parceiros",
    rotulo: "Clientes e fornecedores",
    icone: Building2,
    acao: "financeiro.ler",
  },
  {
    to: "/cadastros/contas-bancarias",
    rotulo: "Contas bancárias",
    icone: Landmark,
    acao: "financeiro.ler",
  },
  { tipo: "secao", rotulo: "Controle" },
  { to: "/alertas", rotulo: "Alertas", icone: ShieldCheck },
  { to: "/admin/acessos", rotulo: "Acessos (logins)", icone: KeyRound, acao: "auditoria.ver" },
  {
    to: "/auditoria",
    rotulo: "Auditoria",
    icone: ScrollText,
    acao: "auditoria.ver",
  },
  { tipo: "secao", rotulo: "Administração" },
  { to: "/admin/integracoes", rotulo: "Integrações", icone: HardDrive, acao: "admin.ver" },
  {
    to: "/admin/usuarios",
    rotulo: "Usuários e perfis",
    icone: Users,
    acao: "usuarios.gerenciar",
  },
  {
    to: "/admin/regras",
    rotulo: "Regras e limites",
    icone: Settings2,
    acao: "admin.limites.ver",
  },
  {
    to: "/admin/saude",
    rotulo: "Saúde do sistema",
    icone: HeartPulse,
    acao: "admin.ver",
    emBreve: "Fase 3",
  },
];

function Navegacao({ aoNavegar }: { aoNavegar?: () => void }) {
  const { pathname } = useLocation();
  const { pode } = useUsuario();
  const visiveis = NAV.filter((i) => !i.acao || pode(i.acao));
  // Remove seções sem itens visíveis depois delas.
  const itens = visiveis.filter(
    (item, i) => item.tipo !== "secao" || (visiveis[i + 1] && visiveis[i + 1]!.tipo !== "secao"),
  );

  return (
    <nav className="flex-1 overflow-y-auto pb-4 px-3 space-y-0.5" aria-label="Menu principal">
      <div className="px-3 pt-5 pb-1 text-[10px] uppercase tracking-[0.2em] text-muted-foreground font-semibold">
        Espaço financeiro
      </div>
      {itens.map((item, i) => {
        if (item.tipo === "secao") {
          return (
            <div
              key={i}
              className="px-3 pt-6 pb-2 text-[10px] uppercase tracking-[0.2em] text-muted-foreground font-semibold"
            >
              {item.rotulo}
            </div>
          );
        }
        const Icone = item.icone;
        if (item.emBreve) {
          return (
            <div
              key={i}
              className="flex items-center gap-3 px-3 py-2 rounded-md text-sm font-semibold text-muted-foreground/60 cursor-not-allowed"
              title={`Disponível na ${item.emBreve}`}
            >
              <Icone className="size-4" />
              <span className="flex-1">{item.rotulo}</span>
              <span className="text-[9px] uppercase tracking-wider">{item.emBreve}</span>
            </div>
          );
        }
        const ativo = pathname === item.to || (item.to !== "/" && pathname.startsWith(item.to));
        return (
          <Link
            key={i}
            to={item.to as never}
            onClick={aoNavegar}
            className={cn(
              "flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-semibold transition-[background-color,color,transform] duration-150 active:scale-[0.97] border-l-[3px]",
              ativo
                ? "bg-sidebar-accent text-sidebar-accent-foreground border-primary"
                : "border-transparent text-sidebar-foreground hover:bg-secondary",
            )}
          >
            <Icone className="size-4" />
            <span className="flex-1">{item.rotulo}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function Marca() {
  return (
    <Link to="/" aria-label="Embrasca Financeiro — início">
      <Logo tamanho="sm" />
    </Link>
  );
}

function RodapeAmbiente() {
  const { ambiente } = useUsuario();
  const producao = ambiente === "producao" || ambiente === "pessoal";
  return (
    <div className="p-4 border-t border-sidebar-border text-xs text-muted-foreground">
      <div className="flex items-center gap-2">
        <div className={cn("size-2 rounded-full", producao ? "bg-success" : "bg-warning")} />
        Ambiente:{" "}
        {ambiente === "pessoal" ? "Pessoal (dados reais)" : producao ? "Produção" : "Testes"}
      </div>
    </div>
  );
}

function BarraLateral({ aoNavegar }: { aoNavegar?: () => void }) {
  return (
    <>
      <div className="h-[52px] px-4 flex items-center">
        <Marca />
      </div>
      <Navegacao aoNavegar={aoNavegar} />
      <RodapeAmbiente />
    </>
  );
}

function MenuUsuario() {
  const usuario = useUsuario();
  const perfil = useMeuPerfil().data;
  const [perfilAberto, setPerfilAberto] = useState(false);
  const rotuloPerfis = [
    ...usuario.perfis.filter((p): p is Perfil => p in ROTULO_PERFIL).map((p) => ROTULO_PERFIL[p]),
    ...(usuario.perfis.includes(ADMINISTRADOR) ? ["Administrador"] : []),
  ].join(" · ");
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button className="flex items-center gap-3 rounded-md hover:bg-accent px-2 py-1.5">
            <div className="hidden md:block text-right">
              <div className="text-xs text-muted-foreground">{rotuloPerfis}</div>
              <div className="text-sm font-medium">{usuario.nome}</div>
            </div>
            <AvatarUsuario
              nome={usuario.nome}
              cor={perfil?.avatar_cor}
              foto={perfil?.avatar_foto}
            />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel className="font-normal">
            <div className="text-sm font-semibold">{usuario.nome}</div>
            <div className="text-xs text-muted-foreground truncate">{usuario.email}</div>
            {perfil?.funcao && <div className="text-xs text-muted-foreground">{perfil.funcao}</div>}
            <div className="text-xs text-muted-foreground mt-1">Perfis: {rotuloPerfis}</div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setPerfilAberto(true)}>
            <UserRound className="mr-2 size-4" /> Meu perfil
          </DropdownMenuItem>
          <form method="post" action="/auth/sair">
            <DropdownMenuItem asChild>
              <button type="submit" className="w-full">
                <LogOut className="mr-2 size-4" /> Sair
              </button>
            </DropdownMenuItem>
          </form>
        </DropdownMenuContent>
      </DropdownMenu>
      {perfilAberto && <MeuPerfil fechar={() => setPerfilAberto(false)} />}
    </>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const [menuAberto, setMenuAberto] = useState(false);
  return (
    <div className="min-h-screen flex">
      <aside className="w-64 shrink-0 bg-sidebar text-sidebar-foreground hidden lg:flex flex-col border-r border-sidebar-border sticky top-0 h-screen">
        <BarraLateral />
      </aside>
      <main className="flex-1 min-w-0">
        <header className="border-b border-border bg-card sticky top-0 z-10">
          <div className="px-4 sm:px-6 lg:px-10 py-3 flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-3 min-w-0">
              <Sheet open={menuAberto} onOpenChange={setMenuAberto}>
                <SheetTrigger asChild>
                  <button
                    className="lg:hidden rounded-md p-2 hover:bg-secondary"
                    aria-label="Abrir menu"
                  >
                    <Menu className="size-5" />
                  </button>
                </SheetTrigger>
                <SheetContent
                  side="left"
                  className="w-64 p-0 bg-sidebar text-sidebar-foreground border-sidebar-border flex flex-col"
                >
                  <SheetTitle className="sr-only">Menu</SheetTitle>
                  <BarraLateral aoNavegar={() => setMenuAberto(false)} />
                </SheetContent>
              </Sheet>
              <SeletorCompetencia />
            </div>
            <div className="flex items-center gap-2">
              <NotificationsBell />
              <MenuUsuario />
            </div>
          </div>
        </header>
        <div className="conteudo p-4 sm:p-6 lg:p-10">{children}</div>
      </main>
    </div>
  );
}
