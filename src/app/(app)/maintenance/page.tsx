import Link from "next/link";
import {
  CheckCircle2,
  ClipboardList,
  Clock,
  FilePenLine,
  Settings2,
  ShieldAlert,
  Stamp,
  TriangleAlert,
  Wrench,
} from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getSettings } from "@/lib/settings";
import {
  EQUIPMENT_CATEGORIES,
  EQUIPMENT_CATEGORY_LABELS,
  SEVERITIES,
  SEVERITY_LABELS,
  VESSEL_TYPE_LABELS,
  WORK_ORDER_STATUSES,
  WORK_ORDER_STATUS_LABELS,
  type EquipmentCategoryKey,
  type QuadrantKey,
  type SeverityKey,
  type VesselTypeKey,
  type WorkOrderStatusKey,
} from "@/lib/constants";
import { daysUntil, formatDate, formatDateTime } from "@/lib/dates";
import { formatHours, formatPeso, formatPesoCompact, toNumber } from "@/lib/format";
import { getActiveUserOptions } from "@/lib/people";
import { quadrantForPriority, resolvePriorityFor, suggestPriority, type PriorityPair } from "@/lib/priority";
import { Pill, SeverityBadge, WorkOrderStatusBadge } from "@/components/shared/badges";
import { PriorityBadges } from "@/components/shared/priority";
import { EquipmentDialogButton, EquipmentRowActions, type EquipmentRow } from "./equipment-dialogs";
import { MaintenanceClient, type EqFilterRow, type ExportBase, type WoFilterRow } from "./maintenance-client";
import { NewWorkOrderButton, WorkOrderActions, type WorkOrderRow } from "./work-order-dialogs";

export const metadata = { title: "Defects & Maintenance" };
export const dynamic = "force-dynamic";

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

const OPEN_STATUSES: WorkOrderStatusKey[] = ["REPORTED", "PENDING_APPROVAL", "IN_PROGRESS"];

export default async function MaintenancePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const user = await requireUser();
  const settings = await getSettings();

  const canManageDefects = can(user.role, "defects.manage");
  const canApprove = can(user.role, "defects.approve");
  const canManageEquipment = can(user.role, "equipment.manage");

  const tab = one(params.tab) === "equipment" ? "equipment" : "work-orders";
  const rawVessel = one(params.vessel);
  const rawStatus = one(params.status);
  const rawSeverity = one(params.severity);
  const rawCategory = one(params.category);
  const rawQuery = one(params.q);
  const focusId = one(params.focus);

  const [vessels, users, workOrders, equipment] = await Promise.all([
    prisma.vessel.findMany({ select: { id: true, name: true, type: true }, orderBy: { name: "asc" } }),
    getActiveUserOptions(),
    prisma.defectWorkOrder.findMany({
      include: {
        vessel: { select: { id: true, name: true } },
        equipment: { select: { id: true, name: true } },
        reportedBy: { select: { name: true } },
        approvedBy: { select: { name: true } },
        assignedTo: { select: { id: true, name: true } },
      },
      orderBy: [{ createdAt: "desc" }],
    }),
    prisma.equipment.findMany({
      include: {
        vessel: { select: { id: true, name: true } },
        _count: { select: { defects: true } },
      },
      orderBy: [{ category: "asc" }, { name: "asc" }],
    }),
  ]);

  const vesselOptions = vessels.map((v) => ({ id: v.id, name: v.name }));
  const equipmentOptions = equipment.map((e) => ({ id: e.id, name: e.name, vesselId: e.vesselId }));

  // Normalise the initial filters from the URL (KPI quick links / shared links).
  const vesselFilter = vessels.some((v) => v.id === rawVessel) ? rawVessel : "";
  const statusFilter = (WORK_ORDER_STATUSES as readonly string[]).includes(rawStatus) ? rawStatus : "";
  const severityFilter = (SEVERITIES as readonly string[]).includes(rawSeverity) ? rawSeverity : "";
  const categoryFilter = (EQUIPMENT_CATEGORIES as readonly string[]).includes(rawCategory) ? rawCategory : "";

  // ---------------------------------------------------------------------------
  // Work order stats (KPI strip) + client-side filterable rows
  // ---------------------------------------------------------------------------
  const pendingWos = workOrders.filter((w) => w.status === "PENDING_APPROVAL");
  const pendingTotal = pendingWos.reduce((sum, w) => sum + toNumber(w.costEstimate), 0);
  const pendingHighValue = pendingWos.filter((w) => toNumber(w.costEstimate) >= settings.approvalThreshold).length;
  const inProgressCount = workOrders.filter((w) => w.status === "IN_PROGRESS").length;
  const reportedCount = workOrders.filter((w) => w.status === "REPORTED").length;
  const openUrgentCount = workOrders.filter(
    (w) => OPEN_STATUSES.includes(w.status as WorkOrderStatusKey) && (w.severity === "CRITICAL" || w.severity === "HIGH"),
  ).length;
  const openCount = workOrders.filter((w) => OPEN_STATUSES.includes(w.status as WorkOrderStatusKey)).length;

  const woExportBase: ExportBase = {
    filename: "work-order-register",
    title: "Defects & Work Order Register",
    orientation: "landscape",
    columns: [
      { header: "WO #", key: "woNumber" },
      { header: "Vessel", key: "vessel" },
      { header: "Equipment", key: "equipment" },
      { header: "Severity", key: "severity" },
      { header: "Description", key: "description" },
      { header: "Status", key: "status" },
      { header: "Cost Estimate (PHP)", key: "costEstimate" },
      { header: "Actual Cost (PHP)", key: "actualCost" },
      { header: "Downtime (h)", key: "downtime" },
      { header: "Reported By", key: "reportedBy" },
      { header: "Reported On", key: "createdAt" },
      { header: "Approved / Rejected By", key: "approvedBy" },
      { header: "Approval Comment", key: "approvalComment" },
      { header: "Closed On", key: "closedAt" },
      { header: "Closure Notes", key: "closureNotes" },
    ],
  };

  const rowWos: WoFilterRow[] = workOrders.map((wo) => {
    const estimate = toNumber(wo.costEstimate);
    const highValue = estimate >= settings.approvalThreshold;
    const priorityBase = {
      daysUntilDue: null,
      severity: wo.severity,
      cost: estimate,
      approvalThreshold: settings.approvalThreshold,
    };
    const prioritySuggested = suggestPriority(priorityBase);
    const priorityResolved = resolvePriorityFor({
      ...priorityBase,
      urgencyOverride: wo.urgencyOverride,
      importanceOverride: wo.importanceOverride,
    });
    const quadrant: QuadrantKey = quadrantForPriority({
      ...priorityBase,
      urgencyOverride: wo.urgencyOverride,
      importanceOverride: wo.importanceOverride,
    });
    const suggested: PriorityPair = prioritySuggested;
    const row: WorkOrderRow = {
      id: wo.id,
      woNumber: wo.woNumber,
      vesselId: wo.vesselId,
      vesselName: wo.vessel.name,
      equipmentId: wo.equipmentId,
      equipmentName: wo.equipment?.name ?? null,
      severity: wo.severity,
      description: wo.description,
      status: wo.status,
      costEstimate: estimate,
      actualCost: wo.actualCost !== null ? toNumber(wo.actualCost) : null,
      downtimeHours: toNumber(wo.downtimeHours),
      closureNotes: wo.closureNotes ?? "",
      approvalComment: wo.approvalComment ?? "",
      assignedToId: wo.assignedToId ?? "",
      assignedToName: wo.assignedTo?.name ?? null,
      urgencyOverride: wo.urgencyOverride ?? "",
      importanceOverride: wo.importanceOverride ?? "",
      suggested,
    };
    return {
      id: wo.id,
      status: wo.status,
      severity: wo.severity,
      vesselId: wo.vesselId,
      quadrant,
      assignedToId: wo.assignedToId ?? "",
      search: [
        wo.woNumber,
        wo.description,
        wo.equipment?.name ?? "",
        wo.vessel.name,
        wo.closureNotes ?? "",
        wo.approvalComment ?? "",
        wo.assignedTo?.name ?? "",
      ]
        .join(" ")
        .toLowerCase(),
      exportRow: {
        woNumber: wo.woNumber,
        vessel: wo.vessel.name,
        equipment: wo.equipment?.name ?? "General (vessel-level)",
        severity: SEVERITY_LABELS[wo.severity as SeverityKey] ?? wo.severity,
        description: wo.description,
        status: WORK_ORDER_STATUS_LABELS[wo.status as WorkOrderStatusKey] ?? wo.status,
        costEstimate: estimate,
        actualCost: wo.actualCost !== null ? toNumber(wo.actualCost) : "",
        downtime: row.downtimeHours,
        reportedBy: wo.reportedBy?.name ?? "",
        createdAt: formatDate(wo.createdAt),
        approvedBy: wo.approvedBy?.name ?? "",
        approvalComment: wo.approvalComment ?? "",
        closedAt: wo.closedAt ? formatDate(wo.closedAt) : "",
        closureNotes: wo.closureNotes ?? "",
      },
      node: (
        <tr
          key={wo.id}
          id={`wo-${wo.id}`}
          className={`align-top transition-colors hover:bg-slate-50/60 ${wo.id === focusId ? "bg-teal-50/60 ring-1 ring-inset ring-teal-300" : ""}`}
        >
          <td className="px-5 py-4 whitespace-nowrap">
            <div className="font-mono text-xs font-semibold text-slate-800">{wo.woNumber}</div>
            <div className="mt-1.5">
              <SeverityBadge severity={wo.severity} />
            </div>
            <div className="mt-1.5 text-[.75rem] text-slate-400">Reported {formatDate(wo.createdAt)}</div>
          </td>
          <td className="px-4 py-4">
            <Link
              href={`/vessels/${wo.vessel.id}`}
              className="text-[.875rem] font-medium text-slate-800 hover:text-teal-700 hover:underline"
            >
              {wo.vessel.name}
            </Link>
            <div className="mt-0.5 text-xs text-slate-500">{wo.equipment?.name ?? "General — vessel-level"}</div>
          </td>
          <td className="max-w-[360px] px-4 py-4">
            <p className="text-[.8438rem] leading-relaxed text-slate-700" title={wo.description}>
              {wo.description}
            </p>
            {wo.reportedBy ? (
              <div className="mt-1.5 text-[.75rem] text-slate-400">Raised by {wo.reportedBy.name}</div>
            ) : null}
          </td>
          <td className="px-4 py-4 whitespace-nowrap">
            <PriorityBadges
              urgency={priorityResolved.urgency}
              importance={priorityResolved.importance}
              urgencyOverridden={Boolean(wo.urgencyOverride)}
              importanceOverridden={Boolean(wo.importanceOverride)}
            />
            <div className="mt-1.5 text-[.8125rem] text-slate-600">
              {wo.assignedTo ? wo.assignedTo.name : <span className="text-slate-400">Unassigned</span>}
            </div>
          </td>
          <td className="px-4 py-4 whitespace-nowrap">
            <div className="text-[.875rem] font-semibold text-slate-900 tabular-nums">{formatPeso(estimate)}</div>
            {highValue && (wo.status === "PENDING_APPROVAL" || wo.status === "REPORTED") ? (
              <div className="mt-1">
                <Pill tone="violet">High-value</Pill>
              </div>
            ) : null}
            {row.actualCost !== null ? (
              <div className="mt-1 text-[.75rem] text-slate-500 tabular-nums">Actual {formatPeso(row.actualCost)}</div>
            ) : null}
            {row.downtimeHours > 0 ? (
              <div className="mt-1 flex items-center gap-1 text-[.75rem] text-slate-500">
                <Clock className="size-3" /> {formatHours(row.downtimeHours)} downtime
              </div>
            ) : null}
          </td>
          <td className="max-w-[260px] px-4 py-4">
            <WorkOrderStatusBadge status={wo.status} />
            <div className="mt-1.5 text-[.7813rem] leading-relaxed text-slate-500">
              {wo.status === "REPORTED" ? (
                <span>
                  {estimate > 0 ? "Estimate on file — ready to submit for approval." : "Needs a cost estimate before submission."}
                </span>
              ) : null}
              {wo.status === "PENDING_APPROVAL" ? (
                <span>Submitted {wo.submittedAt ? formatDate(wo.submittedAt) : "—"} · awaiting decision</span>
              ) : null}
              {wo.status === "IN_PROGRESS" ? (
                <span>
                  Approved by {wo.approvedBy?.name ?? "—"}
                  {wo.approvedAt ? ` on ${formatDate(wo.approvedAt)}` : ""}
                </span>
              ) : null}
              {wo.status === "REJECTED" ? (
                <span>
                  Rejected by {wo.approvedBy?.name ?? "—"}
                  {wo.approvedAt ? ` on ${formatDate(wo.approvedAt)}` : ""}
                </span>
              ) : null}
              {wo.status === "CLOSED" ? (
                <span>
                  Closed {wo.closedAt ? formatDate(wo.closedAt) : "—"}
                  {wo.approvedBy ? ` · approved by ${wo.approvedBy.name}` : ""}
                </span>
              ) : null}
              {wo.approvalComment ? (
                <div
                  className={`mt-1 rounded-md px-2 py-1 text-[.7813rem] italic ${
                    wo.status === "REJECTED" ? "bg-red-50 text-red-700" : "bg-slate-50 text-slate-600"
                  }`}
                >
                  “{wo.approvalComment}”
                </div>
              ) : null}
              {wo.closureNotes ? (
                <div className="mt-1 rounded-md bg-emerald-50/70 px-2 py-1 text-[.7813rem] text-emerald-800">
                  {wo.closureNotes}
                </div>
              ) : null}
            </div>
          </td>
          <td className="px-5 py-4">
            <WorkOrderActions
              wo={row}
              vessels={vesselOptions}
              equipment={equipmentOptions}
              users={users}
              canManage={canManageDefects}
              canApprove={canApprove}
              approvalThreshold={settings.approvalThreshold}
            />
          </td>
        </tr>
      ),
    };
  });

  // ---------------------------------------------------------------------------
  // Equipment stats (KPI strip) + client-side filterable rows
  // ---------------------------------------------------------------------------
  const equipmentRows: EquipmentRow[] = equipment.map((item) => ({
    id: item.id,
    vesselId: item.vesselId,
    vesselName: item.vessel.name,
    category: item.category,
    name: item.name,
    model: item.model ?? "",
    serialNumber: item.serialNumber ?? "",
    runningHours: item.runningHours !== null ? String(toNumber(item.runningHours)) : "",
    lastServiceDate: item.lastServiceDate ? item.lastServiceDate.toISOString().slice(0, 10) : "",
    notes: item.notes ?? "",
    linkedDefects: item._count.defects,
  }));

  const serviceDueCount = equipment.filter(
    (item) => !item.lastServiceDate || daysUntil(item.lastServiceDate) < -180,
  ).length;
  const safetyEquipmentCount = equipment.filter((item) => item.category === "LSA" || item.category === "FFE").length;
  const engineCount = equipment.filter(
    (item) => item.category === "MAIN_ENGINES" || item.category === "AUX_ENGINES",
  ).length;

  const eqExportBase: ExportBase = {
    filename: "equipment-register",
    title: "Equipment Register",
    orientation: "landscape",
    columns: [
      { header: "Vessel", key: "vessel" },
      { header: "Category", key: "category" },
      { header: "Equipment", key: "name" },
      { header: "Make / Model", key: "model" },
      { header: "Serial No.", key: "serial" },
      { header: "Running Hours", key: "hours" },
      { header: "Last Service", key: "lastService" },
      { header: "Linked Work Orders", key: "linked" },
      { header: "Notes", key: "notes" },
    ],
  };

  const rowEquipment: EqFilterRow[] = equipment.map((item, index) => {
    const row = equipmentRows[index];
    const daysSinceService = item.lastServiceDate ? daysUntil(item.lastServiceDate) : null;
    const overdueService = daysSinceService === null || daysSinceService < -180;
    const vesselMeta = vessels.find((v) => v.id === item.vesselId);
    return {
      id: item.id,
      category: item.category,
      vesselId: item.vesselId,
      search: [row.name, row.model, row.serialNumber, row.notes, row.vesselName].join(" ").toLowerCase(),
      exportRow: {
        vessel: row.vesselName,
        category: EQUIPMENT_CATEGORY_LABELS[item.category as EquipmentCategoryKey] ?? item.category,
        name: row.name,
        model: row.model,
        serial: row.serialNumber,
        hours: row.runningHours ? Number(row.runningHours) : "",
        lastService: row.lastServiceDate ? formatDate(row.lastServiceDate) : "",
        linked: row.linkedDefects,
        notes: row.notes,
      },
      node: (
        <tr key={item.id} className="align-top transition-colors hover:bg-slate-50/60">
          <td className="max-w-[320px] px-5 py-3.5">
            <div className="text-[.875rem] font-medium text-slate-800">{row.name}</div>
            {row.model ? <div className="mt-0.5 text-xs text-slate-500">{row.model}</div> : null}
            {row.serialNumber ? (
              <div className="mt-0.5 font-mono text-[.75rem] text-slate-400">S/N {row.serialNumber}</div>
            ) : null}
            {row.notes ? (
              <p className="mt-1 line-clamp-2 text-[.7813rem] leading-relaxed text-slate-500" title={row.notes}>
                {row.notes}
              </p>
            ) : null}
          </td>
          <td className="px-4 py-3.5">
            <span className="inline-flex h-5 items-center rounded-md bg-slate-100 px-1.5 text-[.75rem] font-medium whitespace-nowrap text-slate-600">
              {EQUIPMENT_CATEGORY_LABELS[item.category as EquipmentCategoryKey] ?? item.category}
            </span>
          </td>
          <td className="px-4 py-3.5">
            <Link
              href={`/vessels/${item.vesselId}`}
              className="text-[.875rem] font-medium whitespace-nowrap text-slate-700 hover:text-teal-700 hover:underline"
            >
              {row.vesselName}
            </Link>
            <div className="mt-0.5 text-[.75rem] text-slate-400">
              {vesselMeta ? VESSEL_TYPE_LABELS[vesselMeta.type as VesselTypeKey] : ""}
            </div>
          </td>
          <td className="px-4 py-3.5 text-xs whitespace-nowrap text-slate-700 tabular-nums">
            {row.runningHours ? formatHours(row.runningHours) : "—"}
          </td>
          <td className="px-4 py-3.5 text-xs whitespace-nowrap">
            {row.lastServiceDate ? (
              <>
                <div className="text-slate-700 tabular-nums">{formatDate(row.lastServiceDate)}</div>
                <div className="mt-0.5 text-[.75rem] text-slate-400 tabular-nums">
                  {Math.abs(daysSinceService ?? 0)} days ago
                </div>
              </>
            ) : (
              <span className="text-slate-400">Not recorded</span>
            )}
            {overdueService ? (
              <div className="mt-1">
                <Pill tone="orange">Service check</Pill>
              </div>
            ) : null}
          </td>
          <td className="px-5 py-3.5">
            <EquipmentRowActions item={row} vessels={vesselOptions} canManage={canManageEquipment} />
          </td>
        </tr>
      ),
    };
  });

  // ---------------------------------------------------------------------------
  // KPI strip (server-rendered; links seed the filter state on navigation)
  // ---------------------------------------------------------------------------
  const vesselParam = vesselFilter ? `vessel=${vesselFilter}` : "";

  const kpiStrip =
    tab === "work-orders" ? (
      <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
        <Link
          href={`/maintenance?tab=work-orders&status=PENDING_APPROVAL${vesselParam ? `&${vesselParam}` : ""}`}
          className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all hover:border-slate-300 hover:shadow-md"
        >
          <div className="flex items-start justify-between gap-2">
            <span className="text-[.75rem] font-semibold tracking-[0.08em] text-slate-500 uppercase">Pending approval</span>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
              <Stamp className="size-4" />
            </span>
          </div>
          <div className="mt-1.5 text-[1.75rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums">
            {pendingWos.length}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {pendingWos.length > 0
              ? `${formatPesoCompact(pendingTotal)} total${pendingHighValue > 0 ? ` · ${pendingHighValue} high-value` : ""}`
              : "Nothing awaiting approval"}
          </div>
        </Link>

        <Link
          href={`/maintenance?tab=work-orders&status=IN_PROGRESS${vesselParam ? `&${vesselParam}` : ""}`}
          className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all hover:border-slate-300 hover:shadow-md"
        >
          <div className="flex items-start justify-between gap-2">
            <span className="text-[.75rem] font-semibold tracking-[0.08em] text-slate-500 uppercase">In progress</span>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
              <Wrench className="size-4" />
            </span>
          </div>
          <div className="mt-1.5 text-[1.75rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums">
            {inProgressCount}
          </div>
          <div className="mt-2 text-xs text-slate-500">Approved and being worked on</div>
        </Link>

        <Link
          href={`/maintenance?tab=work-orders&status=REPORTED${vesselParam ? `&${vesselParam}` : ""}`}
          className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all hover:border-slate-300 hover:shadow-md"
        >
          <div className="flex items-start justify-between gap-2">
            <span className="text-[.75rem] font-semibold tracking-[0.08em] text-slate-500 uppercase">Reported</span>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
              <FilePenLine className="size-4" />
            </span>
          </div>
          <div className="mt-1.5 text-[1.75rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums">
            {reportedCount}
          </div>
          <div className="mt-2 text-xs text-slate-500">Needs cost estimate / submission</div>
        </Link>

        <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-start justify-between gap-2">
            <span className="text-[.75rem] font-semibold tracking-[0.08em] text-slate-500 uppercase">Open high / critical</span>
            <span
              className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${
                openUrgentCount > 0 ? "bg-red-50 text-red-600" : "bg-emerald-50 text-emerald-600"
              }`}
            >
              {openUrgentCount > 0 ? <ShieldAlert className="size-4" /> : <CheckCircle2 className="size-4" />}
            </span>
          </div>
          <div className="mt-1.5 text-[1.75rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums">
            {openUrgentCount}
          </div>
          <div className="mt-2 text-xs text-slate-500">Of {openCount} open work order(s) in total</div>
        </div>
      </div>
    ) : (
      <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-start justify-between gap-2">
            <span className="text-[.75rem] font-semibold tracking-[0.08em] text-slate-500 uppercase">Equipment items</span>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#0c2140] text-teal-300">
              <Settings2 className="size-4" />
            </span>
          </div>
          <div className="mt-1.5 text-[1.75rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums">
            {equipment.length}
          </div>
          <div className="mt-2 text-xs text-slate-500">Across {vessels.length} vessel(s)</div>
        </div>
        <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-start justify-between gap-2">
            <span className="text-[.75rem] font-semibold tracking-[0.08em] text-slate-500 uppercase">Propulsion &amp; power</span>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
              <Wrench className="size-4" />
            </span>
          </div>
          <div className="mt-1.5 text-[1.75rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums">
            {engineCount}
          </div>
          <div className="mt-2 text-xs text-slate-500">Main and auxiliary engines</div>
        </div>
        <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-start justify-between gap-2">
            <span className="text-[.75rem] font-semibold tracking-[0.08em] text-slate-500 uppercase">Safety equipment</span>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-600">
              <ClipboardList className="size-4" />
            </span>
          </div>
          <div className="mt-1.5 text-[1.75rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums">
            {safetyEquipmentCount}
          </div>
          <div className="mt-2 text-xs text-slate-500">Life-saving (LSA) and fire-fighting (FFE)</div>
        </div>
        <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-start justify-between gap-2">
            <span className="text-[.75rem] font-semibold tracking-[0.08em] text-slate-500 uppercase">
              Not serviced in 180+ days
            </span>
            <span
              className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${
                serviceDueCount > 0 ? "bg-orange-50 text-orange-600" : "bg-emerald-50 text-emerald-600"
              }`}
            >
              <TriangleAlert className="size-4" />
            </span>
          </div>
          <div className="mt-1.5 text-[1.75rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums">
            {serviceDueCount}
          </div>
          <div className="mt-2 text-xs text-slate-500">Based on last service date, or never serviced</div>
        </div>
      </div>
    );

  const newWoButton = canManageDefects ? (
    <NewWorkOrderButton
      vessels={vesselOptions}
      equipment={equipmentOptions}
      users={users}
      approvalThreshold={settings.approvalThreshold}
    />
  ) : null;
  const newEqButton = canManageEquipment ? <EquipmentDialogButton vessels={vesselOptions} /> : null;

  const initialKey = [tab, statusFilter, severityFilter, vesselFilter, categoryFilter, rawQuery].join("|");

  return (
    <div>
      <MaintenanceClient
        key={initialKey}
        tab={tab}
        companyName={settings.companyName}
        workOrders={rowWos}
        equipment={rowEquipment}
        vessels={vesselOptions}
        users={users}
        focusId={focusId}
        initial={{
          status: statusFilter,
          severity: severityFilter,
          vessel: vesselFilter,
          category: categoryFilter,
          q: rawQuery,
        }}
        woExportBase={woExportBase}
        eqExportBase={eqExportBase}
        kpiStrip={kpiStrip}
        newWoButton={newWoButton}
        newEqButton={newEqButton}
        canManageDefects={canManageDefects}
        canManageEquipment={canManageEquipment}
        canApprove={canApprove}
      />

      <p className="mt-2 text-[.75rem] text-slate-400">
        Data as of {formatDateTime(new Date())} (Asia/Manila).
      </p>
    </div>
  );
}
