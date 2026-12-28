import Link from "next/link";
import { ArrowLeft, CheckCircle2, Clock, History, Ship, Stamp, X } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import {
  DRYDOCK_STATUS_LABELS,
  JOB_ORDER_STATUS_LABELS,
  PLAN_STATUS_LABELS,
  type DrydockStatusKey,
  type JobOrderStatusKey,
  type PlanStatusKey,
} from "@/lib/constants";
import { APP_TZ, businessDaysBetween, currentYear, formatDate, formatDateTime, toIsoDate } from "@/lib/dates";
import { formatPeso, formatPesoCompact, toNumber } from "@/lib/format";
import { DrydockStatusBadge, JobOrderStatusBadge, Pill, PlanStatusBadge, VesselStatusBadge } from "@/components/shared/badges";
import { EmptyState } from "@/components/shared/empty-state";
import { ExportButtons, type ExportPayload } from "@/components/shared/export-buttons";
import { PageHeader } from "@/components/shared/page-header";
import { SelectNative } from "@/components/shared/select-native";
import { cn } from "@/lib/utils";
import { HistoryPdfButton, type HistoryPdfPayload } from "./history-pdf-button";

export const metadata = { title: "Drydock History" };
export const dynamic = "force-dynamic";

const DAY_MS = 86_400_000;

type Numeric = { toString(): string };

type HistoryOrder = {
  id: string;
  sequence: number;
  name: string;
  contractor: string | null;
  startDate: Date | null;
  endDate: Date | null;
  status: string;
  estimatedCost: Numeric;
  actualCost: Numeric | null;
  daysSpent: number | null;
  percentDone: number;
  notes: string | null;
};

type HistoryJob = {
  id: string;
  jobNumber: string;
  vesselId: string;
  yard: string;
  scope: string;
  status: string;
  planStatus: string;
  plannedStartDate: Date;
  plannedEndDate: Date;
  actualStartDate: Date | null;
  actualEndDate: Date | null;
  notes: string | null;
  releasedAt: Date | null;
  releasedBy: { name: string } | null;
  reviewedBy: { name: string } | null;
  revisionCount: number;
  vessel: { id: string; name: string; status: string };
  jobOrders: HistoryOrder[];
};

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

function estimatedOf(job: { jobOrders: { estimatedCost: Numeric }[] }): number {
  return job.jobOrders.reduce((sum, o) => sum + toNumber(o.estimatedCost), 0);
}

function actualOf(job: { jobOrders: { actualCost: Numeric | null }[] }): number | null {
  if (!job.jobOrders.some((o) => o.actualCost !== null)) return null;
  return job.jobOrders.reduce((sum, o) => sum + (o.actualCost !== null ? toNumber(o.actualCost) : 0), 0);
}

function durationDays(job: { actualStartDate: Date | null; actualEndDate: Date | null }): number | null {
  if (!job.actualStartDate || !job.actualEndDate) return null;
  return Math.round((job.actualEndDate.getTime() - job.actualStartDate.getTime()) / DAY_MS) + 1;
}

/** Calendar year of a timestamp in the portal timezone (Asia/Manila). */
function appYear(date: Date): number {
  return Number(new Intl.DateTimeFormat("en-CA", { timeZone: APP_TZ, year: "numeric" }).format(date));
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export default async function DrydockHistoryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  await requireUser();
  const settings = await getSettings();
  const thisYear = currentYear();

  const yearRaw = one(params.year);
  const yearNum = Number(yearRaw);
  const yearFilter = Number.isInteger(yearNum) && yearNum >= 2000 && yearNum <= 2100 ? yearNum : null;
  const vesselFilter = one(params.vessel);

  const [vessels, releasedJobs] = await Promise.all([
    prisma.vessel.findMany({ select: { id: true, name: true, status: true }, orderBy: { name: "asc" } }),
    prisma.drydockJob.findMany({
      where: { releasedAt: { not: null } },
      include: {
        vessel: { select: { id: true, name: true, status: true } },
        releasedBy: { select: { name: true } },
        reviewedBy: { select: { name: true } },
        jobOrders: { orderBy: [{ sequence: "asc" }, { createdAt: "asc" }] },
      },
      orderBy: [{ releasedAt: "desc" }],
    }),
  ]);

  const vesselFilterValid = vesselFilter && vessels.some((v) => v.id === vesselFilter) ? vesselFilter : "";

  const yearsSet = new Set<number>([thisYear]);
  for (const job of releasedJobs) {
    if (job.releasedAt) yearsSet.add(appYear(job.releasedAt));
  }
  const yearOptions = Array.from(yearsSet).sort((a, b) => b - a);

  const filteredJobs = releasedJobs.filter((job) => {
    if (vesselFilterValid && job.vesselId !== vesselFilterValid) return false;
    if (yearFilter !== null && job.releasedAt && appYear(job.releasedAt) !== yearFilter) return false;
    return true;
  });

  const jobsByVessel = new Map<string, HistoryJob[]>();
  for (const job of filteredJobs) {
    const bucket = jobsByVessel.get(job.vesselId) ?? [];
    bucket.push(job);
    jobsByVessel.set(job.vesselId, bucket);
  }
  const historyVessels = vessels.filter((v) => jobsByVessel.has(v.id));

  const totals = filteredJobs.reduce(
    (acc, job) => {
      const est = estimatedOf(job);
      const act = actualOf(job);
      acc.estimated += est;
      acc.actual += act ?? 0;
      if (act !== null) acc.hasActual = true;
      return acc;
    },
    { estimated: 0, actual: 0, hasActual: false },
  );
  const totalVariance = totals.hasActual ? totals.actual - totals.estimated : null;

  const hasFilters = Boolean(vesselFilterValid) || yearFilter !== null;

  const exportPayload: ExportPayload = {
    filename: `drydock-history${yearFilter ? `-${yearFilter}` : ""}`,
    title: "Drydock History",
    subtitle: `${settings.companyName} · ${yearFilter ?? "all years"}${
      vesselFilterValid ? ` · ${vessels.find((v) => v.id === vesselFilterValid)?.name ?? ""}` : " · all vessels"
    } · ${filteredJobs.length} released job${filteredJobs.length === 1 ? "" : "s"}`,
    orientation: "landscape",
    columns: [
      { header: "Job #", key: "jobNumber" },
      { header: "Vessel", key: "vessel" },
      { header: "Shipyard", key: "yard" },
      { header: "Scope", key: "scope" },
      { header: "Status", key: "status" },
      { header: "Plan Status", key: "planStatus" },
      { header: "Planned Start", key: "plannedStart" },
      { header: "Planned End", key: "plannedEnd" },
      { header: "Actual Start", key: "actualStart" },
      { header: "Actual End", key: "actualEnd" },
      { header: "Days", key: "days" },
      { header: "Estimated Cost (PHP)", key: "estimatedCost" },
      { header: "Actual Cost (PHP)", key: "actualCost" },
      { header: "Released At", key: "releasedAt" },
      { header: "Released By", key: "releasedBy" },
      { header: "Notes", key: "notes" },
    ],
    rows: filteredJobs.map((job) => ({
      jobNumber: job.jobNumber,
      vessel: job.vessel.name,
      yard: job.yard,
      scope: job.scope,
      status: DRYDOCK_STATUS_LABELS[job.status as DrydockStatusKey] ?? job.status,
      planStatus: PLAN_STATUS_LABELS[job.planStatus as PlanStatusKey] ?? job.planStatus,
      plannedStart: toIsoDate(job.plannedStartDate),
      plannedEnd: toIsoDate(job.plannedEndDate),
      actualStart: job.actualStartDate ? toIsoDate(job.actualStartDate) : "",
      actualEnd: job.actualEndDate ? toIsoDate(job.actualEndDate) : "",
      days: durationDays(job) ?? "",
      estimatedCost: estimatedOf(job),
      actualCost: actualOf(job) ?? "",
      releasedAt: formatDateTime(job.releasedAt),
      releasedBy: job.releasedBy?.name ?? "",
      notes: job.notes ?? "",
    })),
  };

  const kpiCard = "rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]";
  const kpiLabel = "text-[.75rem] font-semibold tracking-[0.08em] text-slate-500 uppercase";
  const kpiValue = "mt-1.5 text-[1.75rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums";
  const kpiSub = "mt-2 text-xs leading-relaxed text-slate-500";

  return (
    <div>
      <PageHeader
        title="Drydock History"
        description="Archive of released drydock jobs, grouped by vessel. Completed jobs are released with Release Vessel on the Drydock page; released records are read-only. Export a per-vessel PDF with an executive report first and the detailed job-order breakdown after."
        actions={
          <>
            <Link
              href="/drydock"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-[.875rem] font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <ArrowLeft className="size-4" /> Drydock
            </Link>
            <ExportButtons payload={exportPayload} size="default" />
          </>
        }
      />

      {/* Year / vessel filter */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <form method="GET" action="/drydock/history" className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500">Year released</span>
          <SelectNative name="year" defaultValue={yearFilter ? String(yearFilter) : ""} aria-label="Filter by release year" wrapperClassName="w-[110px]">
            <option value="">All years</option>
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </SelectNative>
          <span className="ml-1 text-xs font-medium text-slate-500">Vessel</span>
          <SelectNative name="vessel" defaultValue={vesselFilterValid} aria-label="Filter by vessel" wrapperClassName="w-[190px]">
            <option value="">All vessels</option>
            {vessels.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </SelectNative>
          <button
            type="submit"
            className="inline-flex h-9 items-center rounded-lg bg-[#0c2140] px-3 text-[.875rem] font-medium text-white transition-colors hover:bg-[#14315c]"
          >
            Apply
          </button>
          {hasFilters ? (
            <Link
              href="/drydock/history"
              className="inline-flex h-9 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              <X className="size-3.5" /> Reset
            </Link>
          ) : null}
        </form>
        <div className="text-xs text-slate-500">
          <span className="font-medium text-slate-700">{yearFilter ?? "All years"}</span>
          {vesselFilterValid ? ` · ${vessels.find((v) => v.id === vesselFilterValid)?.name}` : " · all vessels"} ·{" "}
          {filteredJobs.length} released job{filteredJobs.length === 1 ? "" : "s"}
        </div>
      </div>

      {/* KPI strip */}
      <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
        <div className={kpiCard}>
          <div className="flex items-start justify-between gap-2">
            <span className={kpiLabel}>Released jobs</span>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#0c2140] text-teal-300">
              <History className="size-4" />
            </span>
          </div>
          <div className={kpiValue}>{filteredJobs.length}</div>
          <div className={kpiSub}>Completed jobs released from the active Drydock view</div>
        </div>

        <div className={kpiCard}>
          <div className="flex items-start justify-between gap-2">
            <span className={kpiLabel}>Vessels</span>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
              <Ship className="size-4" />
            </span>
          </div>
          <div className={kpiValue}>{historyVessels.length}</div>
          <div className={kpiSub}>
            {historyVessels.length > 0 ? historyVessels.map((v) => v.name).join(" · ") : "No released drydockings yet"}
          </div>
        </div>

        <div className={kpiCard}>
          <div className="flex items-start justify-between gap-2">
            <span className={kpiLabel}>Total estimated</span>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-violet-50 text-violet-600">
              <Stamp className="size-4" />
            </span>
          </div>
          <div className={kpiValue} title={formatPeso(totals.estimated)}>
            {formatPesoCompact(totals.estimated)}
          </div>
          <div className={kpiSub}>Summed from job orders across released jobs</div>
        </div>

        <div className={kpiCard}>
          <div className="flex items-start justify-between gap-2">
            <span className={kpiLabel}>Total actual</span>
            <span
              className={cn(
                "flex size-8 shrink-0 items-center justify-center rounded-lg",
                totalVariance !== null && totalVariance > 0
                  ? "bg-rose-50 text-rose-600"
                  : "bg-emerald-50 text-emerald-600",
              )}
            >
              <CheckCircle2 className="size-4" />
            </span>
          </div>
          <div className={kpiValue} title={formatPeso(totals.actual)}>
            {formatPesoCompact(totals.actual)}
          </div>
          <div className={kpiSub}>
            {totalVariance !== null
              ? `Variance ${totalVariance > 0 ? "+" : ""}${formatPeso(totalVariance)} vs. estimated`
              : "No actual costs recorded yet"}
          </div>
        </div>
      </div>

      {historyVessels.length === 0 ? (
        <div className="mt-5 rounded-xl border border-slate-200/80 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <EmptyState
            icon={History}
            title={releasedJobs.length === 0 ? "No released drydock jobs yet" : "No released drydock jobs for this filter"}
            description={
              releasedJobs.length === 0
                ? "Complete a drydock job, then use Release Vessel on the Drydock page to archive it here with its full job-order breakdown and PDF export."
                : "Try another year or vessel filter. Released jobs are grouped by vessel across the whole archive."
            }
            action={
              releasedJobs.length === 0 ? (
                <Link
                  href="/drydock"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0c2140] px-3 text-[.875rem] font-medium text-white transition-colors hover:bg-[#14315c]"
                >
                  <ArrowLeft className="size-4" /> Open Drydock
                </Link>
              ) : (
                <Link href="/drydock/history" className="text-xs font-medium text-teal-700 hover:underline">
                  Reset filters
                </Link>
              )
            }
          />
        </div>
      ) : (
        historyVessels.map((vessel) => {
          const vesselJobs = jobsByVessel.get(vessel.id) ?? [];
          const vEstimated = vesselJobs.reduce((sum, j) => sum + estimatedOf(j), 0);
          const vActual = vesselJobs.reduce((sum, j) => sum + (actualOf(j) ?? 0), 0);
          const vHasActual = vesselJobs.some((j) => actualOf(j) !== null);
          const vVariance = vHasActual ? vActual - vEstimated : null;

          const pdfPayload: HistoryPdfPayload = {
            filename: `drydock-history-${slugify(vessel.name)}${yearFilter ? `-${yearFilter}` : ""}`,
            companyName: settings.companyName,
            vesselName: vessel.name,
            jobs: vesselJobs.map((job) => {
              const est = estimatedOf(job);
              const act = actualOf(job);
              return {
                jobNumber: job.jobNumber,
                yard: job.yard,
                scope: job.scope,
                statusLabel: DRYDOCK_STATUS_LABELS[job.status as DrydockStatusKey] ?? job.status,
                planStatusLabel: PLAN_STATUS_LABELS[job.planStatus as PlanStatusKey] ?? job.planStatus,
                plannedStart: toIsoDate(job.plannedStartDate),
                plannedEnd: toIsoDate(job.plannedEndDate),
                actualStart: job.actualStartDate ? toIsoDate(job.actualStartDate) : "",
                actualEnd: job.actualEndDate ? toIsoDate(job.actualEndDate) : "",
                durationDays: durationDays(job),
                releasedAt: formatDateTime(job.releasedAt),
                releasedBy: job.releasedBy?.name ?? "",
                notes: job.notes ?? "",
                estimatedTotal: est,
                actualTotal: act,
                orders: job.jobOrders.map((o) => {
                  const startIso = toIsoDate(o.startDate ?? job.actualStartDate ?? job.plannedStartDate);
                  const endIso = toIsoDate(o.endDate ?? job.actualEndDate ?? job.plannedEndDate);
                  return {
                    sequence: o.sequence,
                    name: o.name,
                    contractor: o.contractor ?? "",
                    start: startIso,
                    end: endIso,
                    workingDays: businessDaysBetween(startIso, endIso),
                    daysSpent: o.daysSpent,
                    percentDone: o.percentDone,
                    statusLabel: JOB_ORDER_STATUS_LABELS[o.status as JobOrderStatusKey] ?? o.status,
                    estimatedCost: toNumber(o.estimatedCost),
                    actualCost: o.actualCost !== null ? toNumber(o.actualCost) : null,
                    notes: o.notes ?? "",
                  };
                }),
              };
            }),
          };

          return (
            <section
              key={vessel.id}
              className="mt-5 overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/vessels/${vessel.id}`}
                      className="text-base font-semibold text-slate-900 hover:text-teal-700 hover:underline"
                    >
                      {vessel.name}
                    </Link>
                    <VesselStatusBadge status={vessel.status} />
                    <Pill tone="green">Released archive</Pill>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {vesselJobs.length} released job{vesselJobs.length === 1 ? "" : "s"} · Estimated{" "}
                    <span className="font-medium text-slate-700 tabular-nums">{formatPeso(vEstimated)}</span> · Actual{" "}
                    <span className="font-medium text-slate-700 tabular-nums">
                      {vHasActual ? formatPeso(vActual) : "—"}
                    </span>
                    {vVariance !== null ? (
                      <>
                        {" "}
                        · Variance{" "}
                        <span
                          className={cn(
                            "font-medium tabular-nums",
                            vVariance > 0 ? "text-rose-600" : "text-emerald-600",
                          )}
                        >
                          {vVariance > 0 ? "+" : ""}
                          {formatPeso(vVariance)}
                        </span>
                      </>
                    ) : null}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <HistoryPdfButton payload={pdfPayload} label="Export vessel PDF" />
                </div>
              </div>

              <div className="divide-y divide-slate-100">
                {vesselJobs.map((job) => {
                  const est = estimatedOf(job);
                  const act = actualOf(job);
                  const variance = act !== null ? act - est : null;
                  const days = durationDays(job);
                  // WBS footer totals across non-cancelled job orders.
                  const activeOrders = job.jobOrders.filter((o) => o.status !== "CANCELLED");
                  const orderDaysTotal = activeOrders.some((o) => o.daysSpent !== null)
                    ? activeOrders.reduce((sum, o) => sum + (o.daysSpent ?? 0), 0)
                    : null;
                  const orderAvgPct =
                    activeOrders.length > 0
                      ? Math.round(activeOrders.reduce((sum, o) => sum + o.percentDone, 0) / activeOrders.length)
                      : null;
                  return (
                    <article key={job.id} className="px-5 py-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-slate-800">{job.jobNumber}</span>
                            <DrydockStatusBadge status={job.status} />
                            <PlanStatusBadge status={job.planStatus} />
                            {job.revisionCount > 0 ? (
                              <span className="text-[.75rem] text-slate-400">Revision {job.revisionCount}</span>
                            ) : null}
                          </div>
                          <div className="mt-1 text-[.875rem] font-medium text-slate-800">{job.yard}</div>
                          <div className="mt-0.5 text-xs text-slate-500">
                            Planned {formatDate(job.plannedStartDate)} → {formatDate(job.plannedEndDate)}
                            {job.actualStartDate ? (
                              <>
                                {" · "}Actual {formatDate(job.actualStartDate)} →{" "}
                                {job.actualEndDate ? formatDate(job.actualEndDate) : "—"}
                                {days !== null ? ` (${days} day${days === 1 ? "" : "s"})` : ""}
                              </>
                            ) : null}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[.75rem] text-slate-500">
                            <History className="size-3.5 shrink-0 text-emerald-600" />
                            <span>
                              Released{" "}
                              <span className="font-medium text-slate-700">{formatDateTime(job.releasedAt)}</span>
                              {job.releasedBy ? (
                                <>
                                  {" "}by <span className="font-medium text-slate-700">{job.releasedBy.name}</span>
                                </>
                              ) : null}
                              {job.reviewedBy ? (
                                <>
                                  {" "}· Plan reviewed by{" "}
                                  <span className="font-medium text-slate-700">{job.reviewedBy.name}</span>
                                </>
                              ) : null}
                            </span>
                          </div>
                          {job.scope ? (
                            <p className="mt-1.5 max-w-3xl text-xs leading-relaxed text-slate-600">{job.scope}</p>
                          ) : null}
                          {job.notes ? (
                            <p className="mt-1 max-w-3xl text-[.7813rem] leading-relaxed text-slate-500">
                              <span className="font-medium text-slate-600">Notes:</span> {job.notes}
                            </p>
                          ) : null}
                        </div>
                        <div className="shrink-0 text-right text-xs text-slate-600">
                          <div>
                            Estimated{" "}
                            <span className="font-semibold text-slate-900 tabular-nums">{formatPeso(est)}</span>
                          </div>
                          <div>
                            Actual{" "}
                            <span className="font-semibold text-slate-900 tabular-nums">
                              {act !== null ? formatPeso(act) : "—"}
                            </span>
                          </div>
                          {variance !== null ? (
                            <div
                              className={cn(
                                "mt-0.5 text-[.75rem] tabular-nums",
                                variance > 0 ? "text-rose-600" : "text-emerald-600",
                              )}
                            >
                              {variance > 0 ? "+" : ""}
                              {formatPeso(variance)} vs. estimated
                            </div>
                          ) : null}
                        </div>
                      </div>

                      <div className="mt-3 overflow-x-auto">
                        <table className="w-full min-w-[1220px] text-sm">
                          <thead>
                            <tr className="border-b border-slate-200 text-left text-[.75rem] font-semibold tracking-[0.06em] whitespace-nowrap text-slate-500 uppercase">
                              <th className="py-2 pr-3">#</th>
                              <th className="px-3 py-2">Job</th>
                              <th className="px-3 py-2">Contractor</th>
                              <th className="px-3 py-2">Start</th>
                              <th className="px-3 py-2">End</th>
                              <th
                                className="px-3 py-2 text-right"
                                title="Business days (Mon–Fri), inclusive, counted from Start and End"
                              >
                                WorkingDays
                              </th>
                              <th className="px-3 py-2 text-right">Days Spent</th>
                              <th className="px-3 py-2 text-right">% Done</th>
                              <th className="px-3 py-2">Status</th>
                              <th className="px-3 py-2 text-right">Estimated cost</th>
                              <th className="px-3 py-2 text-right">Actual cost</th>
                              <th className="px-3 py-2 text-right">Variance</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {job.jobOrders.length === 0 ? (
                              <tr>
                                <td colSpan={12} className="py-3 text-center text-xs text-slate-400">
                                  No job orders on record.
                                </td>
                              </tr>
                            ) : (
                              job.jobOrders.map((o) => {
                                const oEst = toNumber(o.estimatedCost);
                                const oAct = o.actualCost !== null ? toNumber(o.actualCost) : null;
                                const oVar = oAct !== null ? oAct - oEst : null;
                                const oStartIso = toIsoDate(o.startDate ?? job.actualStartDate ?? job.plannedStartDate);
                                const oEndIso = toIsoDate(o.endDate ?? job.actualEndDate ?? job.plannedEndDate);
                                const oWorkingDays = businessDaysBetween(oStartIso, oEndIso);
                                const oInherited = !o.startDate || !o.endDate;
                                return (
                                  <tr key={o.id} className="align-top">
                                    <td className="py-2.5 pr-3 font-mono text-xs font-semibold text-slate-500 tabular-nums">
                                      {o.sequence}
                                    </td>
                                    <td className="px-3 py-2.5">
                                      <div className="text-[.875rem] font-medium text-slate-800">{o.name}</div>
                                      {o.notes ? (
                                        <p
                                          className="mt-0.5 line-clamp-2 max-w-[280px] text-[.75rem] leading-relaxed text-slate-400"
                                          title={o.notes}
                                        >
                                          Notes: {o.notes}
                                        </p>
                                      ) : null}
                                    </td>
                                    <td className="px-3 py-2.5 text-[.875rem] whitespace-nowrap text-slate-700">
                                      {o.contractor ? o.contractor : <span className="text-slate-300">—</span>}
                                    </td>
                                    <td
                                      className={cn(
                                        "px-3 py-2.5 text-[.875rem] whitespace-nowrap tabular-nums",
                                        oInherited ? "text-slate-400" : "text-slate-700",
                                      )}
                                    >
                                      {formatDate(oStartIso)}
                                    </td>
                                    <td
                                      className={cn(
                                        "px-3 py-2.5 text-[.875rem] whitespace-nowrap tabular-nums",
                                        oInherited ? "text-slate-400" : "text-slate-700",
                                      )}
                                    >
                                      {formatDate(oEndIso)}
                                    </td>
                                    <td className="px-3 py-2.5 text-right text-[.875rem] whitespace-nowrap text-slate-700 tabular-nums">
                                      {oWorkingDays !== null ? oWorkingDays : "—"}
                                    </td>
                                    <td className="px-3 py-2.5 text-right text-[.875rem] whitespace-nowrap text-slate-700 tabular-nums">
                                      {o.daysSpent !== null ? (
                                        o.daysSpent
                                      ) : (
                                        <span className="text-slate-300">—</span>
                                      )}
                                    </td>
                                    <td className="px-3 py-2.5 text-right text-[.875rem] whitespace-nowrap text-slate-700 tabular-nums">
                                      {o.percentDone}%
                                    </td>
                                    <td className="px-3 py-2.5 whitespace-nowrap">
                                      <JobOrderStatusBadge status={o.status} />
                                    </td>
                                    <td className="px-3 py-2.5 text-right text-[.875rem] whitespace-nowrap text-slate-700 tabular-nums">
                                      {formatPeso(o.estimatedCost)}
                                    </td>
                                    <td className="px-3 py-2.5 text-right text-[.875rem] whitespace-nowrap text-slate-900 tabular-nums">
                                      {oAct !== null ? (
                                        <span className="font-semibold">{formatPeso(oAct)}</span>
                                      ) : (
                                        <span className="text-slate-300">—</span>
                                      )}
                                    </td>
                                    <td
                                      className={cn(
                                        "px-3 py-2.5 text-right text-xs whitespace-nowrap tabular-nums",
                                        oVar === null
                                          ? "text-slate-300"
                                          : oVar > 0
                                            ? "text-rose-600"
                                            : "text-emerald-600",
                                      )}
                                    >
                                      {oVar !== null ? `${oVar > 0 ? "+" : ""}${formatPeso(oVar)}` : "—"}
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                          <tfoot>
                            <tr className="border-t border-slate-200 bg-slate-50/70">
                              <td colSpan={6} className="py-2.5 pr-3 text-xs font-semibold text-slate-600">
                                Job total — {job.jobOrders.length} job order{job.jobOrders.length === 1 ? "" : "s"}
                              </td>
                              <td className="px-3 py-2.5 text-right text-[.875rem] whitespace-nowrap text-slate-700 tabular-nums">
                                {orderDaysTotal !== null ? (
                                  orderDaysTotal
                                ) : (
                                  <span className="text-slate-300">—</span>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-right text-[.875rem] whitespace-nowrap text-slate-700 tabular-nums">
                                {orderAvgPct !== null ? (
                                  `${orderAvgPct}%`
                                ) : (
                                  <span className="text-slate-300">—</span>
                                )}
                              </td>
                              <td className="px-3 py-2.5" />
                              <td className="px-3 py-2.5 text-right text-[.875rem] font-semibold whitespace-nowrap text-slate-900 tabular-nums">
                                {formatPeso(est)}
                              </td>
                              <td className="px-3 py-2.5 text-right text-[.875rem] font-semibold whitespace-nowrap text-slate-900 tabular-nums">
                                {act !== null ? formatPeso(act) : "—"}
                              </td>
                              <td
                                className={cn(
                                  "px-3 py-2.5 text-right text-xs font-semibold whitespace-nowrap tabular-nums",
                                  variance === null
                                    ? "text-slate-300"
                                    : variance > 0
                                      ? "text-rose-600"
                                      : "text-emerald-600",
                                )}
                              >
                                {variance !== null ? `${variance > 0 ? "+" : ""}${formatPeso(variance)}` : "—"}
                              </td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })
      )}

      <p className="mt-3 flex items-start gap-1.5 text-[.75rem] leading-relaxed text-slate-400">
        <Clock className="mt-0.5 size-3.5 shrink-0" /> Drydock History is a read-only archive of jobs released from the
        active Drydock view. Released jobs keep their full job-order breakdown and costs; corrections are recorded in
        the audit log. Data as of {formatDateTime(new Date())} (Asia/Manila).
      </p>
    </div>
  );
}
