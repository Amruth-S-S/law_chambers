"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  BarChart3, Bell, BookOpen, Briefcase, CalendarCheck, CalendarClock, CalendarDays, ChevronDown, ChevronsLeft, ClipboardCheck, Gavel, ChevronsRight, FilePen, FolderOpen, IndianRupee,
  Database, ListChecks, LogOut, Menu, Scale, Search, Settings as SettingsIcon, UserRound, Users, X,
} from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { useDebounced } from "@/lib/hooks";
import { MASTER_MENU } from "@/lib/masters";
import type { CaseLookup, ClientLookup, Me } from "@/lib/types";
import { useAuth } from "./AuthProvider";
import { Button, Field, Loading, Modal, PasswordInput, cx, useToast } from "./ui";

const NAV = [
  { key: "today", href: "/", label: "Today", icon: BookOpen, perm: null },
  { key: "cases", href: "/cases", label: "Cases", icon: Briefcase, perm: "cases.view" },
  { key: "clients", href: "/clients", label: "Clients", icon: Users, perm: "clients.view" },
  { key: "hearings", href: "/hearings", label: "Hearings", icon: CalendarDays, perm: "hearings.view" },
  { key: "hearing_list", href: "/hearing-list", label: "Hearing list", icon: Gavel, perm: "hearings.view" },
  { key: "completed_hearings", href: "/completed-hearings", label: "Completed hearings", icon: ClipboardCheck, perm: "hearings.view" },
  { key: "appointments", href: "/appointments", label: "Appointments", icon: CalendarClock, perm: "appointments.view" },
  { key: "completed_appointments", href: "/completed-appointments", label: "Completed appts.", icon: CalendarCheck, perm: "appointments.view" },
  { key: "tasks", href: "/tasks", label: "Tasks", icon: ListChecks, perm: "tasks.view" },
  { key: "documents", href: "/documents", label: "Documents", icon: FolderOpen, perm: "documents.view" },
  { key: "drafting", href: "/drafting", label: "Drafting", icon: FilePen, perm: "drafts.view" },
  { key: "billing", href: "/billing", label: "Billing", icon: IndianRupee, perm: "billing.view" },
  { key: "reports", href: "/reports", label: "Reports", icon: BarChart3, perm: "reports.view" },
];

function NavLink({ href, label, icon: Icon, active, collapsed, onClick }: {
  href: string; label: string; icon: React.ElementType; active: boolean; collapsed?: boolean; onClick?: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      title={collapsed ? label : undefined}
      className={cx(
        "group relative flex items-center gap-3 rounded-xl py-2.5 text-sm transition-all",
        collapsed ? "justify-center px-0" : "px-3",
        active
          ? "bg-gradient-to-r from-white/[0.14] to-white/[0.04] font-medium text-white shadow-[inset_0_0_0_1px_rgb(255_255_255_/_0.06)]"
          : "text-white/60 hover:bg-white/[0.06] hover:text-white",
      )}
    >
      {active && <span className="absolute -left-3 top-2 bottom-2 w-[3px] rounded-r-full bg-gold" aria-hidden />}
      <Icon className={cx("size-[18px] shrink-0 transition-colors", active ? "text-gold" : "text-white/50 group-hover:text-white/90")} aria-hidden />
      {!collapsed && <span className="truncate">{label}</span>}
    </Link>
  );
}

function MastersNav({ pathname, collapsed }: { pathname: string; collapsed: boolean }) {
  const inMasters = pathname === "/masters" || pathname.startsWith("/masters/");
  const [open, setOpen] = useState(inMasters);
  useEffect(() => {
    if (inMasters) setOpen(true);
  }, [inMasters]);
  if (collapsed) return <NavLink href="/masters" label="Masters" icon={Database} collapsed active={inMasters} />;
  return (
    <div>
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className={cx(
          "group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-all",
          inMasters ? "font-medium text-white" : "text-white/60 hover:bg-white/[0.06] hover:text-white",
        )}
      >
        <Database className={cx("size-[18px] shrink-0", inMasters ? "text-gold" : "text-white/50 group-hover:text-white/90")} aria-hidden />
        <span className="flex-1 truncate text-left">Masters</span>
        <ChevronDown className={cx("size-4 text-white/40 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div className="ml-[21px] mt-0.5 flex flex-col gap-0.5 border-l border-white/10 pl-3">
          <Link
            href="/masters"
            aria-current={pathname === "/masters" ? "page" : undefined}
            className={cx("rounded-lg px-2.5 py-1.5 text-[0.82rem]", pathname === "/masters" ? "bg-white/[0.1] text-white" : "text-white/55 hover:bg-white/[0.06] hover:text-white")}
          >
            All masters
          </Link>
          {MASTER_MENU.map((m) => {
            const href = `/masters/${m.key}`;
            const active = pathname === href;
            return (
              <Link
                key={m.key}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cx("truncate rounded-lg px-2.5 py-1.5 text-[0.82rem]", active ? "bg-white/[0.1] text-white" : "text-white/55 hover:bg-white/[0.06] hover:text-white")}
              >
                {m.label}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

function QuickSearch() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [res, setRes] = useState<{ cases: CaseLookup[]; clients: ClientLookup[] }>({ cases: [], clients: [] });
  const dq = useDebounced(q, 250);
  const box = useRef<HTMLDivElement>(null);
  const { can } = useAuth();

  useEffect(() => {
    if (dq.trim().length < 2) {
      setRes({ cases: [], clients: [] });
      return;
    }
    let live = true;
    Promise.all([
      can("cases.view") ? api<CaseLookup[]>("/cases/lookup", { query: { q: dq } }) : Promise.resolve([]),
      can("clients.view") ? api<ClientLookup[]>("/clients/lookup", { query: { q: dq } }) : Promise.resolve([]),
    ])
      .then(([cases, clients]) => live && setRes({ cases: cases.slice(0, 6), clients: clients.slice(0, 5) }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [dq, can]);

  useEffect(() => {
    const close = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const go = (href: string) => {
    setOpen(false);
    setQ("");
    router.push(href);
  };
  const hasResults = res.cases.length + res.clients.length > 0;

  return (
    <div ref={box} className="relative w-full max-w-md">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" aria-hidden />
      <input
        className="input rounded-full border-rule bg-paper/70 pl-9 focus:bg-surface"
        placeholder="Find a case number, party or client"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && q.trim()) go(`/cases?q=${encodeURIComponent(q.trim())}`);
          if (e.key === "Escape") setOpen(false);
        }}
        aria-label="Search cases and clients"
      />
      {open && dq.trim().length >= 2 && (
        <div className="absolute left-0 right-0 top-full z-40 mt-1 max-h-96 overflow-y-auto rounded-md border border-rule bg-surface py-1 shadow-lg">
          {!hasResults && <p className="px-3 py-2 text-sm text-muted">No matches. Press Enter to search all cases.</p>}
          {res.cases.map((c) => (
            <button key={`c${c.id}`} onClick={() => go(`/cases/${c.id}`)} className="block w-full px-3 py-2 text-left hover:bg-paper">
              <span className="block text-sm font-medium text-ink">{c.case_number}</span>
              <span className="block truncate text-xs text-muted">{c.title} — {c.court_name}</span>
            </button>
          ))}
          {res.clients.length > 0 && <div className="mt-1 border-t border-rule px-3 pt-2 pb-1 text-xs text-faint">Clients</div>}
          {res.clients.map((c) => (
            <button key={`k${c.id}`} onClick={() => go(`/clients/${c.id}`)} className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-paper">
              <UserRound className="size-4 text-faint" aria-hidden />
              <span className="text-sm text-ink">{c.name}</span>
              {c.phone && <span className="text-xs text-muted">{c.phone}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Bell_() {
  const [unread, setUnread] = useState(0);
  const pathname = usePathname();
  useEffect(() => {
    let live = true;
    const load = () => api<{ unread: number }>("/notifications/count").then((r) => live && setUnread(r.unread)).catch(() => {});
    load();
    const t = setInterval(load, 60_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [pathname]);
  return (
    <Link href="/notifications" className="relative rounded-full p-2 text-ink-soft hover:bg-navy-wash hover:text-navy" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
      <Bell className="size-5" aria-hidden />
      {unread > 0 && (
        <span className="absolute right-0.5 top-0.5 min-w-[18px] rounded-full bg-tape px-1 text-center text-[0.68rem] font-semibold leading-[18px] text-white num">
          {unread > 99 ? "99+" : unread}
        </span>
      )}
    </Link>
  );
}

function ForcePasswordChange({ me }: { me: Me }) {
  const { setMe } = useAuth();
  const toast = useToast();
  const [cur, setCur] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pw !== pw2) return setErr("The new passwords do not match");
    setBusy(true);
    setErr(null);
    try {
      setMe(await api<Me>("/auth/change-password", { body: { current_password: cur, new_password: pw } }));
      toast("Password changed");
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open title="Set a new password" onClose={() => {}} dismissable={false}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-sm text-muted">
          Welcome, {me.user.name}. Your account uses a temporary password. Choose your own to continue.
        </p>
        <Field label="Current password" required>
          <PasswordInput autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} required />
        </Field>
        <Field label="New password" hint="At least 8 characters, with letters and numbers" required>
          <PasswordInput autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} required />
        </Field>
        <Field label="Repeat new password" required error={err}>
          <PasswordInput autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} required />
        </Field>
        <div className="flex justify-end pt-1">
          <Button type="submit" variant="primary" loading={busy}>Save password</Button>
        </div>
      </form>
    </Modal>
  );
}

const COLLAPSE_KEY = "sidebar-collapsed";

/** Which menu a URL belongs to; null = always reachable (settings, notifications). */
function menuForPath(pathname: string): string | null {
  if (pathname === "/") return "today";
  if (pathname === "/masters" || pathname.startsWith("/masters/")) return "masters";
  const hit = NAV.find((n) => n.href !== "/" && (pathname === n.href || pathname.startsWith(n.href + "/")));
  return hit ? hit.key : null;
}

function NoAccess() {
  return (
    <div className="card mx-auto mt-10 max-w-md p-8 text-center">
      <h1 className="font-serif text-xl font-semibold text-ink">No access to this page</h1>
      <p className="mt-2 text-sm text-muted">Your administrator has not given you this menu. Ask them to enable it under Settings → Menu access.</p>
    </div>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const { me, can, canMenu, logout, settings } = useAuth();
  const pathname = usePathname();
  const [drawer, setDrawer] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => setDrawer(false), [pathname]);
  const shellRouter = useRouter();
  // Users without the Today menu land on their first allowed page after login.
  useEffect(() => {
    if (!me || pathname !== "/" || canMenu("today")) return;
    const first = NAV.find((n) => n.href !== "/" && canMenu(n.key) && (!n.perm || can(n.perm)));
    shellRouter.replace(first ? first.href : canMenu("masters") ? "/masters" : "/settings");
  }, [me, pathname, canMenu, can, shellRouter]);
  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(COLLAPSE_KEY) === "1");
    } catch {}
  }, []);
  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0");
    } catch {}
  };

  if (!me) return <div className="grid min-h-screen place-items-center"><Loading text="Opening your diary…" /></div>;

  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/"));
  const items = NAV.filter((n) => (!n.perm || can(n.perm)) && canMenu(n.key));
  const pageMenu = menuForPath(pathname);
  const blocked = pageMenu !== null && !canMenu(pageMenu);
  const initials = me.user.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  const firm = settings.firm_name || "Case Diary";

  const sidebar = (mini: boolean) => (
    <nav className={cx("flex h-full flex-col py-5", mini ? "px-3" : "px-4")} aria-label="Main">
      <Link href="/" className={cx("mb-7 flex items-center gap-3", mini ? "justify-center" : "px-1")} title={mini ? firm : undefined}>
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-gold-soft to-gold text-night shadow-[0_6px_20px_-6px_rgb(201_161_74_/_0.7)]">
          <Scale className="size-5" aria-hidden />
        </span>
        {!mini && (
          <span className="min-w-0">
            <span className="block truncate font-serif text-[1.05rem] font-semibold leading-tight text-white">{firm}</span>
            <span className="block truncate text-[0.68rem] uppercase tracking-[0.14em] text-gold-soft/80">
              {settings.advocate_name || "Practice manager"}
            </span>
          </span>
        )}
      </Link>
      {!mini && <div className="mb-2 px-3 text-[0.66rem] font-semibold uppercase tracking-[0.16em] text-white/35">Workspace</div>}
      <div className="-mx-1 flex flex-1 flex-col gap-1 overflow-y-auto px-1">
        {!canMenu("today") && canMenu("masters") && <MastersNav pathname={pathname} collapsed={mini} />}
        {items.map((n) => (
          <div key={n.href} className="contents">
            <NavLink {...n} collapsed={mini} active={isActive(n.href)} />
            {n.href === "/" && canMenu("masters") && <MastersNav pathname={pathname} collapsed={mini} />}
          </div>
        ))}
      </div>
      {!mini && (
        <div className="mt-4 rounded-xl border border-gold/20 bg-gradient-to-br from-gold/15 to-transparent p-3">
          <div className="text-xs font-semibold text-gold-soft">Chamber diary</div>
          <div className="mt-0.5 text-[0.72rem] leading-snug text-white/55">Cases, hearings, drafts and fees in one place.</div>
        </div>
      )}
    </nav>
  );

  return (
    <div className={cx("min-h-screen transition-[padding] duration-200", collapsed ? "lg:pl-[84px]" : "lg:pl-64")}>
      <aside
        className={cx(
          "night-gradient fixed inset-y-0 left-0 z-30 hidden border-r border-night-line transition-[width] duration-200 lg:block no-print",
          collapsed ? "w-[84px]" : "w-64",
        )}
      >
        {sidebar(collapsed)}
        <button
          onClick={toggleCollapsed}
          className="absolute -right-3 top-8 grid size-6 place-items-center rounded-full border border-rule bg-surface text-ink-soft shadow-md transition-colors hover:border-navy hover:text-navy"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <ChevronsRight className="size-3.5" /> : <ChevronsLeft className="size-3.5" />}
        </button>
      </aside>
      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden no-print">
          <div className="absolute inset-0 bg-night/60 backdrop-blur-sm" onClick={() => setDrawer(false)} />
          <aside className="night-gradient absolute inset-y-0 left-0 w-64 shadow-2xl">
            <button className="absolute right-2 top-3 rounded p-1.5 text-white/60 hover:text-white" onClick={() => setDrawer(false)} aria-label="Close menu">
              <X className="size-5" />
            </button>
            {sidebar(false)}
          </aside>
        </div>
      )}
      <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-rule/80 bg-surface/80 px-4 py-2.5 backdrop-blur-md sm:px-6 no-print">
        <button className="rounded p-1.5 text-ink-soft lg:hidden" onClick={() => setDrawer(true)} aria-label="Open menu">
          <Menu className="size-5" />
        </button>
        <QuickSearch />
        <div className="ml-auto flex items-center gap-1">
          <Link
            href="/settings"
            aria-current={isActive("/settings") ? "page" : undefined}
            className={cx(
              "rounded-full p-2 hover:bg-navy-wash hover:text-navy",
              isActive("/settings") ? "bg-navy-wash text-navy" : "text-ink-soft",
            )}
            aria-label="Settings"
            title="Settings"
          >
            <SettingsIcon className="size-5" aria-hidden />
          </Link>
          <Bell_ />
          <div className="ml-2 flex items-center gap-2.5 border-l border-rule pl-3">
            <span
              className="brand-gradient grid size-9 shrink-0 place-items-center rounded-full text-sm font-semibold text-white ring-2 ring-gold/60 ring-offset-2 ring-offset-surface"
              aria-hidden
            >
              {initials || "?"}
            </span>
            <div className="hidden min-w-0 sm:block">
              <div className="max-w-[160px] truncate text-sm font-semibold leading-tight text-ink">{me.user.name}</div>
              <div className="text-xs capitalize text-muted">{me.user.role}</div>
            </div>
            <button onClick={logout} className="rounded-full p-2 text-muted hover:bg-tape-wash hover:text-tape" aria-label="Sign out" title="Sign out">
              <LogOut className="size-[18px]" />
            </button>
          </div>
        </div>
      </div>
      <main className="mx-auto max-w-[1240px] px-4 py-6 sm:px-6 lg:py-8">{blocked ? <NoAccess /> : children}</main>
      {me.user.must_change_password && <ForcePasswordChange me={me} />}
    </div>
  );
}
