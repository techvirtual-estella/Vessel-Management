"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Bell,
  BellOff,
  Check,
  CheckCheck,
  ClipboardList,
  ListTodo,
  Mail,
  Settings,
  Trash2,
} from "lucide-react";
import {
  deleteNotificationAction,
  markAllNotificationsReadAction,
  markNotificationReadAction,
} from "@/actions/notifications";
import { EmptyState } from "@/components/shared/empty-state";
import { useAction } from "@/components/shared/use-action";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatDateTime, timeAgo } from "@/lib/dates";

export type NotificationItem = {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  href: string | null;
  createdAt: string;
  readAt: string | null;
};

const KIND_ICON: Record<string, typeof Bell> = {
  ASSIGNMENT: ClipboardList,
  DIGEST: Mail,
  TASK: ListTodo,
  SYSTEM: Settings,
};

export function NotificationsClient({
  items,
  unreadCount,
}: {
  items: NotificationItem[];
  unreadCount: number;
}) {
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const { busy, run } = useAction();
  const visible = filter === "unread" ? items.filter((n) => !n.readAt) : items;

  async function markRead(id: string, silent = false) {
    await run(() => markNotificationReadAction(id), { silent, successMessage: "Marked as read." });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setFilter("all")}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
              filter === "all" ? "bg-[#0c2140] text-white" : "text-slate-600 hover:bg-slate-100",
            )}
          >
            All ({items.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter("unread")}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
              filter === "unread" ? "bg-[#0c2140] text-white" : "text-slate-600 hover:bg-slate-100",
            )}
          >
            Unread ({unreadCount})
          </button>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy || unreadCount === 0}
          onClick={() => run(() => markAllNotificationsReadAction())}
        >
          <CheckCheck className="size-4" />
          Mark all as read
        </Button>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={BellOff}
          title={filter === "unread" ? "No unread notifications" : "No notifications yet"}
          description={
            filter === "unread"
              ? "You're all caught up. Switch to All to review earlier notifications."
              : "When you are assigned a certificate, work order, NCR, job order or task — or when the daily digest finds items assigned to you — they will appear here."
          }
        />
      ) : (
        <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          {visible.map((item) => {
            const Icon = KIND_ICON[item.kind] ?? Bell;
            const unread = !item.readAt;
            return (
              <li
                key={item.id}
                id={`notification-${item.id}`}
                className={cn(
                  "flex flex-wrap items-start gap-3 px-4 py-3.5 transition-colors sm:px-5",
                  unread ? "bg-teal-50/50" : "hover:bg-slate-50/60",
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset",
                    unread
                      ? "bg-teal-100 text-teal-700 ring-teal-600/20"
                      : "bg-slate-100 text-slate-500 ring-slate-500/15",
                  )}
                >
                  <Icon className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {item.href ? (
                      <Link
                        href={item.href}
                        onClick={() => {
                          if (unread) void markRead(item.id, true);
                        }}
                        className={cn(
                          "text-[1.0625rem] leading-snug hover:underline",
                          unread ? "font-semibold text-slate-900" : "font-medium text-slate-700",
                        )}
                      >
                        {item.title}
                      </Link>
                    ) : (
                      <span className={cn("text-[1.0625rem] leading-snug", unread ? "font-semibold text-slate-900" : "font-medium text-slate-700")}>
                        {item.title}
                      </span>
                    )}
                    {unread ? <span className="size-2 rounded-full bg-teal-500" aria-label="Unread" /> : null}
                  </div>
                  {item.body ? <p className="mt-1 text-sm leading-relaxed text-slate-600">{item.body}</p> : null}
                  <div className="mt-1.5 text-xs text-slate-400" title={formatDateTime(item.createdAt)}>
                    {timeAgo(new Date(item.createdAt))} · {formatDateTime(item.createdAt)}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {item.href ? (
                    <Button asChild variant="ghost" size="sm">
                      <Link href={item.href}>Open</Link>
                    </Button>
                  ) : null}
                  {unread ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => markRead(item.id)}
                      title="Mark as read"
                    >
                      <Check className="size-3.5" />
                      Mark read
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={busy}
                    onClick={() => run(() => deleteNotificationAction(item.id))}
                    aria-label="Delete notification"
                    title="Delete notification"
                  >
                    <Trash2 className="size-4 text-slate-400" />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {items.length === 0 ? (
        <p className="flex items-center gap-1.5 px-1 text-xs text-slate-400">
          <BellOff className="size-3.5" /> Unread alerts also appear on the bell icon in the sidebar.
        </p>
      ) : null}
    </div>
  );
}
