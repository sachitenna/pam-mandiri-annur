"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import {
  LayoutDashboard,
  Users,
  ContactRound,
  Gauge,
  Calculator,
  Receipt,
  Wallet,
  Banknote,
  MessageSquareWarning,
  Wrench,
  Package,
  ChartNoAxesCombined,
  Bell,
  Search,
  Settings,
  ScrollText,
  Menu,
  X,
  LogOut,
  ChevronDown,
  ChevronLeft,
  Droplets,
  PanelLeftClose,
  PanelLeftOpen,
  MessageCircle,
  History,
} from "lucide-react";
import type { NavItem } from "@/lib/rbac";
import { logoutAction } from "@/app/actions/auth";
import { cx } from "./ui";

const ICONS: Record<string, ComponentType<{ size?: number; className?: string; strokeWidth?: number }>> = {
  LayoutDashboard,
  Users,
  IdCard: ContactRound,
  ContactRound,
  Gauge,
  Calculator,
  Receipt,
  ReceiptText: Receipt,
  FileText: Receipt,
  Wallet,
  Banknote,
  MessageSquareWarning,
  Wrench,
  Package,
  ChartNoAxesCombined,
  BarChart3: ChartNoAxesCombined,
  Bell,
  Settings,
  ScrollText,
  MessageCircle,
  History,
};

function useClickOutside<T extends HTMLElement>(onClose: () => void) {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [onClose]);
  return ref;
}

function Brand({ orgName, collapsed }: { orgName: string; collapsed: boolean }) {
  return (
    <Link
      href="/dashboard"
      className={cx(
        "flex items-center gap-3 overflow-hidden rounded-xl px-1 py-1 transition hover:bg-ink-50/70",
        collapsed && "justify-center"
      )}
      title={orgName}
    >
      <span className="relative grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-ink-900 via-ink-800 to-aqua-600 text-white shadow-[0_2px_8px_rgba(18,59,80,0.25)]">
        <Droplets size={18} strokeWidth={2} />
      </span>
      {!collapsed && (
        <span className="min-w-0">
          <span className="block truncate text-[13px] leading-tight font-semibold tracking-tight text-ink-950">
            {orgName}
          </span>
          <span className="block truncate text-[10px] tracking-[0.1em] text-ink-400 uppercase">
            Sistem Informasi Manajemen
          </span>
        </span>
      )}
    </Link>
  );
}

function NavList({
  items,
  collapsed,
  onNavigate,
}: {
  items: NavItem[];
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  return (
    <nav className="flex flex-col gap-0.5" aria-label="Navigasi utama">
      {items.map((item) => {
        const Icon = ICONS[item.icon] ?? LayoutDashboard;
        const active =
          pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(`${item.href}/`));
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            title={collapsed ? item.label : undefined}
            aria-current={active ? "page" : undefined}
            className={cx(
              "group relative flex min-h-11 items-center gap-3 rounded-xl py-2.5 text-[13px] transition duration-150 lg:min-h-0 lg:py-2",
              collapsed ? "justify-center px-0" : "px-3",
              active
                ? "bg-aqua-50 font-semibold text-aqua-700"
                : "font-medium text-ink-600 hover:bg-ink-50 hover:text-ink-900"
            )}
          >
            <span
              className={cx(
                "absolute left-0 h-5 w-[3px] rounded-full bg-aqua-600 transition-opacity",
                active ? "opacity-100" : "opacity-0"
              )}
              aria-hidden
            />
            <Icon
              size={18}
              strokeWidth={active ? 2.1 : 1.8}
              className={cx("shrink-0 transition-colors", active ? "text-aqua-600" : "text-ink-400 group-hover:text-ink-600")}
            />
            {!collapsed && <span className="truncate">{item.label}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

function Breadcrumb({ items }: { items: NavItem[] }) {
  const pathname = usePathname();
  const match = items
    .filter((i) => pathname === i.href || pathname.startsWith(`${i.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0];
  const rest = match ? pathname.slice(match.href.length).split("/").filter(Boolean) : [];
  const label = (s: string) =>
    s.length > 18 ? `${s.slice(0, 8)}…` : s.replace(/-/g, " ").replace(/^\w/, (c) => c.toUpperCase());

  return (
    <nav className="hidden min-w-0 items-center gap-1.5 text-[13px] md:flex" aria-label="Breadcrumb">
      <Link href="/dashboard" className="text-ink-400 transition hover:text-ink-700">
        Beranda
      </Link>
      {match && (
        <>
          <ChevronLeft size={13} className="rotate-180 text-ink-300" />
          <Link
            href={match.href}
            className={cx("truncate", rest.length ? "text-ink-400 hover:text-ink-700" : "font-medium text-ink-900")}
          >
            {match.label}
          </Link>
        </>
      )}
      {rest.map((seg, i) => (
        <span key={`${seg}-${i}`} className="flex min-w-0 items-center gap-1.5">
          <ChevronLeft size={13} className="rotate-180 text-ink-300" />
          <span className={cx("truncate", i === rest.length - 1 ? "font-medium text-ink-900" : "text-ink-400")}>
            {label(seg)}
          </span>
        </span>
      ))}
    </nav>
  );
}

function ProfileMenu({
  userName,
  userEmail,
  roleLabel,
}: {
  userName: string;
  userEmail: string;
  roleLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useClickOutside<HTMLDivElement>(() => setOpen(false));
  const initials = userName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex min-h-10 items-center gap-2 rounded-xl border border-transparent py-1 pr-2 pl-1 transition hover:border-[var(--border)] hover:bg-ink-50"
      >
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-ink-900 text-[11px] font-semibold text-white">
          {initials || "PA"}
        </span>
        <span className="hidden min-w-0 text-left sm:block">
          <span className="block truncate text-[13px] leading-tight font-medium text-ink-900">{userName}</span>
          <span className="block truncate text-[10px] tracking-wide text-ink-400 uppercase">{roleLabel}</span>
        </span>
        <ChevronDown size={14} className={cx("text-ink-400 transition", open && "rotate-180")} />
      </button>

      {open && (
        <div
          role="menu"
          className="animate-[var(--animate-pop)] absolute right-0 z-50 mt-2 w-60 overflow-hidden rounded-xl border border-[var(--border)] bg-white shadow-[var(--shadow-pop)]"
        >
          <div className="border-b border-[var(--border)] px-4 py-3">
            <p className="truncate text-sm font-semibold text-ink-950">{userName}</p>
            <p className="truncate text-xs text-[var(--muted)]">{userEmail}</p>
            <p className="mt-1.5 inline-flex rounded-full bg-aqua-50 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-aqua-700 uppercase">
              {roleLabel}
            </p>
          </div>
          <form action={logoutAction} className="p-1.5">
            <button
              type="submit"
              role="menuitem"
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium text-bad-600 transition hover:bg-bad-100/60"
            >
              <LogOut size={15} /> Keluar
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

export function AppShell({
  items,
  orgName,
  roleLabel,
  userName,
  userEmail,
  notifCount = 0,
  children,
}: {
  items: NavItem[];
  orgName: string;
  roleLabel: string;
  userName: string;
  userEmail: string;
  notifCount?: number;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const pathname = usePathname();

  const current = items
    .filter((i) => pathname === i.href || pathname.startsWith(`${i.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0];

  useEffect(() => {
    // Preferensi sidebar hanya ada di localStorage, jadi baru bisa dibaca setelah hidrasi.
    const saved = window.localStorage.getItem("pam.sidebar.collapsed");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (saved === "1") setCollapsed(true);
  }, []);

  useEffect(() => {
    // Drawer mobile harus menutup setiap kali rute berubah (sinkronisasi dengan router).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDrawer(false);
  }, [pathname]);

  useEffect(() => {
    document.body.style.overflow = drawer ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [drawer]);

  useEffect(() => {
    if (!drawer) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setDrawer(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawer]);

  function toggleCollapse() {
    setCollapsed((v) => {
      window.localStorage.setItem("pam.sidebar.collapsed", v ? "0" : "1");
      return !v;
    });
  }

  return (
    <div className="flex min-h-screen bg-[var(--bg)]">
      {/* Sidebar desktop */}
      <aside
        className={cx(
          "no-print sticky top-0 hidden h-screen shrink-0 flex-col border-r border-[var(--border)] bg-white transition-[width] duration-200 lg:flex",
          collapsed ? "w-[76px]" : "w-[264px]"
        )}
      >
        <div className={cx("px-3 pt-4 pb-3", collapsed && "px-2")}>
          <Brand orgName={orgName} collapsed={collapsed} />
        </div>
        <div className="flex-1 overflow-y-auto px-2.5 pb-4">
          <NavList items={items} collapsed={collapsed} />
        </div>
        <div className="border-t border-[var(--border)] p-2.5">
          <button
            type="button"
            onClick={toggleCollapse}
            className={cx(
              "flex w-full items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium text-ink-500 transition hover:bg-ink-50 hover:text-ink-800",
              collapsed && "justify-center px-0"
            )}
            aria-label={collapsed ? "Lebarkan sidebar" : "Sempitkan sidebar"}
          >
            {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
            {!collapsed && <span>Ciutkan</span>}
          </button>
        </div>
      </aside>

      {/* Drawer mobile */}
      {drawer && (
        <div className="no-print fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu navigasi">
          <div
            className="animate-[var(--animate-fade-in)] absolute inset-0 bg-ink-950/45 backdrop-blur-[2px]"
            onClick={() => setDrawer(false)}
            aria-hidden
          />
          <aside className="animate-[var(--animate-slide-in)] safe-top safe-bottom relative flex h-full w-[280px] max-w-[86vw] flex-col border-r border-[var(--border)] bg-white shadow-[var(--shadow-pop)]">
            <div className="flex items-center justify-between gap-2 px-3 pt-4 pb-3">
              <Brand orgName={orgName} collapsed={false} />
              <button
                type="button"
                onClick={() => setDrawer(false)}
                aria-label="Tutup menu"
                className="grid size-10 shrink-0 place-items-center rounded-lg text-ink-500 transition hover:bg-ink-50"
              >
                <X size={20} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-2.5 pb-6">
              <NavList items={items} collapsed={false} onNavigate={() => setDrawer(false)} />
            </div>
            <div className="border-t border-[var(--border)] px-4 py-3">
              <p className="truncate text-[13px] font-semibold text-ink-900">{userName}</p>
              <p className="truncate text-[11px] text-[var(--muted)]">{roleLabel}</p>
              <form action={logoutAction} className="mt-2">
                <button
                  type="submit"
                  className="flex min-h-11 w-full items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-white px-3 text-[13px] font-medium text-bad-600 transition hover:bg-bad-100/60"
                >
                  <LogOut size={15} /> Keluar
                </button>
              </form>
            </div>
          </aside>
        </div>
      )}

      {/* Kolom konten */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print safe-top sticky top-0 z-30 flex min-h-16 items-center gap-2 border-b border-[var(--border)] bg-white/85 px-3 backdrop-blur-md sm:gap-3 sm:px-4 lg:px-6">
          <button
            type="button"
            onClick={() => setDrawer(true)}
            aria-label="Buka menu"
            className="grid size-10 shrink-0 place-items-center rounded-xl border border-[var(--border)] text-ink-600 transition hover:bg-ink-50 lg:hidden"
          >
            <Menu size={19} />
          </button>
          <button
            type="button"
            onClick={toggleCollapse}
            aria-label="Ciutkan sidebar"
            className="hidden size-9 place-items-center rounded-xl border border-[var(--border)] text-ink-600 transition hover:bg-ink-50 lg:grid"
          >
            <Menu size={17} />
          </button>

          <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink-950 md:hidden">
            {current?.label ?? "PAM Mandiri Annur"}
          </span>

          <Breadcrumb items={items} />
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <form action="/pelanggan" role="search" className="mr-1.5 hidden items-center gap-2 rounded-xl border border-[var(--border)] bg-white px-2.5 py-1.5 transition focus-within:border-aqua-500 focus-within:ring-3 focus-within:ring-aqua-100 md:flex">
              <Search size={15} className="shrink-0 text-ink-400" aria-hidden />
              <input
                type="search"
                name="q"
                placeholder="Cari pelanggan…"
                aria-label="Cari pelanggan"
                className="w-36 bg-transparent text-[13px] text-ink-900 placeholder:text-ink-400 focus:outline-none xl:w-48"
              />
            </form>
            <Link
              href="/notifikasi"
              aria-label="Notifikasi"
              className="relative grid size-10 place-items-center rounded-xl border border-[var(--border)] text-ink-600 transition hover:bg-ink-50 hover:text-ink-900 sm:size-9"
            >
              <Bell size={17} />
              {notifCount > 0 && (
                <span className="absolute -top-1 -right-1 grid min-w-4 place-items-center rounded-full bg-bad-500 px-1 text-[10px] leading-4 font-semibold text-white">
                  {notifCount > 9 ? "9+" : notifCount}
                </span>
              )}
            </Link>
            <span className="mx-1 hidden h-6 w-px bg-[var(--border)] sm:block" aria-hidden />
            <ProfileMenu userName={userName} userEmail={userEmail} roleLabel={roleLabel} />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-3 py-4 sm:px-4 sm:py-6 lg:px-6 lg:py-7">{children}</main>

        <footer className="no-print safe-bottom border-t border-[var(--border)] px-4 py-3 text-[11px] text-ink-400 lg:px-6">
          {orgName} · Sistem Informasi Manajemen Air
        </footer>
      </div>
    </div>
  );
}
