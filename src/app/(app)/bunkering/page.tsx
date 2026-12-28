import Link from "next/link";
import { Droplets, Fuel, Link2, PhilippinePeso, ReceiptText, Scale, Ship, Wallet, X } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getSettings } from "@/lib/settings";
import {
  BUNKER_GRADES,
  BUNKER_GRADE_META,
  type BunkerGradeKey,
} from "@/lib/constants";
import {
  formatDate,
  formatDateTime,
  lastNMonthKeys,
  monthKey,
  monthLabel,
  parseDateOnly,
  toIsoDate,
} from "@/lib/dates";
import { formatNumber, formatPeso, formatPesoCompact, toNumber } from "@/lib/format";
import { BunkerGradeBadge, Pill } from "@/components/shared/badges";
import { EmptyState } from "@/components/shared/empty-state";
import { ExportButtons, type ExportPayload } from "@/components/shared/export-buttons";
import { PageHeader } from "@/components/shared/page-header";
import { SelectNative } from "@/components/shared/select-native";
import { BunkerCharts, type BunkerChartPoint } from "./bunker-charts";
import {
  BunkerDialogButton,
  BunkerRowActions,
  type BunkerRow,
} from "./bunkering-dialogs";

export const metadata = { title: "Bunkering Logs" };
export const dynamic = "force-dynamic";

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

const PERIOD_OPTIONS = [
  { value: "3", label: "Last 3 months" },
  { value: "6", label: "Last 6 months" },
  { value: "12", label: "Last 12 months" },
] as const;

const round2 = (n: number) => Math.round(n * 100) / 100;

export default async function BunkeringPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const user = await requireUser();
  const settings = await getSettings();
  const canManage = can(user.role, "bunkering.manage");

  const monthsRaw = one(params.months);
  const monthsCount = monthsRaw === "3" || monthsRaw === "12" ? Number(monthsRaw) : 6;
  const vesselFilter = one(params.vessel);
  const gradeRaw = one(params.grade);
  const gradeFilter = (BUNKER_GRADES as readonly string[]).includes(gradeRaw) ? (gradeRaw as BunkerGradeKey) : "";

  const vessels = await prisma.vessel.findMany({
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const vesselOptions = vessels.map((v) => ({ id: v.id, name: v.name }));
  const vesselFilterValid = vesselFilter && vessels.some((v) => v.id === vesselFilter) ? vesselFilter : "";

  const monthKeys = lastNMonthKeys(monthsCount);
  const rangeStart = parseDateOnly(`${monthKeys[0]}-01`);

  const logs = await prisma.bunkerEntry.findMany({
    where: {
      bunkerDate: { gte: rangeStart },
      ...(vesselFilterValid ? { vesselId: vesselFilterValid } : {}),
      ...(gradeFilter ? { grade: gradeFilter } : {}),
    },
    include: {
      vessel: { select: { id: true, name: true } },
      createdBy: { select: { name: true } },
    },
    orderBy: [{ bunkerDate: "desc" }, { createdAt: "desc" }],
  });

  // ---------------------------------------------------------------------------
  // Aggregations
  // ---------------------------------------------------------------------------
  const buckets = new Map<string, { qty: number; spend: number }>();
  for (const key of monthKeys) buckets.set(key, { qty: 0, spend: 0 });

  let totalSpend = 0;
  let totalQty = 0;
  for (const log of logs) {
    const qty = toNumber(log.quantityMt);
    const spend = toNumber(log.totalCost);
    totalSpend += spend;
    totalQty += qty;
    const bucket = buckets.get(monthKey(log.bunkerDate));
    if (bucket) {
      bucket.qty += qty;
      bucket.spend += spend;
    }
  }
  const blendedPerMt = totalQty > 0 ? totalSpend / totalQty : null;
  const suppliers = new Set(logs.map((l) => l.supplier).filter(Boolean));

  const chartData: BunkerChartPoint[] = monthKeys.map((key) => {
    const b = buckets.get(key)!;
    return {
      month: key,
      label: monthLabel(key),
      quantityMt: round2(b.qty),
      spend: round2(b.spend),
      phpPerMt: b.qty > 0 ? b.spend / b.qty : null,
    };
  });

  const rows: BunkerRow[] = logs.map((log) => ({
    id: log.id,
    vesselId: log.vesselId,
    vesselName: log.vessel.name,
    bunkerDate: toIsoDate(log.bunkerDate),
    port: log.port,
    grade: log.grade,
    quantityMt: toNumber(log.quantityMt),
    pricePerMt: toNumber(log.pricePerMt),
    totalCost: toNumber(log.totalCost),
    supplier: log.supplier ?? "",
    reference: log.reference ?? "",
    remarks: log.remarks ?? "",
    postedToOpex: Boolean(log.opexLogId),
  }));

  const periodLabel = `${monthLabel(monthKeys[0])} – ${monthLabel(monthKeys[monthKeys.length - 1])}`;
  const selectedVessel = vessels.find((v) => v.id === vesselFilterValid);
  const hasFilters = Boolean(vesselFilterValid) || Boolean(gradeFilter) || monthsCount !== 6;

  const exportPayload: ExportPayload = {
    filename: "bunkering-log",
    title: "Bunkering Log",
    subtitle: `${settings.companyName} · ${periodLabel}${selectedVessel ? ` · ${selectedVessel.name}` : " · all vessels"}${
      gradeFilter ? ` · ${BUNKER_GRADE_META[gradeFilter].shortLabel}` : ""
    } · ${rows.length} bunker${rows.length === 1 ? "" : "ing"} · ${formatNumber(totalQty, 2)} MT · ${formatPeso(totalSpend)}`,
    orientation: "landscape",
    columns: [
      { header: "Date", key: "date" },
      { header: "Vessel", key: "vessel" },
      { header: "Port", key: "port" },
      { header: "Grade", key: "grade" },
      { header: "Quantity (MT)", key: "quantityMt" },
      { header: "Price per MT (PHP)", key: "pricePerMt" },
      { header: "Total Cost (PHP)", key: "totalCost" },
      { header: "Supplier", key: "supplier" },
      { header: "BDN / Invoice Ref", key: "reference" },
      { header: "Remarks", key: "remarks" },
      { header: "Posted to OPEX", key: "opex" },
      { header: "Recorded By", key: "recordedBy" },
    ],
    rows: logs.map((log) => ({
      date: toIsoDate(log.bunkerDate),
      vessel: log.vessel.name,
      port: log.port,
      grade: BUNKER_GRADE_META[log.grade].shortLabel,
      quantityMt: toNumber(log.quantityMt),
      pricePerMt: toNumber(log.pricePerMt),
      totalCost: toNumber(log.totalCost),
      supplier: log.supplier ?? "",
      reference: log.reference ?? "",
      remarks: log.remarks ?? "",
      opex: log.opexLogId ? "Yes — linked FUEL entry" : "No",
      recordedBy: log.createdBy?.name ?? "",
    })),
  };

  const kpiCard = "rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]";
  const kpiLabel = "text-[.75rem] font-semibold tracking-[0.08em] text-slate-500 uppercase";
  const kpiValue = "mt-1.5 text-[1.75rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums";
  const kpiSub = "mt-2 text-xs leading-relaxed text-slate-500";

  return (
    <div>
      <PageHeader
        title="Bunkering Logs"
        description="Fuel purchase register: quantity in metric tons, price per MT, supplier and BDN reference. Every entry posts a linked FUEL record to OPEX & Fuel."
        actions={
          <>
            <ExportButtons payload={exportPayload} />
            {canManage ? <BunkerDialogButton vessels={vesselOptions} /> : null}
          </>
        }
      />

      {/* Period / vessel / grade filter */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <form method="GET" action="/bunkering" className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500">Period</span>
          <SelectNative name="months" defaultValue={String(monthsCount)} aria-label="Reporting period" wrapperClassName="w-[150px]">
            {PERIOD_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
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
          <span className="ml-1 text-xs font-medium text-slate-500">Grade</span>
          <SelectNative name="grade" defaultValue={gradeFilter} aria-label="Filter by grade" wrapperClassName="w-[120px]">
            <option value="">All grades</option>
            {BUNKER_GRADES.map((g) => (
              <option key={g} value={g}>
                {BUNKER_GRADE_META[g].shortLabel}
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
              href="/bunkering"
              className="inline-flex h-9 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              <X className="size-3.5" /> Reset
            </Link>
          ) : null}
        </form>
        <div className="text-xs text-slate-500">
          <span className="font-medium text-slate-700">{periodLabel}</span>
          {selectedVessel ? ` · ${selectedVessel.name}` : " · all vessels"}
          {gradeFilter ? ` · ${BUNKER_GRADE_META[gradeFilter].shortLabel}` : ""} · {rows.length} bunker
          {rows.length === 1 ? "" : "ing"}
        </div>
      </div>

      {/* KPI strip */}
      <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
        <div className={kpiCard}>
          <div className="flex items-start justify-between gap-2">
            <span className={kpiLabel}>Total bunker spend</span>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#0c2140] text-teal-300">
              <Wallet className="size-4" />
            </span>
          </div>
          <div className={kpiValue} title={formatPeso(totalSpend)}>
            {formatPesoCompact(totalSpend)}
          </div>
          <div className={kpiSub}>
            {rows.length} bunkering{rows.length === 1 ? "" : "s"} · {periodLabel}
          </div>
        </div>

        <div className={kpiCard}>
          <div className="flex items-start justify-between gap-2">
            <span className={kpiLabel}>Volume bunkered</span>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-600">
              <Droplets className="size-4" />
            </span>
          </div>
          <div className={kpiValue}>
            {totalQty > 0 ? (
              <>
                {formatNumber(totalQty, totalQty % 1 === 0 ? 0 : 2)}
                <span className="ml-1 text-sm font-medium text-slate-400">MT</span>
              </>
            ) : (
              "—"
            )}
          </div>
          <div className={kpiSub}>
            {suppliers.size > 0 ? `${suppliers.size} supplier${suppliers.size === 1 ? "" : "s"} in period` : "No suppliers recorded"}
          </div>
        </div>

        <div className={kpiCard}>
          <div className="flex items-start justify-between gap-2">
            <span className={kpiLabel}>Blended price</span>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-violet-50 text-violet-600">
              <PhilippinePeso className="size-4" />
            </span>
          </div>
          <div className={kpiValue}>
            {blendedPerMt !== null ? (
              <>
                {formatPeso(blendedPerMt)}
                <span className="ml-1 text-sm font-medium text-slate-400">/ MT</span>
              </>
            ) : (
              "—"
            )}
          </div>
          <div className={kpiSub}>Total spend ÷ metric tons purchased in period</div>
        </div>

        <div className={kpiCard}>
          <div className="flex items-start justify-between gap-2">
            <span className={kpiLabel}>OPEX postings</span>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
              <Link2 className="size-4" />
            </span>
          </div>
          <div className={kpiValue}>{rows.filter((r) => r.postedToOpex).length}</div>
          <div className={kpiSub}>
            {rows.length === 0 ? "No bunker entries in period" : "Auto-posted to OPEX & Fuel (FUEL category)"}
          </div>
        </div>
      </div>

      {/* Charts */}
      <div className="mt-5">
        {logs.length === 0 ? (
          <div className="rounded-xl border border-slate-200/80 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <EmptyState
              icon={Fuel}
              title="No bunkering records in this period"
              description={
                canManage
                  ? "Record a bunker purchase with quantity in MT and price per MT. It posts a linked FUEL entry to OPEX and the monthly charts appear here."
                  : "Bunker purchases recorded by the Technical Superintendent, Fleet Manager or System Admin appear here."
              }
              action={canManage ? <BunkerDialogButton vessels={vesselOptions} /> : undefined}
            />
          </div>
        ) : (
          <BunkerCharts data={chartData} />
        )}
      </div>

      {/* Entries table */}
      <section className="mt-5 overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Bunker entries</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {periodLabel}
              {selectedVessel ? ` · ${selectedVessel.name}` : " · all vessels"}
              {gradeFilter ? ` · ${BUNKER_GRADE_META[gradeFilter].shortLabel}` : ""} · newest first
            </p>
          </div>
          {canManage ? (
            <BunkerDialogButton vessels={vesselOptions} variant="outline" size="sm" label="Record bunkering" />
          ) : null}
        </div>

        {rows.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-slate-500">
            No bunker entries for this filter.{" "}
            {hasFilters ? (
              <Link href="/bunkering" className="font-medium text-teal-700 hover:underline">
                Reset filters
              </Link>
            ) : null}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1180px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-left text-[.75rem] font-semibold tracking-[0.06em] whitespace-nowrap text-slate-500 uppercase">
                  <th className="px-5 py-3">Date</th>
                  <th className="px-4 py-3">Vessel / port</th>
                  <th className="px-4 py-3">Grade</th>
                  <th className="px-4 py-3 text-right">Quantity</th>
                  <th className="px-4 py-3 text-right">₱ / MT</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3">Supplier / reference</th>
                  <th className="px-4 py-3">Remarks</th>
                  <th className="px-4 py-3">OPEX</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => (
                  <tr key={row.id} className="align-top transition-colors hover:bg-slate-50/60">
                    <td className="px-5 py-3.5 text-xs font-medium whitespace-nowrap text-slate-700 tabular-nums">
                      {formatDate(row.bunkerDate)}
                    </td>
                    <td className="px-4 py-3.5">
                      <Link
                        href={`/vessels/${row.vesselId}`}
                        className="text-[.875rem] font-medium whitespace-nowrap text-slate-700 hover:text-teal-700 hover:underline"
                      >
                        {row.vesselName}
                      </Link>
                      <div className="mt-0.5 text-xs text-slate-500">{row.port}</div>
                    </td>
                    <td className="px-4 py-3.5">
                      <BunkerGradeBadge grade={row.grade} />
                    </td>
                    <td className="px-4 py-3.5 text-right text-[.875rem] font-medium whitespace-nowrap text-slate-700 tabular-nums">
                      {formatNumber(row.quantityMt, row.quantityMt % 1 === 0 ? 0 : 2)} MT
                    </td>
                    <td className="px-4 py-3.5 text-right text-xs whitespace-nowrap text-slate-600 tabular-nums">
                      {formatPeso(row.pricePerMt)}
                    </td>
                    <td className="px-4 py-3.5 text-right text-[.875rem] font-semibold whitespace-nowrap text-slate-900 tabular-nums">
                      {formatPeso(row.totalCost)}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600">
                      {row.supplier ? <div className="font-medium text-slate-700">{row.supplier}</div> : null}
                      {row.reference ? <div className="mt-0.5 font-mono text-[.75rem] text-slate-500">{row.reference}</div> : null}
                      {!row.supplier && !row.reference ? <span className="text-slate-300">—</span> : null}
                    </td>
                    <td className="max-w-[220px] px-4 py-3.5 text-[.8438rem] leading-relaxed text-slate-600">
                      {row.remarks ? (
                        <span title={row.remarks}>{row.remarks}</span>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      {row.postedToOpex ? (
                        <Link href="/opex" title="Linked FUEL entry in OPEX & Fuel (synced on edit and delete)">
                          <Pill tone="green">Posted</Pill>
                        </Link>
                      ) : (
                        <Pill tone="slate">Not linked</Pill>
                      )}
                    </td>
                    <td className="px-5 py-3.5">
                      <BunkerRowActions entry={row} vessels={vesselOptions} canManage={canManage} />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-slate-200 bg-slate-50/70">
                  <td colSpan={3} className="px-5 py-3 text-xs font-semibold text-slate-600">
                    Total — {rows.length} bunker{rows.length === 1 ? "" : "ing"}
                  </td>
                  <td className="px-4 py-3 text-right text-xs font-semibold whitespace-nowrap text-slate-800 tabular-nums">
                    {formatNumber(totalQty, totalQty % 1 === 0 ? 0 : 2)} MT
                  </td>
                  <td className="px-4 py-3 text-right text-xs font-semibold whitespace-nowrap text-slate-700 tabular-nums">
                    {blendedPerMt !== null ? `${formatPeso(blendedPerMt)}` : "—"}
                  </td>
                  <td className="px-4 py-3 text-right text-[.875rem] font-semibold whitespace-nowrap text-slate-900 tabular-nums">
                    {formatPeso(totalSpend)}
                  </td>
                  <td colSpan={4} className="px-5 py-3 text-right text-[.75rem] text-slate-400">
                    Blended price across the period
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      {!canManage ? (
        <p className="mt-3 text-xs text-slate-500">
          Your role can view bunkering records. Entries are managed by Technical Superintendents, Fleet Managers and
          System Admins.
        </p>
      ) : null}

      <p className="mt-3 flex items-center gap-1.5 text-[.75rem] text-slate-400">
        <ReceiptText className="size-3.5" /> Each bunker entry owns one linked OPEX FUEL entry: OPEX liters are estimated
        from the grade density (e.g. VLSFO {BUNKER_GRADE_META.VLSFO.litersPerMt} L/MT). Manage the link from the bunker
        entry — OPEX &amp; Fuel shows it as read-only. Data as of {formatDateTime(new Date())} (Asia/Manila).
      </p>
      <p className="mt-1.5 flex items-center gap-1.5 text-[.75rem] text-slate-400">
        <Scale className="size-3.5" /> <Ship className="size-3.5" /> All amounts in Philippine pesos (₱); quantities in
        metric tons (MT).
      </p>
    </div>
  );
}
