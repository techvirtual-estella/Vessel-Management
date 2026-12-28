import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { ChevronLeft, ChevronRight, ScrollText, Search, ShieldCheck, X } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { ROLE_LABELS, type RoleKey } from "@/lib/constants";
import { formatDate, formatDateTime, timeAgo } from "@/lib/dates";
import { humanizeKey, initials } from "@/lib/format";
import { EmptyState } from "@/components/shared/empty-state";
import { ExportButtons, type ExportPayload } from "@/components/shared/export-buttons";
import { PageHeader } from "@/components/shared/page-header";
import { SelectNative } from "@/components/shared/select-native";
import { Pill, type Tone } from "@/components/shared/badges";

export const metadata = { title: "Audit Log" };
export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

const TABLE_LABELS: Record<string, string> = {
  users: "Users",
  vessels: "Vessels",
  certificates: "Certificates",
  equipment: "Equipment",
  defects_work_orders: "Work orders",
  audits_ncrs: "Audits & NCRs",
  safety_drills: "Safety drills",
  fuel_opex_logs: "OPEX & fuel",
  settings: "Settings",
  digest_runs: "Expiry digest",
  tasks: "Tasks",
};

const ACTION_LABELS: Record<string, string> = {
  LOGIN: "Signed in",
  LOGOUT: "Signed out",
  VESSEL_CREATED: "Vessel added",
  VESSEL_UPDATED: "Vessel updated",
  VESSEL_STATUS_CHANGED: "Vessel status changed",
  CERTIFICATE_CREATED: "Certificate added",
  CERTIFICATE_RENEWED: "Certificate renewed",
  CERTIFICATE_UPDATED: "Certificate updated",
  CERTIFICATE_ARCHIVED: "Certificate archived",
  EQUIPMENT_CREATED: "Equipment added",
  EQUIPMENT_UPDATED: "Equipment updated",
  EQUIPMENT_DELETED: "Equipment deleted",
  WORK_ORDER_CREATED: "Work order raised",
  WORK_ORDER_UPDATED: "Work order updated",
  WORK_ORDER_SUBMITTED: "Work order submitted",
  WORK_ORDER_WITHDRAWN: "Work order withdrawn",
  WORK_ORDER_APPROVED: "Work order approved",
  WORK_ORDER_REJECTED: "Work order rejected",
  WORK_ORDER_CLOSED: "Work order closed",
  WORK_ORDER_REOPENED: "Work order reopened",
  NCR_CREATED: "NCR logged",
  NCR_UPDATED: "NCR updated",
  NCR_STATUS_CHANGED: "NCR status changed",
  NCR_CLOSED: "NCR closed",
  NCR_EVIDENCE_UPLOADED: "NCR evidence uploaded",
  NCR_EVIDENCE_REMOVED: "NCR evidence removed",
  DRILL_LOGGED: "Drill logged",
  DRILL_DELETED: "Drill log deleted",
  OPEX_CREATED: "OPEX entry recorded",
  OPEX_UPDATED: "OPEX entry updated",
  OPEX_DELETED: "OPEX entry deleted",
  OPEX_IMPORTED: "OPEX CSV imported",
  DRYDOCK_CREATED: "Drydock job scheduled",
  DRYDOCK_UPDATED: "Drydock job updated",
  DRYDOCK_DELETED: "Drydock job deleted",
  DRYDOCK_PLAN_SUBMITTED: "Pre-drydock plan submitted",
  DRYDOCK_PLAN_APPROVED: "Pre-drydock plan approved",
  DRYDOCK_PLAN_REVISION_REQUESTED: "Pre-drydock plan revision requested",
  DRYDOCK_PLAN_REVISION_STARTED: "Pre-drydock plan revision started",
  DRYDOCK_RELEASED: "Vessel released from drydock",
  JOB_ORDER_CREATED: "Job order added",
  JOB_ORDER_UPDATED: "Job order updated",
  JOB_ORDER_DELETED: "Job order deleted",
  BUNKER_CREATED: "Bunker entry recorded",
  BUNKER_UPDATED: "Bunker entry updated",
  BUNKER_DELETED: "Bunker entry deleted",
  TASK_CREATED: "Task created",
  TASK_CREATED_FROM_DRILL: "Task created from drill",
  TASK_UPDATED: "Task updated",
  TASK_COMPLETED: "Task completed",
  TASK_STATUS_CHANGED: "Task status changed",
  TASK_DELETED: "Task deleted",
  TASK_AUTO_CREATED: "Renewal task auto-created",
  TASK_AUTO_UPDATED: "Renewal task synced",
  TASK_AUTO_CLOSED: "Renewal task auto-closed",
  USER_CREATED: "User created",
  USER_UPDATED: "User updated",
  PROFILE_UPDATED: "Profile updated",
  PASSWORD_CHANGED: "Password changed",
  PASSWORD_RESET_REQUESTED: "Password reset email requested",
  PASSWORD_RESET_LINK_GENERATED: "Password reset link generated",
  PASSWORD_RESET: "Password reset completed",
  SETTINGS_UPDATED: "Settings updated",
  DIGEST_RUN: "Expiry digest run",
};

function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? humanizeKey(action);
}

function actionTone(action: string): Tone {
  if (action === "LOGIN" || action === "LOGOUT") return "slate";
  if (
    action.includes("REJECT") ||
    action.includes("DELETE") ||
    action.includes("ARCHIV") ||
    action.includes("REMOVE")
  ) {
    return "red";
  }
  if (action === "WORK_ORDER_APPROVED" || action.endsWith("_CLOSED")) return "green";
  if (action.includes("CREATED") || action.includes("LOGGED") || action.includes("UPLOAD") || action.includes("IMPORT")) {
    return "teal";
  }
  if (
    action.startsWith("USER_") ||
    action === "PROFILE_UPDATED" ||
    action.startsWith("PASSWORD_") ||
    action.startsWith("SETTINGS") ||
    action.startsWith("DIGEST")
  ) {
    return "violet";
  }
  return "blue";
}

export default async function AuditLogPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  await requireUser();
  const settings = await getSettings();

  const tableFilter = one(params.table);
  const actionFilter = one(params.action);
  const userFilter = one(params.user);
  const searchQuery = one(params.q);
  const pageParam = Number(one(params.page));
  const requestedPage = Number.isFinite(pageParam) && pageParam >= 1 ? Math.floor(pageParam) : 1;

  const where: Prisma.AuditLogWhereInput = {};
  if (tableFilter) where.tableName = tableFilter;
  if (actionFilter) where.action = actionFilter;
  if (userFilter === "system") where.userId = null;
  else if (userFilter) where.userId = userFilter;
  if (searchQuery) {
    where.OR = [
      { summary: { contains: searchQuery, mode: "insensitive" } },
      { action: { contains: searchQuery, mode: "insensitive" } },
      { recordId: { contains: searchQuery, mode: "insensitive" } },
      { tableName: { contains: searchQuery, mode: "insensitive" } },
    ];
  }

  const [totalCount, filteredCount, tableGroups, actionGroups, users, firstDay] = await Promise.all([
    prisma.auditLog.count(),
    prisma.auditLog.count({ where }),
    prisma.auditLog.groupBy({ by: ["tableName"], _count: { _all: true }, orderBy: { tableName: "asc" } }),
    prisma.auditLog.groupBy({ by: ["action"], _count: { _all: true }, orderBy: { action: "asc" } }),
    prisma.user.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.auditLog.findFirst({ select: { createdAt: true }, orderBy: { createdAt: "asc" } }),
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredCount / PAGE_SIZE));
  const page = Math.min(requestedPage, totalPages);
  const skip = (page - 1) * PAGE_SIZE;

  const [entries, exportEntries] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      include: { user: { select: { name: true, role: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip,
      take: PAGE_SIZE,
    }),
    prisma.auditLog.findMany({
      where,
      include: { user: { select: { name: true, role: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 5000,
    }),
  ]);

  const hasFilters = Boolean(tableFilter || actionFilter || userFilter || searchQuery);

  const baseParams = new URLSearchParams();
  if (tableFilter) baseParams.set("table", tableFilter);
  if (actionFilter) baseParams.set("action", actionFilter);
  if (userFilter) baseParams.set("user", userFilter);
  if (searchQuery) baseParams.set("q", searchQuery);

  function hrefForPage(target: number): string {
    const p = new URLSearchParams(baseParams);
    if (target > 1) p.set("page", String(target));
    const s = p.toString();
    return `/audit-log${s ? `?${s}` : ""}`;
  }

  const exportPayload: ExportPayload = {
    filename: `audit-log-${formatDate(new Date()).replace(/ /g, "-")}`,
    title: "Audit Log Extract",
    subtitle: `${settings.companyName} · ${filteredCount} entr${filteredCount === 1 ? "y" : "ies"} matching filters${hasFilters ? "" : " (all)"} · newest ${exportEntries.length} included`,
    orientation: "landscape",
    columns: [
      { header: "Timestamp (Asia/Manila)", key: "timestamp" },
      { header: "User", key: "user" },
      { header: "Role", key: "role" },
      { header: "Action", key: "action" },
      { header: "Action Label", key: "actionLabel" },
      { header: "Table", key: "table" },
      { header: "Record ID", key: "recordId" },
      { header: "Summary", key: "summary" },
    ],
    rows: exportEntries.map((entry) => ({
      timestamp: formatDateTime(entry.createdAt),
      user: entry.user?.name ?? "System",
      role: entry.user ? (ROLE_LABELS[entry.user.role as RoleKey] ?? entry.user.role) : "",
      action: entry.action,
      actionLabel: actionLabel(entry.action),
      table: TABLE_LABELS[entry.tableName] ?? entry.tableName,
      recordId: entry.recordId,
      summary: entry.summary ?? "",
    })),
  };

  const firstIndex = filteredCount === 0 ? 0 : skip + 1;
  const lastIndex = Math.min(skip + entries.length, filteredCount);

  // Windowed page numbers: 1 … p-1, p, p+1 … last
  const pageNumbers: number[] = [];
  for (let i = 1; i <= totalPages; i++) {
    if (i === 1 || i === totalPages || Math.abs(i - page) <= 1) pageNumbers.push(i);
  }

  return (
    <div>
      <PageHeader
        title="Audit Log"
        description="Append-only trail of every sign-in, approval, upload, edit and deletion. Entries are recorded automatically by the server and cannot be edited from the portal."
        actions={<ExportButtons payload={exportPayload} />}
      />

      <div className="mb-5 grid grid-cols-2 gap-3.5 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-start justify-between gap-2">
            <span className="text-[.75rem] font-semibold tracking-[0.08em] text-slate-500 uppercase">Total entries</span>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#0c2140] text-teal-300">
              <ScrollText className="size-4" />
            </span>
          </div>
          <div className="mt-1.5 text-[1.75rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums">
            {totalCount.toLocaleString("en-PH")}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {firstDay ? `Recording since ${formatDate(firstDay.createdAt)}` : "No entries yet"}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-start justify-between gap-2">
            <span className="text-[.75rem] font-semibold tracking-[0.08em] text-slate-500 uppercase">Matching filters</span>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-600">
              <Search className="size-4" />
            </span>
          </div>
          <div className="mt-1.5 text-[1.75rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums">
            {filteredCount.toLocaleString("en-PH")}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {hasFilters ? "Filtered view · " : "Unfiltered · "}
            page {page} of {totalPages}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-start justify-between gap-2">
            <span className="text-[.75rem] font-semibold tracking-[0.08em] text-slate-500 uppercase">User accounts</span>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-violet-50 text-violet-600">
              <ShieldCheck className="size-4" />
            </span>
          </div>
          <div className="mt-1.5 text-[1.75rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums">
            {users.length}
          </div>
          <div className="mt-2 text-xs text-slate-500">Accounts that can appear as actors</div>
        </div>
        <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-start justify-between gap-2">
            <span className="text-[.75rem] font-semibold tracking-[0.08em] text-slate-500 uppercase">Distinct actions</span>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-600">
              <ScrollText className="size-4" />
            </span>
          </div>
          <div className="mt-1.5 text-[1.75rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums">
            {actionGroups.length}
          </div>
          <div className="mt-2 text-xs text-slate-500">Across {tableGroups.length} data table(s)</div>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        {/* Filters */}
        <form method="GET" action="/audit-log" className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3.5">
          <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              name="q"
              defaultValue={searchQuery}
              placeholder="Search summary, action, record ID…"
              aria-label="Search audit log"
              className="h-9 w-full rounded-lg border border-input bg-white pr-3 pl-8 text-sm shadow-xs outline-none placeholder:text-slate-400 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40"
            />
          </div>
          <SelectNative name="table" defaultValue={tableFilter} aria-label="Filter by data table" wrapperClassName="w-[170px]">
            <option value="">All data tables</option>
            {tableGroups.map((group) => (
              <option key={group.tableName} value={group.tableName}>
                {TABLE_LABELS[group.tableName] ?? group.tableName} ({group._count._all})
              </option>
            ))}
          </SelectNative>
          <SelectNative name="action" defaultValue={actionFilter} aria-label="Filter by action" wrapperClassName="w-[210px]">
            <option value="">All actions</option>
            {actionGroups.map((group) => (
              <option key={group.action} value={group.action}>
                {actionLabel(group.action)} ({group._count._all})
              </option>
            ))}
          </SelectNative>
          <SelectNative name="user" defaultValue={userFilter} aria-label="Filter by user" wrapperClassName="w-[180px]">
            <option value="">All users</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
            <option value="system">System (automated)</option>
          </SelectNative>
          <button
            type="submit"
            className="inline-flex h-9 items-center rounded-lg bg-[#0c2140] px-3 text-[.875rem] font-medium text-white transition-colors hover:bg-[#14315c]"
          >
            Apply
          </button>
          {hasFilters ? (
            <Link
              href="/audit-log"
              className="inline-flex h-9 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              <X className="size-3.5" /> Clear
            </Link>
          ) : null}
        </form>

        {entries.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={ScrollText}
              title={hasFilters ? "No audit entries match these filters" : "No audit entries recorded yet"}
              description={
                hasFilters
                  ? "Try clearing the search or widening the table, action or user filter."
                  : "Sign-ins and every change made in the portal will be recorded here automatically."
              }
              action={
                hasFilters ? (
                  <Link
                    href="/audit-log"
                    className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Clear filters
                  </Link>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-left text-[.75rem] font-semibold tracking-[0.06em] whitespace-nowrap text-slate-500 uppercase">
                  <th className="px-5 py-3">When</th>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Record</th>
                  <th className="px-5 py-3">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {entries.map((entry) => (
                  <tr key={entry.id} className="align-top transition-colors hover:bg-slate-50/60">
                    <td className="px-5 py-3.5 whitespace-nowrap">
                      <div className="text-xs font-medium text-slate-700 tabular-nums">{formatDateTime(entry.createdAt)}</div>
                      <div className="mt-0.5 text-[.75rem] text-slate-400">{timeAgo(entry.createdAt)}</div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[.6875rem] font-semibold text-slate-600 ring-1 ring-slate-200">
                          {entry.user ? initials(entry.user.name) : "SYS"}
                        </div>
                        <div className="min-w-0">
                          <div className="text-[.8438rem] font-medium whitespace-nowrap text-slate-800">
                            {entry.user?.name ?? "System"}
                          </div>
                          <div className="mt-0.5 text-[.75rem] whitespace-nowrap text-slate-400">
                            {entry.user ? (ROLE_LABELS[entry.user.role as RoleKey] ?? entry.user.role) : "Automated / scheduled"}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <Pill tone={actionTone(entry.action)}>{actionLabel(entry.action)}</Pill>
                      <div className="mt-1 font-mono text-[.7188rem] text-slate-400">{entry.action}</div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="text-xs font-medium whitespace-nowrap text-slate-700">
                        {TABLE_LABELS[entry.tableName] ?? entry.tableName}
                      </div>
                      <div className="mt-0.5 max-w-[140px] truncate font-mono text-[.7188rem] text-slate-400" title={entry.recordId}>
                        {entry.recordId}
                      </div>
                    </td>
                    <td className="max-w-[420px] px-5 py-3.5 text-[.8438rem] leading-relaxed text-slate-600">
                      {entry.summary ?? <span className="text-slate-400">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Footer + pagination */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
          <span>
            Showing {firstIndex}–{lastIndex} of {filteredCount.toLocaleString("en-PH")} entr{filteredCount === 1 ? "y" : "ies"}
            {hasFilters ? " (filtered)" : ""} · newest first
          </span>
          {totalPages > 1 ? (
            <nav className="flex items-center gap-1" aria-label="Audit log pagination">
              {page > 1 ? (
                <Link
                  href={hrefForPage(page - 1)}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  <ChevronLeft className="size-3.5" /> Previous
                </Link>
              ) : (
                <span className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-100 px-2.5 text-xs text-slate-300">
                  <ChevronLeft className="size-3.5" /> Previous
                </span>
              )}
              {pageNumbers.map((num, idx) => {
                const prev = pageNumbers[idx - 1];
                const showGap = prev !== undefined && num - prev > 1;
                return (
                  <span key={num} className="flex items-center gap-1">
                    {showGap ? <span className="px-1 text-slate-400">…</span> : null}
                    {num === page ? (
                      <span
                        aria-current="page"
                        className="inline-flex size-8 items-center justify-center rounded-lg bg-[#0c2140] text-xs font-semibold text-white tabular-nums"
                      >
                        {num}
                      </span>
                    ) : (
                      <Link
                        href={hrefForPage(num)}
                        className="inline-flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 tabular-nums hover:bg-slate-50"
                      >
                        {num}
                      </Link>
                    )}
                  </span>
                );
              })}
              {page < totalPages ? (
                <Link
                  href={hrefForPage(page + 1)}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  Next <ChevronRight className="size-3.5" />
                </Link>
              ) : (
                <span className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-100 px-2.5 text-xs text-slate-300">
                  Next <ChevronRight className="size-3.5" />
                </span>
              )}
            </nav>
          ) : null}
        </div>
      </div>

      <p className="mt-3 text-xs text-slate-500">
        Timestamps are shown in the portal timezone (Asia/Manila). Exports include up to 5,000 of the most recent
        matching entries at a time — narrow the filters for a smaller extract. CSV files open cleanly in Excel
        (UTF-8 with BOM) and include every column shown in the table.
      </p>
    </div>
  );
}
