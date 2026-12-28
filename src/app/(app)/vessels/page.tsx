import Link from "next/link";
import { ArrowRight, ClipboardList, FileCheck2, Ship, Wrench } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getSettings } from "@/lib/settings";
import {
  VESSEL_STATUS_LABELS,
  VESSEL_TYPE_LABELS,
  type VesselStatusKey,
  type VesselTypeKey,
} from "@/lib/constants";
import { formatDate, todayIso } from "@/lib/dates";
import { formatNumber, toNumber } from "@/lib/format";
import { getCertStatus } from "@/lib/cert-status";
import { CertExpiryBadge, Pill, VesselStatusBadge } from "@/components/shared/badges";
import { EmptyState } from "@/components/shared/empty-state";
import { ExportButtons, type ExportPayload } from "@/components/shared/export-buttons";
import { PageHeader } from "@/components/shared/page-header";
import { VesselDialogButton } from "./vessel-dialog";

export const metadata = { title: "Vessels" };
export const dynamic = "force-dynamic";

export default async function VesselsPage() {
  const user = await requireUser();
  const settings = await getSettings();
  const canManage = can(user.role, "vessels.manage");

  const [vessels, activeCerts, openWos, openNcrs, equipmentCounts] = await Promise.all([
    prisma.vessel.findMany({ orderBy: { name: "asc" } }),
    prisma.certificate.findMany({
      where: { lifecycle: "ACTIVE" },
      select: { vesselId: true, docType: true, expiryDate: true },
      orderBy: { expiryDate: "asc" },
    }),
    prisma.defectWorkOrder.findMany({
      where: { status: { in: ["REPORTED", "PENDING_APPROVAL", "IN_PROGRESS"] } },
      select: { vesselId: true, status: true },
    }),
    prisma.auditNcr.findMany({
      where: { status: { in: ["OPEN", "IN_PROGRESS"] } },
      select: { vesselId: true, dueDate: true },
    }),
    prisma.equipment.groupBy({ by: ["vesselId"], _count: { _all: true } }),
  ]);

  const today = todayIso();

  type Bucket = { VALID: number; EXPIRING_SOON: number; CRITICAL: number; EXPIRED: number; total: number };
  const certsByVessel = new Map<string, Bucket>();
  for (const cert of activeCerts) {
    const bucket =
      certsByVessel.get(cert.vesselId) ?? { VALID: 0, EXPIRING_SOON: 0, CRITICAL: 0, EXPIRED: 0, total: 0 };
    bucket[getCertStatus(cert.expiryDate).status] += 1;
    bucket.total += 1;
    certsByVessel.set(cert.vesselId, bucket);
  }
  const wosByVessel = new Map<string, { open: number; pending: number }>();
  for (const wo of openWos) {
    const b = wosByVessel.get(wo.vesselId) ?? { open: 0, pending: 0 };
    b.open += 1;
    if (wo.status === "PENDING_APPROVAL") b.pending += 1;
    wosByVessel.set(wo.vesselId, b);
  }
  const ncrsByVessel = new Map<string, { open: number; overdue: number }>();
  for (const ncr of openNcrs) {
    const b = ncrsByVessel.get(ncr.vesselId) ?? { open: 0, overdue: 0 };
    b.open += 1;
    if (ncr.dueDate.toISOString().slice(0, 10) < today) b.overdue += 1;
    ncrsByVessel.set(ncr.vesselId, b);
  }
  const equipmentByVessel = new Map(equipmentCounts.map((row) => [row.vesselId, row._count._all]));

  const attentionTotal = Array.from(certsByVessel.values()).reduce(
    (sum, b) => sum + b.EXPIRED + b.CRITICAL + b.EXPIRING_SOON,
    0,
  );
  const inServiceCount = vessels.filter((v) => v.status === "IN_SERVICE").length;
  const openWoTotal = openWos.length;
  const openNcrTotal = openNcrs.length;

  const exportPayload: ExportPayload = {
    filename: "vessel-register",
    title: "Vessel Register",
    subtitle: `${settings.companyName} · ${vessels.length} vessel(s)`,
    orientation: "landscape",
    columns: [
      { header: "Vessel", key: "name" },
      { header: "Type", key: "type" },
      { header: "IMO / Official No.", key: "imo" },
      { header: "Call Sign", key: "callSign" },
      { header: "Status", key: "status" },
      { header: "Gross Tonnage", key: "gt" },
      { header: "Year Built", key: "year" },
      { header: "Main Engine", key: "mainEngine" },
      { header: "Aux Generators", key: "aux" },
      { header: "Active Certs", key: "certs" },
      { header: "Valid", key: "valid" },
      { header: "Expiring Soon", key: "expiring" },
      { header: "Critical", key: "critical" },
      { header: "Expired", key: "expired" },
      { header: "Open Work Orders", key: "openWos" },
      { header: "Pending Approvals", key: "pendingWos" },
      { header: "Open NCRs", key: "openNcrs" },
      { header: "Equipment Items", key: "equipment" },
    ],
    rows: vessels.map((v) => {
      const c = certsByVessel.get(v.id) ?? { VALID: 0, EXPIRING_SOON: 0, CRITICAL: 0, EXPIRED: 0, total: 0 };
      const w = wosByVessel.get(v.id) ?? { open: 0, pending: 0 };
      const n = ncrsByVessel.get(v.id) ?? { open: 0, overdue: 0 };
      return {
        name: v.name,
        type: VESSEL_TYPE_LABELS[v.type as VesselTypeKey] ?? v.type,
        imo: v.imoNumber ?? "",
        callSign: v.callSign ?? "",
        status: VESSEL_STATUS_LABELS[v.status as VesselStatusKey] ?? v.status,
        gt: v.grossTonnage ? formatNumber(v.grossTonnage, 2) : "",
        year: v.yearBuilt ?? "",
        mainEngine: [v.mainEngineMake, v.mainEngineModel].filter(Boolean).join(" "),
        aux: v.auxGenerators ?? "",
        certs: c.total,
        valid: c.VALID,
        expiring: c.EXPIRING_SOON,
        critical: c.CRITICAL,
        expired: c.EXPIRED,
        openWos: w.open,
        pendingWos: w.pending,
        openNcrs: n.open,
        equipment: equipmentByVessel.get(v.id) ?? 0,
      };
    }),
  };

  const stats = [
    { label: "Vessels", value: vessels.length, sub: `${inServiceCount} in service`, icon: Ship, tone: "bg-[#0c2140] text-teal-300" },
    {
      label: "Certificates needing attention",
      value: attentionTotal,
      sub: "Expired, critical or expiring within 90 days",
      icon: FileCheck2,
      tone: attentionTotal > 0 ? "bg-amber-50 text-amber-600" : "bg-emerald-50 text-emerald-600",
    },
    { label: "Open work orders", value: openWoTotal, sub: "Reported, pending approval or in progress", icon: Wrench, tone: "bg-violet-50 text-violet-600" },
    { label: "Open NCRs", value: openNcrTotal, sub: "Open or in progress across the fleet", icon: ClipboardList, tone: "bg-sky-50 text-sky-600" },
  ];

  return (
    <div>
      <PageHeader
        title="Vessels"
        description="Fleet register with live compliance, maintenance and audit posture for each vessel."
        actions={
          <>
            <ExportButtons payload={exportPayload} />
            {canManage ? <VesselDialogButton /> : null}
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3.5 xl:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex items-start justify-between gap-2">
              <span className="text-[.75rem] font-semibold tracking-[0.08em] text-slate-500 uppercase">{s.label}</span>
              <span className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${s.tone}`}>
                <s.icon className="size-4" />
              </span>
            </div>
            <div className="mt-1.5 text-[1.75rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums">
              {s.value}
            </div>
            <div className="mt-2 text-xs text-slate-500">{s.sub}</div>
          </div>
        ))}
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        {vessels.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Ship}
              title="No vessels registered yet"
              description={
                canManage
                  ? "Add your first vessel to start tracking certificates, equipment, work orders, audits and OPEX."
                  : "Ask a Document Controller, Fleet Manager or System Admin to add a vessel."
              }
              action={canManage ? <VesselDialogButton /> : undefined}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-left text-[.75rem] font-semibold tracking-[0.06em] whitespace-nowrap text-slate-500 uppercase">
                  <th className="px-5 py-3">Vessel</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Certificate health</th>
                  <th className="px-4 py-3">Next expiry</th>
                  <th className="px-4 py-3">Open items</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {vessels.map((v) => {
                  const c = certsByVessel.get(v.id);
                  const w = wosByVessel.get(v.id) ?? { open: 0, pending: 0 };
                  const n = ncrsByVessel.get(v.id) ?? { open: 0, overdue: 0 };
                  const nextCert = activeCerts.find((cert) => cert.vesselId === v.id);
                  return (
                    <tr key={v.id} className="align-top transition-colors hover:bg-slate-50/60">
                      <td className="px-5 py-4">
                        <div className="flex items-start gap-3">
                          <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#0c2140] text-teal-300">
                            <Ship className="size-4.5" />
                          </div>
                          <div className="min-w-0">
                            <Link
                              href={`/vessels/${v.id}`}
                              className="font-semibold text-slate-900 hover:text-teal-700 hover:underline"
                            >
                              {v.name}
                            </Link>
                            <div className="mt-0.5 text-xs text-slate-500">
                              {[
                                VESSEL_TYPE_LABELS[v.type as VesselTypeKey] ?? v.type,
                                v.imoNumber ? `IMO ${v.imoNumber}` : null,
                                v.yearBuilt ? `Built ${v.yearBuilt}` : null,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </div>
                            <div className="mt-0.5 text-xs text-slate-400">
                              {v.grossTonnage ? `${formatNumber(v.grossTonnage, 2)} GT` : "GT not set"} ·{" "}
                              {equipmentByVessel.get(v.id) ?? 0} equipment item(s)
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <VesselStatusBadge status={v.status} />
                      </td>
                      <td className="px-4 py-4">
                        {!c || c.total === 0 ? (
                          <span className="text-xs text-slate-400">No active certificates</span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {c.VALID > 0 ? (
                              <Pill tone="green">
                                {c.VALID} valid
                              </Pill>
                            ) : null}
                            {c.EXPIRING_SOON > 0 ? (
                              <Pill tone="yellow">
                                {c.EXPIRING_SOON} expiring
                              </Pill>
                            ) : null}
                            {c.CRITICAL > 0 ? (
                              <Pill tone="orange">
                                {c.CRITICAL} critical
                              </Pill>
                            ) : null}
                            {c.EXPIRED > 0 ? <Pill tone="red">{c.EXPIRED} expired</Pill> : null}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-4">
                        {nextCert ? (
                          <div className="space-y-1">
                            <div className="text-xs font-medium text-slate-700">{nextCert.docType}</div>
                            <div className="flex items-center gap-2">
                              <span className="text-xs text-slate-500 tabular-nums">{formatDate(nextCert.expiryDate)}</span>
                              <CertExpiryBadge expiryDate={nextCert.expiryDate} />
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-4">
                        <div className="space-y-1 text-xs text-slate-600">
                          <div>
                            <span className="font-semibold text-slate-800">{w.open}</span> open WO
                            {w.pending > 0 ? <span className="text-amber-600"> · {w.pending} pending</span> : null}
                          </div>
                          <div>
                            <span className="font-semibold text-slate-800">{n.open}</span> open NCR
                            {n.overdue > 0 ? <span className="font-medium text-red-600"> · {n.overdue} overdue</span> : null}
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex items-center justify-end gap-2">
                          <Link
                            href={`/vessels/${v.id}`}
                            className="inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-teal-700 hover:bg-teal-50"
                          >
                            Profile <ArrowRight className="size-3.5" />
                          </Link>
                          {canManage ? (
                            <VesselDialogButton
                              variant="outline"
                              size="sm"
                              label="Edit"
                              vessel={{
                                id: v.id,
                                name: v.name,
                                imoNumber: v.imoNumber ?? "",
                                callSign: v.callSign ?? "",
                                type: v.type,
                                status: v.status,
                                grossTonnage: v.grossTonnage !== null ? String(toNumber(v.grossTonnage)) : "",
                                yearBuilt: v.yearBuilt ? String(v.yearBuilt) : "",
                                mainEngineMake: v.mainEngineMake ?? "",
                                mainEngineModel: v.mainEngineModel ?? "",
                                auxGenerators: v.auxGenerators ?? "",
                                notes: v.notes ?? "",
                              }}
                            />
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {!canManage && vessels.length > 0 ? (
        <p className="mt-3 text-xs text-slate-500">
          Your role can view the register; vessel profiles are maintained by Document Controllers, Fleet Managers and
          System Admins.
        </p>
      ) : null}
    </div>
  );
}
