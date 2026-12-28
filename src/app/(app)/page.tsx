import { Fragment, type ReactNode } from "react";
import Link from "next/link";
import {
  Anchor,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CalendarRange,
  CheckCircle2,
  ClipboardList,
  FilePenLine,
  FileWarning,
  Fuel,
  LifeBuoy,
  Settings,
  Ship,
  Stamp,
  Wrench,
} from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getSettings } from "@/lib/settings";
import {
  DRILL_TYPE_META,
  DRILL_TYPES,
  DRYDOCK_STATUS_LABELS,
  OPEX_CATEGORIES,
  OPEX_CATEGORY_LABELS,
  ROLE_LABELS,
  VESSEL_STATUS_LABELS,
  VESSEL_TYPE_LABELS,
  type DrydockStatusKey,
  type OpexCategoryKey,
  type RoleKey,
  type VesselStatusKey,
  type VesselTypeKey,
} from "@/lib/constants";
import {
  APP_TZ,
  daysUntil,
  formatDate,
  formatDateTime,
  lastNMonthKeys,
  monthKey,
  parseDateOnly,
  timeAgo,
  todayIso,
} from "@/lib/dates";
import { formatPeso, formatPesoCompact, initials, toNumber } from "@/lib/format";
import { getCertStatus } from "@/lib/cert-status";
import { getDrillStatus } from "@/lib/drill-status";
import {
  CertExpiryBadge,
  DrydockStatusBadge,
  Pill,
  SeverityBadge,
  VesselStatusBadge,
  WorkOrderStatusBadge,
} from "@/components/shared/badges";
import { EmptyState } from "@/components/shared/empty-state";
import { ExportButtons, type ExportPayload } from "@/components/shared/export-buttons";
import { PageHeader } from "@/components/shared/page-header";
import { PendingApprovals, type PendingApprovalItem } from "./pending-approvals";

export const metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";

type DrillSummary = { current: number; dueSoon: number; overdue: number; total: number; pct: number };

function summarizeDrills(latestByType: Map<string, Date> | undefined): DrillSummary {
  let current = 0;
  let dueSoon = 0;
  let overdue = 0;
  let total = 0;
  for (const type of DRILL_TYPES) {
    if (type === "OTHER" && !latestByType?.has(type)) continue;
    total += 1;
    const info = getDrillStatus(DRILL_TYPE_META[type].intervalDays, latestByType?.get(type) ?? null);
    if (info.status === "CURRENT") current += 1;
    else if (info.status === "DUE_SOON") dueSoon += 1;
    else overdue += 1;
  }
  return { current, dueSoon, overdue, total, pct: total > 0 ? Math.round((current / total) * 100) : 100 };
}

function overdueDrillLabels(latestByType: Map<string, Date> | undefined): string[] {
  const labels: string[] = [];
  for (const type of DRILL_TYPES) {
    if (type === "OTHER" && !latestByType?.has(type)) continue;
    const info = getDrillStatus(DRILL_TYPE_META[type].intervalDays, latestByType?.get(type) ?? null);
    if (info.status !== "CURRENT" && info.status !== "DUE_SOON") {
      labels.push(DRILL_TYPE_META[type].shortLabel);
    }
  }
  return labels;
}

// ---------------------------------------------------------------------------
// Role-tailored dashboard layout: same data, ordered and emphasised per role.
// ---------------------------------------------------------------------------
type KpiKey = "fleet" | "certs" | "approvals" | "ncrs" | "opex" | "drills";
type MainKey =
  | "fleet"
  | "certs"
  | "approvals"
  | "workorders"
  | "ncrs"
  | "drills"
  | "opex"
  | "drydock"
  | "activity"
  | "system";

type DashboardConfig = {
  focus: string;
  kpis: KpiKey[];
  /** Left (wide) column, top to bottom. */
  main: MainKey[];
  /** Right (narrow) column, top to bottom. */
  side: MainKey[];
};

const DEFAULT_CONFIG: DashboardConfig = {
  focus: "Fleet posture, compliance, maintenance and cost overview.",
  kpis: ["fleet", "certs", "approvals", "ncrs", "opex", "drills"],
  main: ["fleet", "certs"],
  side: ["approvals", "activity", "workorders"],
};

const DASHBOARD_CONFIG: Record<RoleKey, DashboardConfig> = {
  EXECUTIVE: {
    focus: "Fleet posture, cost overview and the work-order approvals waiting for your decision.",
    kpis: ["fleet", "opex", "approvals", "certs", "ncrs", "drills"],
    main: ["fleet", "opex"],
    side: ["approvals", "ncrs", "activity"],
  },
  FLEET_MANAGER: {
    focus: "Fleet overview, approvals workflow, drydocking and cost control across all vessels.",
    kpis: ["fleet", "approvals", "certs", "opex", "ncrs", "drills"],
    main: ["fleet", "drydock"],
    side: ["approvals", "opex", "workorders", "activity"],
  },
  TECHNICAL_SUPERINTENDENT: {
    focus: "Work orders and defects first, then drydocking, OPEX and maintenance status across the fleet.",
    kpis: ["approvals", "opex", "fleet", "certs", "ncrs", "drills"],
    main: ["workorders", "drydock", "fleet"],
    side: ["approvals", "opex", "activity"],
  },
  SAFETY_COMPLIANCE: {
    focus: "NCRs and audit deadlines, drill readiness and certificate expiries.",
    kpis: ["ncrs", "drills", "certs", "fleet", "approvals", "opex"],
    main: ["ncrs", "drills", "certs"],
    side: ["approvals", "activity"],
  },
  DOCUMENT_CONTROLLER: {
    focus: "Certificate expiries and document vault deadlines across the fleet.",
    kpis: ["certs", "fleet", "approvals", "ncrs", "drills", "opex"],
    main: ["certs", "fleet"],
    side: ["activity", "approvals"],
  },
  SYSTEM_ADMIN: {
    focus: "Full portal oversight: fleet, compliance, maintenance, costs and system status.",
    kpis: ["fleet", "certs", "approvals", "ncrs", "opex", "drills"],
    main: ["fleet", "certs"],
    side: ["approvals", "workorders", "activity", "system"],
  },
};

export default async function DashboardPage() {
  const user = await requireUser();
  const settings = await getSettings();
  const canApprove = can(user.role, "defects.approve");
  const roleKey = user.role as RoleKey;
  const config = DASHBOARD_CONFIG[roleKey] ?? DEFAULT_CONFIG;

  const today = todayIso();
  const thisMonth = today.slice(0, 7);
  const prevMonth = lastNMonthKeys(2)[0];

  const [
    vessels,
    activeCerts,
    pendingWos,
    openWos,
    openNcrs,
    drills,
    opexRecent,
    recentAudits,
    totalAuditCount,
    drydockJobs,
    activeUserCount,
    lastDigest,
  ] = await Promise.all([
    prisma.vessel.findMany({ orderBy: { name: "asc" } }),
    prisma.certificate.findMany({
      where: { lifecycle: "ACTIVE" },
      include: { vessel: { select: { id: true, name: true } }, file: { select: { id: true } } },
      orderBy: { expiryDate: "asc" },
    }),
    prisma.defectWorkOrder.findMany({
      where: { status: "PENDING_APPROVAL" },
      include: { vessel: { select: { name: true } }, equipment: { select: { name: true } } },
      orderBy: [{ submittedAt: "asc" }, { createdAt: "asc" }],
    }),
    prisma.defectWorkOrder.findMany({
      where: { status: { in: ["REPORTED", "PENDING_APPROVAL", "IN_PROGRESS"] } },
      select: {
        id: true,
        woNumber: true,
        vesselId: true,
        status: true,
        severity: true,
        description: true,
        costEstimate: true,
        createdAt: true,
        vessel: { select: { name: true } },
      },
      orderBy: [{ createdAt: "desc" }],
    }),
    prisma.auditNcr.findMany({
      where: { status: { in: ["OPEN", "IN_PROGRESS"] } },
      include: { vessel: { select: { id: true, name: true } } },
      orderBy: { dueDate: "asc" },
    }),
    prisma.safetyDrill.findMany({
      select: { vesselId: true, drillType: true, completedDate: true },
      orderBy: { completedDate: "desc" },
    }),
    prisma.fuelOpexLog.findMany({
      where: { entryDate: { gte: parseDateOnly(`${prevMonth}-01`) } },
      select: { vesselId: true, entryDate: true, category: true, amount: true, liters: true },
    }),
    prisma.auditLog.findMany({
      include: { user: { select: { name: true, role: true } } },
      orderBy: { createdAt: "desc" },
      take: 9,
    }),
    prisma.auditLog.count(),
    prisma.drydockJob.findMany({
      // Released jobs are archived in Drydock History and leave the active dashboard.
      where: { releasedAt: null, status: { in: ["PLANNED", "IN_PROGRESS", "COMPLETED", "CANCELLED"] } },
      include: { vessel: { select: { id: true, name: true } } },
      orderBy: [{ plannedStartDate: "asc" }],
    }),
    prisma.user.count({ where: { active: true } }),
    prisma.digestRun.findFirst({
      orderBy: { ranAt: "desc" },
      select: { ranAt: true, trigger: true, matchedCount: true },
    }),
  ]);

  // ---------------------------------------------------------------------------
  // Aggregations
  // ---------------------------------------------------------------------------
  const certCounts = { VALID: 0, EXPIRING_SOON: 0, CRITICAL: 0, EXPIRED: 0 };
  const certsByVessel = new Map<string, { VALID: number; EXPIRING_SOON: number; CRITICAL: number; EXPIRED: number }>();
  for (const cert of activeCerts) {
    const { status } = getCertStatus(cert.expiryDate);
    certCounts[status] += 1;
    const bucket = certsByVessel.get(cert.vesselId) ?? { VALID: 0, EXPIRING_SOON: 0, CRITICAL: 0, EXPIRED: 0 };
    bucket[status] += 1;
    certsByVessel.set(cert.vesselId, bucket);
  }
  const certsAttentionCount = certCounts.EXPIRED + certCounts.CRITICAL + certCounts.EXPIRING_SOON;
  const certsNeedingAttention = activeCerts
    .map((cert) => ({ cert, ...getCertStatus(cert.expiryDate) }))
    .filter((row) => row.days <= 90);

  const pendingTotal = pendingWos.reduce((sum, wo) => sum + toNumber(wo.costEstimate), 0);
  const highValuePending = pendingWos.filter((wo) => toNumber(wo.costEstimate) >= settings.approvalThreshold).length;

  const openWosByVessel = new Map<string, number>();
  const pendingWosByVessel = new Map<string, number>();
  for (const wo of openWos) {
    openWosByVessel.set(wo.vesselId, (openWosByVessel.get(wo.vesselId) ?? 0) + 1);
    if (wo.status === "PENDING_APPROVAL") {
      pendingWosByVessel.set(wo.vesselId, (pendingWosByVessel.get(wo.vesselId) ?? 0) + 1);
    }
  }

  const ncrsByVessel = new Map<string, { open: number; overdue: number }>();
  for (const ncr of openNcrs) {
    const bucket = ncrsByVessel.get(ncr.vesselId) ?? { open: 0, overdue: 0 };
    bucket.open += 1;
    if (daysUntil(ncr.dueDate) < 0) bucket.overdue += 1;
    ncrsByVessel.set(ncr.vesselId, bucket);
  }
  const overdueNcrCount = openNcrs.filter((ncr) => daysUntil(ncr.dueDate) < 0).length;
  const criticalNcrCount = openNcrs.filter((ncr) => ncr.severity === "CRITICAL").length;

  // Latest drill completion per vessel + type (records are sorted newest first).
  const drillsByVessel = new Map<string, Map<string, Date>>();
  for (const drill of drills) {
    const byType = drillsByVessel.get(drill.vesselId) ?? new Map<string, Date>();
    if (!byType.has(drill.drillType)) byType.set(drill.drillType, drill.completedDate);
    drillsByVessel.set(drill.vesselId, byType);
  }
  const fleetDrills: DrillSummary = { current: 0, dueSoon: 0, overdue: 0, total: 0, pct: 100 };
  {
    let current = 0;
    let dueSoon = 0;
    let overdue = 0;
    let total = 0;
    for (const vessel of vessels) {
      const s = summarizeDrills(drillsByVessel.get(vessel.id));
      current += s.current;
      dueSoon += s.dueSoon;
      overdue += s.overdue;
      total += s.total;
    }
    fleetDrills.current = current;
    fleetDrills.dueSoon = dueSoon;
    fleetDrills.overdue = overdue;
    fleetDrills.total = total;
    fleetDrills.pct = total > 0 ? Math.round((current / total) * 100) : 100;
  }
  const drillVesselRows = vessels
    .map((vessel) => ({
      vessel,
      ...summarizeDrills(drillsByVessel.get(vessel.id)),
      overdueTypes: overdueDrillLabels(drillsByVessel.get(vessel.id)),
    }))
    .sort((a, b) => b.overdue - a.overdue || a.pct - b.pct || a.vessel.name.localeCompare(b.vessel.name));

  // OPEX: current month vs previous month (all vessels) + current-month category split.
  let monthTotal = 0;
  let monthFuel = 0;
  let prevTotal = 0;
  const monthByCategory: Record<OpexCategoryKey, number> = { FUEL: 0, REPAIR: 0, DRYDOCK: 0, CREW: 0, OTHER: 0 };
  for (const row of opexRecent) {
    const key = monthKey(row.entryDate);
    if (key === thisMonth) {
      const amount = toNumber(row.amount);
      monthTotal += amount;
      if (row.category === "FUEL") {
        monthFuel += amount;
      }
      const cat = (OPEX_CATEGORIES as readonly string[]).includes(row.category)
        ? (row.category as OpexCategoryKey)
        : "OTHER";
      monthByCategory[cat] += amount;
    } else if (key === prevMonth) {
      prevTotal += toNumber(row.amount);
    }
  }
  const opexDeltaPct = prevTotal > 0 ? ((monthTotal - prevTotal) / prevTotal) * 100 : null;
  const opexTopCategory = Math.max(...OPEX_CATEGORIES.map((cat) => monthByCategory[cat]), 0);

  // Drydock: active and upcoming jobs first, then recent completed ones.
  const drydockActive = drydockJobs.filter((j) => j.status === "IN_PROGRESS" || j.status === "PLANNED");
  const drydockRecentDone = drydockJobs
    .filter((j) => j.status === "COMPLETED")
    .sort((a, b) => b.plannedEndDate.getTime() - a.plannedEndDate.getTime());
  const drydockHighlights = [...drydockActive, ...drydockRecentDone].slice(0, 5);
  const drydockNowCount = drydockJobs.filter((j) => j.status === "IN_PROGRESS").length;
  const drydockPlannedCount = drydockJobs.filter((j) => j.status === "PLANNED").length;

  const statusSummary = (Object.keys(VESSEL_STATUS_LABELS) as VesselStatusKey[])
    .map((status) => ({ status, count: vessels.filter((v) => v.status === status).length }))
    .filter((s) => s.count > 0)
    .map((s) => `${s.count} ${VESSEL_STATUS_LABELS[s.status].toLowerCase()}`)
    .join(" · ");

  const approvalItems: PendingApprovalItem[] = pendingWos.map((wo) => ({
    id: wo.id,
    woNumber: wo.woNumber,
    vesselName: wo.vessel.name,
    equipmentName: wo.equipment?.name ?? null,
    severity: wo.severity,
    description: wo.description,
    costEstimate: toNumber(wo.costEstimate),
    downtimeHours: toNumber(wo.downtimeHours),
    highValue: toNumber(wo.costEstimate) >= settings.approvalThreshold,
    submittedLabel: wo.submittedAt ? formatDate(wo.submittedAt) : null,
  }));

  const fleetExport: ExportPayload = {
    filename: "fleet-status",
    title: "Fleet Status Report",
    subtitle: `${settings.companyName} · ${vessels.length} vessel(s) · as of ${formatDate(today)}`,
    orientation: "landscape",
    columns: [
      { header: "Vessel", key: "vessel" },
      { header: "Type", key: "type" },
      { header: "IMO / Official No.", key: "imo" },
      { header: "Status", key: "status" },
      { header: "Gross Tonnage", key: "gt" },
      { header: "Year Built", key: "year" },
      { header: "Active Certs", key: "activeCerts" },
      { header: "Valid", key: "valid" },
      { header: "Expiring Soon", key: "expiring" },
      { header: "Critical", key: "critical" },
      { header: "Expired", key: "expired" },
      { header: "Pending Approvals", key: "pendingWos" },
      { header: "Open Work Orders", key: "openWos" },
      { header: "Open NCRs", key: "openNcrs" },
      { header: "Overdue NCRs", key: "overdueNcrs" },
      { header: "Drills Overdue / Not Done", key: "drillsOverdue" },
      { header: "Next Certificate Expiry", key: "nextExpiry" },
    ],
    rows: vessels.map((v) => {
      const counts = certsByVessel.get(v.id) ?? { VALID: 0, EXPIRING_SOON: 0, CRITICAL: 0, EXPIRED: 0 };
      const active = counts.VALID + counts.EXPIRING_SOON + counts.CRITICAL + counts.EXPIRED;
      const sn = ncrsByVessel.get(v.id) ?? { open: 0, overdue: 0 };
      const nextCert = activeCerts.find((c) => c.vesselId === v.id);
      return {
        vessel: v.name,
        type: VESSEL_TYPE_LABELS[v.type as VesselTypeKey] ?? v.type,
        imo: v.imoNumber ?? "",
        status: VESSEL_STATUS_LABELS[v.status as VesselStatusKey] ?? v.status,
        gt: v.grossTonnage ? toNumber(v.grossTonnage).toLocaleString("en-PH", { minimumFractionDigits: 2 }) : "",
        year: v.yearBuilt ?? "",
        activeCerts: active,
        valid: counts.VALID,
        expiring: counts.EXPIRING_SOON,
        critical: counts.CRITICAL,
        expired: counts.EXPIRED,
        pendingWos: pendingWosByVessel.get(v.id) ?? 0,
        openWos: openWosByVessel.get(v.id) ?? 0,
        openNcrs: sn.open,
        overdueNcrs: sn.overdue,
        drillsOverdue: summarizeDrills(drillsByVessel.get(v.id)).overdue,
        nextExpiry: nextCert ? formatDate(nextCert.expiryDate) : "—",
      };
    }),
  };

  const todayLabel = new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: APP_TZ,
  }).format(new Date());

  const kpiClass =
    "group relative flex flex-col rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all hover:border-slate-300 hover:shadow-md";
  const panelClass =
    "rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]";
  const panelHead = "flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5";
  const panelLink =
    "inline-flex shrink-0 items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 hover:underline";

  // ---------------------------------------------------------------------------
  // KPI cards (rendered in the role's order)
  // ---------------------------------------------------------------------------
  const kpiCards: Record<KpiKey, ReactNode> = {
    fleet: (
      <Link href="/vessels" className={kpiClass}>
        <div className="flex items-start justify-between gap-2">
          <span className="text-[.75rem] font-semibold tracking-[0.08em] text-slate-500 uppercase">Fleet</span>
          <span className="flex size-8 items-center justify-center rounded-lg bg-[#0c2140] text-teal-300">
            <Ship className="size-4" />
          </span>
        </div>
        <div className="mt-1.5 text-[1.875rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums">
          {vessels.length}
        </div>
        <div className="mt-2 text-xs leading-relaxed text-slate-500">
          {vessels.length === 0 ? "No vessels registered" : statusSummary}
        </div>
      </Link>
    ),

    certs: (
      <Link href="/certificates" className={kpiClass}>
        <div className="flex items-start justify-between gap-2">
          <span className="text-[.75rem] font-semibold tracking-[0.08em] text-slate-500 uppercase">
            Certificates needing attention
          </span>
          <span
            className={`flex size-8 items-center justify-center rounded-lg ${
              certsAttentionCount > 0 ? "bg-amber-50 text-amber-600" : "bg-emerald-50 text-emerald-600"
            }`}
          >
            <FileWarning className="size-4" />
          </span>
        </div>
        <div className="mt-1.5 text-[1.875rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums">
          {certsAttentionCount}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1">
            <span className="size-1.5 rounded-full bg-red-500" />
            {certCounts.EXPIRED} expired
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-1.5 rounded-full bg-orange-500" />
            {certCounts.CRITICAL} critical
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-1.5 rounded-full bg-yellow-500" />
            {certCounts.EXPIRING_SOON} expiring
          </span>
        </div>
      </Link>
    ),

    approvals: (
      <Link href="/maintenance?status=PENDING_APPROVAL" className={kpiClass}>
        <div className="flex items-start justify-between gap-2">
          <span className="text-[.75rem] font-semibold tracking-[0.08em] text-slate-500 uppercase">
            Pending approvals
          </span>
          <span className="flex size-8 items-center justify-center rounded-lg bg-violet-50 text-violet-600">
            <Stamp className="size-4" />
          </span>
        </div>
        <div className="mt-1.5 text-[1.875rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums">
          {pendingWos.length}
        </div>
        <div className="mt-2 text-xs leading-relaxed text-slate-500">
          {pendingWos.length > 0 ? (
            <>
              {formatPesoCompact(pendingTotal)} total estimate
              {highValuePending > 0 ? ` · ${highValuePending} high-value` : ""}
            </>
          ) : (
            "Nothing awaiting approval"
          )}
        </div>
      </Link>
    ),

    ncrs: (
      <Link href="/audits" className={kpiClass}>
        <div className="flex items-start justify-between gap-2">
          <span className="text-[.75rem] font-semibold tracking-[0.08em] text-slate-500 uppercase">Open NCRs</span>
          <span
            className={`flex size-8 items-center justify-center rounded-lg ${
              overdueNcrCount > 0 ? "bg-red-50 text-red-600" : "bg-sky-50 text-sky-600"
            }`}
          >
            <ClipboardList className="size-4" />
          </span>
        </div>
        <div className="mt-1.5 text-[1.875rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums">
          {openNcrs.length}
        </div>
        <div className="mt-2 text-xs leading-relaxed text-slate-500">
          {overdueNcrCount > 0 ? (
            <span className="font-medium text-red-600">{overdueNcrCount} overdue</span>
          ) : (
            "None overdue"
          )}
          {criticalNcrCount > 0 ? ` · ${criticalNcrCount} critical` : ""}
        </div>
      </Link>
    ),

    opex: (
      <Link href="/opex" className={kpiClass}>
        <div className="flex items-start justify-between gap-2">
          <span className="text-[.75rem] font-semibold tracking-[0.08em] text-slate-500 uppercase">
            OPEX this month
          </span>
          <span className="flex size-8 items-center justify-center rounded-lg bg-teal-50 text-teal-600">
            <Fuel className="size-4" />
          </span>
        </div>
        <div
          className="mt-1.5 text-[1.875rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums"
          title={formatPeso(monthTotal)}
        >
          {formatPesoCompact(monthTotal)}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
          <span>Fuel {formatPesoCompact(monthFuel)}</span>
          {opexDeltaPct !== null ? (
            <span
              className={`inline-flex items-center gap-0.5 font-medium ${
                opexDeltaPct > 0 ? "text-red-600" : "text-emerald-600"
              }`}
            >
              {opexDeltaPct > 0 ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}
              {Math.abs(opexDeltaPct).toFixed(1)}% vs last month
            </span>
          ) : null}
        </div>
      </Link>
    ),

    drills: (
      <Link href="/audits?tab=drills" className={kpiClass}>
        <div className="flex items-start justify-between gap-2">
          <span className="text-[.75rem] font-semibold tracking-[0.08em] text-slate-500 uppercase">
            Drill readiness
          </span>
          <span
            className={`flex size-8 items-center justify-center rounded-lg ${
              fleetDrills.overdue > 0 ? "bg-orange-50 text-orange-600" : "bg-emerald-50 text-emerald-600"
            }`}
          >
            <LifeBuoy className="size-4" />
          </span>
        </div>
        <div className="mt-1.5 text-[1.875rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums">
          {fleetDrills.pct}%
        </div>
        <div className="mt-2 text-xs leading-relaxed text-slate-500">
          {fleetDrills.current} of {fleetDrills.total} drills current ·{" "}
          <span className={fleetDrills.overdue > 0 ? "font-medium text-orange-600" : ""}>
            {fleetDrills.overdue} overdue
          </span>
        </div>
      </Link>
    ),
  };

  // ---------------------------------------------------------------------------
  // Sections (reused in whichever column the role config places them)
  // ---------------------------------------------------------------------------
  const sections: Record<MainKey, ReactNode> = {
    fleet: (
      <section className={panelClass}>
        <div className={panelHead}>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Fleet</h2>
            <p className="mt-0.5 text-xs text-slate-500">Live compliance, maintenance and safety posture per vessel</p>
          </div>
          <Link href="/vessels" className={panelLink}>
            All vessels <ArrowRight className="size-3.5" />
          </Link>
        </div>
        <div className="p-4">
          {vessels.length === 0 ? (
            <EmptyState
              icon={Ship}
              title="No vessels yet"
              description="Register your first vessel to start tracking certificates, maintenance and audits."
              action={
                <Link
                  href="/vessels"
                  className="inline-flex h-8 items-center rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                >
                  Go to Vessels
                </Link>
              }
            />
          ) : (
            <div className="grid gap-4 2xl:grid-cols-2">
              {vessels.map((vessel) => {
                const counts = certsByVessel.get(vessel.id) ?? {
                  VALID: 0,
                  EXPIRING_SOON: 0,
                  CRITICAL: 0,
                  EXPIRED: 0,
                };
                const certTotal = counts.VALID + counts.EXPIRING_SOON + counts.CRITICAL + counts.EXPIRED;
                const ncr = ncrsByVessel.get(vessel.id) ?? { open: 0, overdue: 0 };
                const drillSummary = summarizeDrills(drillsByVessel.get(vessel.id));
                const nextCert = activeCerts.find((c) => c.vesselId === vessel.id);
                const nextCertStatus = nextCert ? getCertStatus(nextCert.expiryDate) : null;
                const segments: { key: string; count: number; bar: string; dot: string; label: string }[] = [
                  { key: "VALID", count: counts.VALID, bar: "bg-emerald-500", dot: "bg-emerald-500", label: "Valid" },
                  {
                    key: "EXPIRING_SOON",
                    count: counts.EXPIRING_SOON,
                    bar: "bg-yellow-400",
                    dot: "bg-yellow-400",
                    label: "Expiring",
                  },
                  {
                    key: "CRITICAL",
                    count: counts.CRITICAL,
                    bar: "bg-orange-500",
                    dot: "bg-orange-500",
                    label: "Critical",
                  },
                  { key: "EXPIRED", count: counts.EXPIRED, bar: "bg-red-500", dot: "bg-red-500", label: "Expired" },
                ];
                return (
                  <div
                    key={vessel.id}
                    className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-slate-300"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[#0c2140] text-teal-300">
                          <Ship className="size-5" />
                        </div>
                        <div className="min-w-0">
                          <Link
                            href={`/vessels/${vessel.id}`}
                            className="block truncate text-[1.0625rem] font-semibold text-slate-900 hover:text-teal-700"
                          >
                            {vessel.name}
                          </Link>
                          <div className="mt-0.5 truncate text-xs text-slate-500">
                            {[
                              VESSEL_TYPE_LABELS[vessel.type as VesselTypeKey] ?? vessel.type,
                              vessel.imoNumber ? `IMO ${vessel.imoNumber}` : null,
                              vessel.yearBuilt ? `Built ${vessel.yearBuilt}` : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </div>
                        </div>
                      </div>
                      <VesselStatusBadge status={vessel.status} />
                    </div>

                    <div className="mt-4">
                      <div className="flex items-center justify-between text-[.7813rem]">
                        <span className="font-medium text-slate-600">Certificate health</span>
                        <span className="text-slate-500">{certTotal} active</span>
                      </div>
                      <div className="mt-1.5 flex h-2 w-full gap-px overflow-hidden rounded-full bg-slate-100">
                        {certTotal === 0 ? null : (
                          segments.map((seg) =>
                            seg.count > 0 ? (
                              <span
                                key={seg.key}
                                className={seg.bar}
                                style={{ width: `${(seg.count / certTotal) * 100}%` }}
                              />
                            ) : null,
                          )
                        )}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[.75rem] text-slate-600">
                        {certTotal === 0 ? (
                          <span className="text-slate-400">No active certificates on file</span>
                        ) : (
                          segments.map((seg) => (
                            <span key={seg.key} className="inline-flex items-center gap-1.5">
                              <span className={`size-1.5 rounded-full ${seg.dot}`} />
                              {seg.label} <span className="font-semibold text-slate-800 tabular-nums">{seg.count}</span>
                            </span>
                          ))
                        )}
                      </div>
                    </div>

                    <div className="mt-4 grid grid-cols-4 gap-2 rounded-lg bg-slate-50 p-2.5 text-center ring-1 ring-slate-100">
                      <div>
                        <div
                          className={`text-[1.1875rem] leading-none font-semibold tabular-nums ${
                            (pendingWosByVessel.get(vessel.id) ?? 0) > 0 ? "text-amber-600" : "text-slate-800"
                          }`}
                        >
                          {pendingWosByVessel.get(vessel.id) ?? 0}
                        </div>
                        <div className="mt-1 text-[.6875rem] font-medium tracking-wide text-slate-500 uppercase">Pending</div>
                      </div>
                      <div>
                        <div className="text-[1.1875rem] leading-none font-semibold text-slate-800 tabular-nums">
                          {openWosByVessel.get(vessel.id) ?? 0}
                        </div>
                        <div className="mt-1 text-[.6875rem] font-medium tracking-wide text-slate-500 uppercase">Open WOs</div>
                      </div>
                      <div>
                        <div
                          className={`text-[1.1875rem] leading-none font-semibold tabular-nums ${
                            ncr.overdue > 0 ? "text-red-600" : "text-slate-800"
                          }`}
                        >
                          {ncr.open}
                        </div>
                        <div className="mt-1 text-[.6875rem] font-medium tracking-wide text-slate-500 uppercase">
                          {ncr.overdue > 0 ? `${ncr.overdue} overdue` : "Open NCRs"}
                        </div>
                      </div>
                      <div>
                        <div
                          className={`text-[1.1875rem] leading-none font-semibold tabular-nums ${
                            drillSummary.overdue > 0 ? "text-orange-600" : "text-slate-800"
                          }`}
                        >
                          {drillSummary.overdue}
                        </div>
                        <div className="mt-1 text-[.6875rem] font-medium tracking-wide text-slate-500 uppercase">
                          Drills due
                        </div>
                      </div>
                    </div>

                    <div className="mt-3.5 flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
                      {nextCert && nextCertStatus ? (
                        <div className="flex min-w-0 items-center gap-2 text-[.7813rem] text-slate-500">
                          <span className="shrink-0">Next expiry</span>
                          <span className="truncate font-medium text-slate-700">{nextCert.docType}</span>
                          <CertExpiryBadge expiryDate={nextCert.expiryDate} />
                        </div>
                      ) : (
                        <span className="text-[.7813rem] text-slate-400">No expiry tracked</span>
                      )}
                      <Link href={`/vessels/${vessel.id}`} className={panelLink}>
                        Profile <ArrowRight className="size-3.5" />
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    ),

    certs: (
      <section className={panelClass}>
        <div className={panelHead}>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Certificates needing attention</h2>
            <p className="mt-0.5 text-xs text-slate-500">Expired or expiring within 90 days</p>
          </div>
          <Link href="/certificates" className={panelLink}>
            Certificate vault <ArrowRight className="size-3.5" />
          </Link>
        </div>
        {certsNeedingAttention.length === 0 ? (
          <div className="px-5 py-6">
            <div className="flex items-center gap-3 rounded-lg border border-dashed border-emerald-200 bg-emerald-50/50 px-4 py-3.5 text-[.875rem] text-emerald-800">
              <CheckCircle2 className="size-5 shrink-0 text-emerald-600" />
              All active certificates are valid for more than 90 days.
            </div>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {certsNeedingAttention.slice(0, 7).map(({ cert, days }) => (
              <div key={cert.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-5 py-3">
                <div className="min-w-0 flex-1 basis-56">
                  <div className="truncate text-[.875rem] font-medium text-slate-800">{cert.docType}</div>
                  <div className="mt-0.5 truncate text-xs text-slate-500">
                    {cert.vessel.name} · {cert.certNumber}
                  </div>
                </div>
                <div className="text-xs text-slate-600 tabular-nums">
                  {formatDate(cert.expiryDate)}
                  <span className="ml-2 text-slate-400">
                    {days < 0 ? `${Math.abs(days)}d overdue` : days === 0 ? "today" : `in ${days}d`}
                  </span>
                </div>
                <CertExpiryBadge expiryDate={cert.expiryDate} />
                {cert.fileId ? (
                  <a
                    href={`/api/files/open/${cert.fileId}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-medium text-teal-700 hover:underline"
                  >
                    View
                  </a>
                ) : null}
              </div>
            ))}
            {certsNeedingAttention.length > 7 ? (
              <div className="px-5 py-2.5 text-xs text-slate-500">
                + {certsNeedingAttention.length - 7} more in the certificate vault
              </div>
            ) : null}
          </div>
        )}
      </section>
    ),

    approvals: (
      <section className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Pending approvals</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {canApprove ? "One-click approve, or reject with a reason" : "Work orders awaiting an approver"}
            </p>
          </div>
          {pendingWos.length > 0 ? <Pill tone="yellow">{pendingWos.length} waiting</Pill> : null}
        </div>
        <PendingApprovals items={approvalItems} canApprove={canApprove} />
        {pendingWos.length > 0 ? (
          <div className="mt-3">
            <Link
              href="/maintenance?status=PENDING_APPROVAL"
              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline"
            >
              Open all pending work orders <ArrowRight className="size-3.5" />
            </Link>
          </div>
        ) : null}
      </section>
    ),

    activity: (
      <section className={panelClass}>
        <div className={panelHead}>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Recent activity</h2>
            <p className="mt-0.5 text-xs text-slate-500">Newest actions across the portal</p>
          </div>
          <Link href="/audit-log" className={panelLink}>
            Full log <ArrowRight className="size-3.5" />
          </Link>
        </div>
        <ul className="space-y-3 px-4 py-3.5">
          {recentAudits.map((entry) => (
            <li key={entry.id} className="flex gap-2.5">
              <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[.6875rem] font-semibold text-slate-600 ring-1 ring-slate-200">
                {entry.user ? initials(entry.user.name) : "SYS"}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[.8438rem] leading-snug text-slate-700">{entry.summary ?? entry.action}</p>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[.75rem] text-slate-400">
                  <span>{entry.user?.name ?? "System"}</span>
                  <span>·</span>
                  <time dateTime={entry.createdAt.toISOString()} title={formatDateTime(entry.createdAt)}>
                    {timeAgo(entry.createdAt)}
                  </time>
                </div>
              </div>
            </li>
          ))}
        </ul>
        <div className="border-t border-slate-100 px-4 py-2.5 text-[.75rem] text-slate-400">
          {totalAuditCount.toLocaleString("en-PH")} audit entries recorded
        </div>
      </section>
    ),

    workorders: (
      <section className={panelClass}>
        <div className={panelHead}>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Open work orders</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {openWos.length} open item{openWos.length === 1 ? "" : "s"} · newest first
            </p>
          </div>
          <Link href="/maintenance" className={panelLink}>
            View all <ArrowRight className="size-3.5" />
          </Link>
        </div>
        <div className="grid gap-2 p-4 sm:grid-cols-3">
          <Link
            href="/maintenance?status=IN_PROGRESS"
            className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2.5 text-[.875rem] ring-1 ring-slate-100 transition-colors hover:bg-slate-100"
          >
            <span className="inline-flex items-center gap-2 text-slate-700">
              <Wrench className="size-3.5 text-blue-500" /> In progress
            </span>
            <span className="font-semibold text-slate-800 tabular-nums">
              {openWos.filter((w) => w.status === "IN_PROGRESS").length}
            </span>
          </Link>
          <Link
            href="/maintenance?status=PENDING_APPROVAL"
            className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2.5 text-[.875rem] ring-1 ring-slate-100 transition-colors hover:bg-slate-100"
          >
            <span className="inline-flex items-center gap-2 text-slate-700">
              <Stamp className="size-3.5 text-amber-500" /> Pending
            </span>
            <span className="font-semibold text-slate-800 tabular-nums">
              {openWos.filter((w) => w.status === "PENDING_APPROVAL").length}
            </span>
          </Link>
          <Link
            href="/maintenance?status=REPORTED"
            className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2.5 text-[.875rem] ring-1 ring-slate-100 transition-colors hover:bg-slate-100"
          >
            <span className="inline-flex items-center gap-2 text-slate-700">
              <FilePenLine className="size-3.5 text-slate-500" /> Reported
            </span>
            <span className="font-semibold text-slate-800 tabular-nums">
              {openWos.filter((w) => w.status === "REPORTED").length}
            </span>
          </Link>
        </div>
        {openWos.length > 0 ? (
          <ul className="divide-y divide-slate-100 border-t border-slate-100">
            {openWos.slice(0, 5).map((wo) => (
              <li key={wo.id}>
                <Link
                  href="/maintenance"
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2.5 transition-colors hover:bg-slate-50/70"
                >
                  <span className="font-mono text-[.75rem] font-semibold text-slate-700">{wo.woNumber}</span>
                  <span className="min-w-0 flex-1 basis-40 truncate text-[.8438rem] text-slate-600" title={wo.description}>
                    {wo.description}
                  </span>
                  <span className="text-[.75rem] text-slate-400">{wo.vessel.name}</span>
                  <SeverityBadge severity={wo.severity} />
                  <WorkOrderStatusBadge status={wo.status} />
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    ),

    ncrs: (
      <section className={panelClass}>
        <div className={panelHead}>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">NCRs &amp; audit deadlines</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {openNcrs.length} open · {overdueNcrCount} overdue · {criticalNcrCount} critical · earliest due first
            </p>
          </div>
          <Link href="/audits" className={panelLink}>
            Audits &amp; NCRs <ArrowRight className="size-3.5" />
          </Link>
        </div>
        {openNcrs.length === 0 ? (
          <div className="px-5 py-6">
            <div className="flex items-center gap-3 rounded-lg border border-dashed border-emerald-200 bg-emerald-50/50 px-4 py-3.5 text-[.875rem] text-emerald-800">
              <CheckCircle2 className="size-5 shrink-0 text-emerald-600" />
              No open NCRs — all audit findings are closed.
            </div>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {openNcrs.slice(0, 7).map((ncr) => {
              const days = daysUntil(ncr.dueDate);
              return (
                <Link
                  key={ncr.id}
                  href="/audits"
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 transition-colors hover:bg-slate-50/70"
                >
                  <div className="min-w-0 flex-1 basis-56">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[.75rem] font-semibold text-slate-700">{ncr.ncrNumber}</span>
                      <span className="text-[.8438rem] font-medium text-slate-800">{ncr.vessel.name}</span>
                      <SeverityBadge severity={ncr.severity} />
                    </div>
                    <div className="mt-0.5 line-clamp-1 text-xs text-slate-500" title={ncr.finding}>
                      {ncr.finding}
                    </div>
                  </div>
                  <div className="text-xs whitespace-nowrap text-slate-600 tabular-nums">
                    Due {formatDate(ncr.dueDate)}
                    <span className={`ml-2 ${days < 0 ? "font-medium text-red-600" : days <= 7 ? "text-amber-600" : "text-slate-400"}`}>
                      {days < 0 ? `${Math.abs(days)}d overdue` : days === 0 ? "today" : `in ${days}d`}
                    </span>
                  </div>
                </Link>
              );
            })}
            {openNcrs.length > 7 ? (
              <div className="px-5 py-2.5 text-xs text-slate-500">
                + {openNcrs.length - 7} more open NCR{openNcrs.length - 7 === 1 ? "" : "s"} in Audits &amp; NCRs
              </div>
            ) : null}
          </div>
        )}
      </section>
    ),

    drills: (
      <section className={panelClass}>
        <div className={panelHead}>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Drill readiness by vessel</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {fleetDrills.pct}% of drills current fleet-wide · {fleetDrills.overdue} overdue
            </p>
          </div>
          <Link href="/audits?tab=drills" className={panelLink}>
            Safety drills <ArrowRight className="size-3.5" />
          </Link>
        </div>
        {drillVesselRows.length === 0 ? (
          <div className="px-5 py-6 text-[.875rem] text-slate-500">No vessels registered yet.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {drillVesselRows.slice(0, 7).map((row) => (
              <Link
                key={row.vessel.id}
                href={`/vessels/${row.vessel.id}`}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 transition-colors hover:bg-slate-50/70"
              >
                <div className="min-w-0 flex-1 basis-44">
                  <div className="truncate text-[.875rem] font-medium text-slate-800">{row.vessel.name}</div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    {row.current} of {row.total} current
                    {row.overdueTypes.length > 0 ? ` · due: ${row.overdueTypes.join(", ")}` : " · all drills current"}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full rounded-full ${row.overdue > 0 ? "bg-orange-500" : "bg-emerald-500"}`}
                      style={{ width: `${row.pct}%` }}
                    />
                  </div>
                  <span className="w-10 text-right text-xs font-semibold text-slate-700 tabular-nums">{row.pct}%</span>
                  {row.overdue > 0 ? <Pill tone="orange">{row.overdue} overdue</Pill> : <Pill tone="green">Ready</Pill>}
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    ),

    opex: (
      <section className={panelClass}>
        <div className={panelHead}>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">OPEX this month</h2>
            <p className="mt-0.5 text-xs text-slate-500">Spend by category across all vessels</p>
          </div>
          <Link href="/opex" className={panelLink}>
            OPEX &amp; Fuel <ArrowRight className="size-3.5" />
          </Link>
        </div>
        <div className="p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="text-[1.5rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums">
              {formatPeso(monthTotal)}
            </div>
            {opexDeltaPct !== null ? (
              <span
                className={`inline-flex items-center gap-0.5 text-xs font-medium ${
                  opexDeltaPct > 0 ? "text-red-600" : "text-emerald-600"
                }`}
              >
                {opexDeltaPct > 0 ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}
                {Math.abs(opexDeltaPct).toFixed(1)}% vs last month ({formatPesoCompact(prevTotal)})
              </span>
            ) : (
              <span className="text-xs text-slate-400">No prior-month comparison</span>
            )}
          </div>
          <div className="mt-3.5 space-y-2">
            {OPEX_CATEGORIES.map((cat) => {
              const amount = monthByCategory[cat];
              const width = opexTopCategory > 0 ? (amount / opexTopCategory) * 100 : 0;
              const barClass: Record<OpexCategoryKey, string> = {
                FUEL: "bg-sky-500",
                REPAIR: "bg-orange-500",
                DRYDOCK: "bg-violet-500",
                CREW: "bg-teal-500",
                OTHER: "bg-slate-400",
              };
              return (
                <div key={cat} className="grid grid-cols-[72px_minmax(0,1fr)_96px] items-center gap-2.5 text-xs">
                  <span className="font-medium text-slate-600">{OPEX_CATEGORY_LABELS[cat]}</span>
                  <span className="h-2 overflow-hidden rounded-full bg-slate-100">
                    <span className={`block h-full rounded-full ${barClass[cat]}`} style={{ width: `${width}%` }} />
                  </span>
                  <span className="text-right font-medium text-slate-800 tabular-nums">{formatPesoCompact(amount)}</span>
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-[.75rem] text-slate-400">
            Fuel spend this month: {formatPeso(monthFuel)}. Bunker purchases and drydock actual costs post here
            automatically.
          </p>
        </div>
      </section>
    ),

    drydock: (
      <section className={panelClass}>
        <div className={panelHead}>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Drydock schedule</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {drydockNowCount} in drydock now · {drydockPlannedCount} planned
            </p>
          </div>
          <Link href="/drydock" className={panelLink}>
            Drydock timeline <ArrowRight className="size-3.5" />
          </Link>
        </div>
        {drydockHighlights.length === 0 ? (
          <div className="px-5 py-6 text-[.875rem] text-slate-500">
            No drydock jobs on record. Schedule one from the Drydock module to see it here.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {drydockHighlights.map((job) => {
              const daysToStart = daysUntil(job.plannedStartDate);
              const daysToEnd = daysUntil(job.plannedEndDate);
              return (
                <Link
                  key={job.id}
                  href="/drydock"
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 transition-colors hover:bg-slate-50/70"
                >
                  <div className="min-w-0 flex-1 basis-52">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[.75rem] font-semibold text-slate-700">{job.jobNumber}</span>
                      <span className="text-[.875rem] font-medium text-slate-800">{job.vessel.name}</span>
                      <DrydockStatusBadge status={job.status} />
                    </div>
                    <div className="mt-0.5 truncate text-xs text-slate-500">
                      {job.yard} · {job.scope}
                    </div>
                  </div>
                  <div className="text-xs whitespace-nowrap text-slate-600 tabular-nums">
                    {formatDate(job.plannedStartDate)} → {formatDate(job.plannedEndDate)}
                    <span className="ml-2 text-slate-400">
                      {job.status === "IN_PROGRESS"
                        ? daysToEnd >= 0
                          ? `${daysToEnd}d to planned end`
                          : `${Math.abs(daysToEnd)}d past planned end`
                        : job.status === "PLANNED"
                          ? daysToStart > 0
                            ? `in ${daysToStart}d`
                            : daysToStart === 0
                              ? "starts today"
                              : `${Math.abs(daysToStart)}d past planned start`
                          : DRYDOCK_STATUS_LABELS[job.status as DrydockStatusKey] ?? job.status}
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    ),

    system: (
      <section className={panelClass}>
        <div className={panelHead}>
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Settings className="size-4 text-slate-500" /> System status
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">Accounts, digest and quick links</p>
          </div>
          <Link href="/settings" className={panelLink}>
            Settings <ArrowRight className="size-3.5" />
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-2.5 p-4">
          <div className="rounded-lg bg-slate-50 p-3 ring-1 ring-slate-100">
            <div className="text-[.75rem] font-semibold tracking-wide text-slate-500 uppercase">Active users</div>
            <div className="mt-1 text-[1.5rem] leading-none font-semibold text-slate-900 tabular-nums">
              {activeUserCount}
            </div>
            <Link href="/settings" className="mt-2 inline-block text-[.75rem] font-medium text-teal-700 hover:underline">
              Manage users &amp; roles
            </Link>
          </div>
          <div className="rounded-lg bg-slate-50 p-3 ring-1 ring-slate-100">
            <div className="text-[.75rem] font-semibold tracking-wide text-slate-500 uppercase">Last expiry digest</div>
            <div className="mt-1 text-[.875rem] font-semibold text-slate-900">
              {lastDigest ? formatDate(lastDigest.ranAt) : "Never run"}
            </div>
            <div className="mt-1 text-[.75rem] text-slate-500">
              {lastDigest
                ? `${lastDigest.matchedCount} item(s) flagged · ${lastDigest.trigger.toLowerCase()}`
                : "Run it from Settings → Daily expiry digest"}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 border-t border-slate-100 px-4 py-3">
          <Link
            href="/settings"
            className="inline-flex h-7 items-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            Portal settings
          </Link>
          <Link
            href="/audit-log"
            className="inline-flex h-7 items-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            Audit log
          </Link>
          <Link
            href="/guide"
            className="inline-flex h-7 items-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            User guide
          </Link>
        </div>
      </section>
    ),
  };

  return (
    <div>
      <PageHeader
        title="Fleet Command Overview"
        description={`${todayLabel} · ${settings.companyName}`}
        actions={<ExportButtons payload={fleetExport} />}
      />

      {/* Role focus strip */}
      <div className="mb-4 flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-200/80 bg-white px-4 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <Pill tone="teal" dot>
          {ROLE_LABELS[roleKey] ?? user.role}
        </Pill>
        <span className="text-xs leading-relaxed text-slate-600">{config.focus}</span>
        <span className="ml-auto flex items-center gap-1.5 text-[.75rem] text-slate-400">
          <CalendarRange className="size-3.5" /> Dashboard tailored to your role · {todayLabel}
        </span>
      </div>

      {/* KPI strip — ordered per role */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        {config.kpis.map((key) => (
          <Fragment key={key}>{kpiCards[key]}</Fragment>
        ))}
      </div>

      {/* Main grid — section order per role */}
      <div className="mt-6 grid gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          {config.main.map((key) => (
            <Fragment key={key}>{sections[key]}</Fragment>
          ))}
        </div>
        <div className="space-y-5">
          {config.side.map((key) => (
            <Fragment key={key}>{sections[key]}</Fragment>
          ))}
        </div>
      </div>

      <p className="mt-4 flex items-center gap-1.5 text-[.75rem] text-slate-400">
        <Anchor className="size-3.5" /> All roles can view every panel; your role determines what appears first and
        which actions are available. Data as of {formatDateTime(new Date())} (Asia/Manila).
      </p>
    </div>
  );
}
