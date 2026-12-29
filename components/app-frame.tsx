"use client";

import {poll,setMode,observe} from "./polling";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Person } from "@/lib/portal/model";
import "./sidebar.css";
import { Install } from "./install";
import { roles } from "@/lib/portal/model";
import { useEffect, useState, type ReactNode } from "react";
import {
  Bell,
  CalendarDays,
  ListChecks,
  UserCog,
  LayoutDashboard,
  Users,
  FolderOpen,
  Network,
  UserRound,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  LogOut,
  Newspaper,
  MessagesSquare,
} from "lucide-react";
import {showBlog,showAttendance} from "@/lib/portal/previews";

import { logout } from "@/app/login/actions";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetTrigger,
} from "@/components/ui/sheet";

function items(user: Person) {
  return [
    {
      href: "/tarefas",
      label: user.role === "MEMBER" ? "Minhas Tarefas" : "Tarefas",
      icon: ListChecks,
    },
    { href: "/calendario", label: "Calendário", icon: CalendarDays },
    ...(showBlog(user) ? [{ href: "/blog", label: "Blog da LaIA", icon: Newspaper }] : []),
    { href: "/ouvidoria", label: "Ouvidoria", icon: MessagesSquare },
    { href: "/perfil", label: "Meu perfil", icon: UserRound },
    { href: "/notificacoes", label: "Notificações", icon: Bell },
    ...(user.role === "MEMBER"
      ? []
      : [
          { href: "/", label: "Dashboard", icon: LayoutDashboard },
          { href: "/membros", label: "Membros", icon: Users },
          { href: "/projetos", label: "Projetos", icon: FolderOpen },
          { href: "/organograma", label: "Organograma", icon: Network },
        ]),
    ...(user.role === "EXECUTIVE"
      ? [{ href: "/gestao", label: "Gestão de membros", icon: UserCog }]
      : []),
    ...(showAttendance(user)
      ? [{ href: "/frequencia", label: "Frequência", icon: CalendarDays }]
      : []),
  ].sort((a, b) => Number(b.href === "/") - Number(a.href === "/"));
}

function Navigation({
  user,
  compact = false,
  onNavigate,
}: {
  user: Person;
  compact?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Navegação principal"
      className="sidebar-links min-h-0 flex-1 overflow-y-auto p-2"
    >
      {items(user).map(({ href, label, icon: Icon }) => {
        const active =
          href === "/" ? pathname === "/" : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            prefetch={false}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            title={compact ? label : undefined}
            className={`flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring ${active ? "bg-primary/20 text-violet-200" : "text-muted-foreground hover:bg-secondary hover:text-foreground"} ${compact ? "justify-center px-0" : ""}`}
          >
            <Icon className="size-4 shrink-0" aria-hidden="true" />
            <span className={compact ? "sr-only" : ""}>{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link
      href="/"
      prefetch={false}
      className={`flex h-14 shrink-0 items-center gap-2.5 border-b border-border/40 px-4 ${compact ? "justify-center px-0" : ""}`}
      aria-label="LaIAMAP — início"
    >
      <Image
        src="/logo-mark.webp"
        width={32}
        height={32}
        alt=""
        className="size-8 object-contain"
        priority
      />
      <span
        className={compact ? "sr-only" : "text-lg font-semibold tracking-tight"}
      >
        LaIAMAP
      </span>
    </Link>
  );
}

export function AppFrame({
  user,
  children,
  initiallyCollapsed = false,
  previewLabel,
  initialMode=0,
}: {
  user: Person;
  children: ReactNode;
  initiallyCollapsed?: boolean;
  previewLabel?:string;
  initialMode?:number;
}) {
  const [collapsed, setCollapsed] = useState(initiallyCollapsed);
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    setMode(initialMode);
    let busy = false;
    const refresh = async () => {
      if (busy || document.hidden) return;
      if (
        [
          "/tarefas",
          "/calendario",
          "/notificacoes",
          "/gestao",
          "/frequencia",
        ].includes(location.pathname)
      ) {
        window.dispatchEvent(new Event("portal-refresh"));
        return;
      }
      busy = true;
      try {
        const r = await fetch("/api/portal", { cache: "no-store" });
        observe(r);
        if (r.status === 401) {
          location.replace("/login");
          return;
        }
        if (r.ok) {
          const data = await r.json();
          if (data.user !== user.id) {
            location.reload();
            return;
          }
          setUnread(data.unread);
        }
      } catch {
      } finally {
        busy = false;
      }
    };
    const update = (e: Event) => setUnread((e as CustomEvent<number>).detail);
    window.addEventListener("portal-count", update);
    if (
      ![
        "/tarefas",
        "/calendario",
        "/notificacoes",
        "/gestao",
        "/frequencia",
      ].includes(location.pathname)
    )
      void refresh();
    const stop = poll(
      refresh,
        location.pathname === "/notificacoes"
        ? 8000
        : 30000,
    );
    window.addEventListener("storage", refresh);
    navigator.serviceWorker?.addEventListener("message", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      stop();
      window.removeEventListener("storage", refresh);
      navigator.serviceWorker?.removeEventListener("message", refresh);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("portal-count", update);
    };
  }, [user.id, pathname,initialMode]);
  const current = items(user).find((item) =>
    item.href === "/" ? pathname === "/" : pathname.startsWith(item.href),
  );
  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `laia-sidebar=${next ? "collapsed" : "expanded"}; Path=/; Max-Age=31536000; SameSite=Strict`;
  };

  return (
    <div
      className="app-frame min-h-screen bg-background bg-grid"
      data-collapsed={collapsed}
    >
      <a
        href="#main-content"
        className="sr-only z-[100] rounded bg-background p-3 focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Ir para o conteúdo
      </a>
      <aside
        id="desktop-navigation"
        className="app-sidebar fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-border/40 bg-sidebar md:flex"
      >
        <Brand compact={collapsed} />
        <Navigation user={user} compact={collapsed} />
        {!collapsed && <Install authenticated />}
        <form action={logout} className="border-t border-border/40 p-2">
          <button
            type="submit"
            title="Sair"
            className={`flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground ${collapsed ? "justify-center px-0" : ""}`}
          >
            <LogOut className="size-4" aria-hidden="true" />
            <span className={collapsed ? "sr-only" : ""}>Sair</span>
          </button>
        </form>
      </aside>
      <div className="app-workspace min-w-0">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-border/40 bg-background px-4 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={toggle}
              aria-controls="desktop-navigation"
              aria-expanded={!collapsed}
              aria-label={
                collapsed ? "Expandir menu lateral" : "Recolher menu lateral"
              }
              className="hidden size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring md:inline-flex"
            >
              {collapsed ? (
                <PanelLeftOpen className="size-4" />
              ) : (
                <PanelLeftClose className="size-4" />
              )}
            </button>
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger asChild>
                <button
                  type="button"
                  aria-label="Abrir menu de navegação"
                  className="inline-flex size-9 items-center justify-center rounded-lg hover:bg-secondary md:hidden"
                >
                  <Menu className="size-5" />
                </button>
              </SheetTrigger>
              <SheetContent
                side="left"
                className="side-drawer w-64 gap-0 bg-sidebar p-0"
              >
                <SheetHeader className="sr-only">
                  <SheetTitle>Menu de navegação</SheetTitle>
                  <SheetDescription>
                    Seções disponíveis para seu perfil.
                  </SheetDescription>
                </SheetHeader>
                <Brand />
                <Navigation
                  user={user}
                  onNavigate={() => setMobileOpen(false)}
                />
                <Install authenticated />
                <form
                  action={logout}
                  className="shrink-0 border-t border-border/40 p-2"
                >
                  <button
                    type="submit"
                    className="flex h-10 items-center gap-3 px-2 text-sm"
                  >
                    <LogOut className="size-4" />
                    Sair
                  </button>
                </form>
              </SheetContent>
            </Sheet>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">
                {current?.label ?? "LaIAMAP"}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                Liga Acadêmica de Inteligência Artificial
              </p>
            </div>
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <div className="hidden min-w-0 text-right text-xs sm:block">
              <p className="truncate font-medium">{user.name}</p>
              <p className="truncate text-muted-foreground">
                {user.position} · {user.teams.join(", ") || "Sem diretoria"} ·{" "}
                {roles[user.role]}
              </p>
            </div>
            <Link
              href="/notificacoes"
              aria-label={unread + " notificações não lidas"}
              className="relative shrink-0 rounded-lg p-2 hover:bg-secondary"
            >
              <Bell size={18} />
              {unread > 0 && (
                <span className="absolute -top-0.5 right-0 rounded-full bg-primary px-1 text-[10px]">
                  {unread}
                </span>
              )}
            </Link>
          </div>
        </header>
        {user.trial && (
          <form
            action="/api/teste"
            method="post"
            className="flex flex-wrap items-center gap-3 border-b border-violet-400/30 bg-violet-500/15 px-4 py-2 text-sm"
          >
            <strong>
              Simulação · {previewLabel}
            </strong>
            <span className="text-xs">Ambiente isolado · Sem envios reais</span>
            <button
              className="ml-auto cursor-pointer rounded-lg bg-violet-500/25 px-3 py-2"
              name="role"
              value={user.role === "MEMBER" ? "DIRECTOR" : "MEMBER"}
            >
              Ver como {user.role === "MEMBER" ? "diretor" : "membro"}
            </button>
            <button
              className="cursor-pointer underline"
              name="role"
              value="EXIT"
            >
              Voltar à gestão
            </button>
          </form>
        )}
        {children}
      </div>
    </div>
  );
}
