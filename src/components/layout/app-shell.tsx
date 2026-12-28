"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Anchor,
  Bell,
  BookOpen,
  CalendarRange,
  ClipboardCheck,
  CloudSun,
  Droplets,
  History,
  FileCheck2,
  Fuel,
  LayoutDashboard,
  ListTodo,
  LogOut,
  Menu,
  ScrollText,
  Settings,
  Ship,
  Wrench,
} from "lucide-react";
import { logoutAction } from "@/actions/auth";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { normalizeTextSize, ROLE_LABELS, type RoleKey } from "@/lib/constants";
import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";

export type ShellUser = {
  id: string;
  name: string;
  email: string;
  role: string;
  department: string | null;
  textSize?: string;
};

const TEXT_SIZE_CLASS = {
  Small: "vp-text-small",
  Normal: "vp-text-normal",
  Large: "vp-text-large",
} as const;

const NAV_GROUPS = [
  {
    label: "Overview",
    items: [{ href: "/", label: "Dashboard", icon: LayoutDashboard }],
  },
  {
    label: "Fleet Operations",
    items: [
      { href: "/tasks", label: "Tasks", icon: ListTodo },
      { href: "/vessels", label: "Vessels", icon: Ship },
      { href: "/certificates", label: "Certificates", icon: FileCheck2 },
      { href: "/maintenance", label: "Defects & Maintenance", icon: Wrench },
      { href: "/drydock", label: "Drydock", icon: CalendarRange },
      { href: "/drydock/history", label: "Drydock History", icon: History },
      { href: "/audits", label: "Audits & NCRs", icon: ClipboardCheck },
      { href: "/opex", label: "OPEX & Fuel", icon: Fuel },
      { href: "/bunkering", label: "Bunkering Logs", icon: Droplets },
    ],
  },
  {
    label: "Weather",
    items: [{ href: "/weather", label: "Weather Map", icon: CloudSun }],
  },
  {
    label: "Administration",
    items: [
      { href: "/guide", label: "User Guide", icon: BookOpen },
      { href: "/audit-log", label: "Audit Log", icon: ScrollText },
      { href: "/settings", label: "Settings", icon: Settings },
    ],
  },
] as const;

function UnreadBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="absolute -top-1 -right-1 flex min-w-[1.125rem] items-center justify-center rounded-full bg-red-500 px-1 text-[.6875rem] leading-4 font-semibold text-white ring-2 ring-[#0c2140]">
      {count > 99 ? "99+" : count}
    </span>
  );
}

function SidebarContent({
  pathname,
  user,
  companyName,
  unreadCount,
  onNavigate,
}: {
  pathname: string;
  user: ShellUser;
  companyName: string;
  unreadCount: number;
  onNavigate?: () => void;
}) {
  const roleLabel = ROLE_LABELS[user.role as RoleKey] ?? user.role;

  return (
    <div className="flex h-full flex-col bg-[#0c2140] text-slate-200">
      <div className="flex items-center gap-3 px-5 pt-6 pb-4">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-teal-300 to-cyan-500 text-[#0b1f3a] shadow-lg shadow-cyan-500/20">
          <Anchor className="size-5" />
        </div>
        <div className="min-w-0">
          <div className="text-[1.0625rem] leading-tight font-semibold tracking-tight text-white">VesselPortal</div>
          <div className="truncate text-[.75rem] font-medium tracking-wide text-sky-200/55 uppercase">
            {companyName}
          </div>
        </div>
      </div>

      <nav className="vp-scrollbar-thin flex-1 overflow-y-auto px-3 pb-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <div className="px-3 pt-5 pb-1.5 text-[.6875rem] font-semibold tracking-[0.15em] text-slate-400/70 uppercase">
              {group.label}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const active =
                  item.href === "/"
                    ? pathname === "/"
                    : pathname === item.href || pathname.startsWith(item.href + "/");
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onNavigate}
                    className={cn(
                      "group flex items-center gap-3 rounded-lg px-3 py-2 text-[.9688rem] font-medium transition-colors",
                      active
                        ? "bg-white/10 text-white shadow-sm ring-1 ring-white/10"
                        : "text-slate-300/80 hover:bg-white/[0.06] hover:text-white",
                    )}
                  >
                    <item.icon
                      className={cn(
                        "size-[18px] shrink-0",
                        active ? "text-teal-300" : "text-slate-400/80 group-hover:text-slate-200",
                      )}
                    />
                    <span className="truncate">{item.label}</span>
                    {active && <span className="ml-auto size-1.5 rounded-full bg-teal-300" />}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-white/10 p-3">
        <div className="flex items-center gap-3 rounded-lg px-2 py-2">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-teal-400/15 text-xs font-semibold text-teal-200 ring-1 ring-teal-300/25">
            {initials(user.name)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[.875rem] font-medium text-white">{user.name}</div>
            <div className="truncate text-[.75rem] text-sky-200/55">
              {roleLabel}
              {user.department ? ` · ${user.department}` : ""}
            </div>
          </div>
          <Link
            href="/notifications"
            title={unreadCount > 0 ? `${unreadCount} unread notification(s)` : "Notifications"}
            aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : "Notifications"}
            className="relative rounded-md p-2 text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
          >
            <Bell className="size-4" />
            <UnreadBadge count={unreadCount} />
          </Link>
          <form action={logoutAction}>
            <button
              type="submit"
              title="Sign out"
              aria-label="Sign out"
              className="rounded-md p-2 text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
            >
              <LogOut className="size-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

export function AppShell({
  user,
  companyName,
  unreadCount = 0,
  children,
}: {
  user: ShellUser;
  companyName: string;
  unreadCount?: number;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const textSize = normalizeTextSize(user.textSize);

  return (
    <div
      className={cn("min-h-screen", TEXT_SIZE_CLASS[textSize])}
      data-text-size={textSize.toLowerCase()}
    >
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 lg:block">
        <SidebarContent pathname={pathname} user={user} companyName={companyName} unreadCount={unreadCount} />
      </aside>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-white/90 px-4 backdrop-blur lg:hidden">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
            className="rounded-lg p-2 text-slate-600 hover:bg-muted"
          >
            <Menu className="size-5" />
          </button>
          <div className="flex items-center gap-2">
            <div className="flex size-7 items-center justify-center rounded-lg bg-[#0c2140] text-teal-300">
              <Anchor className="size-3.5" />
            </div>
            <span className="text-sm font-semibold">VesselPortal</span>
          </div>
          <Link
            href="/notifications"
            aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : "Notifications"}
            className="relative ml-auto rounded-lg p-2 text-slate-600 hover:bg-muted"
          >
            <Bell className="size-5" />
            <span className={unreadCount > 0 ? "" : "hidden"}>
              <span className="absolute -top-0.5 -right-0.5 flex min-w-[1.125rem] items-center justify-center rounded-full bg-red-500 px-1 text-[.6875rem] leading-4 font-semibold text-white ring-2 ring-white">
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            </span>
          </Link>
        </header>

        <main className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent
          side="left"
          showCloseButton={false}
          className="w-72 border-0 bg-[#0c2140] p-0 text-slate-200 sm:max-w-xs"
        >
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <SidebarContent
            pathname={pathname}
            user={user}
            companyName={companyName}
            unreadCount={unreadCount}
            onNavigate={() => setMobileOpen(false)}
          />
        </SheetContent>
      </Sheet>
    </div>
  );
}
