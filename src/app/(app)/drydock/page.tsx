import Link from "next/link";
import {
  Anchor,
  CalendarRange,
  CheckCircle2,
  Clock,
  Ship,
  Stamp,
  Wallet,
  Wrench,
  X,
} from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getSettings } from "@/lib/settings";
import {
  DRYDOCK_STATUSES,
  DRYDOCK_STATUS_BAR_CLASSES,
  DRYDOCK_STATUS_LABELS,
  DRYDOCK_STATUS_SOLID_CLASSES,
  type DrydockStatusKey,
} from "@/lib/constants";
import { currentYear, formatDate, formatDateTime, parseDateOnly, toIsoDate, todayIso } from "@/lib/dates";
import { formatPeso, formatPesoCompact, toNumber } from "@/lib/format";
import { DrydockStatusBadge, Pill, VesselStatusBadge } from "@/components/shared/badges";
import { EmptyState } from "@/components/shared/empty-state";
import { ExportButtons, type ExportPayload } from "@/components/shared/export-buttons";
import { PageHeader } from "@/components/shared/page-header";
import { SelectNative } from "@/components/shared/select-native";
import { cn } from "@/lib/utils";
import { DrydockDialogButton, DrydockRowActions, type DrydockJobRow } from "./drydock-dialogs";

export const metadata = { title: "Drydock" };
export const dynamic = "force-dynamic";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const DAY_MS = 86_400_000;

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

function jobSpan(job: {
  plannedStartDate: Date;
  plannedEndDate: Date;
  actualStartDate: Date | null;
  actualEndDate: Date | null;
  status: string;
}) {
  const starts = [job.plannedStartDate.getTime(), job.actualStartDate?.getTime()].filter(
    (v): v is number => typeof v === "number",
  );
  const ends = [
    job.plannedEndDate.getTime(),
    job.actualEndDate?.getTime(),
    job.actualStartDate?.getTime(),
    job.status === "IN_PROGRESS" ? parseDateOnly(todayIso()).getTime() : undefined,
  ].filter((v): v is number => typeof v === "number");
  return { start: Math.min(...starts), end: Math.max(...ends) };
}

export default async function DrydockPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const user = await requireUser();
  const settings = await getSettings();
  const canManage = can(user.role, "drydock.manage");

  const today = todayIso();
  const thisYear = currentYear();

  const yearRaw = one(params.year);
  const yearNum = Number(yearRaw);
  const year = Number.isInteger(yearNum) && yearNum >= 2000 && yearNum <= 2100 ? yearNum : thisYear;
  const vesselFilter = one(params.vessel);
  const statusRaw = one(params.status);

  const [vessels, allJobs] = await Promise.all([
    prisma.vessel.findMany({ select: { id: true, name: true, status: true }, orderBy: { name: "asc" } }),
    prisma.drydockJob.findMany({
      include: {
        vessel: { select: { id: true, name: true, status: true } },
        createdBy: { select: { name: true } },
      },
      orderBy: [{ plannedStartDate: "asc" }, { createdAt: "asc" }],
    }),
  ]);

  const vesselOptions = vessels.map((v) => ({ id: v.id, name: v.name }));
  const vesselFilterValid = vesselFilter && vessels.some((v) => v.id === vesselFilter) ? vesselFilter : "";
  const statusFilter = (DRYDOCK_STATUSES as readonly string[]).includes(statusRaw) ? (statusRaw as DrydockStatusKey) : "";

  // Year selector range: every year touched by a job, plus a window around the current year.
  const yearsSet = new Set<number>([thisYear - 1, thisYear, thisYear + 1, year]);
  for (const job of allJobs) {
    const span = jobSpan(job);
    yearsSet.add(new Date(span.start).getUTCFullYear());
    yearsSet.add(new Date(span.end).getUTCFullYear());
  }
  const yearOptions = Array.from(yearsSet).sort((a, b) => a - b);

  // ---------------------------------------------------------------------------
  // Filter: jobs whose planned/actual span overlaps the selected year
  // ---------------------------------------------------------------------------
  const yearStartMs = Date.UTC(year, 0, 1);
  const yearEndMs = Date.UTC(year + 1, 0, 1);

  const filteredJobs = allJobs.filter((job) => {
    const span = jobSpan(job);
    if (!(span.start < yearEndMs && span.end >= yearStartMs)) return false;
    if (vesselFilterValid && job.vesselId !== vesselFilterValid) return false;
    if (statusFilter && job.status !== statusFilter) return false;
    return true;
  });

  const jobsByVessel = new Map<string, typeof filteredJobs>();
  for (const job of filteredJobs) {
    const bucket = jobsByVessel.get(job.vesselId) ?? [];
    bucket.push(job);
    jobsByVessel.set(job.vesselId, bucket);
  }
  const ganttVessels = vessels.filter((v) => jobsByVessel.has(v.id));

  const activeJobs = filteredJobs.filter((j) => j.status !== "CANCELLED");
  const inProgressJobs = filteredJobs.filter((j) => j.status === "IN_PROGRESS");
  const plannedJobs = filteredJobs.filter((j) => j.status === "PLANNED");
  const completedJobs = filteredJobs.filter((j) => j.status === "COMPLETED");
  const estimatedTotal = activeJobs.reduce((sum, j) => sum + toNumber(j.estimatedCost), 0);
  const actualTotal = activeJobs.reduce((sum, j) => sum + (j.actualCost !== null ? toNumber(j.actualCost) : 0), 0);
  const actualJobsCount = activeJobs.filter((j) => j.actualCost !== null && toNumber(j.actualCost) > 0).length;

  const hasFilters = Boolean(vesselFilterValid) || Boolean(statusFilter) || year !== thisYear;
  const selectedVessel = vessels.find((v) => v.id === vesselFilterValid);

  // ---------------------------------------------------------------------------
  // Row / export data
  // ---------------------------------------------------------------------------
  const rows: DrydockJobRow[] = filteredJobs.map((job) => ({
    id: job.id,
    jobNumber: job.jobNumber,
    vesselId: job.vesselId,
    vesselName: job.vessel.name,
    yard: job.yard,
    scope: job.scope,
    status: job.status,
    plannedStartDate: toIsoDate(job.plannedStartDate),
    plannedEndDate: toIsoDate(job.plannedEndDate),
    actualStartDate: job.actualStartDate ? toIsoDate(job.actualStartDate) : "",
    actualEndDate: job.actualEndDate ? toIsoDate(job.actualEndDate) : "",
    estimatedCost: toNumber(job.estimatedCost),
    actualCost: job.actualCost !== null ? toNumber(job.actualCost) : null,
    notes: job.notes ?? "",
    postedToOpex: Boolean(job.opexLogId),
  }));

  const exportPayload: ExportPayload = {
    filename: `drydock-register-${year}`,
    title: "Drydock Register",
    subtitle: `${settings.companyName} · ${year}${selectedVessel ? ` · ${selectedVessel.name}` : " · all vessels"}${
      statusFilter ? ` · ${DRYDOCK_STATUS_LABELS[statusFilter]}` : ""
    } · ${rows.length} job${rows.length === 1 ? "" : "s"}`,
    orientation: "landscape",
    columns: [
      { header: "Job #", key: "jobNumber" },
      { header: "Vessel", key: "vessel" },
      { header: "Shipyard", key: "yard" },
      { header: "Scope", key: "scope" },
      { header: "Status", key: "status" },
      { header: "Planned Start", key: "plannedStart" },
      { header: "Planned End", key: "plannedEnd" },
      { header: "Actual Start", key: "actualStart" },
      { header: "Actual End", key: "actualEnd" },
      { header: "Estimated Cost (PHP)", key: "estimatedCost" },
      { header: "Actual Cost (PHP)", key: "actualCost" },
      { header: "Posted to OPEX", key: "opex" },
      { header: "Notes", key: "notes" },
    ],
    rows: filteredJobs.map((job) => ({
      jobNumber: job.jobNumber,
      vessel: job.vessel.name,
      yard: job.yard,
      scope: job.scope,
      status: DRYDOCK_STATUS_LABELS[job.status as DrydockStatusKey] ?? job.status,
      plannedStart: toIsoDate(job.plannedStartDate),
      plannedEnd: toIsoDate(job.plannedEndDate),
      actualStart: job.actualStartDate ? toIsoDate(job.actualStartDate) : "",
      actualEnd: job.actualEndDate ? toIsoDate(job.actualEndDate) : "",
      estimatedCost: toNumber(job.estimatedCost),
      actualCost: job.actualCost !== null ? toNumber(job.actualCost) : "",
      opex: job.opexLogId ? "Yes — auto-posted (DRYDOCK)" : "No",
      notes: job.notes ?? "",
    })),
  };

  // ---------------------------------------------------------------------------
  // Gantt helpers
  // ---------------------------------------------------------------------------
  const toPct = (ms: number) => ((ms - yearStartMs) / (yearEndMs - yearStartMs)) * 100;
  const clampPct = (n: number) => Math.max(0, Math.min(100, n));
  const barPct = (startMs: number, endMs: number) => {
    const left = clampPct(toPct(startMs));
    const right = clampPct(toPct(endMs + DAY_MS));
    return right > left ? { left, width: Math.max(right - left, 0.4) } : null;
  };
  const todayLeft = year === thisYear ? clampPct(toPct(parseDateOnly(today).getTime())) : null;

  const kpiCard = "rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]";
  const kpiLabel = "text-[11px] font-semibold tracking-[0.08em] text-slate-500 uppercase";
  const kpiValue = "mt-1.5 text-[26px] leading-none font-semibold tracking-tight text-slate-900 tabular-nums";
  const kpiSub = "mt-2 text-xs leading-relaxed text-slate-500";

  return (
    <div>
      <PageHeader
        title="Drydock"
        description="Plan and track vessel drydocking. The Gantt timeline compares planned against actual dates; actual cost posts to OPEX under the Drydock category."
        actions={
          <>
            <ExportButtons payload={exportPayload} />
            {canManage ? <DrydockDialogButton vessels={vesselOptions} /> : null}
          </>
        }
      />

      {/* Year / vessel / status filter */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <form method="GET" action="/drydock" className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500">Year</span>
          <SelectNative name="year" defaultValue={String(year)} aria-label="Timeline year" wrapperClassName="w-[96px]">
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </SelectNative>
          <span className="ml-1 text-xs font-medium text-slate-500">Vessel</span>
          <SelectNative name="vessel" defaultValue={vesselFilterValid} aria-label="Filter by vessel" wrapperClassName="w-[170px]">
            <option value="">All vessels</option>
            {vessels.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </SelectNative>
          <span className="ml-1 text-xs font-medium text-slate-500">Status</span>
          <SelectNative name="status" defaultValue={statusFilter} aria-label="Filter by status" wrapperClassName="w-[140px]">
            <option value="">All statuses</option>
            {DRYDOCK_STATUSES.map((s) => (
              <option key={s} value={s}>
                {DRYDOCK_STATUS_LABELS[s]}
              </option>
            ))}
          </SelectNative>
          <button
            type="submit"
            className="inline-flex h-9 items-center rounded-lg bg-[#0c2140] px-3 text-[13px] font-medium text-white transition-colors hover:bg-[#14315c]"
          >
            Apply
          </button>
          {hasFilters ? (
            <Link
              href="/drydock"
              className="inline-flex h-9 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              <X className="size-3.5" /> Reset
            </Link>
          ) : null}
        </form>
        <div className="text-xs text-slate-500">
          <span className="font-medium text-slate-700">{year}</span>
          {selectedVessel ? ` · ${selectedVessel.name}` : " · all vessels"}
          {statusFilter ? ` · ${DRYDOCK_STATUS_LABELS[statusFilter]}` : ""} · {rows.length} job
          {rows.length === 1 ? "" : "s"}
        </div>
      </div>

      {/* KPI strip */}
      <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
        <div className={kpiCard}>
          <div className="flex items-start justify-between gap-2">
            <span className={kpiLabel}>Jobs in {year}</span>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#0c2140] text-teal-300">
              <Anchor className="size-4" />
            </span>
          </div>
          <div className={kpiValue}>{filteredJobs.length}</div>
          <div className={kpiSub}>
            {plannedJobs.length} planned · {completedJobs.length} completed
          </div>
        </div>

        <div className={kpiCard}>
          <div className="flex items-start justify-between gap-2">
            <span className={kpiLabel}>In drydock now</span>
            <span
              className={cn(
                "flex size-8 shrink-0 items-center justify-center rounded-lg",
                inProgressJobs.length > 0 ? "bg-blue-50 text-blue-600" : "bg-emerald-50 text-emerald-600",
              )}
            >
              {inProgressJobs.length > 0 ? <Wrench className="size-4" /> : <CheckCircle2 className="size-4" />}
            </span>
          </div>
          <div className={kpiValue}>{inProgressJobs.length}</div>
          <div className={kpiSub}>
            {inProgressJobs.length > 0
              ? inProgressJobs.map((j) => `${j.vessel.name} (${j.jobNumber})`).join(" · ")
              : "No vessel currently in drydock"}
          </div>
        </div>

        <div className={kpiCard}>
          <div className="flex items-start justify-between gap-2">
            <span className={kpiLabel}>Estimated cost</span>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-violet-50 text-violet-600">
              <Wallet className="size-4" />
            </span>
          </div>
          <div className={kpiValue} title={formatPeso(estimatedTotal)}>
            {formatPesoCompact(estimatedTotal)}
          </div>
          <div className={kpiSub}>Excludes cancelled jobs · {activeJobs.length} active job(s)</div>
        </div>

        <div className={kpiCard}>
          <div className="flex items-start justify-between gap-2">
            <span className={kpiLabel}>Actual cost</span>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-600">
              <Stamp className="size-4" />
            </span>
          </div>
          <div className={kpiValue} title={formatPeso(actualTotal)}>
            {formatPesoCompact(actualTotal)}
          </div>
          <div className={kpiSub}>
            {actualJobsCount} job(s) with actual cost · auto-posted to OPEX (Drydock)
          </div>
        </div>
      </div>

      {/* Gantt timeline */}
      <section className="mt-5 overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <CalendarRange className="size-4 text-teal-700" /> Drydock timeline — {year}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              One lane per job, grouped by vessel. Light bars are planned dates; solid bars are actual dates (in-progress
              jobs extend to today).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-6 rounded-sm bg-teal-100 ring-1 ring-teal-400" /> Planned
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-6 rounded-sm bg-blue-500" /> Actual
            </span>
            {todayLeft !== null ? (
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3.5 w-px bg-red-400" /> Today
              </span>
            ) : null}
            <span className="hidden h-4 w-px bg-slate-200 sm:inline-block" />
            {DRYDOCK_STATUSES.map((s) => (
              <span key={s} className="inline-flex items-center gap-1.5">
                <span className={cn("size-2 rounded-full", DRYDOCK_STATUS_SOLID_CLASSES[s])} />
                {DRYDOCK_STATUS_LABELS[s]}
              </span>
            ))}
          </div>
        </div>

        {ganttVessels.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Anchor}
              title={`No drydock jobs in ${year}`}
              description={
                canManage
                  ? "Schedule a drydock job with planned dates to see it on the timeline. Use the year filter to review other years."
                  : "Jobs scheduled by Fleet Managers, Technical Superintendents or System Admins appear on the timeline here."
              }
              action={canManage && vessels.length > 0 ? <DrydockDialogButton vessels={vesselOptions} /> : undefined}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <div className="min-w-[860px]">
              {/* Month header */}
              <div className="grid grid-cols-[200px_minmax(0,1fr)] border-b border-slate-200 bg-slate-50/70">
                <div className="px-4 py-2.5 text-[10px] font-semibold tracking-[0.08em] text-slate-500 uppercase">
                  Vessel / job
                </div>
                <div className="grid grid-cols-12">
                  {MONTHS.map((m) => (
                    <div
                      key={m}
                      className="border-l border-slate-200/70 px-1 py-2.5 text-center text-[10px] font-semibold tracking-wide text-slate-500 uppercase"
                    >
                      {m}
                    </div>
                  ))}
                </div>
              </div>

              {ganttVessels.map((vessel) => {
                const vesselJobs = jobsByVessel.get(vessel.id) ?? [];
                return (
                  <div key={vessel.id} className="grid grid-cols-[200px_minmax(0,1fr)] border-b border-slate-100 last:border-b-0">
                    <div className="flex flex-col justify-center gap-1.5 px-4 py-3">
                      <Link
                        href={`/vessels/${vessel.id}`}
                        className="truncate text-[13px] font-semibold text-slate-800 hover:text-teal-700 hover:underline"
                        title={vessel.name}
                      >
                        {vessel.name}
                      </Link>
                      <VesselStatusBadge status={vessel.status} />
                      <div className="text-[11px] text-slate-400">
                        {vesselJobs.length} job{vesselJobs.length === 1 ? "" : "s"}
                      </div>
                    </div>

                    <div className="relative">
                      {/* Month columns */}
                      <div className="pointer-events-none absolute inset-0 grid grid-cols-12">
                        {MONTHS.map((m) => (
                          <div key={m} className="border-l border-slate-100" />
                        ))}
                      </div>

                      {/* Today marker */}
                      {todayLeft !== null ? (
                        <div
                          className="pointer-events-none absolute inset-y-0 z-10 w-px bg-red-400/70"
                          style={{ left: `${todayLeft}%` }}
                          title={`Today — ${formatDate(today)}`}
                        />
                      ) : null}

                      <div className="relative">
                        {vesselJobs.map((job, idx) => {
                          const statusKey = job.status as DrydockStatusKey;
                          const hasActualLane = Boolean(job.actualStartDate);
                          const planned = barPct(job.plannedStartDate.getTime(), job.plannedEndDate.getTime());
                          let actual: { left: number; width: number } | null = null;
                          if (job.actualStartDate) {
                            const startIso = toIsoDate(job.actualStartDate);
                            const endIso = job.actualEndDate
                              ? toIsoDate(job.actualEndDate)
                              : job.status === "IN_PROGRESS"
                                ? today > startIso
                                  ? today
                                  : startIso
                                : startIso;
                            actual = barPct(parseDateOnly(startIso).getTime(), parseDateOnly(endIso).getTime());
                          }
                          const plannedTitle = `${job.jobNumber} · ${job.yard}\nPlanned: ${formatDate(job.plannedStartDate)} → ${formatDate(job.plannedEndDate)}\nStatus: ${DRYDOCK_STATUS_LABELS[statusKey] ?? job.status}\n${job.scope}`;
                          const actualTitle = job.actualStartDate
                            ? `${job.jobNumber} actual: ${formatDate(job.actualStartDate)} → ${job.actualEndDate ? formatDate(job.actualEndDate) : job.status === "IN_PROGRESS" ? "today (in progress)" : "open"}`
                            : undefined;
                          return (
                            <div
                              key={job.id}
                              className={cn("relative", idx > 0 && "border-t border-dashed border-slate-100")}
                              style={{ height: hasActualLane ? 54 : 30 }}
                            >
                              {planned ? (
                                <div
                                  className={cn(
                                    "absolute h-[18px] overflow-hidden rounded-md text-[10.5px] leading-[18px] font-medium whitespace-nowrap ring-1",
                                    DRYDOCK_STATUS_BAR_CLASSES[statusKey] ?? "bg-slate-100 text-slate-700 ring-slate-300",
                                    job.status === "CANCELLED" && "opacity-60 line-through",
                                  )}
                                  style={{
                                    left: `${planned.left}%`,
                                    width: `${planned.width}%`,
                                    top: hasActualLane ? 4 : 6,
                                    minWidth: 6,
                                  }}
                                  title={plannedTitle}
                                >
                                  {planned.width >= 9 ? (
                                    <span className="block truncate px-1.5">
                                      {job.jobNumber} · {job.yard}
                                    </span>
                                  ) : null}
                                </div>
                              ) : null}
                              {actual ? (
                                <div
                                  className={cn(
                                    "absolute h-[12px] rounded-sm",
                                    DRYDOCK_STATUS_SOLID_CLASSES[statusKey] ?? "bg-slate-400",
                                  )}
                                  style={{
                                    left: `${actual.left}%`,
                                    width: `${actual.width}%`,
                                    top: 27,
                                    minWidth: 4,
                                  }}
                                  title={actualTitle}
                                />
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Register table */}
      <section className="mt-5 overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Drydock register</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {year}
              {selectedVessel ? ` · ${selectedVessel.name}` : " · all vessels"}
              {statusFilter ? ` · ${DRYDOCK_STATUS_LABELS[statusFilter]}` : ""} · newest planned dates first
            </p>
          </div>
          {canManage ? (
            <DrydockDialogButton vessels={vesselOptions} variant="outline" size="sm" label="Schedule job" />
          ) : null}
        </div>

        {rows.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-slate-500">
            No drydock jobs for this filter.{" "}
            {hasFilters ? (
              <Link href="/drydock" className="font-medium text-teal-700 hover:underline">
                Reset filters
              </Link>
            ) : null}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1080px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-left text-[11px] font-semibold tracking-[0.06em] whitespace-nowrap text-slate-500 uppercase">
                  <th className="px-5 py-3">Job #</th>
                  <th className="px-4 py-3">Vessel / shipyard</th>
                  <th className="px-4 py-3">Scope</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Planned</th>
                  <th className="px-4 py-3">Actual</th>
                  <th className="px-4 py-3 text-right">Est. cost</th>
                  <th className="px-4 py-3 text-right">Actual cost</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...rows]
                  .sort((a, b) => (a.plannedStartDate < b.plannedStartDate ? 1 : -1))
                  .map((row) => {
                    const daysToStart = Math.round(
                      (parseDateOnly(row.plannedStartDate).getTime() - parseDateOnly(today).getTime()) / DAY_MS,
                    );
                    const daysToEnd = Math.round(
                      (parseDateOnly(row.plannedEndDate).getTime() - parseDateOnly(today).getTime()) / DAY_MS,
                    );
                    return (
                      <tr key={row.id} className="align-top transition-colors hover:bg-slate-50/60">
                        <td className="px-5 py-3.5 whitespace-nowrap">
                          <div className="font-mono text-xs font-semibold text-slate-800">{row.jobNumber}</div>
                          {row.notes ? (
                            <div className="mt-1 max-w-[160px] truncate text-[11px] text-slate-400" title={row.notes}>
                              {row.notes}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-4 py-3.5">
                          <Link
                            href={`/vessels/${row.vesselId}`}
                            className="text-[13px] font-medium whitespace-nowrap text-slate-700 hover:text-teal-700 hover:underline"
                          >
                            {row.vesselName}
                          </Link>
                          <div className="mt-0.5 text-xs text-slate-500">{row.yard}</div>
                        </td>
                        <td className="max-w-[300px] px-4 py-3.5">
                          <p className="line-clamp-2 text-[12.5px] leading-relaxed text-slate-600" title={row.scope}>
                            {row.scope}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <DrydockStatusBadge status={row.status} />
                        </td>
                        <td className="px-4 py-3.5 text-xs whitespace-nowrap text-slate-600 tabular-nums">
                          <div>{formatDate(row.plannedStartDate)} →</div>
                          <div>{formatDate(row.plannedEndDate)}</div>
                          {row.status === "PLANNED" ? (
                            <div className="mt-1 text-[11px] text-slate-400">
                              {daysToStart > 0 ? `starts in ${daysToStart}d` : daysToStart === 0 ? "starts today" : `${Math.abs(daysToStart)}d past planned start`}
                            </div>
                          ) : row.status === "IN_PROGRESS" ? (
                            <div className="mt-1 text-[11px] text-blue-600">
                              {daysToEnd >= 0 ? `${daysToEnd}d to planned end` : `${Math.abs(daysToEnd)}d past planned end`}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-4 py-3.5 text-xs whitespace-nowrap text-slate-600 tabular-nums">
                          {row.actualStartDate ? (
                            <>
                              <div>{formatDate(row.actualStartDate)} →</div>
                              <div>{row.actualEndDate ? formatDate(row.actualEndDate) : row.status === "IN_PROGRESS" ? "in progress" : "—"}</div>
                            </>
                          ) : (
                            <span className="text-slate-300">Not recorded</span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-right text-[13px] whitespace-nowrap text-slate-700 tabular-nums">
                          {formatPeso(row.estimatedCost)}
                        </td>
                        <td className="px-4 py-3.5 text-right whitespace-nowrap">
                          {row.actualCost !== null ? (
                            <div className="text-[13px] font-semibold text-slate-900 tabular-nums">
                              {formatPeso(row.actualCost)}
                            </div>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                          {row.postedToOpex ? (
                            <div className="mt-1 flex justify-end">
                              <Link href="/opex" title="Auto-posted to OPEX as a Drydock entry">
                                <Pill tone="violet">OPEX posted</Pill>
                              </Link>
                            </div>
                          ) : null}
                        </td>
                        <td className="px-5 py-3.5">
                          <DrydockRowActions job={row} vessels={vesselOptions} canManage={canManage} />
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
              <tfoot>
                <tr className="border-t border-slate-200 bg-slate-50/70">
                  <td colSpan={6} className="px-5 py-3 text-xs font-semibold text-slate-600">
                    Total — {rows.length} job{rows.length === 1 ? "" : "s"} (cancelled excluded from cost totals)
                  </td>
                  <td className="px-4 py-3 text-right text-[13px] font-semibold whitespace-nowrap text-slate-900 tabular-nums">
                    {formatPeso(estimatedTotal)}
                  </td>
                  <td className="px-4 py-3 text-right text-[13px] font-semibold whitespace-nowrap text-slate-900 tabular-nums">
                    {formatPeso(actualTotal)}
                  </td>
                  <td className="px-5 py-3" />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      <p className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-400">
        <Clock className="size-3.5" /> A job marked In Progress moves its vessel to Drydock; completing, cancelling or
        deleting the last active job returns the vessel to In Service. Data as of {formatDateTime(new Date())}{" "}
        (Asia/Manila).
      </p>
      {!canManage ? (
        <p className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-500">
          <Ship className="size-3.5" /> Your role can view drydock jobs. Scheduling and editing is handled by Fleet
          Managers, Technical Superintendents and System Admins.
        </p>
      ) : null}
    </div>
  );
}
