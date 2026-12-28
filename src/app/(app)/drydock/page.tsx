import Link from "next/link";
import {
  Anchor,
  ArrowLeft,
  CalendarRange,
  CheckCircle2,
  Clock,
  History,
  Info,
  Lock,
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
  PLAN_STATUS_LABELS,
  type DrydockStatusKey,
  type PlanStatusKey,
} from "@/lib/constants";
import { getActiveUserOptions } from "@/lib/people";
import { resolvePriorityFor, suggestPriority } from "@/lib/priority";
import {
  businessDaysBetween,
  currentYear,
  daysUntil,
  formatDate,
  formatDateTime,
  parseDateOnly,
  toIsoDate,
  todayIso,
  yearWeekGrid,
  type WeekRow,
} from "@/lib/dates";
import { formatPeso, formatPesoCompact, toNumber } from "@/lib/format";
import { DrydockStatusBadge, JobOrderStatusBadge, Pill, PlanStatusBadge, VesselStatusBadge } from "@/components/shared/badges";
import { EmptyState } from "@/components/shared/empty-state";
import { ExportButtons, type ExportPayload } from "@/components/shared/export-buttons";
import { FocusScroll } from "@/components/shared/focus-scroll";
import { PageHeader } from "@/components/shared/page-header";
import { PriorityBadges } from "@/components/shared/priority";
import { SelectNative } from "@/components/shared/select-native";
import { cn } from "@/lib/utils";
import { AutoScrollToday } from "./auto-scroll-today";
import {
  DrydockDialogButton,
  DrydockRowActions,
  JobOrderDialogButton,
  JobOrderRowActions,
  PlanWorkflowActions,
  ReleaseVesselButton,
  type DrydockJobRow,
  type JobOrderRow,
} from "./drydock-dialogs";

export const metadata = { title: "Drydock" };
export const dynamic = "force-dynamic";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const DAY_MS = 86_400_000;
const DAY_W = 30; // px per day column in the full-year week/day grid

type Numeric = { toString(): string };

type OrderRecord = {
  id: string;
  sequence: number;
  name: string;
  description: string | null;
  contractor: string | null;
  startDate: Date | null;
  endDate: Date | null;
  status: string;
  estimatedCost: Numeric;
  actualCost: Numeric | null;
  daysSpent: number | null;
  percentDone: number;
  notes: string | null;
  revisedAt: Date | null;
  createdAt: Date;
  assignedToId: string | null;
  assignedTo: { id: string; name: string } | null;
  urgencyOverride: string | null;
  importanceOverride: string | null;
};

type JobRecord = {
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
  opexLogId: string | null;
  releasedAt: Date | null;
  submittedAt: Date | null;
  reviewedAt: Date | null;
  reviewComments: string | null;
  revisionCount: number;
  revisedAt: Date | null;
  submittedBy: { name: string } | null;
  reviewedBy: { name: string } | null;
  revisedBy: { name: string } | null;
  vessel: { id: string; name: string; status: string };
  jobOrders: OrderRecord[];
};

const PLAN_HINTS: Record<string, string> = {
  DRAFT: "Pre-drydock plan — add job orders with estimated costs, then submit the plan for Drydock Superintendent review.",
  SUBMITTED:
    'Awaiting approval by the Drydock Superintendent or a System Admin. The Superintendent, Fleet Manager and System Admin can still edit the plan until it is approved; changed items are flagged with an amber "rev" tag.',
  APPROVED:
    "Pre-drydock plan approved — plan editing is locked. Choose Revise plan to start a revision; the revised plan must be approved again by the Drydock Superintendent or a System Admin before it replaces this approved plan. A Fleet Manager or System Admin can move the vessel into drydock by setting the job In Progress.",
  REVISION_REQUIRED:
    'Revision requested — update the job orders and resubmit. Changed items are flagged with an amber "rev" tag.',
  REVISED:
    'Plan revised — resubmit it for Drydock Superintendent approval. Changed items are flagged with an amber "rev" tag.',
};

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

function estimatedOf(job: { jobOrders: { estimatedCost: Numeric }[] }): number {
  return job.jobOrders.reduce((sum, o) => sum + toNumber(o.estimatedCost), 0);
}

/** Summed actual cost across job orders; null when no actual cost has been entered yet. */
function actualOf(job: { jobOrders: { actualCost: Numeric | null }[] }): number | null {
  if (!job.jobOrders.some((o) => o.actualCost !== null)) return null;
  return job.jobOrders.reduce((sum, o) => sum + (o.actualCost !== null ? toNumber(o.actualCost) : 0), 0);
}

function openOrdersOf(job: { jobOrders: { name: string; status: string }[] }): string[] {
  return job.jobOrders.filter((o) => o.status === "PLANNED" || o.status === "IN_PROGRESS").map((o) => o.name);
}

/** True when the job has at least one non-cancelled order and every one of them is COMPLETED. */
function allOrdersDoneOf(job: { jobOrders: { status: string }[] }): boolean {
  const active = job.jobOrders.filter((o) => o.status !== "CANCELLED");
  return active.length > 0 && active.every((o) => o.status === "COMPLETED");
}

function toJobRow(job: JobRecord): DrydockJobRow {
  return {
    id: job.id,
    jobNumber: job.jobNumber,
    vesselId: job.vesselId,
    vesselName: job.vessel.name,
    yard: job.yard,
    scope: job.scope,
    status: job.status,
    planStatus: job.planStatus,
    plannedStartDate: toIsoDate(job.plannedStartDate),
    plannedEndDate: toIsoDate(job.plannedEndDate),
    actualStartDate: job.actualStartDate ? toIsoDate(job.actualStartDate) : "",
    actualEndDate: job.actualEndDate ? toIsoDate(job.actualEndDate) : "",
    notes: job.notes ?? "",
    postedToOpex: Boolean(job.opexLogId),
    estimatedTotal: estimatedOf(job),
    actualTotal: actualOf(job),
    openOrders: openOrdersOf(job),
    allOrdersDone: allOrdersDoneOf(job),
    releasedAt: job.releasedAt ? job.releasedAt.toISOString() : "",
  };
}

function jobOrderPriorityInput(order: OrderRecord, jobPlannedEnd: Date) {
  const endIso = order.endDate ? toIsoDate(order.endDate) : toIsoDate(jobPlannedEnd);
  return {
    daysUntilDue: daysUntil(endIso),
    cost: toNumber(order.estimatedCost),
    severity: null,
  };
}

function toOrderRow(order: OrderRecord, jobPlannedEnd: Date): JobOrderRow {
  const priorityInput = jobOrderPriorityInput(order, jobPlannedEnd);
  return {
    id: order.id,
    sequence: order.sequence,
    name: order.name,
    description: order.description ?? "",
    contractor: order.contractor ?? "",
    startDate: order.startDate ? toIsoDate(order.startDate) : "",
    endDate: order.endDate ? toIsoDate(order.endDate) : "",
    status: order.status,
    estimatedCost: toNumber(order.estimatedCost),
    actualCost: order.actualCost !== null ? toNumber(order.actualCost) : null,
    daysSpent: order.daysSpent,
    percentDone: order.percentDone,
    notes: order.notes ?? "",
    revised: Boolean(order.revisedAt),
    assignedToId: order.assignedToId ?? "",
    assignedToName: order.assignedTo?.name ?? null,
    urgencyOverride: order.urgencyOverride ?? "",
    importanceOverride: order.importanceOverride ?? "",
    suggested: suggestPriority(priorityInput),
  };
}

/** WBS "Job" cell: repair item name, revision tag, description and folded notes. */
function OrderJobCell({ order }: { order: OrderRecord }) {
  return (
    <td className="px-3 py-3">
      <div
        className={cn(
          "flex flex-wrap items-center gap-1.5 text-[.875rem] font-medium",
          order.revisedAt ? "text-amber-900" : "text-slate-800",
        )}
      >
        {order.name}
        {order.revisedAt ? (
          <span
            className="rounded bg-amber-100 px-1.5 py-0.5 text-[.6875rem] font-semibold tracking-wide text-amber-800 uppercase"
            title={`Changed during revision · ${formatDateTime(order.revisedAt)}`}
          >
            rev
          </span>
        ) : null}
      </div>
      {order.description ? (
        <p className="mt-0.5 line-clamp-2 max-w-[320px] text-xs leading-relaxed text-slate-500" title={order.description}>
          {order.description}
        </p>
      ) : null}
      {order.notes ? (
        <p className="mt-0.5 line-clamp-2 max-w-[320px] text-[.75rem] leading-relaxed text-slate-400" title={order.notes}>
          Notes: {order.notes}
        </p>
      ) : null}
    </td>
  );
}

function OrderContractorCell({ contractor }: { contractor: string | null }) {
  return (
    <td className="px-3 py-3 text-[.875rem] whitespace-nowrap text-slate-700">
      {contractor ? contractor : <span className="text-slate-300">—</span>}
    </td>
  );
}

/** WBS Start / End / WorkingDays cells. Blank order dates inherit the job window (muted text). */
function WbsDateCells({
  startIso,
  endIso,
  startInherited,
  endInherited,
}: {
  startIso: string;
  endIso: string;
  startInherited: boolean;
  endInherited: boolean;
}) {
  const workingDays = businessDaysBetween(startIso, endIso);
  const inheritTitle = "Inherits the drydock job's window";
  return (
    <>
      <td
        className={cn(
          "px-3 py-3 text-[.875rem] whitespace-nowrap tabular-nums",
          startInherited ? "text-slate-400" : "text-slate-700",
        )}
        title={startInherited ? inheritTitle : undefined}
      >
        {startIso ? formatDate(startIso) : "—"}
      </td>
      <td
        className={cn(
          "px-3 py-3 text-[.875rem] whitespace-nowrap tabular-nums",
          endInherited ? "text-slate-400" : "text-slate-700",
        )}
        title={endInherited ? inheritTitle : undefined}
      >
        {endIso ? formatDate(endIso) : "—"}
      </td>
      <td className="px-3 py-3 text-right text-[.875rem] whitespace-nowrap text-slate-700 tabular-nums">
        {workingDays !== null ? workingDays : "—"}
      </td>
    </>
  );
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

function monthSpans(weekGrid: WeekRow[], year: number) {
  const firstMondayMs = parseDateOnly(weekGrid[0].weekStart).getTime();
  const totalDays = weekGrid.length * 7;
  const spans: { key: string; label: string; startIdx: number; len: number }[] = [];
  let startIdx = 0;
  const first = new Date(firstMondayMs);
  let key = `${first.getUTCFullYear()}-${first.getUTCMonth()}`;
  for (let i = 1; i <= totalDays; i++) {
    const d = new Date(firstMondayMs + i * DAY_MS);
    const nextKey = i < totalDays ? `${d.getUTCFullYear()}-${d.getUTCMonth()}` : "";
    if (nextKey !== key) {
      const monthDate = new Date(firstMondayMs + startIdx * DAY_MS);
      const m = monthDate.getUTCMonth();
      const y = monthDate.getUTCFullYear();
      spans.push({
        key,
        label: y === year ? MONTHS[m] : `${MONTHS[m]} '${String(y).slice(2)}`,
        startIdx,
        len: i - startIdx,
      });
      if (i < totalDays) {
        startIdx = i;
        key = nextKey;
      }
    }
  }
  return spans;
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
  // Fleet Manager authority: only FLEET_MANAGER and SYSTEM_ADMIN may move a vessel to DRYDOCK.
  const canStartDrydock = user.role === "FLEET_MANAGER" || user.role === "SYSTEM_ADMIN";
  // The Drydock Superintendent is the existing TECHNICAL_SUPERINTENDENT role (plus System Admin).
  const canReview = user.role === "TECHNICAL_SUPERINTENDENT" || user.role === "SYSTEM_ADMIN";

  const today = todayIso();
  const thisYear = currentYear();

  const yearRaw = one(params.year);
  const yearNum = Number(yearRaw);
  const year = Number.isInteger(yearNum) && yearNum >= 2000 && yearNum <= 2100 ? yearNum : thisYear;
  const vesselFilter = one(params.vessel);
  const statusRaw = one(params.status);
  const viewRaw = one(params.view);
  const focusId = one(params.focus);
  // New jobs open on the pre-drydock plan first; the toggle state lives in ?view=
  const view: "plan" | "actual" = viewRaw === "actual" ? "actual" : "plan";

  const [vessels, users, allJobs] = await Promise.all([
    prisma.vessel.findMany({ select: { id: true, name: true, status: true }, orderBy: { name: "asc" } }),
    getActiveUserOptions(),
    prisma.drydockJob.findMany({
      // Released jobs leave the active Drydock view entirely (they live in Drydock History).
      where: { releasedAt: null },
      include: {
        vessel: { select: { id: true, name: true, status: true } },
        submittedBy: { select: { name: true } },
        reviewedBy: { select: { name: true } },
        revisedBy: { select: { name: true } },
        jobOrders: {
          orderBy: [{ sequence: "asc" }, { createdAt: "asc" }],
          select: {
            id: true,
            sequence: true,
            name: true,
            description: true,
            contractor: true,
            startDate: true,
            endDate: true,
            status: true,
            estimatedCost: true,
            actualCost: true,
            daysSpent: true,
            percentDone: true,
            notes: true,
            revisedAt: true,
            createdAt: true,
            assignedToId: true,
            assignedTo: { select: { id: true, name: true } },
            urgencyOverride: true,
            importanceOverride: true,
          },
        },
      },
      orderBy: [{ plannedStartDate: "asc" }, { createdAt: "asc" }],
    }),
  ]);

  const vesselOptions = vessels.map((v) => ({ id: v.id, name: v.name }));
  const vesselFilterValid = vesselFilter && vessels.some((v) => v.id === vesselFilter) ? vesselFilter : "";
  const statusFilter = (DRYDOCK_STATUSES as readonly string[]).includes(statusRaw)
    ? (statusRaw as DrydockStatusKey)
    : "";
  const selectedVessel = vessels.find((v) => v.id === vesselFilterValid);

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

  const hasFilters = Boolean(vesselFilterValid) || Boolean(statusFilter) || year !== thisYear;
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
  const estimatedTotal = activeJobs.reduce((sum, j) => sum + estimatedOf(j), 0);
  const actualTotal = activeJobs.reduce((sum, j) => sum + (actualOf(j) ?? 0), 0);
  const actualJobsCount = activeJobs.filter((j) => (actualOf(j) ?? 0) > 0).length;

  const drillHref = (
    vesselId: string,
    viewMode?: "plan" | "actual",
    y: number = year,
    status: string = statusFilter,
  ) => {
    const q = new URLSearchParams();
    q.set("vessel", vesselId);
    q.set("year", String(y));
    if (viewMode) q.set("view", viewMode);
    if (status) q.set("status", status);
    return `/drydock?${q.toString()}`;
  };

  // ---------------------------------------------------------------------------
  // Row / export data (job-level costs are derived from job orders)
  // ---------------------------------------------------------------------------
  const jobRows = new Map(filteredJobs.map((job) => [job.id, toJobRow(job)]));
  const rows = Array.from(jobRows.values());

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
      { header: "Plan Status", key: "planStatus" },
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
      planStatus: PLAN_STATUS_LABELS[job.planStatus as PlanStatusKey] ?? job.planStatus,
      plannedStart: toIsoDate(job.plannedStartDate),
      plannedEnd: toIsoDate(job.plannedEndDate),
      actualStart: job.actualStartDate ? toIsoDate(job.actualStartDate) : "",
      actualEnd: job.actualEndDate ? toIsoDate(job.actualEndDate) : "",
      estimatedCost: estimatedOf(job),
      actualCost: actualOf(job) ?? "",
      opex: job.opexLogId ? "Yes — auto-posted (DRYDOCK)" : "No",
      notes: job.notes ?? "",
    })),
  };

  // ---------------------------------------------------------------------------
  // Shared Gantt helpers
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
  const kpiLabel = "text-[.75rem] font-semibold tracking-[0.08em] text-slate-500 uppercase";
  const kpiValue = "mt-1.5 text-[1.75rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums";
  const kpiSub = "mt-2 text-xs leading-relaxed text-slate-500";

  // ===========================================================================
  // Level 2 — per-vessel full-year week/day grid (pre-drydock plan | actual)
  // ===========================================================================
  if (selectedVessel) {
    const vesselJobs = filteredJobs;
    // Jobs this vessel can release now: Completed, or every non-cancelled job order is Completed.
    const releasableJobs = vesselJobs.filter((j) => j.status === "COMPLETED" || allOrdersDoneOf(j));
    const weekGrid = yearWeekGrid(year);
    const totalDays = weekGrid.length * 7;
    const gridStartMs = parseDateOnly(weekGrid[0].weekStart).getTime();
    const gridEndMs = gridStartMs + totalDays * DAY_MS;
    const gridWidth = totalDays * DAY_W;
    const spans = monthSpans(weekGrid, year);
    const todayColIndex =
      year === thisYear ? Math.floor((parseDateOnly(today).getTime() - gridStartMs) / DAY_MS) : -1;
    const todayOffset = todayColIndex >= 0 ? todayColIndex * DAY_W : null;
    const gridBackground = `repeating-linear-gradient(to right, rgb(241 245 249) 0px, rgb(241 245 249) 1px, transparent 1px, transparent ${DAY_W}px), repeating-linear-gradient(to right, rgb(203 213 225 / 0.7) 0px, rgb(203 213 225 / 0.7) 1px, transparent 1px, transparent ${DAY_W * 7}px)`;
    const gridBar = (startIso: string, endIso: string) => {
      const s = Math.max(parseDateOnly(startIso).getTime(), gridStartMs);
      const e = Math.min(parseDateOnly(endIso).getTime() + DAY_MS, gridEndMs);
      if (e <= s) return null;
      return {
        left: ((s - gridStartMs) / DAY_MS) * DAY_W,
        width: Math.max(((e - s) / DAY_MS) * DAY_W, 4),
      };
    };

    const tabBase = "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors";
    // Plan = gray, Actual = green; the selected tab carries its full color pill.
    const tabPlanActive = "bg-slate-200 text-slate-800 shadow-sm ring-1 ring-slate-300";
    const tabPlanIdle = "text-slate-500 hover:bg-slate-100 hover:text-slate-800";
    const tabActualActive = "bg-emerald-600 text-white shadow-sm ring-1 ring-emerald-600";
    const tabActualIdle = "text-emerald-700 hover:bg-emerald-50";

    return (
      <div>
        <PageHeader
          title="Drydock"
          description="Two-level drydock Gantt: month overview → per-vessel full-year week/day grid, with a per-vessel toggle between the pre-drydock plan (estimated costs) and the actual drydock chart (actual costs). Released jobs live in Drydock History."
          actions={
            <>
              <Link
                href="/drydock/history"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-[.875rem] font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
              >
                <History className="size-4" /> Drydock History
              </Link>
              <ExportButtons payload={exportPayload} size="default" />
              {canManage ? (
                <DrydockDialogButton vessels={vesselOptions} canStartDrydock={canStartDrydock} />
              ) : null}
            </>
          }
        />

        {/* Year / vessel / status filter */}
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <form method="GET" action="/drydock" className="flex flex-wrap items-center gap-2">
            {view === "actual" ? <input type="hidden" name="view" value="actual" /> : null}
            <span className="text-xs font-medium text-slate-500">Year</span>
            <SelectNative name="year" defaultValue={String(year)} aria-label="Timeline year" wrapperClassName="w-[96px]">
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </SelectNative>
            <span className="ml-1 text-xs font-medium text-slate-500">Vessel</span>
            <SelectNative
              name="vessel"
              defaultValue={vesselFilterValid}
              aria-label="Filter by vessel"
              wrapperClassName="w-[170px]"
            >
              <option value="">All vessels</option>
              {vessels.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </SelectNative>
            <span className="ml-1 text-xs font-medium text-slate-500">Status</span>
            <SelectNative
              name="status"
              defaultValue={statusFilter}
              aria-label="Filter by status"
              wrapperClassName="w-[140px]"
            >
              <option value="">All statuses</option>
              {DRYDOCK_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {DRYDOCK_STATUS_LABELS[s]}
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
                href="/drydock"
                className="inline-flex h-9 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              >
                <X className="size-3.5" /> Reset
              </Link>
            ) : null}
          </form>
          <div className="text-xs text-slate-500">
            <span className="font-medium text-slate-700">{year}</span> · {selectedVessel.name} · {vesselJobs.length} job
            {vesselJobs.length === 1 ? "" : "s"}
          </div>
        </div>

        {/* Vessel header + plan / actual toggle */}
        <section className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <Link
                href="/drydock"
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800"
              >
                <ArrowLeft className="size-3.5" /> All vessels
              </Link>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold tracking-tight text-slate-900">
                  <Link href={`/vessels/${selectedVessel.id}`} className="hover:text-teal-700 hover:underline">
                    {selectedVessel.name}
                  </Link>
                </h2>
                <VesselStatusBadge status={selectedVessel.status} />
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {vesselJobs.length} drydock job{vesselJobs.length === 1 ? "" : "s"} in {year} ·{" "}
                {view === "plan"
                  ? "Pre-drydock plan — estimated costs per job order"
                  : "Actual drydock chart — actual costs per job order"}
              </p>
            </div>
            <div className="flex flex-col items-start gap-1.5 sm:items-end">
              <div className="flex flex-wrap items-center gap-2">
                <div
                  className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5"
                  role="tablist"
                  aria-label="Drydock chart view"
                >
                  <Link
                    href={drillHref(selectedVessel.id, "plan")}
                    className={cn(tabBase, view === "plan" ? tabPlanActive : tabPlanIdle)}
                    aria-current={view === "plan" ? "page" : undefined}
                  >
                    <CalendarRange className="size-3.5" /> Pre-drydock plan
                  </Link>
                  <Link
                    href={drillHref(selectedVessel.id, "actual")}
                    className={cn(tabBase, view === "actual" ? tabActualActive : tabActualIdle)}
                    aria-current={view === "actual" ? "page" : undefined}
                  >
                    <Wrench className="size-3.5" /> Actual drydock
                  </Link>
                </div>
                {/* Release Vessel lives right of the Actual drydock toggle, shown only inside the Actual chart. */}
                {view === "actual" && canManage && vesselJobs.length > 0 ? (
                  releasableJobs.length > 0 ? (
                    releasableJobs.map((job) => (
                      <ReleaseVesselButton
                        key={job.id}
                        jobId={job.id}
                        jobNumber={job.jobNumber}
                        vesselName={selectedVessel.name}
                        openOrders={openOrdersOf(job)}
                        willComplete={job.status !== "COMPLETED"}
                        completionDate={job.actualEndDate ? toIsoDate(job.actualEndDate) : today}
                        label={releasableJobs.length > 1 ? `Release Vessel · ${job.jobNumber}` : "Release Vessel"}
                        size="default"
                      />
                    ))
                  ) : (
                    <ReleaseVesselButton
                      jobId={vesselJobs[0].id}
                      jobNumber={vesselJobs[0].jobNumber}
                      vesselName={selectedVessel.name}
                      openOrders={[]}
                      disabled
                      disabledReason="Complete every job order in the Actual drydock chart (or set the job to Completed via Edit job) to enable Release Vessel."
                      size="default"
                    />
                  )
                ) : null}
              </div>
              <p className="text-[.75rem] text-slate-400">Every drydocked vessel can toggle between plan and actual.</p>
            </div>
          </div>
        </section>

        {vesselJobs.length === 0 ? (
          <div className="mt-5 rounded-xl border border-slate-200/80 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <EmptyState
              icon={Anchor}
              title={`No drydock jobs for ${selectedVessel.name} in ${year}`}
              description="Pick another year above, or schedule a new drydock job to start its pre-drydock plan."
              action={
                canManage && vessels.length > 0 ? (
                  <DrydockDialogButton vessels={vesselOptions} canStartDrydock={canStartDrydock} />
                ) : undefined
              }
            />
          </div>
        ) : (
          <>
            {/* Full-year week/day grid */}
            <section className="mt-5 overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
                <div>
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <CalendarRange className="size-4 text-teal-700" /> Full-year week/day grid — {year}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Weeks start on Monday. Each day cell shows the day number and weekday letter (e.g.{" "}
                    <span className="font-medium text-slate-700">23 W</span>). With no day cell wider than a week, the
                    grid auto-scrolls to today for the current year.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[.75rem] text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-3 w-6 rounded-sm bg-teal-100 ring-1 ring-teal-400" /> Planned
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-2.5 w-6 rounded-sm bg-blue-500" /> Actual
                  </span>
                  {todayColIndex >= 0 ? (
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

              <AutoScrollToday offset={todayOffset}>
                <div className="min-w-max" style={{ width: 220 + gridWidth }}>
                  {/* Header */}
                  <div className="flex border-b border-slate-200 bg-slate-50/70">
                    <div className="sticky left-0 z-30 w-[220px] shrink-0 border-r border-slate-200 bg-slate-50 px-4 py-2">
                      <div className="text-[.6875rem] font-semibold tracking-[0.08em] text-slate-500 uppercase">Job</div>
                      <div className="mt-0.5 text-[.6875rem] text-slate-400">Day cells: day + weekday (23 W)</div>
                    </div>
                    <div className="shrink-0" style={{ width: gridWidth }}>
                      <div className="relative border-b border-slate-200/70" style={{ height: 26 }}>
                        {spans.map((s) => (
                          <div
                            key={s.key}
                            className="absolute top-0 flex h-[26px] items-center justify-center overflow-hidden border-l border-slate-200/70 text-[.6875rem] font-semibold tracking-wide whitespace-nowrap text-slate-500 uppercase"
                            style={{ left: s.startIdx * DAY_W, width: s.len * DAY_W }}
                          >
                            {s.label}
                          </div>
                        ))}
                      </div>
                      <div className="flex">
                        {weekGrid.map((week) => (
                          <div
                            key={week.weekStart}
                            className="shrink-0 border-l border-slate-200/70"
                            style={{ width: week.days.length * DAY_W }}
                          >
                            <div className="h-[15px] text-center text-[.625rem] leading-[15px] font-medium text-slate-400">
                              W{week.weekNumber}
                            </div>
                            <div className="flex">
                              {week.days.map((d) => (
                                <div
                                  key={d.iso}
                                  style={{ width: DAY_W }}
                                  className={cn(
                                    "h-[24px] text-center text-[.6563rem] leading-[24px] tabular-nums",
                                    !d.inYear
                                      ? "bg-slate-50 text-slate-300"
                                      : d.iso === today
                                        ? "bg-teal-50 font-semibold text-teal-700"
                                        : "text-slate-500",
                                  )}
                                  title={d.iso}
                                >
                                  {d.dayLabel}
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* One lane per job */}
                  {vesselJobs.map((job) => {
                    const statusKey = job.status as DrydockStatusKey;
                    const hasActualLane = Boolean(job.actualStartDate);
                    const showActual = view === "actual" && hasActualLane;
                    let actualBar: { left: number; width: number } | null = null;
                    if (job.actualStartDate) {
                      const startIso = toIsoDate(job.actualStartDate);
                      const endIso = job.actualEndDate
                        ? toIsoDate(job.actualEndDate)
                        : job.status === "IN_PROGRESS"
                          ? today > startIso
                            ? today
                            : startIso
                          : startIso;
                      actualBar = gridBar(startIso, endIso);
                    }
                    const plannedBar = gridBar(toIsoDate(job.plannedStartDate), toIsoDate(job.plannedEndDate));
                    const est = estimatedOf(job);
                    const act = actualOf(job);
                    const plannedTitle = `${job.jobNumber} · ${job.yard}\nPlan: ${
                      PLAN_STATUS_LABELS[job.planStatus as PlanStatusKey] ?? job.planStatus
                    }\nPlanned: ${formatDate(job.plannedStartDate)} → ${formatDate(job.plannedEndDate)}\nEstimated: ${formatPeso(
                      est,
                    )}\nStatus: ${DRYDOCK_STATUS_LABELS[statusKey] ?? job.status}\n${job.scope}`;
                    const actualTitle = job.actualStartDate
                      ? `${job.jobNumber} actual: ${formatDate(job.actualStartDate)} → ${
                          job.actualEndDate
                            ? formatDate(job.actualEndDate)
                            : job.status === "IN_PROGRESS"
                              ? "today (in progress)"
                              : "open"
                        }\nActual cost: ${act !== null ? formatPeso(act) : "not recorded"}`
                      : undefined;
                    return (
                      <div key={job.id} className="flex border-b border-slate-100 last:border-b-0">
                        <div className="sticky left-0 z-20 w-[220px] shrink-0 border-r border-slate-200 bg-white px-4 py-2.5">
                          <a
                            href={`#job-${job.id}`}
                            className="font-mono text-[.75rem] font-semibold text-slate-700 hover:text-teal-700 hover:underline"
                          >
                            {job.jobNumber}
                          </a>
                          <div className="truncate text-[.8125rem] text-slate-500" title={job.yard}>
                            {job.yard}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <DrydockStatusBadge status={job.status} />
                            <PlanStatusBadge status={job.planStatus} />
                          </div>
                        </div>
                        <div
                          className="relative shrink-0"
                          style={{
                            width: gridWidth,
                            height: showActual ? 60 : 36,
                            backgroundImage: gridBackground,
                          }}
                        >
                          {todayColIndex >= 0 ? (
                            <div
                              className="pointer-events-none absolute inset-y-0 z-10 w-px bg-red-400/70"
                              style={{ left: (todayColIndex + 0.5) * DAY_W }}
                              title={`Today — ${formatDate(today)}`}
                            />
                          ) : null}
                          {plannedBar ? (
                            <div
                              className={cn(
                                "absolute h-[18px] overflow-hidden rounded-md text-[.7188rem] leading-[18px] font-medium whitespace-nowrap ring-1",
                                DRYDOCK_STATUS_BAR_CLASSES[statusKey] ?? "bg-slate-100 text-slate-700 ring-slate-300",
                                job.status === "CANCELLED" && "opacity-60 line-through",
                              )}
                              style={{ left: plannedBar.left, width: plannedBar.width, top: 5, minWidth: 6 }}
                              title={plannedTitle}
                            >
                              {plannedBar.width >= 74 ? (
                                <span className="block truncate px-1.5">
                                  {job.jobNumber} · {job.yard}
                                </span>
                              ) : null}
                            </div>
                          ) : null}
                          {showActual && actualBar ? (
                            <div
                              className={cn(
                                "absolute h-[12px] rounded-sm",
                                DRYDOCK_STATUS_SOLID_CLASSES[statusKey] ?? "bg-slate-400",
                                job.status === "CANCELLED" && "opacity-60",
                              )}
                              style={{ left: actualBar.left, width: actualBar.width, top: 30, minWidth: 4 }}
                              title={actualTitle}
                            />
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </AutoScrollToday>
            </section>

            {/* Per-job plan workflow + job orders */}
            {vesselJobs.map((job) => {
              const orders = [...job.jobOrders].sort(
                (a, b) => a.sequence - b.sequence || a.createdAt.getTime() - b.createdAt.getTime(),
              );
              const orderRows = orders.map((o) => toOrderRow(o, job.plannedEndDate));
              const jobRow = toJobRow(job);
              const released = Boolean(job.releasedAt);
              const isApproved = job.planStatus === "APPROVED";
              const isSubmitted = job.planStatus === "SUBMITTED";
              // Plan edits (job details + job orders) are allowed before approval and during a revision;
              // an approved plan is locked until someone starts a revision (Revise plan).
              const editable = canManage && !released && !isApproved;
              // Actuals (status, actual cost, days spent, % done, notes) stay editable any time before release.
              const canEditActuals = canManage && !released;
              const estTotal = estimatedOf(job);
              const actTotal = actualOf(job);
              const planHint = PLAN_HINTS[job.planStatus] ?? "";
              const revised = Boolean(job.revisedAt);
              const variance = actTotal !== null ? actTotal - estTotal : null;
              // WBS windows: per-order dates fall back to the job's window when blank.
              const plannedStartIso = toIsoDate(job.plannedStartDate);
              const plannedEndIso = toIsoDate(job.plannedEndDate);
              const actualStartIso = job.actualStartDate ? toIsoDate(job.actualStartDate) : "";
              const actualEndIso = job.actualEndDate ? toIsoDate(job.actualEndDate) : "";
              const activeOrders = orders.filter((o) => o.status !== "CANCELLED");
              // Smart release: a Completed job, or one whose non-cancelled job orders are all Completed.
              const allOrdersDone = activeOrders.length > 0 && activeOrders.every((o) => o.status === "COMPLETED");
              const completionDate = actualEndIso || today;
              const daysSpentTotal = activeOrders.some((o) => o.daysSpent !== null)
                ? activeOrders.reduce((sum, o) => sum + (o.daysSpent ?? 0), 0)
                : null;
              const avgPercentDone =
                activeOrders.length > 0
                  ? Math.round(activeOrders.reduce((sum, o) => sum + o.percentDone, 0) / activeOrders.length)
                  : null;

              return (
                <section
                  key={job.id}
                  id={`job-${job.id}`}
                  className="mt-5 scroll-mt-20 overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-slate-800">{job.jobNumber}</span>
                        <DrydockStatusBadge status={job.status} />
                        <PlanStatusBadge status={job.planStatus} />
                        {revised ? (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[.6875rem] font-semibold tracking-wide text-amber-800 uppercase">
                            rev
                          </span>
                        ) : null}
                        {job.revisionCount > 0 ? (
                          <span className="text-[.75rem] text-slate-400">
                            Revision {job.revisionCount}
                            {revised && job.revisedBy && job.revisedAt
                              ? ` · Revised by ${job.revisedBy.name} · ${formatDateTime(job.revisedAt)}`
                              : ""}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-1 text-sm font-medium text-slate-800">{job.yard}</div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        Planned {formatDate(job.plannedStartDate)} → {formatDate(job.plannedEndDate)}
                        {job.actualStartDate
                          ? ` · Actual ${formatDate(job.actualStartDate)} → ${
                              job.actualEndDate ? formatDate(job.actualEndDate) : "in progress"
                            }`
                          : ""}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                        <span>
                          Estimated total{" "}
                          <span className="font-semibold text-slate-900 tabular-nums">{formatPeso(estTotal)}</span>
                        </span>
                        <span>
                          Actual total{" "}
                          <span className="font-semibold text-slate-900 tabular-nums">
                            {actTotal !== null ? formatPeso(actTotal) : "—"}
                          </span>
                        </span>
                        {job.opexLogId ? (
                          <Link href="/opex" title="Auto-posted to OPEX as a Drydock entry">
                            <Pill tone="violet">OPEX posted</Pill>
                          </Link>
                        ) : null}
                      </div>
                      {planHint ? (
                        <div className="mt-2 flex items-start gap-1.5 text-[.75rem] leading-relaxed text-slate-500">
                          <Info className="mt-0.5 size-3.5 shrink-0" />
                          <span>{planHint}</span>
                        </div>
                      ) : null}
                      {(job.submittedBy && job.submittedAt) ||
                      (job.reviewedBy && job.reviewedAt) ||
                      (job.revisedBy && job.revisedAt) ? (
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[.75rem]">
                          {job.submittedBy && job.submittedAt ? (
                            <span className="text-slate-500">
                              Submitted by <span className="font-medium text-slate-700">{job.submittedBy.name}</span> ·{" "}
                              {formatDateTime(job.submittedAt)}
                            </span>
                          ) : null}
                          {job.reviewedBy && job.reviewedAt ? (
                            <span className={job.planStatus === "REVISION_REQUIRED" ? "text-amber-700" : "text-slate-500"}>
                              {job.planStatus === "APPROVED" ? "Approved" : "Revision requested"} by{" "}
                              <span className="font-medium">{job.reviewedBy.name}</span> ·{" "}
                              {formatDateTime(job.reviewedAt)}
                            </span>
                          ) : null}
                          {job.revisedBy && job.revisedAt ? (
                            <span className="font-medium text-amber-700">
                              Revised by {job.revisedBy.name} · {formatDateTime(job.revisedAt)}
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                      {job.reviewComments ? (
                        <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs leading-relaxed text-slate-600">
                          <span className="font-semibold text-slate-700">Review comments:</span> {job.reviewComments}
                        </div>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {view === "plan" ? (
                        <PlanWorkflowActions
                          jobId={job.id}
                          jobNumber={job.jobNumber}
                          planStatus={job.planStatus}
                          orderCount={orders.filter((o) => o.status !== "CANCELLED").length}
                          canManage={canManage}
                          canReview={canReview}
                        />
                      ) : null}
                      {canManage && !released ? (
                        <DrydockDialogButton
                          vessels={vesselOptions}
                          job={jobRow}
                          canStartDrydock={canStartDrydock}
                          variant="outline"
                          size="sm"
                          label="Edit job"
                        />
                      ) : null}
                    </div>
                  </div>

                  {isSubmitted && !released ? (
                    <div className="flex items-center gap-1.5 border-b border-slate-100 bg-amber-50/50 px-5 py-2 text-[.75rem] text-amber-800">
                      <Lock className="size-3.5 shrink-0" /> Awaiting Drydock Superintendent review — the
                      Superintendent, Fleet Manager or System Admin can still edit the plan until it is approved.
                      Changed job orders are flagged with an amber &ldquo;rev&rdquo; tag.
                    </div>
                  ) : null}
                  {isApproved && !released ? (
                    <div className="flex items-center gap-1.5 border-b border-slate-100 bg-emerald-50/50 px-5 py-2 text-[.75rem] text-emerald-800">
                      <Lock className="size-3.5 shrink-0" /> Pre-drydock plan approved — plan editing is locked. Choose
                      Revise plan to start a revision; it must be approved again by the Drydock Superintendent or System
                      Admin before it replaces this approved plan.
                    </div>
                  ) : null}

                  <div className="px-5 py-4">
                    {view === "plan" ? (
                      <>
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-semibold text-slate-900">
                            Pre-drydock plan — job orders{" "}
                            <span className="ml-1 text-xs font-normal text-slate-500">
                              WBS view · contractor, planned dates, auto Mon–Fri WorkingDays, estimated cost per job
                              order
                            </span>
                          </h3>
                          {editable ? (
                            <JobOrderDialogButton
                              jobId={job.id}
                              jobNumber={job.jobNumber}
                              mode="plan"
                              users={users}
                              defaultSequence={orders.length + 1}
                              jobPlannedStart={plannedStartIso}
                              jobPlannedEnd={plannedEndIso}
                              variant="outline"
                              size="sm"
                              label="Add job order"
                            />
                          ) : null}
                        </div>
                        {orders.length === 0 ? (
                          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/50 px-4 py-6 text-center text-xs text-slate-500">
                            No job orders yet. Add the planned repair items with their estimated costs, then submit the
                            plan for Drydock Superintendent review.
                          </div>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full min-w-[1040px] text-sm">
                              <thead>
                                <tr className="border-b border-slate-200 text-left text-[.75rem] font-semibold tracking-[0.06em] whitespace-nowrap text-slate-500 uppercase">
                                  <th className="py-2 pr-3">#</th>
                                  <th className="px-3 py-2">Job</th>
                                  <th className="px-3 py-2">Contractor</th>
                                  <th className="px-3 py-2">Priority / Owner</th>
                                  <th className="px-3 py-2">Start</th>
                                  <th className="px-3 py-2">End</th>
                                  <th
                                    className="px-3 py-2 text-right"
                                    title="Business days (Mon–Fri), inclusive, counted automatically from Start and End"
                                  >
                                    WorkingDays
                                  </th>
                                  <th className="px-3 py-2 text-right">Estimated cost</th>
                                  <th className="px-3 py-2">Status</th>
                                  {editable ? <th className="py-2 pl-3 text-right">Actions</th> : null}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {orders.map((o, idx) => {
                                  const ownStart = o.startDate ? toIsoDate(o.startDate) : "";
                                  const ownEnd = o.endDate ? toIsoDate(o.endDate) : "";
                                  const priority = resolvePriorityFor({
                                    ...jobOrderPriorityInput(o, job.plannedEndDate),
                                    urgencyOverride: o.urgencyOverride,
                                    importanceOverride: o.importanceOverride,
                                  });
                                  return (
                                    <tr
                                      key={o.id}
                                      id={`jo-${o.id}`}
                                      className={cn(
                                        "align-top",
                                        o.revisedAt && "bg-amber-50/70",
                                        focusId === o.id && "bg-teal-50/60 ring-1 ring-inset ring-teal-300",
                                      )}
                                    >
                                      <td className="py-3 pr-3 font-mono text-xs font-semibold text-slate-500 tabular-nums">
                                        {o.sequence}
                                      </td>
                                      <OrderJobCell order={o} />
                                      <OrderContractorCell contractor={o.contractor} />
                                      <td className="px-3 py-3 whitespace-nowrap">
                                        <PriorityBadges
                                          urgency={priority.urgency}
                                          importance={priority.importance}
                                          urgencyOverridden={Boolean(o.urgencyOverride)}
                                          importanceOverridden={Boolean(o.importanceOverride)}
                                        />
                                        <div className="mt-1 text-[.8125rem] text-slate-600">
                                          {o.assignedTo ? o.assignedTo.name : <span className="text-slate-400">Unassigned</span>}
                                        </div>
                                      </td>
                                      <WbsDateCells
                                        startIso={ownStart || plannedStartIso}
                                        endIso={ownEnd || plannedEndIso}
                                        startInherited={!ownStart}
                                        endInherited={!ownEnd}
                                      />
                                      <td className="px-3 py-3 text-right text-[.875rem] whitespace-nowrap text-slate-700 tabular-nums">
                                        {formatPeso(o.estimatedCost)}
                                      </td>
                                      <td className="px-3 py-3 whitespace-nowrap">
                                        <JobOrderStatusBadge status={o.status} />
                                      </td>
                                      {editable ? (
                                        <td className="py-3 pl-3">
                                          <JobOrderRowActions
                                            order={orderRows[idx]}
                                            jobId={job.id}
                                            jobNumber={job.jobNumber}
                                            mode="plan"
                                            users={users}
                                            jobPlannedStart={plannedStartIso}
                                            jobPlannedEnd={plannedEndIso}
                                            isFirst={idx === 0}
                                            isLast={idx === orders.length - 1}
                                          />
                                        </td>
                                      ) : null}
                                    </tr>
                                  );
                                })}
                              </tbody>
                              <tfoot>
                                <tr className="border-t border-slate-200 bg-slate-50/70">
                                  <td colSpan={7} className="py-2.5 pr-3 text-xs font-semibold text-slate-600">
                                    Estimated total — {orders.length} job order{orders.length === 1 ? "" : "s"}
                                  </td>
                                  <td className="px-3 py-2.5 text-right text-[.875rem] font-semibold whitespace-nowrap text-slate-900 tabular-nums">
                                    {formatPeso(estTotal)}
                                  </td>
                                  <td colSpan={editable ? 2 : 1} className="py-2.5" />
                                </tr>
                              </tfoot>
                            </table>
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-semibold text-slate-900">
                            Actual drydock chart — job orders{" "}
                            <span className="ml-1 text-xs font-normal text-slate-500">
                              WBS progress view · days spent &amp; % done tracked per job order · actual cost
                              auto-posted to OPEX as a Drydock entry
                            </span>
                          </h3>
                        </div>
                        {allOrdersDone && job.status !== "COMPLETED" ? (
                          <div className="mb-3 flex items-start gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs leading-relaxed text-emerald-900">
                            <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" />
                            <span>
                              All job orders are complete — use{" "}
                              <span className="font-semibold">Release Vessel</span> beside the Actual drydock toggle
                              above to mark this drydock job Completed (actual end {formatDate(completionDate)}) and
                              archive it in Drydock History.
                            </span>
                          </div>
                        ) : null}
                        {orders.length === 0 ? (
                          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/50 px-4 py-6 text-center text-xs text-slate-500">
                            No job orders on this job yet. Switch to the Pre-drydock plan to add them and submit the plan
                            for approval.
                          </div>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full min-w-[1240px] text-sm">
                              <thead>
                                <tr className="border-b border-slate-200 text-left text-[.75rem] font-semibold tracking-[0.06em] whitespace-nowrap text-slate-500 uppercase">
                                  <th className="py-2 pr-3">#</th>
                                  <th className="px-3 py-2">Job</th>
                                  <th className="px-3 py-2">Contractor</th>
                                  <th className="px-3 py-2">Priority / Owner</th>
                                  <th className="px-3 py-2">Start</th>
                                  <th className="px-3 py-2">End</th>
                                  <th
                                    className="px-3 py-2 text-right"
                                    title="Business days (Mon–Fri), inclusive, counted automatically from Start and End"
                                  >
                                    WorkingDays
                                  </th>
                                  <th className="px-3 py-2 text-right">Days Spent</th>
                                  <th className="px-3 py-2 text-right">% Done</th>
                                  <th className="px-3 py-2">Status</th>
                                  <th className="px-3 py-2 text-right">Estimated</th>
                                  <th className="px-3 py-2 text-right">Actual cost</th>
                                  {canEditActuals ? <th className="py-2 pl-3 text-right">Actions</th> : null}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {orders.map((o, idx) => {
                                  const ownStart = o.startDate ? toIsoDate(o.startDate) : "";
                                  const ownEnd = o.endDate ? toIsoDate(o.endDate) : "";
                                  const startIso = ownStart || actualStartIso || plannedStartIso;
                                  const endIso = ownEnd || actualEndIso || plannedEndIso;
                                  const pct = Math.min(100, Math.max(0, o.percentDone));
                                  const priority = resolvePriorityFor({
                                    ...jobOrderPriorityInput(o, job.plannedEndDate),
                                    urgencyOverride: o.urgencyOverride,
                                    importanceOverride: o.importanceOverride,
                                  });
                                  return (
                                    <tr
                                      key={o.id}
                                      id={`jo-${o.id}`}
                                      className={cn(
                                        "align-top",
                                        o.revisedAt && "bg-amber-50/70",
                                        focusId === o.id && "bg-teal-50/60 ring-1 ring-inset ring-teal-300",
                                      )}
                                    >
                                      <td className="py-3 pr-3 font-mono text-xs font-semibold text-slate-500 tabular-nums">
                                        {o.sequence}
                                      </td>
                                      <OrderJobCell order={o} />
                                      <OrderContractorCell contractor={o.contractor} />
                                      <td className="px-3 py-3 whitespace-nowrap">
                                        <PriorityBadges
                                          urgency={priority.urgency}
                                          importance={priority.importance}
                                          urgencyOverridden={Boolean(o.urgencyOverride)}
                                          importanceOverridden={Boolean(o.importanceOverride)}
                                        />
                                        <div className="mt-1 text-[.8125rem] text-slate-600">
                                          {o.assignedTo ? o.assignedTo.name : <span className="text-slate-400">Unassigned</span>}
                                        </div>
                                      </td>
                                      <WbsDateCells
                                        startIso={startIso}
                                        endIso={endIso}
                                        startInherited={!ownStart}
                                        endInherited={!ownEnd}
                                      />
                                      <td className="px-3 py-3 text-right text-[.875rem] whitespace-nowrap text-slate-700 tabular-nums">
                                        {o.daysSpent !== null ? (
                                          o.daysSpent
                                        ) : (
                                          <span className="text-slate-300">—</span>
                                        )}
                                      </td>
                                      <td className="px-3 py-3 whitespace-nowrap">
                                        <div className="flex items-center justify-end gap-1.5">
                                          <span className="h-1 w-12 overflow-hidden rounded-full bg-slate-200">
                                            <span
                                              className={cn(
                                                "block h-full rounded-full",
                                                pct >= 100 ? "bg-emerald-500" : "bg-teal-600",
                                              )}
                                              style={{ width: `${pct}%` }}
                                            />
                                          </span>
                                          <span className="w-9 text-right text-[.875rem] text-slate-700 tabular-nums">
                                            {pct}%
                                          </span>
                                        </div>
                                      </td>
                                      <td className="px-3 py-3 whitespace-nowrap">
                                        <JobOrderStatusBadge status={o.status} />
                                      </td>
                                      <td className="px-3 py-3 text-right text-xs whitespace-nowrap text-slate-500 tabular-nums">
                                        {formatPeso(o.estimatedCost)}
                                      </td>
                                      <td className="px-3 py-3 text-right text-[.875rem] font-semibold whitespace-nowrap text-slate-900 tabular-nums">
                                        {o.actualCost !== null ? (
                                          formatPeso(o.actualCost)
                                        ) : (
                                          <span className="font-normal text-slate-300">—</span>
                                        )}
                                      </td>
                                      {canEditActuals ? (
                                        <td className="py-3 pl-3">
                                          <JobOrderRowActions
                                            order={orderRows[idx]}
                                            jobId={job.id}
                                            jobNumber={job.jobNumber}
                                            mode="actual"
                                            users={users}
                                            jobPlannedStart={plannedStartIso}
                                            jobPlannedEnd={plannedEndIso}
                                            lockStructure={isApproved}
                                            isFirst={idx === 0}
                                            isLast={idx === orders.length - 1}
                                          />
                                        </td>
                                      ) : null}
                                    </tr>
                                  );
                                })}
                              </tbody>
                              <tfoot>
                                <tr className="border-t border-slate-200 bg-slate-50/70">
                                  <td colSpan={7} className="py-2.5 pr-3 text-xs font-semibold text-slate-600">
                                    Job totals — {orders.length} job order{orders.length === 1 ? "" : "s"}
                                  </td>
                                  <td className="px-3 py-2.5 text-right text-[.875rem] whitespace-nowrap text-slate-700 tabular-nums">
                                    {daysSpentTotal !== null ? (
                                      daysSpentTotal
                                    ) : (
                                      <span className="text-slate-300">—</span>
                                    )}
                                  </td>
                                  <td className="px-3 py-2.5 text-right text-[.875rem] whitespace-nowrap text-slate-700 tabular-nums">
                                    {avgPercentDone !== null ? (
                                      `${avgPercentDone}%`
                                    ) : (
                                      <span className="text-slate-300">—</span>
                                    )}
                                  </td>
                                  <td className="px-3 py-2.5" />
                                  <td className="px-3 py-2.5 text-right text-xs whitespace-nowrap text-slate-600 tabular-nums">
                                    {formatPeso(estTotal)}
                                  </td>
                                  <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                    <div className="text-[.875rem] font-semibold text-slate-900 tabular-nums">
                                      {actTotal !== null ? formatPeso(actTotal) : "—"}
                                    </div>
                                    {variance !== null ? (
                                      <div
                                        className={cn(
                                          "text-[.7188rem] tabular-nums",
                                          variance > 0 ? "text-rose-600" : "text-emerald-600",
                                        )}
                                      >
                                        {variance > 0 ? "+" : ""}
                                        {formatPeso(variance)} vs estimated
                                      </div>
                                    ) : null}
                                  </td>
                                  {canEditActuals ? <td className="py-2.5" /> : null}
                                </tr>
                              </tfoot>
                            </table>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </section>
              );
            })}
          </>
        )}

        <p className="mt-3 flex items-start gap-1.5 text-[.75rem] leading-relaxed text-slate-400">
          <Clock className="mt-0.5 size-3.5 shrink-0" /> Only a Fleet Manager or System Admin can set a job In Progress
          (moving the vessel to Drydock). Completing, cancelling or deleting the last active job returns the vessel to
          In Service. Once completed (or all job orders are completed), Release Vessel marks the job Completed if needed and
          archives it in Drydock History. Data as of{" "}
          {formatDateTime(new Date())} (Asia/Manila).
        </p>
        {!canManage ? (
          <p className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-500">
            <Ship className="size-3.5" /> Your role can view drydock jobs. Scheduling, job orders, plan review and
            release are handled by Fleet Managers, Drydock Superintendents (Technical Superintendents) and System Admins.
          </p>
        ) : null}
      </div>
    );
  }

  // ===========================================================================
  // Level 1 — month overview across vessels
  // ===========================================================================
  return (
    <div>
      {focusId ? <FocusScroll targetId={`jo-${focusId}`} /> : null}
      <PageHeader
        title="Drydock"
        description="Plan and track vessel drydocking from a month overview, then open any vessel for its full-year week/day grid and a toggle between the pre-drydock plan and the actual drydock chart. Costs are entered per job order and summed automatically."
        actions={
          <>
            <Link
              href="/drydock/history"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-[.875rem] font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <History className="size-4" /> Drydock History
            </Link>
            <ExportButtons payload={exportPayload} size="default" />
            {canManage ? <DrydockDialogButton vessels={vesselOptions} canStartDrydock={canStartDrydock} /> : null}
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
          <SelectNative name="vessel" defaultValue="" aria-label="Open a vessel's full-year grid" wrapperClassName="w-[170px]">
            <option value="">All vessels</option>
            {vessels.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </SelectNative>
          <span className="ml-1 text-xs font-medium text-slate-500">Status</span>
          <SelectNative
            name="status"
            defaultValue={statusFilter}
            aria-label="Filter by status"
            wrapperClassName="w-[140px]"
          >
            <option value="">All statuses</option>
            {DRYDOCK_STATUSES.map((s) => (
              <option key={s} value={s}>
                {DRYDOCK_STATUS_LABELS[s]}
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
              href="/drydock"
              className="inline-flex h-9 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              <X className="size-3.5" /> Reset
            </Link>
          ) : null}
        </form>
        <div className="text-xs text-slate-500">
          <span className="font-medium text-slate-700">{year}</span>
          {" · all vessels"}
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
          <div className={kpiSub}>Summed from job orders · excludes cancelled jobs</div>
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

      {/* Month overview Gantt */}
      <section className="mt-5 overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <CalendarRange className="size-4 text-teal-700" /> Drydock timeline — {year} · month overview
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Select a vessel to open its full-year week/day grid, or use the vessel filter. Light bars are planned dates;
              solid bars are actual dates (in-progress jobs extend to today).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[.75rem] text-slate-600">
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
                  : "Jobs scheduled by Fleet Managers, Drydock Superintendents or System Admins appear on the timeline here."
              }
              action={
                canManage && vessels.length > 0 ? (
                  <DrydockDialogButton vessels={vesselOptions} canStartDrydock={canStartDrydock} />
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <div className="min-w-[860px]">
              {/* Month header */}
              <div className="grid grid-cols-[220px_minmax(0,1fr)] border-b border-slate-200 bg-slate-50/70">
                <div className="px-4 py-2.5 text-[.6875rem] font-semibold tracking-[0.08em] text-slate-500 uppercase">
                  Vessel / job
                </div>
                <div className="grid grid-cols-12">
                  {MONTHS.map((m) => (
                    <div
                      key={m}
                      className="border-l border-slate-200/70 px-1 py-2.5 text-center text-[.6875rem] font-semibold tracking-wide text-slate-500 uppercase"
                    >
                      {m}
                    </div>
                  ))}
                </div>
              </div>

              {ganttVessels.map((vessel) => {
                const vesselJobs = jobsByVessel.get(vessel.id) ?? [];
                return (
                  <div
                    key={vessel.id}
                    className="grid grid-cols-[220px_minmax(0,1fr)] border-b border-slate-100 last:border-b-0"
                  >
                    <div className="flex flex-col justify-center gap-1.5 px-4 py-3">
                      <Link
                        href={drillHref(vessel.id, undefined, year, statusFilter)}
                        className="truncate text-[.875rem] font-semibold text-slate-800 hover:text-teal-700 hover:underline"
                        title={`Open ${vessel.name} full-year week/day grid`}
                      >
                        {vessel.name}
                      </Link>
                      <VesselStatusBadge status={vessel.status} />
                      <div className="text-[.75rem] text-slate-400">
                        {vesselJobs.length} job{vesselJobs.length === 1 ? "" : "s"}
                      </div>
                      <Link
                        href={drillHref(vessel.id, undefined, year, statusFilter)}
                        className="inline-flex items-center gap-1 text-[.75rem] font-medium text-teal-700 hover:underline"
                      >
                        Open full-year grid →
                      </Link>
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
                          const est = estimatedOf(job);
                          const act = actualOf(job);
                          const plannedTitle = `${job.jobNumber} · ${job.yard}\nPlan: ${
                            PLAN_STATUS_LABELS[job.planStatus as PlanStatusKey] ?? job.planStatus
                          }\nPlanned: ${formatDate(job.plannedStartDate)} → ${formatDate(
                            job.plannedEndDate,
                          )}\nEstimated: ${formatPeso(est)}\nStatus: ${
                            DRYDOCK_STATUS_LABELS[statusKey] ?? job.status
                          }\n${job.scope}`;
                          const actualTitle = job.actualStartDate
                            ? `${job.jobNumber} actual: ${formatDate(job.actualStartDate)} → ${
                                job.actualEndDate
                                  ? formatDate(job.actualEndDate)
                                  : job.status === "IN_PROGRESS"
                                    ? "today (in progress)"
                                    : "open"
                              }\nActual cost: ${act !== null ? formatPeso(act) : "not recorded"}`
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
                                    "absolute h-[18px] overflow-hidden rounded-md text-[.7188rem] leading-[18px] font-medium whitespace-nowrap ring-1",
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
              {year} · all vessels{statusFilter ? ` · ${DRYDOCK_STATUS_LABELS[statusFilter]}` : ""} · newest planned
              dates first
            </p>
          </div>
          {canManage ? (
            <DrydockDialogButton
              vessels={vesselOptions}
              canStartDrydock={canStartDrydock}
              variant="outline"
              size="sm"
              label="Schedule job"
            />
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
            <table className="w-full min-w-[1120px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-left text-[.75rem] font-semibold tracking-[0.06em] whitespace-nowrap text-slate-500 uppercase">
                  <th className="px-5 py-3">Job #</th>
                  <th className="px-4 py-3">Vessel / shipyard</th>
                  <th className="px-4 py-3">Scope</th>
                  <th className="px-4 py-3">Status / plan</th>
                  <th className="px-4 py-3">Planned</th>
                  <th className="px-4 py-3">Actual</th>
                  <th className="px-4 py-3 text-right">Est. cost</th>
                  <th className="px-4 py-3 text-right">Actual cost</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...filteredJobs]
                  .sort((a, b) => b.plannedStartDate.getTime() - a.plannedStartDate.getTime())
                  .map((job) => {
                    const row = jobRows.get(job.id)!;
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
                            <div className="mt-1 max-w-[160px] truncate text-[.75rem] text-slate-400" title={row.notes}>
                              {row.notes}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-4 py-3.5">
                          <Link
                            href={drillHref(row.vesselId, undefined, year, statusFilter)}
                            className="text-[.875rem] font-medium whitespace-nowrap text-slate-700 hover:text-teal-700 hover:underline"
                            title={`Open ${row.vesselName} full-year week/day grid`}
                          >
                            {row.vesselName}
                          </Link>
                          <div className="mt-0.5 text-xs text-slate-500">{row.yard}</div>
                        </td>
                        <td className="max-w-[280px] px-4 py-3.5">
                          <p className="line-clamp-2 text-[.8438rem] leading-relaxed text-slate-600" title={row.scope}>
                            {row.scope}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <div className="flex flex-col items-start gap-1">
                            <DrydockStatusBadge status={row.status} />
                            <PlanStatusBadge status={row.planStatus} />
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-xs whitespace-nowrap text-slate-600 tabular-nums">
                          <div>{formatDate(row.plannedStartDate)} →</div>
                          <div>{formatDate(row.plannedEndDate)}</div>
                          {row.status === "PLANNED" ? (
                            <div className="mt-1 text-[.75rem] text-slate-400">
                              {daysToStart > 0
                                ? `starts in ${daysToStart}d`
                                : daysToStart === 0
                                  ? "starts today"
                                  : `${Math.abs(daysToStart)}d past planned start`}
                            </div>
                          ) : row.status === "IN_PROGRESS" ? (
                            <div className="mt-1 text-[.75rem] text-blue-600">
                              {daysToEnd >= 0
                                ? `${daysToEnd}d to planned end`
                                : `${Math.abs(daysToEnd)}d past planned end`}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-4 py-3.5 text-xs whitespace-nowrap text-slate-600 tabular-nums">
                          {row.actualStartDate ? (
                            <>
                              <div>{formatDate(row.actualStartDate)} →</div>
                              <div>
                                {row.actualEndDate
                                  ? formatDate(row.actualEndDate)
                                  : row.status === "IN_PROGRESS"
                                    ? "in progress"
                                    : "—"}
                              </div>
                            </>
                          ) : (
                            <span className="text-slate-300">Not recorded</span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-right text-[.875rem] whitespace-nowrap text-slate-700 tabular-nums">
                          {formatPeso(row.estimatedTotal)}
                        </td>
                        <td className="px-4 py-3.5 text-right whitespace-nowrap">
                          {row.actualTotal !== null ? (
                            <div className="text-[.875rem] font-semibold text-slate-900 tabular-nums">
                              {formatPeso(row.actualTotal)}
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
                          <DrydockRowActions
                            job={row}
                            vessels={vesselOptions}
                            canManage={canManage}
                            canStartDrydock={canStartDrydock}
                          />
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
                  <td className="px-4 py-3 text-right text-[.875rem] font-semibold whitespace-nowrap text-slate-900 tabular-nums">
                    {formatPeso(estimatedTotal)}
                  </td>
                  <td className="px-4 py-3 text-right text-[.875rem] font-semibold whitespace-nowrap text-slate-900 tabular-nums">
                    {formatPeso(actualTotal)}
                  </td>
                  <td className="px-5 py-3" />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      <p className="mt-3 flex items-start gap-1.5 text-[.75rem] leading-relaxed text-slate-400">
        <Clock className="mt-0.5 size-3.5 shrink-0" /> Only a Fleet Manager or System Admin can set a job In Progress
        (moving the vessel to Drydock). Completing, cancelling or deleting the last active job returns the vessel to In
        Service. Once completed (or all job orders are completed), Release Vessel marks the job Completed if needed and
        archives it in Drydock History. Data as of{" "}
        {formatDateTime(new Date())} (Asia/Manila).
      </p>
      {!canManage ? (
        <p className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-500">
          <Ship className="size-3.5" /> Your role can view drydock jobs. Scheduling, job orders, plan review and release
          are handled by Fleet Managers, Drydock Superintendents (Technical Superintendents) and System Admins.
        </p>
      ) : null}
    </div>
  );
}
