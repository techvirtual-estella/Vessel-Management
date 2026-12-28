import Link from "next/link";
import { cn } from "@/lib/utils";

export type TabItem = { key: string; label: string; count?: number; href: string };

/** Server-rendered tab navigation driven by links (keeps filters shareable). */
export function TabNav({ tabs, current }: { tabs: TabItem[]; current: string }) {
  return (
    <div className="mb-5 inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
      {tabs.map((tab) => {
        const active = tab.key === current;
        return (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-[.875rem] font-medium transition-colors",
              active
                ? "bg-[#0c2140] text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
            )}
          >
            {tab.label}
            {typeof tab.count === "number" ? (
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[.7188rem] leading-none font-semibold tabular-nums",
                  active ? "bg-white/15 text-teal-200" : "bg-slate-100 text-slate-500",
                )}
              >
                {tab.count}
              </span>
            ) : null}
          </Link>
        );
      })}
    </div>
  );
}
