import Link from "next/link";
import {
  AlarmClock,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  LifeBuoy,
  Search,
  ShieldAlert,
  Ship,
  X,
} from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getSettings } from "@/lib/settings";
import {
  AUDIT_TYPES,
  AUDIT_TYPE_LABELS,
  DRILL_TYPES,
  DRILL_TYPE_META,
  NCR_STATUSES,
  NCR_STATUS_LABELS,
  QUADRANTS,
  QUADRANT_META,
  SEVERITIES,
  SEVERITY_LABELS,
  WORK_ORDER_STATUS_LABELS,
  type AuditTypeKey,
  type DrillTypeKey,
  type NcrStatusKey,
  type QuadrantKey,
  type SeverityKey,
  type WorkOrderStatusKey,
} from "@/lib/constants";
import { addDaysIso, daysUntil, formatDate, formatDateTime, toIsoDate, todayIso } from "@/lib/dates";
import { getDrillStatus, type DrillStatusKey } from "@/lib/drill-status";
import { quadrantForPriority, resolvePriorityFor, suggestPriority } from "@/lib/priority";
import { EmptyState } from "@/components/shared/empty-state";
import { ExportButtons, type ExportPayload } from "@/components/shared/export-buttons";
import { FocusScroll } from "@/components/shared/focus-scroll";
import { PageHeader } from "@/components/shared/page-header";
import { SelectNative } from "@/components/shared/select-native";
import { TabNav } from "@/components/shared/tab-nav";
import { Pill, type Tone } from "@/components/shared/badges";
import { AuditsCalendar, type CalendarEvent } from "./audits-calendar";
import { ConvertDrillTaskButton, DeleteDrillButton, LogDrillButton } from "./drill-dialogs";
import { NewNcrButton, NcrCard, type NcrRow } from "./ncr-dialogs";

export const metadata = { title: "Audits & NCRs" };
export const dynamic = "force-dynamic";

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

const DRILL_TONE: Record<DrillStatusKey, Tone> = {
  CURRENT: "green",
  DUE_SOON: "yellow",
  OVERDUE: "red",
  NO_RECORD: "slate",
};

type MatrixCell = {
  status: DrillStatusKey;
  lastIso: string | null;
  nextDue: string | null;
  daysToDue: number | null;
};

function cellPillLabel(cell: MatrixCell): string {
  if (cell.status === "NO_RECORD") return "No record";
  if (cell.status === "OVERDUE") return `Overdue ${Math.abs(cell.daysToDue ?? 0)}d`;
  if (cell.status === "DUE_SOON") {
    if (cell.daysToDue === 0) return "Due today";
    return `Due in ${cell.daysToDue}d`;
  }
  return "Current";
}

export default async function AuditsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const user = await requireUser();
  const settings = await getSettings();

  const canManageNcrs = can(user.role, "audits.manage");
  const canManageDrills = can(user.role, "drills.manage");

  const tab = one(params.tab) === "drills" ? "drills" : "ncrs";
  const vesselFilter = one(params.vessel);
  const searchQuery = one(params.q);
  const ncrStatusRaw = one(params.ncrStatus) || one(params.status);
  const ncrStatusFilter = (NCR_STATUSES as readonly string[]).includes(ncrStatusRaw) ? ncrStatusRaw : "";
  const severityFilter = one(params.severity);
  const auditTypeFilter = one(params.auditType);
  const priorityRaw = one(params.priority);
  const priorityFilter = (QUADRANTS as readonly string[]).includes(priorityRaw) ? priorityRaw : "";
  const focusId = one(params.focus);

  // Calendar month (?month=YYYY-MM); defaults to the current portal month.
  const today = todayIso();
  const currentMonth = today.slice(0, 7);
  const monthParam = one(params.month);
  const calendarMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(monthParam) ? monthParam : currentMonth;
  const [calYear, calMonthNumber] = calendarMonth.split("-").map(Number);
  const calendarStart = new Date(Date.UTC(calYear, calMonthNumber - 1, 1));
  const calendarEnd = new Date(Date.UTC(calYear, calMonthNumber, 1));
  // Certificates are only shown within a -45 / +60 day window around today.
  const certWindowStart = new Date(`${addDaysIso(today, -45)}T00:00:00.000Z`);
  const certWindowEnd = new Date(`${addDaysIso(today, 60)}T00:00:00.000Z`);
  const certRangeStart = calendarStart > certWindowStart ? calendarStart : certWindowStart;
  const certRangeEnd = calendarEnd < certWindowEnd ? calendarEnd : certWindowEnd;

  const [vessels, users, ncrs, drills, calendarCerts, calendarWos] = await Promise.all([
    prisma.vessel.findMany({ select: { id: true, name: true, type: true }, orderBy: { name: "asc" } }),
    prisma.user.findMany({ where: { active: true }, select: { id: true, name: true, role: true }, orderBy: { name: "asc" } }),
    prisma.auditNcr.findMany({
      include: {
        vessel: { select: { id: true, name: true } },
        assignedTo: { select: { id: true, name: true } },
        closedBy: { select: { name: true } },
        evidence: {
          include: { file: { select: { id: true, originalName: true, mimeType: true } } },
          orderBy: { createdAt: "asc" },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.safetyDrill.findMany({
      include: {
        vessel: { select: { id: true, name: true } },
        conductedBy: { select: { name: true } },
      },
      orderBy: [{ completedDate: "desc" }, { createdAt: "desc" }],
    }),
    prisma.certificate.findMany({
      where: {
        lifecycle: "ACTIVE",
        expiryDate: { gte: certRangeStart, lt: certRangeEnd },
      },
      include: { vessel: { select: { id: true, name: true } } },
      orderBy: { expiryDate: "asc" },
    }),
    prisma.defectWorkOrder.findMany({
      where: { createdAt: { gte: calendarStart, lt: calendarEnd } },
      include: { vessel: { select: { id: true, name: true } } },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  // ---------------------------------------------------------------------------
  // Calendar events + month-switch links (preserve the other query params)
  // ---------------------------------------------------------------------------
  const calendarEvents: CalendarEvent[] = [
    ...ncrs.map<CalendarEvent>((ncr) => ({
      date: toIsoDate(ncr.dueDate),
      type: "ncr",
      title: `${ncr.ncrNumber} — ${ncr.vessel.name}`,
      meta: `NCR due · ${NCR_STATUS_LABELS[ncr.status as NcrStatusKey] ?? ncr.status} · ${
        SEVERITY_LABELS[ncr.severity as SeverityKey] ?? ncr.severity
      } severity`,
      href: "/audits",
    })),
    ...drills
      .filter((drill) => drill.scheduledDate !== null)
      .map<CalendarEvent>((drill) => ({
        date: toIsoDate(drill.scheduledDate),
        type: "drill",
        title: `${DRILL_TYPE_META[drill.drillType as DrillTypeKey]?.label ?? drill.drillType} — ${drill.vessel.name}`,
        meta: `Scheduled drill · last completed ${formatDate(drill.completedDate)}`,
        href: `/audits?tab=drills&vessel=${drill.vessel.id}`,
      })),
    ...calendarCerts.map<CalendarEvent>((cert) => ({
      date: toIsoDate(cert.expiryDate),
      type: "cert",
      title: `${cert.docType} — ${cert.vessel.name}`,
      meta: `Expires · Cert No. ${cert.certNumber}`,
      href: "/certificates",
    })),
    ...calendarWos.map<CalendarEvent>((wo) => ({
      date: toIsoDate(wo.createdAt),
      type: "wo",
      title: `${wo.woNumber} — ${wo.vessel.name}`,
      meta: `Maintenance item reported · ${
        WORK_ORDER_STATUS_LABELS[wo.status as WorkOrderStatusKey] ?? wo.status
      }`,
      href: "/maintenance?tab=work-orders",
    })),
  ];

  function shiftMonth(key: string, delta: number): string {
    const [year, month] = key.split("-").map(Number);
    const shifted = new Date(Date.UTC(year, month - 1 + delta, 1));
    return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}`;
  }

  function monthHref(month: string, includeMonth: boolean): string {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (key === "month") continue;
      const single = (Array.isArray(value) ? value[0] : value)?.trim();
      if (single) search.set(key, single);
    }
    if (includeMonth && month !== currentMonth) search.set("month", month);
    const query = search.toString();
    return `/audits${query ? `?${query}` : ""}`;
  }

  const prevMonthHref = monthHref(shiftMonth(calendarMonth, -1), true);
  const nextMonthHref = monthHref(shiftMonth(calendarMonth, 1), true);
  const thisMonthHref = calendarMonth !== currentMonth ? monthHref(currentMonth, false) : null;

  const vesselOptions = vessels.map((v) => ({ id: v.id, name: v.name }));
  const userOptions = users.map((u) => ({ id: u.id, name: u.name, role: u.role }));

  // ---------------------------------------------------------------------------
  // NCR rows, stats and filtering
  // ---------------------------------------------------------------------------
  const ncrRows: (NcrRow & { dueIso: string; closedAtMs: number; quadrant: QuadrantKey })[] = ncrs.map((ncr) => {
    const dueIso = toIsoDate(ncr.dueDate);
    const baseInput = { daysUntilDue: daysUntil(dueIso), severity: ncr.severity };
    const suggested = suggestPriority(baseInput);
    const resolved = resolvePriorityFor({
      ...baseInput,
      urgencyOverride: ncr.urgencyOverride,
      importanceOverride: ncr.importanceOverride,
    });
    return {
      id: ncr.id,
      ncrNumber: ncr.ncrNumber,
      vesselId: ncr.vesselId,
      vesselName: ncr.vessel.name,
      auditType: ncr.auditType,
      finding: ncr.finding,
      severity: ncr.severity,
      status: ncr.status,
      assignedToId: ncr.assignedTo?.id ?? "",
      assignedToName: ncr.assignedTo?.name ?? "",
      dueDate: dueIso,
      dueIso,
      rootCause: ncr.rootCause ?? "",
      correctiveAction: ncr.correctiveAction ?? "",
      closureNotes: ncr.closureNotes ?? "",
      closedAtLabel: ncr.closedAt ? formatDate(ncr.closedAt) : "",
      closedAtMs: ncr.closedAt ? ncr.closedAt.getTime() : 0,
      closedByName: ncr.closedBy?.name ?? "",
      createdLabel: formatDate(ncr.createdAt),
      urgencyOverride: ncr.urgencyOverride ?? "",
      importanceOverride: ncr.importanceOverride ?? "",
      suggested,
      urgency: resolved.urgency,
      importance: resolved.importance,
      quadrant: quadrantForPriority({
        ...baseInput,
        urgencyOverride: ncr.urgencyOverride,
        importanceOverride: ncr.importanceOverride,
      }),
      evidence: ncr.evidence.map((ev) => ({
        id: ev.id,
        fileId: ev.fileId,
        fileName: ev.file.originalName,
        mimeType: ev.file.mimeType,
        caption: ev.caption ?? "",
        uploadedLabel: formatDate(ev.createdAt),
      })),
    };
  });

  const openNcrRows = ncrRows.filter((n) => n.status !== "CLOSED");
  const closedNcrRows = ncrRows.filter((n) => n.status === "CLOSED");
  const openOnlyCount = ncrRows.filter((n) => n.status === "OPEN").length;
  const inProgressCount = ncrRows.filter((n) => n.status === "IN_PROGRESS").length;
  const overdueNcrRows = openNcrRows.filter((n) => daysUntil(n.dueIso) < 0);
  const criticalOpenCount = openNcrRows.filter((n) => n.severity === "CRITICAL").length;
  const highOpenCount = openNcrRows.filter((n) => n.severity === "HIGH").length;

  const ncrQuery = searchQuery.toLowerCase();
  const filteredNcrs = ncrRows
    .filter((n) => (ncrStatusFilter ? n.status === ncrStatusFilter : true))
    .filter((n) => (severityFilter && (SEVERITIES as readonly string[]).includes(severityFilter) ? n.severity === severityFilter : true))
    .filter((n) => (auditTypeFilter && (AUDIT_TYPES as readonly string[]).includes(auditTypeFilter) ? n.auditType === auditTypeFilter : true))
    .filter((n) => (priorityFilter ? n.quadrant === priorityFilter : true))
    .filter((n) => (vesselFilter ? n.vesselId === vesselFilter : true))
    .filter((n) =>
      ncrQuery
        ? [
            n.ncrNumber,
            n.finding,
            n.rootCause,
            n.correctiveAction,
            n.closureNotes,
            n.vesselName,
            n.assignedToName,
          ].some((field) => field.toLowerCase().includes(ncrQuery))
        : true,
    )
    .sort((a, b) => {
      const rank: Record<string, number> = { OPEN: 0, IN_PROGRESS: 1, CLOSED: 2 };
      const byStatus = (rank[a.status] ?? 9) - (rank[b.status] ?? 9);
      if (byStatus !== 0) return byStatus;
      if (a.status === "CLOSED" && b.status === "CLOSED") return b.closedAtMs - a.closedAtMs;
      return a.dueIso.localeCompare(b.dueIso);
    });

  const hasNcrFilters = Boolean(
    ncrStatusFilter || severityFilter || auditTypeFilter || priorityFilter || vesselFilter || searchQuery,
  );
  const ncrClearHref = `/audits${vesselFilter ? `?vessel=${vesselFilter}` : ""}`;

  const ncrExport: ExportPayload = {
    filename: "ncr-tracker",
    title: "Non-Conformity Report (NCR) Tracker",
    subtitle: `${settings.companyName} · ${filteredNcrs.length} NCR(s) · as of ${formatDate(today)}`,
    orientation: "landscape",
    columns: [
      { header: "NCR #", key: "ncrNumber" },
      { header: "Vessel", key: "vessel" },
      { header: "Audit Type", key: "auditType" },
      { header: "Severity", key: "severity" },
      { header: "Status", key: "status" },
      { header: "Priority", key: "priority" },
      { header: "Finding", key: "finding" },
      { header: "Root Cause", key: "rootCause" },
      { header: "Corrective / Preventive Action", key: "capa" },
      { header: "Owner", key: "owner" },
      { header: "Target Closure", key: "dueDate" },
      { header: "Due Position", key: "duePosition" },
      { header: "Closed On", key: "closedAt" },
      { header: "Closed By", key: "closedBy" },
      { header: "Closure Notes", key: "closureNotes" },
      { header: "Evidence Files", key: "evidence" },
    ],
    rows: filteredNcrs.map((n) => {
      const days = daysUntil(n.dueIso);
      return {
        ncrNumber: n.ncrNumber,
        vessel: n.vesselName,
        auditType: AUDIT_TYPE_LABELS[n.auditType as AuditTypeKey] ?? n.auditType,
        severity: SEVERITY_LABELS[n.severity as SeverityKey] ?? n.severity,
        status: NCR_STATUS_LABELS[n.status as NcrStatusKey] ?? n.status,
        priority: `${QUADRANT_META[n.quadrant].label} (U ${n.urgency} / I ${n.importance})`,
        finding: n.finding,
        rootCause: n.rootCause,
        capa: n.correctiveAction,
        owner: n.assignedToName,
        dueDate: n.dueIso,
        duePosition:
          n.status === "CLOSED" ? "" : days < 0 ? `${Math.abs(days)} day(s) overdue` : `${days} day(s) remaining`,
        closedAt: n.closedAtLabel,
        closedBy: n.closedByName,
        closureNotes: n.closureNotes,
        evidence: n.evidence.length > 0 ? n.evidence.map((e) => e.caption || e.fileName).join("; ") : "",
      };
    }),
  };

  // ---------------------------------------------------------------------------
  // Drill readiness matrix
  // ---------------------------------------------------------------------------
  const latestByVesselType = new Map<string, Date>();
  for (const drill of drills) {
    const key = `${drill.vesselId}::${drill.drillType}`;
    if (!latestByVesselType.has(key)) latestByVesselType.set(key, drill.completedDate);
  }
  const hasOtherDrills = drills.some((d) => d.drillType === "OTHER");
  const matrixTypes = DRILL_TYPES.filter((t) => t !== "OTHER" || hasOtherDrills);
  const matrixVessels = vesselFilter ? vessels.filter((v) => v.id === vesselFilter) : vessels;

  const matrix = new Map<string, MatrixCell>();
  const fleetStats = { current: 0, dueSoon: 0, overdue: 0, noRecord: 0, total: 0 };
  for (const vessel of matrixVessels) {
    for (const type of matrixTypes) {
      const last = latestByVesselType.get(`${vessel.id}::${type}`) ?? null;
      const info = getDrillStatus(DRILL_TYPE_META[type].intervalDays, last);
      const cell: MatrixCell = {
        status: info.status,
        lastIso: last ? toIsoDate(last) : null,
        nextDue: info.nextDue,
        daysToDue: info.daysToDue,
      };
      matrix.set(`${vessel.id}::${type}`, cell);
      fleetStats.total += 1;
      if (info.status === "CURRENT") fleetStats.current += 1;
      else if (info.status === "DUE_SOON") fleetStats.dueSoon += 1;
      else if (info.status === "OVERDUE") fleetStats.overdue += 1;
      else fleetStats.noRecord += 1;
    }
  }
  const readinessPct = fleetStats.total > 0 ? Math.round((fleetStats.current / fleetStats.total) * 100) : 100;
  const drillsNeedingAction = fleetStats.overdue + fleetStats.noRecord;

  const filteredDrillLogs = drills.filter((d) => (vesselFilter ? d.vesselId === vesselFilter : true));
  const drillLogsShown = filteredDrillLogs.slice(0, 60);

  const drillExport: ExportPayload = {
    filename: "drill-log",
    title: "Safety Drill Log",
    subtitle: `${settings.companyName} · ${filteredDrillLogs.length} entr${filteredDrillLogs.length === 1 ? "y" : "ies"} · as of ${formatDate(today)}`,
    orientation: "landscape",
    columns: [
      { header: "Date Completed", key: "date" },
      { header: "Vessel", key: "vessel" },
      { header: "Drill Type", key: "type" },
      { header: "Interval (days)", key: "interval" },
      { header: "Remarks", key: "remarks" },
      { header: "Recorded By", key: "recordedBy" },
    ],
    rows: filteredDrillLogs.map((d) => ({
      date: toIsoDate(d.completedDate),
      vessel: d.vessel.name,
      type: DRILL_TYPE_META[d.drillType as DrillTypeKey]?.label ?? d.drillType,
      interval: DRILL_TYPE_META[d.drillType as DrillTypeKey]?.intervalDays ?? "",
      remarks: d.remarks ?? "",
      recordedBy: d.conductedBy?.name ?? "",
    })),
  };

  // ---------------------------------------------------------------------------
  // Render helpers
  // ---------------------------------------------------------------------------
  const kpiCard = "rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]";
  const kpiLabel = "text-[.75rem] font-semibold tracking-[0.08em] text-slate-500 uppercase";
  const kpiValue = "mt-1.5 text-[1.75rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums";
  const kpiSub = "mt-2 text-xs leading-relaxed text-slate-500";
  const vesselParam = vesselFilter ? `vessel=${vesselFilter}` : "";

  return (
    <div>
      <PageHeader
        title="Audits & NCRs"
        description="Audit findings, corrective actions (CAPA) with evidence, and the fleet safety-drill readiness matrix."
        actions={
          tab === "ncrs" ? (
            <>
              <ExportButtons payload={ncrExport} />
              {canManageNcrs ? (
                <NewNcrButton vessels={vesselOptions} users={userOptions} defaultVesselId={vesselFilter || undefined} />
              ) : null}
            </>
          ) : (
            <>
              <ExportButtons payload={drillExport} />
              {canManageDrills ? (
                <LogDrillButton vessels={vesselOptions} defaultVesselId={vesselFilter || undefined} />
              ) : null}
            </>
          )
        }
      />

      <AuditsCalendar
        month={calendarMonth}
        today={today}
        prevHref={prevMonthHref}
        nextHref={nextMonthHref}
        thisMonthHref={thisMonthHref}
        events={calendarEvents}
      />

      <TabNav
        current={tab}
        tabs={[
          {
            key: "ncrs",
            label: "NCR tracker",
            count: ncrRows.length,
            href: `/audits${vesselFilter ? `?tab=ncrs&${vesselParam}` : ""}`,
          },
          {
            key: "drills",
            label: "Safety drills",
            count: drills.length,
            href: `/audits?tab=drills${vesselParam ? `&${vesselParam}` : ""}`,
          },
        ]}
      />

      {tab === "ncrs" ? (
        <>
          {/* NCR KPI strip */}
          <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
            <div className={kpiCard}>
              <div className="flex items-start justify-between gap-2">
                <span className={kpiLabel}>Open NCRs</span>
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#0c2140] text-teal-300">
                  <ClipboardList className="size-4" />
                </span>
              </div>
              <div className={kpiValue}>{openNcrRows.length}</div>
              <div className={kpiSub}>
                {openOnlyCount} open · {inProgressCount} in progress
              </div>
            </div>

            <div className={kpiCard}>
              <div className="flex items-start justify-between gap-2">
                <span className={kpiLabel}>Overdue</span>
                <span
                  className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${
                    overdueNcrRows.length > 0 ? "bg-red-50 text-red-600" : "bg-emerald-50 text-emerald-600"
                  }`}
                >
                  <AlarmClock className="size-4" />
                </span>
              </div>
              <div className={`${kpiValue} ${overdueNcrRows.length > 0 ? "text-red-600" : ""}`}>
                {overdueNcrRows.length}
              </div>
              <div className={kpiSub}>
                {overdueNcrRows.length > 0 ? "Past the target closure date" : "No open NCR is past its due date"}
              </div>
            </div>

            <div className={kpiCard}>
              <div className="flex items-start justify-between gap-2">
                <span className={kpiLabel}>Critical / high open</span>
                <span
                  className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${
                    criticalOpenCount > 0 ? "bg-red-50 text-red-600" : "bg-orange-50 text-orange-600"
                  }`}
                >
                  <ShieldAlert className="size-4" />
                </span>
              </div>
              <div className={kpiValue}>{criticalOpenCount + highOpenCount}</div>
              <div className={kpiSub}>
                {criticalOpenCount} critical · {highOpenCount} high severity
              </div>
            </div>

            <div className={kpiCard}>
              <div className="flex items-start justify-between gap-2">
                <span className={kpiLabel}>Closed &amp; verified</span>
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                  <CheckCircle2 className="size-4" />
                </span>
              </div>
              <div className={kpiValue}>{closedNcrRows.length}</div>
              <div className={kpiSub}>
                {ncrRows.length > 0
                  ? `${Math.round((closedNcrRows.length / ncrRows.length) * 100)}% of all NCRs closed`
                  : "No NCRs recorded yet"}
              </div>
            </div>
          </div>

          {/* Filters */}
          <div className="mt-5 overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <form method="GET" action="/audits" className="flex flex-wrap items-center gap-2 px-4 py-3.5">
              <input type="hidden" name="tab" value="ncrs" />
              <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  name="q"
                  defaultValue={searchQuery}
                  placeholder="Search NCR #, finding, CAPA, owner…"
                  aria-label="Search NCRs"
                  className="h-9 w-full rounded-lg border border-input bg-white pr-3 pl-8 text-sm shadow-xs outline-none placeholder:text-slate-400 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40"
                />
              </div>
              <SelectNative name="ncrStatus" defaultValue={ncrStatusFilter} aria-label="Filter by NCR status" wrapperClassName="w-[140px]">
                <option value="">All statuses</option>
                {NCR_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {NCR_STATUS_LABELS[s]}
                  </option>
                ))}
              </SelectNative>
              <SelectNative name="severity" defaultValue={severityFilter} aria-label="Filter by severity" wrapperClassName="w-[130px]">
                <option value="">All severities</option>
                {SEVERITIES.map((s) => (
                  <option key={s} value={s}>
                    {SEVERITY_LABELS[s]}
                  </option>
                ))}
              </SelectNative>
              <SelectNative name="auditType" defaultValue={auditTypeFilter} aria-label="Filter by audit type" wrapperClassName="w-[150px]">
                <option value="">All audit types</option>
                {AUDIT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {AUDIT_TYPE_LABELS[t]}
                  </option>
                ))}
              </SelectNative>
              <SelectNative name="priority" defaultValue={priorityFilter} aria-label="Filter by priority quadrant" wrapperClassName="w-[150px]">
                <option value="">All priorities</option>
                {QUADRANTS.map((q) => (
                  <option key={q} value={q}>
                    {QUADRANT_META[q].label}
                  </option>
                ))}
              </SelectNative>
              <SelectNative name="vessel" defaultValue={vesselFilter} aria-label="Filter by vessel" wrapperClassName="w-[150px]">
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
              {hasNcrFilters ? (
                <Link
                  href={ncrClearHref}
                  className="inline-flex h-9 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                >
                  <X className="size-3.5" /> Clear
                </Link>
              ) : null}
            </form>
          </div>

          {/* NCR list */}
          {filteredNcrs.length === 0 ? (
            <div className="mt-4 rounded-xl border border-slate-200/80 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <EmptyState
                icon={ClipboardList}
                title={hasNcrFilters ? "No NCRs match these filters" : "No non-conformities recorded yet"}
                description={
                  hasNcrFilters
                    ? "Try clearing the search or switching filters to see all findings."
                    : canManageNcrs
                      ? "Log findings from MARINA, PCG, class, internal or P&I audits with an owner, due date and corrective action. Attach evidence as it is completed."
                      : "Findings logged by the Safety / Compliance team will appear here."
                }
                action={
                  hasNcrFilters ? (
                    <Link
                      href={ncrClearHref}
                      className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Clear filters
                    </Link>
                  ) : canManageNcrs ? (
                    <NewNcrButton vessels={vesselOptions} users={userOptions} defaultVesselId={vesselFilter || undefined} />
                  ) : undefined
                }
              />
            </div>
          ) : (
            <div className="mt-4 space-y-3.5">
              {focusId ? <FocusScroll targetId={`ncr-${focusId}`} /> : null}
              {filteredNcrs.map((row) => (
                <NcrCard
                  key={row.id}
                  ncr={row}
                  vessels={vesselOptions}
                  users={userOptions}
                  canManage={canManageNcrs}
                  focused={row.id === focusId}
                />
              ))}
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-500">
            <span>
              Showing {filteredNcrs.length} of {ncrRows.length} NCR(s)
              {hasNcrFilters ? " (filtered)" : ""}
            </span>
            <span className="text-slate-400">
              Workflow: Open → In Progress → Closed (closure notes required) · Reopen if the issue recurs
            </span>
          </div>

          {!canManageNcrs ? (
            <p className="mt-2 text-xs text-slate-500">
              Your role has read access to audit findings and evidence. Logging, editing, closing and evidence uploads
              are handled by Safety / Compliance and System Admins.
            </p>
          ) : null}
        </>
      ) : (
        <>
          {/* Drill KPI strip */}
          <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
            <div className={kpiCard}>
              <div className="flex items-start justify-between gap-2">
                <span className={kpiLabel}>Fleet drill readiness</span>
                <span
                  className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${
                    drillsNeedingAction > 0 ? "bg-orange-50 text-orange-600" : "bg-emerald-50 text-emerald-600"
                  }`}
                >
                  <LifeBuoy className="size-4" />
                </span>
              </div>
              <div className={kpiValue}>{readinessPct}%</div>
              <div className={kpiSub}>
                {fleetStats.current} of {fleetStats.total} vessel drills current
              </div>
            </div>

            <div className={kpiCard}>
              <div className="flex items-start justify-between gap-2">
                <span className={kpiLabel}>Overdue</span>
                <span
                  className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${
                    fleetStats.overdue > 0 ? "bg-red-50 text-red-600" : "bg-emerald-50 text-emerald-600"
                  }`}
                >
                  <AlarmClock className="size-4" />
                </span>
              </div>
              <div className={`${kpiValue} ${fleetStats.overdue > 0 ? "text-red-600" : ""}`}>{fleetStats.overdue}</div>
              <div className={kpiSub}>Past the required drill interval</div>
            </div>

            <div className={kpiCard}>
              <div className="flex items-start justify-between gap-2">
                <span className={kpiLabel}>Due within 7 days</span>
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-yellow-50 text-yellow-700">
                  <CalendarClock className="size-4" />
                </span>
              </div>
              <div className={kpiValue}>{fleetStats.dueSoon}</div>
              <div className={kpiSub}>Schedule before the next due date</div>
            </div>

            <div className={kpiCard}>
              <div className="flex items-start justify-between gap-2">
                <span className={kpiLabel}>No record</span>
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
                  <ClipboardList className="size-4" />
                </span>
              </div>
              <div className={kpiValue}>{fleetStats.noRecord}</div>
              <div className={kpiSub}>Never logged for the vessel</div>
            </div>
          </div>

          {/* Matrix vessel filter */}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-500">Show:</span>
              <Link
                href="/audits?tab=drills"
                className={`inline-flex h-8 items-center rounded-lg border px-3 text-xs font-medium transition-colors ${
                  !vesselFilter
                    ? "border-[#0c2140] bg-[#0c2140] text-white"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                All vessels
              </Link>
              {vessels.map((v) => (
                <Link
                  key={v.id}
                  href={`/audits?tab=drills&vessel=${v.id}`}
                  className={`inline-flex h-8 items-center rounded-lg border px-3 text-xs font-medium transition-colors ${
                    vesselFilter === v.id
                      ? "border-[#0c2140] bg-[#0c2140] text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {v.name}
                </Link>
              ))}
            </div>
          </div>

          {/* Readiness matrix */}
          <section className="mt-3 overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Safety drill readiness matrix</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Most recent completion per vessel and drill type, measured against the required interval · as of{" "}
                  {formatDate(today)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[.75rem] text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-emerald-500" /> Current
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-yellow-500" /> Due within 7 days
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-red-500" /> Overdue
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-slate-400" /> No record
                </span>
              </div>
            </div>

            {matrixVessels.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={Ship}
                  title="No vessels registered yet"
                  description="Register a vessel first — the drill matrix lists each required drill against every vessel in the fleet."
                  action={
                    <Link
                      href="/vessels"
                      className="inline-flex h-8 items-center rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                    >
                      Go to Vessels
                    </Link>
                  }
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] border-separate border-spacing-0 text-sm">
                  <thead>
                    <tr>
                      <th className="sticky left-0 z-10 border-b border-slate-200 bg-slate-50/95 px-5 py-3 text-left text-[.75rem] font-semibold tracking-[0.06em] whitespace-nowrap text-slate-500 uppercase">
                        Drill type
                      </th>
                      {matrixVessels.map((v) => (
                        <th
                          key={v.id}
                          className="border-b border-l border-slate-200 bg-slate-50/70 px-4 py-3 text-left align-bottom text-[.75rem] font-semibold tracking-[0.04em] text-slate-600 uppercase"
                        >
                          <Link href={`/vessels/${v.id}`} className="hover:text-teal-700 hover:underline">
                            {v.name}
                          </Link>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {matrixTypes.map((type) => {
                      const meta = DRILL_TYPE_META[type];
                      return (
                        <tr key={type} className="group">
                          <th className="sticky left-0 z-10 border-b border-slate-100 bg-white px-5 py-3.5 text-left align-top font-normal group-hover:bg-slate-50/60">
                            <div className="text-[.875rem] font-medium text-slate-800">{meta.label}</div>
                            <div className="mt-0.5 text-[.75rem] text-slate-400">Every {meta.intervalDays} days</div>
                          </th>
                          {matrixVessels.map((v) => {
                            const cell = matrix.get(`${v.id}::${type}`)!;
                            return (
                              <td
                                key={v.id}
                                className="border-b border-l border-slate-100 px-4 py-3.5 align-top group-hover:bg-slate-50/60"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <Pill tone={DRILL_TONE[cell.status]} dot>
                                      {cellPillLabel(cell)}
                                    </Pill>
                                    <div className="mt-1.5 text-[.7813rem] text-slate-600 tabular-nums">
                                      {cell.lastIso ? (
                                        <>
                                          Last{" "}
                                          <span className="font-medium text-slate-800">{formatDate(cell.lastIso)}</span>
                                        </>
                                      ) : (
                                        <span className="text-slate-400">Never recorded</span>
                                      )}
                                    </div>
                                    {cell.nextDue ? (
                                      <div className="mt-0.5 text-[.75rem] text-slate-400 tabular-nums">
                                        {cell.status === "OVERDUE"
                                          ? `Was due ${formatDate(cell.nextDue)}`
                                          : `Next due ${formatDate(cell.nextDue)}`}
                                      </div>
                                    ) : null}
                                  </div>
                                  <div className="flex shrink-0 items-center gap-0.5">
                                    {cell.status !== "CURRENT" ? (
                                      <ConvertDrillTaskButton
                                        vesselId={v.id}
                                        drillType={type}
                                        dueDate={cell.nextDue ?? today}
                                        label={`${meta.label} due — ${v.name}`}
                                      />
                                    ) : null}
                                    {canManageDrills ? (
                                      <LogDrillButton
                                        vessels={vesselOptions}
                                        defaultVesselId={v.id}
                                        defaultDrillType={type}
                                        compact
                                        label={`Log ${meta.label} for ${v.name}`}
                                      />
                                    ) : null}
                                  </div>
                                </div>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <div className="border-t border-slate-100 px-5 py-2.5 text-[.75rem] text-slate-400">
              Intervals: Fire and Abandon Ship every 30 days · Enclosed Space every 60 days · Man Overboard, Collision /
              Grounding, Oil Spill and Other every 90 days.
            </div>
          </section>

          {/* Drill log */}
          <section className="mt-5 overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Drill log</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {filteredDrillLogs.length} completion record{filteredDrillLogs.length === 1 ? "" : "s"}
                  {vesselFilter ? ` · ${vessels.find((v) => v.id === vesselFilter)?.name ?? "filtered vessel"}` : " across the fleet"}
                  {filteredDrillLogs.length > drillLogsShown.length ? ` · showing latest ${drillLogsShown.length}` : ""}
                </p>
              </div>
              {canManageDrills ? (
                <LogDrillButton
                  vessels={vesselOptions}
                  defaultVesselId={vesselFilter || undefined}
                  variant="outline"
                  size="sm"
                  label="Log drill"
                />
              ) : null}
            </div>
            {filteredDrillLogs.length === 0 ? (
              <div className="px-5 py-6">
                <EmptyState
                  icon={LifeBuoy}
                  title="No drills logged yet"
                  description={
                    canManageDrills
                      ? "Log completed fire, abandon ship, man overboard and other drills to build the readiness record."
                      : "Drill logs recorded by the Safety / Compliance team will appear here."
                  }
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-left text-[.75rem] font-semibold tracking-[0.06em] whitespace-nowrap text-slate-500 uppercase">
                      <th className="px-5 py-3">Completed</th>
                      <th className="px-4 py-3">Vessel</th>
                      <th className="px-4 py-3">Drill type</th>
                      <th className="px-4 py-3">Remarks</th>
                      <th className="px-4 py-3">Recorded by</th>
                      {canManageDrills ? <th className="px-5 py-3 text-right">Actions</th> : null}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {drillLogsShown.map((d) => {
                      const meta = DRILL_TYPE_META[d.drillType as DrillTypeKey];
                      const label = `${d.vessel.name} — ${meta?.label ?? d.drillType} (${formatDate(d.completedDate)})`;
                      return (
                        <tr key={d.id} className="align-top transition-colors hover:bg-slate-50/60">
                          <td className="px-5 py-3.5 text-xs font-medium whitespace-nowrap text-slate-700 tabular-nums">
                            {formatDate(d.completedDate)}
                          </td>
                          <td className="px-4 py-3.5">
                            <Link
                              href={`/vessels/${d.vesselId}`}
                              className="text-[.875rem] font-medium whitespace-nowrap text-slate-700 hover:text-teal-700 hover:underline"
                            >
                              {d.vessel.name}
                            </Link>
                          </td>
                          <td className="max-w-[220px] px-4 py-3.5">
                            <div className="text-[.8438rem] font-medium text-slate-800">{meta?.label ?? d.drillType}</div>
                            <div className="mt-0.5 text-[.75rem] text-slate-400">Every {meta?.intervalDays ?? "—"} days</div>
                          </td>
                          <td className="max-w-[340px] px-4 py-3.5 text-[.8438rem] leading-relaxed text-slate-600">
                            {d.remarks ? (
                              <span className="whitespace-pre-line">{d.remarks}</span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-xs whitespace-nowrap text-slate-600">
                            {d.conductedBy?.name ?? "—"}
                          </td>
                          {canManageDrills ? (
                            <td className="px-5 py-3 text-right">
                              <DeleteDrillButton drillId={d.id} label={label} />
                            </td>
                          ) : null}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {!canManageDrills ? (
            <p className="mt-3 text-xs text-slate-500">
              Your role has read access to the drill matrix and log. Safety / Compliance and System Admins log and
              remove drill entries.
            </p>
          ) : null}
        </>
      )}

      <p className="mt-3 text-[.75rem] text-slate-400">Data as of {formatDateTime(new Date())} (Asia/Manila).</p>
    </div>
  );
}
