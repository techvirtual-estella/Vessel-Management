import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  ClipboardList,
  FileCheck2,
  Fuel,
  LifeBuoy,
  Ship,
  Wrench,
} from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import {
  DRILL_TYPE_META,
  DRILL_TYPES,
  EQUIPMENT_CATEGORY_LABELS,
  VESSEL_TYPE_LABELS,
  type DrillTypeKey,
  type EquipmentCategoryKey,
  type VesselTypeKey,
} from "@/lib/constants";
import {
  daysUntil,
  formatDate,
  formatDateTime,
  lastNMonthKeys,
  monthKey,
  monthLabel,
  parseDateOnly,
  todayIso,
} from "@/lib/dates";
import {
  formatHours,
  formatLiters,
  formatNumber,
  formatPeso,
  formatPesoCompact,
  toNumber,
} from "@/lib/format";
import { getCertStatus } from "@/lib/cert-status";
import { getDrillStatus, type DrillStatusKey } from "@/lib/drill-status";
import {
  AuditTypeBadge,
  CertExpiryBadge,
  NcrStatusBadge,
  Pill,
  SeverityBadge,
  VesselStatusBadge,
  WorkOrderStatusBadge,
  type Tone,
} from "@/components/shared/badges";
import { PageHeader } from "@/components/shared/page-header";
import { VesselDialogButton } from "../vessel-dialog";

export const metadata = { title: "Vessel profile" };
export const dynamic = "force-dynamic";

const DRILL_TONE: Record<DrillStatusKey, Tone> = {
  CURRENT: "green",
  DUE_SOON: "yellow",
  OVERDUE: "red",
  NO_RECORD: "slate",
};

export default async function VesselProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const canManage = can(user.role, "vessels.manage");

  const monthKeys = lastNMonthKeys(6);
  const rangeStart = parseDateOnly(`${monthKeys[0]}-01`);

  const [vessel, opexRows] = await Promise.all([
    prisma.vessel.findUnique({
      where: { id },
      include: {
        certificates: { orderBy: [{ version: "desc" }] },
        equipment: { orderBy: [{ category: "asc" }, { name: "asc" }] },
        defects: {
          include: { equipment: { select: { name: true } } },
          orderBy: { createdAt: "desc" },
        },
        audits: {
          include: { assignedTo: { select: { name: true } } },
          orderBy: { dueDate: "asc" },
        },
        drills: { orderBy: { completedDate: "desc" } },
      },
    }),
    prisma.fuelOpexLog.findMany({
      where: { vesselId: id, entryDate: { gte: rangeStart } },
      select: { entryDate: true, category: true, amount: true, liters: true },
    }),
  ]);

  if (!vessel) notFound();

  const today = todayIso();
  const activeCerts = vessel.certificates
    .filter((c) => c.lifecycle === "ACTIVE")
    .sort((a, b) => a.expiryDate.getTime() - b.expiryDate.getTime());

  const certCounts = { VALID: 0, EXPIRING_SOON: 0, CRITICAL: 0, EXPIRED: 0 };
  for (const cert of activeCerts) certCounts[getCertStatus(cert.expiryDate).status] += 1;
  const certAttention = certCounts.EXPIRED + certCounts.CRITICAL + certCounts.EXPIRING_SOON;

  const openDefects = vessel.defects.filter((d) => d.status !== "CLOSED" && d.status !== "REJECTED");
  const pendingDefects = vessel.defects.filter((d) => d.status === "PENDING_APPROVAL");
  const openAudits = vessel.audits.filter((a) => a.status !== "CLOSED");
  const overdueAudits = openAudits.filter((a) => daysUntil(a.dueDate) < 0);

  const latestDrillByType = new Map<string, Date>();
  for (const drill of vessel.drills) {
    if (!latestDrillByType.has(drill.drillType)) latestDrillByType.set(drill.drillType, drill.completedDate);
  }
  const drillRows = DRILL_TYPES.filter((t) => t !== "OTHER" || latestDrillByType.has(t)).map((type) => {
    const meta = DRILL_TYPE_META[type];
    const info = getDrillStatus(meta.intervalDays, latestDrillByType.get(type) ?? null);
    const label =
      info.status === "NO_RECORD"
        ? "No record"
        : info.status === "OVERDUE"
          ? `Overdue ${Math.abs(info.daysToDue ?? 0)}d`
          : info.status === "DUE_SOON"
            ? `Due in ${info.daysToDue}d`
            : "Current";
    return {
      type,
      label: meta.label,
      intervalDays: meta.intervalDays,
      last: latestDrillByType.get(type) ?? null,
      info,
      pillLabel: label,
    };
  });
  const drillsCurrent = drillRows.filter((d) => d.info.status === "CURRENT").length;
  const drillsOverdue = drillRows.filter((d) => d.info.status === "OVERDUE" || d.info.status === "NO_RECORD").length;
  const drillPct = drillRows.length > 0 ? Math.round((drillsCurrent / drillRows.length) * 100) : 100;

  const opexSixMonths = opexRows.filter((r) => monthKey(r.entryDate) >= monthKeys[0]);
  const opexTotal = opexSixMonths.reduce((sum, r) => sum + toNumber(r.amount), 0);
  const fuelTotal = opexSixMonths
    .filter((r) => r.category === "FUEL")
    .reduce((sum, r) => sum + toNumber(r.amount), 0);
  const fuelLiters = opexSixMonths.filter((r) => r.category === "FUEL").reduce((sum, r) => sum + toNumber(r.liters), 0);

  const drillTint: Record<DrillStatusKey, string> = {
    CURRENT: "bg-emerald-50 text-emerald-600",
    DUE_SOON: "bg-yellow-50 text-yellow-700",
    OVERDUE: "bg-red-50 text-red-600",
    NO_RECORD: "bg-slate-100 text-slate-500",
  };

  const kpis = [
    {
      label: "Active certificates",
      value: activeCerts.length,
      icon: FileCheck2,
      iconTint: certAttention > 0 ? "bg-amber-50 text-amber-600" : "bg-emerald-50 text-emerald-600",
      sub: (
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {certCounts.EXPIRED > 0 ? (
            <span className="inline-flex items-center gap-1">
              <span className="size-1.5 rounded-full bg-red-500" />
              {certCounts.EXPIRED} expired
            </span>
          ) : null}
          {certCounts.CRITICAL > 0 ? (
            <span className="inline-flex items-center gap-1">
              <span className="size-1.5 rounded-full bg-orange-500" />
              {certCounts.CRITICAL} critical
            </span>
          ) : null}
          {certCounts.EXPIRING_SOON > 0 ? (
            <span className="inline-flex items-center gap-1">
              <span className="size-1.5 rounded-full bg-yellow-500" />
              {certCounts.EXPIRING_SOON} expiring soon
            </span>
          ) : null}
          {certCounts.VALID > 0 ? (
            <span className="inline-flex items-center gap-1">
              <span className="size-1.5 rounded-full bg-emerald-500" />
              {certCounts.VALID} valid
            </span>
          ) : null}
          {activeCerts.length === 0 ? "No active certificates" : null}
        </span>
      ),
    },
    {
      label: "Open work orders",
      value: openDefects.length,
      icon: Wrench,
      iconTint: "bg-blue-50 text-blue-600",
      sub:
        pendingDefects.length > 0
          ? `${pendingDefects.length} pending approval`
          : openDefects.length === 0
            ? "No open defects"
            : "None pending approval",
    },
    {
      label: "Open NCRs",
      value: openAudits.length,
      icon: ClipboardList,
      iconTint: overdueAudits.length > 0 ? "bg-red-50 text-red-600" : "bg-sky-50 text-sky-600",
      sub:
        overdueAudits.length > 0 ? (
          <span className="font-medium text-red-600">{overdueAudits.length} overdue</span>
        ) : openAudits.length === 0 ? (
          "No open findings"
        ) : (
          "None overdue"
        ),
    },
    {
      label: "Drill readiness",
      value: `${drillPct}%`,
      icon: LifeBuoy,
      iconTint: drillsOverdue > 0 ? "bg-orange-50 text-orange-600" : "bg-emerald-50 text-emerald-600",
      sub: `${drillsCurrent} of ${drillRows.length} current · ${drillsOverdue} overdue`,
    },
    {
      label: "OPEX · last 6 months",
      value: formatPesoCompact(opexTotal),
      icon: Fuel,
      iconTint: "bg-teal-50 text-teal-600",
      sub: `Fuel ${formatPesoCompact(fuelTotal)}${fuelLiters > 0 ? ` · ${formatLiters(fuelLiters)}` : ""}`,
    },
  ];

  return (
    <div>
      <div className="mb-3">
        <Link
          href="/vessels"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 transition-colors hover:text-slate-800"
        >
          <ArrowLeft className="size-3.5" /> All vessels
        </Link>
      </div>

      <PageHeader
        title={vessel.name}
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <VesselStatusBadge status={vessel.status} />
            <span>
              {[
                VESSEL_TYPE_LABELS[vessel.type as VesselTypeKey] ?? vessel.type,
                vessel.imoNumber ? `IMO ${vessel.imoNumber}` : null,
                vessel.callSign ? `Call sign ${vessel.callSign}` : null,
                vessel.yearBuilt ? `Built ${vessel.yearBuilt}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
        }
        actions={
          <>
            <Link
              href={`/certificates?vessel=${vessel.id}`}
              className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[0.8rem] font-medium text-slate-700 shadow-xs transition-colors hover:bg-slate-50"
            >
              <FileCheck2 className="size-3.5" /> Certificates
            </Link>
            <Link
              href={`/maintenance?vessel=${vessel.id}`}
              className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[0.8rem] font-medium text-slate-700 shadow-xs transition-colors hover:bg-slate-50"
            >
              <Wrench className="size-3.5" /> Work orders
            </Link>
            <Link
              href={`/audits?vessel=${vessel.id}`}
              className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[0.8rem] font-medium text-slate-700 shadow-xs transition-colors hover:bg-slate-50"
            >
              <ClipboardList className="size-3.5" /> Audits
            </Link>
            {canManage ? (
              <VesselDialogButton
                label="Edit vessel"
                vessel={{
                  id: vessel.id,
                  name: vessel.name,
                  imoNumber: vessel.imoNumber ?? "",
                  callSign: vessel.callSign ?? "",
                  type: vessel.type,
                  status: vessel.status,
                  grossTonnage: vessel.grossTonnage !== null ? String(toNumber(vessel.grossTonnage)) : "",
                  yearBuilt: vessel.yearBuilt ? String(vessel.yearBuilt) : "",
                  mainEngineMake: vessel.mainEngineMake ?? "",
                  mainEngineModel: vessel.mainEngineModel ?? "",
                  auxGenerators: vessel.auxGenerators ?? "",
                  notes: vessel.notes ?? "",
                }}
              />
            ) : null}
          </>
        }
      />

      {/* KPI strip */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-3 xl:grid-cols-5">
        {kpis.map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-[.75rem] font-semibold tracking-[0.08em] text-slate-500 uppercase">{kpi.label}</span>
              <span className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${kpi.iconTint}`}>
                <kpi.icon className="size-4" />
              </span>
            </div>
            <div className="mt-1.5 text-[1.75rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums">
              {kpi.value}
            </div>
            <div className="mt-2 text-xs leading-relaxed text-slate-500">{kpi.sub}</div>
          </div>
        ))}
      </div>

      <div className="mt-6 grid gap-5 xl:grid-cols-3">
        {/* Main column */}
        <div className="space-y-5 xl:col-span-2">
          {/* Certificates */}
          <section className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Active certificates</h2>
                <p className="mt-0.5 text-xs text-slate-500">Statutory certificates currently tracked for this vessel</p>
              </div>
              <Link
                href={`/certificates?vessel=${vessel.id}`}
                className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-teal-700 hover:underline"
              >
                Certificate vault <ArrowRight className="size-3.5" />
              </Link>
            </div>
            {activeCerts.length === 0 ? (
              <div className="px-5 py-6 text-sm text-slate-500">
                No active certificates yet. Upload them in the{" "}
                <Link href={`/certificates?vessel=${vessel.id}`} className="font-medium text-teal-700 hover:underline">
                  certificate vault
                </Link>
                .
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/60 text-left text-[.75rem] font-semibold tracking-[0.06em] whitespace-nowrap text-slate-500 uppercase">
                      <th className="px-5 py-2.5">Certificate</th>
                      <th className="px-4 py-2.5">Cert no.</th>
                      <th className="px-4 py-2.5">Expiry</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-5 py-2.5 text-right">File</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeCerts.map((cert) => (
                      <tr key={cert.id} className="hover:bg-slate-50/60">
                        <td className="px-5 py-2.5">
                          <div className="font-medium text-slate-800">{cert.docType}</div>
                          <div className="text-[.75rem] text-slate-400">
                            v{cert.version} · issued {formatDate(cert.issueDate)}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-xs text-slate-600">{cert.certNumber}</td>
                        <td className="px-4 py-2.5 text-xs whitespace-nowrap text-slate-600 tabular-nums">
                          {formatDate(cert.expiryDate)}
                        </td>
                        <td className="px-4 py-2.5">
                          <CertExpiryBadge expiryDate={cert.expiryDate} />
                        </td>
                        <td className="px-5 py-2.5 text-right">
                          {cert.fileId ? (
                            <a
                              href={`/api/files/open/${cert.fileId}`}
                              target="_blank"
                              rel="noreferrer"
                              className="text-xs font-medium text-teal-700 hover:underline"
                            >
                              View PDF
                            </a>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Work orders */}
          <section className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Work orders</h2>
                <p className="mt-0.5 text-xs text-slate-500">Most recent defects and repairs for this vessel</p>
              </div>
              <Link
                href={`/maintenance?vessel=${vessel.id}`}
                className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-teal-700 hover:underline"
              >
                All work orders <ArrowRight className="size-3.5" />
              </Link>
            </div>
            {vessel.defects.length === 0 ? (
              <div className="px-5 py-6 text-sm text-slate-500">No work orders recorded for this vessel.</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {vessel.defects.slice(0, 6).map((wo) => (
                  <div key={wo.id} className="flex flex-wrap items-start gap-x-3 gap-y-1.5 px-5 py-3">
                    <div className="min-w-0 flex-1 basis-64">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-xs font-semibold text-slate-800">{wo.woNumber}</span>
                        <SeverityBadge severity={wo.severity} />
                        <span className="text-[.7813rem] text-slate-500">{wo.equipment?.name ?? "General"}</span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-[.8438rem] leading-relaxed text-slate-600">{wo.description}</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <WorkOrderStatusBadge status={wo.status} />
                      <span className="text-xs font-medium text-slate-700 tabular-nums">
                        {wo.actualCost !== null ? formatPeso(wo.actualCost) : formatPeso(wo.costEstimate)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Equipment */}
          <section className="rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Equipment register</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {vessel.equipment.length} item{vessel.equipment.length === 1 ? "" : "s"} under this vessel
                </p>
              </div>
              <Link
                href={`/maintenance?tab=equipment&vessel=${vessel.id}`}
                className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-teal-700 hover:underline"
              >
                Manage equipment <ArrowRight className="size-3.5" />
              </Link>
            </div>
            {vessel.equipment.length === 0 ? (
              <div className="px-5 py-6 text-sm text-slate-500">No equipment registered for this vessel yet.</div>
            ) : (
              <div className="grid gap-2.5 p-4 sm:grid-cols-2">
                {vessel.equipment.map((item) => (
                  <div key={item.id} className="rounded-lg border border-slate-200 bg-slate-50/40 p-3">
                    <div className="text-[.7188rem] font-semibold tracking-[0.06em] text-slate-400 uppercase">
                      {EQUIPMENT_CATEGORY_LABELS[item.category as EquipmentCategoryKey] ?? item.category}
                    </div>
                    <div className="mt-0.5 text-[.875rem] font-medium text-slate-800">{item.name}</div>
                    {item.model ? <div className="mt-0.5 text-xs text-slate-500">{item.model}</div> : null}
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[.75rem] text-slate-500">
                      {item.runningHours !== null ? <span>{formatHours(item.runningHours)} run</span> : null}
                      <span>Last service {item.lastServiceDate ? formatDate(item.lastServiceDate) : "not recorded"}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Side column */}
        <div className="space-y-5">
          <section className="rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="border-b border-slate-100 px-5 py-3.5">
              <h2 className="text-sm font-semibold text-slate-900">Vessel particulars</h2>
            </div>
            <dl className="divide-y divide-slate-100 px-5 text-[.875rem]">
              {[
                ["Vessel type", VESSEL_TYPE_LABELS[vessel.type as VesselTypeKey] ?? vessel.type],
                ["Operational status", <VesselStatusBadge key="status" status={vessel.status} />],
                ["IMO / Official number", vessel.imoNumber ?? "—"],
                ["Call sign", vessel.callSign ?? "—"],
                ["Gross tonnage", vessel.grossTonnage !== null ? `${formatNumber(vessel.grossTonnage, 2)} GT` : "—"],
                ["Year built", vessel.yearBuilt ? String(vessel.yearBuilt) : "—"],
                ["Main engine make", vessel.mainEngineMake ?? "—"],
                ["Main engine model", vessel.mainEngineModel ?? "—"],
                ["Auxiliary generators", vessel.auxGenerators ?? "—"],
                ["Registered in portal", formatDate(vessel.createdAt)],
                ["Last updated", formatDateTime(vessel.updatedAt)],
              ].map(([label, value], index) => (
                <div key={index} className="flex items-start justify-between gap-4 py-2.5">
                  <dt className="shrink-0 text-slate-500">{label as string}</dt>
                  <dd className="text-right font-medium text-slate-800">{value}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
              <h2 className="text-sm font-semibold text-slate-900">Open NCRs</h2>
              <Link href={`/audits?vessel=${vessel.id}`} className="text-xs font-medium text-teal-700 hover:underline">
                View in Audits
              </Link>
            </div>
            {openAudits.length === 0 ? (
              <div className="px-5 py-5 text-sm text-slate-500">No open findings for this vessel.</div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {openAudits.map((ncr) => {
                  const days = daysUntil(ncr.dueDate);
                  return (
                    <li key={ncr.id} className="px-5 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-xs font-semibold text-slate-800">{ncr.ncrNumber}</span>
                        <AuditTypeBadge auditType={ncr.auditType} />
                        <SeverityBadge severity={ncr.severity} />
                        <span className="ml-auto">
                          <NcrStatusBadge status={ncr.status} />
                        </span>
                      </div>
                      <p className="mt-1.5 line-clamp-2 text-[.8438rem] leading-relaxed text-slate-600">{ncr.finding}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-[.7813rem] text-slate-500">
                        <span className={days < 0 ? "font-medium text-red-600" : ""}>
                          Due {formatDate(ncr.dueDate)}
                          {days < 0 ? ` · ${Math.abs(days)}d overdue` : days === 0 ? " · today" : ""}
                        </span>
                        {ncr.assignedTo ? <span>· Owner: {ncr.assignedTo.name}</span> : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
              <h2 className="text-sm font-semibold text-slate-900">Safety drills</h2>
              <Link
                href={`/audits?tab=drills&vessel=${vessel.id}`}
                className="text-xs font-medium text-teal-700 hover:underline"
              >
                Drill matrix
              </Link>
            </div>
            <ul className="divide-y divide-slate-100">
              {drillRows.map((row) => (
                <li key={row.type} className="flex items-center gap-3 px-5 py-2.5">
                  <div className={`flex size-7 shrink-0 items-center justify-center rounded-lg ${drillTint[row.info.status]}`}>
                    <LifeBuoy className="size-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[.8438rem] font-medium text-slate-800">
                      {DRILL_TYPE_META[row.type as DrillTypeKey].shortLabel}
                    </div>
                    <div className="text-[.75rem] text-slate-500">
                      {row.last ? `Last ${formatDate(row.last)}` : "Never recorded"} · every {row.intervalDays}d
                    </div>
                  </div>
                  <Pill tone={DRILL_TONE[row.info.status]}>{row.pillLabel}</Pill>
                </li>
              ))}
            </ul>
          </section>

          {vessel.notes ? (
            <section className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <h2 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <Ship className="size-4 text-slate-400" /> Notes
              </h2>
              <p className="text-[.8438rem] leading-relaxed whitespace-pre-line text-slate-600">{vessel.notes}</p>
            </section>
          ) : null}

          <p className="px-1 text-[.75rem] text-slate-400">
            Today is {formatDate(today)} · OPEX card covers {monthLabel(monthKeys[0])} to date.
          </p>
        </div>
      </div>
    </div>
  );
}
