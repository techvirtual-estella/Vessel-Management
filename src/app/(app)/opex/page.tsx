import Link from "next/link";
import { Droplets, Fuel, PhilippinePeso, ReceiptText, Ship, Wallet, X } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getSettings } from "@/lib/settings";
import {
  OPEX_CATEGORIES,
  OPEX_CATEGORY_LABELS,
  type OpexCategoryKey,
} from "@/lib/constants";
import {
  formatDate,
  formatDateTime,
  lastNMonthKeys,
  monthKey,
  monthLabel,
  parseDateOnly,
} from "@/lib/dates";
import { formatLiters, formatNumber, formatPeso, formatPesoCompact, toNumber } from "@/lib/format";
import { OpexCategoryBadge } from "@/components/shared/badges";
import { EmptyState } from "@/components/shared/empty-state";
import { ExportButtons, type ExportPayload } from "@/components/shared/export-buttons";
import { PageHeader } from "@/components/shared/page-header";
import { SelectNative } from "@/components/shared/select-native";
import { OpexCharts, type FuelChartPoint, type OpexChartPoint } from "./opex-charts";
import {
  OpexEntryDialogButton,
  OpexImportButton,
  OpexRowActions,
  type OpexEntryRow,
} from "./opex-dialogs";

export const metadata = { title: "OPEX & Fuel" };
export const dynamic = "force-dynamic";

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

const PERIOD_OPTIONS = [
  { value: "3", label: "Last 3 months" },
  { value: "6", label: "Last 6 months" },
  { value: "12", label: "Last 12 months" },
] as const;

export default async function OpexPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const user = await requireUser();
  const settings = await getSettings();
  const canManage = can(user.role, "opex.manage");

  const monthsRaw = one(params.months);
  const monthsCount = monthsRaw === "3" || monthsRaw === "12" ? Number(monthsRaw) : 6;
  const vesselFilter = one(params.vessel);

  const vessels = await prisma.vessel.findMany({
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const vesselOptions = vessels.map((v) => ({ id: v.id, name: v.name }));
  const vesselFilterValid = vesselFilter && vessels.some((v) => v.id === vesselFilter) ? vesselFilter : "";

  const monthKeys = lastNMonthKeys(monthsCount);
  const rangeStart = parseDateOnly(`${monthKeys[0]}-01`);

  const logs = await prisma.fuelOpexLog.findMany({
    where: {
      entryDate: { gte: rangeStart },
      ...(vesselFilterValid ? { vesselId: vesselFilterValid } : {}),
    },
    include: {
      vessel: { select: { id: true, name: true } },
      createdBy: { select: { name: true } },
      bunkerEntry: { select: { id: true } },
      drydockJob: { select: { jobNumber: true } },
    },
    orderBy: [{ entryDate: "desc" }, { createdAt: "desc" }],
  });

  // ---------------------------------------------------------------------------
  // Aggregations
  // ---------------------------------------------------------------------------
  type MonthBucket = { FUEL: number; REPAIR: number; DRYDOCK: number; CREW: number; OTHER: number };
  const buckets = new Map<string, MonthBucket>();
  const litersByMonth = new Map<string, number>();
  for (const key of monthKeys) {
    buckets.set(key, { FUEL: 0, REPAIR: 0, DRYDOCK: 0, CREW: 0, OTHER: 0 });
    litersByMonth.set(key, 0);
  }

  let totalOpex = 0;
  let fuelSpend = 0;
  let fuelLiters = 0;
  let fuelEntries = 0;
  for (const log of logs) {
    const key = monthKey(log.entryDate);
    const bucket = buckets.get(key);
    if (!bucket) continue;
    const amount = toNumber(log.amount);
    const cat = (OPEX_CATEGORIES as readonly string[]).includes(log.category) ? (log.category as OpexCategoryKey) : "OTHER";
    bucket[cat] += amount;
    totalOpex += amount;
    if (log.category === "FUEL") {
      const liters = toNumber(log.liters);
      fuelSpend += amount;
      fuelLiters += liters;
      fuelEntries += 1;
      litersByMonth.set(key, (litersByMonth.get(key) ?? 0) + liters);
    }
  }

  const fuelData: FuelChartPoint[] = monthKeys.map((key) => {
    const liters = litersByMonth.get(key) ?? 0;
    const cost = buckets.get(key)?.FUEL ?? 0;
    return {
      month: key,
      label: monthLabel(key),
      liters: Math.round(liters * 100) / 100,
      fuelCost: Math.round(cost * 100) / 100,
      phpPerLiter: liters > 0 ? cost / liters : null,
    };
  });
  const opexData: OpexChartPoint[] = monthKeys.map((key) => {
    const b = buckets.get(key)!;
    const total = b.FUEL + b.REPAIR + b.DRYDOCK + b.CREW + b.OTHER;
    return {
      month: key,
      label: monthLabel(key),
      FUEL: Math.round(b.FUEL * 100) / 100,
      REPAIR: Math.round(b.REPAIR * 100) / 100,
      DRYDOCK: Math.round(b.DRYDOCK * 100) / 100,
      CREW: Math.round(b.CREW * 100) / 100,
      OTHER: Math.round(b.OTHER * 100) / 100,
      total: Math.round(total * 100) / 100,
    };
  });
  const blended = fuelLiters > 0 ? fuelSpend / fuelLiters : null;
  const fuelSharePct = totalOpex > 0 ? (fuelSpend / totalOpex) * 100 : 0;

  // Table rows
  const rows: OpexEntryRow[] = logs.map((log) => ({
    id: log.id,
    vesselId: log.vesselId,
    vesselName: log.vessel.name,
    entryDate: log.entryDate.toISOString().slice(0, 10),
    category: log.category,
    amount: toNumber(log.amount),
    liters: log.liters !== null ? toNumber(log.liters) : null,
    notes: log.notes ?? "",
    autoPostedFrom: log.bunkerEntry ? "bunkering" : log.drydockJob ? "drydock" : null,
  }));

  const exportPayload: ExportPayload = {
    filename: "opex-fuel-register",
    title: "Fuel & OPEX Register",
    subtitle: `${settings.companyName} · ${monthLabel(monthKeys[0])} – ${monthLabel(monthKeys[monthKeys.length - 1])}${
      vesselFilterValid ? ` · ${vessels.find((v) => v.id === vesselFilterValid)?.name ?? ""}` : " · all vessels"
    } · ${rows.length} entr${rows.length === 1 ? "y" : "ies"}`,
    orientation: "landscape",
    columns: [
      { header: "Date", key: "date" },
      { header: "Vessel", key: "vessel" },
      { header: "Category", key: "category" },
      { header: "Amount (PHP)", key: "amount" },
      { header: "Liters", key: "liters" },
      { header: "Price per Liter (PHP/L)", key: "perLiter" },
      { header: "Notes / Reference", key: "notes" },
      { header: "Recorded By", key: "recordedBy" },
    ],
    rows: logs.map((log) => {
      const amount = toNumber(log.amount);
      const liters = log.liters !== null ? toNumber(log.liters) : null;
      return {
        date: log.entryDate.toISOString().slice(0, 10),
        vessel: log.vessel.name,
        category: OPEX_CATEGORY_LABELS[log.category as OpexCategoryKey] ?? log.category,
        amount,
        liters: liters ?? "",
        perLiter: log.category === "FUEL" && liters && liters > 0 ? (amount / liters).toFixed(2) : "",
        notes: log.notes ?? "",
        recordedBy: log.createdBy?.name ?? "",
      };
    }),
  };

  const periodLabel = `${monthLabel(monthKeys[0])} – ${monthLabel(monthKeys[monthKeys.length - 1])}`;
  const selectedVessel = vessels.find((v) => v.id === vesselFilterValid);
  const hasFilters = Boolean(vesselFilterValid) || monthsCount !== 6;

  const kpiCard = "rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]";
  const kpiLabel = "text-[.75rem] font-semibold tracking-[0.08em] text-slate-500 uppercase";
  const kpiValue = "mt-1.5 text-[1.75rem] leading-none font-semibold tracking-tight text-slate-900 tabular-nums";
  const kpiSub = "mt-2 text-xs leading-relaxed text-slate-500";

  return (
    <div>
      <PageHeader
        title="OPEX & Fuel"
        description="Operating expenditure and bunkering register with monthly fuel consumption and cost-by-category charts."
        actions={
          <>
            <ExportButtons payload={exportPayload} />
            {canManage ? (
              <>
                <OpexImportButton vessels={vesselOptions} />
                <OpexEntryDialogButton vessels={vesselOptions} />
              </>
            ) : null}
          </>
        }
      />

      {/* Period & vessel filter */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <form method="GET" action="/opex" className="flex flex-wrap items-center gap-2">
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
          <button
            type="submit"
            className="inline-flex h-9 items-center rounded-lg bg-[#0c2140] px-3 text-[.875rem] font-medium text-white transition-colors hover:bg-[#14315c]"
          >
            Apply
          </button>
          {hasFilters ? (
            <Link
              href="/opex"
              className="inline-flex h-9 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              <X className="size-3.5" /> Reset
            </Link>
          ) : null}
        </form>
        <div className="text-xs text-slate-500">
          <span className="font-medium text-slate-700">{periodLabel}</span>
          {selectedVessel ? ` · ${selectedVessel.name}` : " · all vessels"} · {rows.length} entr{rows.length === 1 ? "y" : "ies"}
        </div>
      </div>

      {/* KPI strip */}
      <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
        <div className={kpiCard}>
          <div className="flex items-start justify-between gap-2">
            <span className={kpiLabel}>Total OPEX</span>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#0c2140] text-teal-300">
              <Wallet className="size-4" />
            </span>
          </div>
          <div className={kpiValue} title={formatPeso(totalOpex)}>
            {formatPesoCompact(totalOpex)}
          </div>
          <div className={kpiSub}>
            {rows.length} entr{rows.length === 1 ? "y" : "ies"} · {periodLabel}
          </div>
        </div>

        <div className={kpiCard}>
          <div className="flex items-start justify-between gap-2">
            <span className={kpiLabel}>Fuel spend</span>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-600">
              <Fuel className="size-4" />
            </span>
          </div>
          <div className={kpiValue} title={formatPeso(fuelSpend)}>
            {formatPesoCompact(fuelSpend)}
          </div>
          <div className={kpiSub}>
            {totalOpex > 0 ? `${fuelSharePct.toFixed(0)}% of total OPEX` : "No OPEX recorded in period"}
          </div>
        </div>

        <div className={kpiCard}>
          <div className="flex items-start justify-between gap-2">
            <span className={kpiLabel}>Fuel volume</span>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-600">
              <Droplets className="size-4" />
            </span>
          </div>
          <div className={kpiValue}>{fuelLiters > 0 ? `${formatNumber(fuelLiters, fuelLiters % 1 === 0 ? 0 : 1)} L` : "—"}</div>
          <div className={kpiSub}>
            {fuelEntries} fuel entr{fuelEntries === 1 ? "y" : "ies"} · {formatLiters(fuelLiters)} bunkered
          </div>
        </div>

        <div className={kpiCard}>
          <div className="flex items-start justify-between gap-2">
            <span className={kpiLabel}>Blended fuel price</span>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-violet-50 text-violet-600">
              <PhilippinePeso className="size-4" />
            </span>
          </div>
          <div className={kpiValue}>
            {blended !== null ? `₱${blended.toFixed(2)}` : "—"}
            {blended !== null ? <span className="ml-1 text-sm font-medium text-slate-400">/ L</span> : null}
          </div>
          <div className={kpiSub}>Fuel spend ÷ litres purchased in period</div>
        </div>
      </div>

      {/* Charts */}
      <div className="mt-5">
        {logs.length === 0 ? (
          <div className="rounded-xl border border-slate-200/80 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <EmptyState
              icon={ReceiptText}
              title="No OPEX or fuel entries in this period"
              description={
                canManage
                  ? "Add a bunkering or operating cost entry, or import a CSV export from your finance sheet. Monthly bar charts appear as soon as entries exist."
                  : "Entries recorded by the Technical Superintendent, Fleet Manager or System Admin will appear here."
              }
              action={canManage ? <OpexEntryDialogButton vessels={vesselOptions} /> : undefined}
            />
          </div>
        ) : (
          <OpexCharts fuelData={fuelData} opexData={opexData} />
        )}
      </div>

      {/* Entries table */}
      <section className="mt-5 overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Fuel &amp; OPEX entries</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {periodLabel}
              {selectedVessel ? ` · ${selectedVessel.name}` : " · all vessels"} · newest first
            </p>
          </div>
          {canManage ? (
            <div className="flex items-center gap-1.5">
              <OpexEntryDialogButton vessels={vesselOptions} variant="outline" size="sm" label="Add entry" />
            </div>
          ) : null}
        </div>

        {rows.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-slate-500">
            No entries recorded for this period.{" "}
            {hasFilters ? (
              <Link href="/opex" className="font-medium text-teal-700 hover:underline">
                Reset filters
              </Link>
            ) : null}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-left text-[.75rem] font-semibold tracking-[0.06em] whitespace-nowrap text-slate-500 uppercase">
                  <th className="px-5 py-3">Date</th>
                  <th className="px-4 py-3">Vessel</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-right">Liters</th>
                  <th className="px-4 py-3 text-right">₱ / L</th>
                  <th className="px-4 py-3">Notes / reference</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => {
                  const perLiter = row.category === "FUEL" && row.liters && row.liters > 0 ? row.amount / row.liters : null;
                  return (
                    <tr key={row.id} className="align-top transition-colors hover:bg-slate-50/60">
                      <td className="px-5 py-3.5 text-xs font-medium whitespace-nowrap text-slate-700 tabular-nums">
                        {formatDate(row.entryDate)}
                      </td>
                      <td className="px-4 py-3.5">
                        <Link
                          href={`/vessels/${row.vesselId}`}
                          className="text-[.875rem] font-medium whitespace-nowrap text-slate-700 hover:text-teal-700 hover:underline"
                        >
                          {row.vesselName}
                        </Link>
                      </td>
                      <td className="px-4 py-3.5">
                        <OpexCategoryBadge category={row.category} />
                      </td>
                      <td className="px-4 py-3.5 text-right text-[.875rem] font-semibold whitespace-nowrap text-slate-900 tabular-nums">
                        {formatPeso(row.amount)}
                      </td>
                      <td className="px-4 py-3.5 text-right text-xs whitespace-nowrap text-slate-600 tabular-nums">
                        {row.liters !== null ? formatLiters(row.liters) : <span className="text-slate-300">—</span>}
                      </td>
                      <td className="px-4 py-3.5 text-right text-xs whitespace-nowrap text-slate-600 tabular-nums">
                        {perLiter !== null ? `₱${perLiter.toFixed(2)}` : <span className="text-slate-300">—</span>}
                      </td>
                      <td className="max-w-[280px] px-4 py-3.5 text-[.8438rem] leading-relaxed text-slate-600">
                        {row.notes ? <span title={row.notes}>{row.notes}</span> : <span className="text-slate-300">—</span>}
                      </td>
                      <td className="px-5 py-3.5">
                        <OpexRowActions entry={row} vessels={vesselOptions} canManage={canManage} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t border-slate-200 bg-slate-50/70">
                  <td colSpan={3} className="px-5 py-3 text-xs font-semibold text-slate-600">
                    Total — {rows.length} entr{rows.length === 1 ? "y" : "ies"}
                  </td>
                  <td className="px-4 py-3 text-right text-[.875rem] font-semibold whitespace-nowrap text-slate-900 tabular-nums">
                    {formatPeso(totalOpex)}
                  </td>
                  <td className="px-4 py-3 text-right text-xs font-semibold whitespace-nowrap text-slate-700 tabular-nums">
                    {fuelLiters > 0 ? formatLiters(fuelLiters) : "—"}
                  </td>
                  <td className="px-4 py-3 text-right text-xs font-semibold whitespace-nowrap text-slate-700 tabular-nums">
                    {blended !== null ? `₱${blended.toFixed(2)}` : "—"}
                  </td>
                  <td colSpan={2} className="px-5 py-3 text-right text-[.75rem] text-slate-400">
                    Fuel average across the period
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      {!canManage ? (
        <p className="mt-3 text-xs text-slate-500">
          Your role can view OPEX and fuel data. Entries and CSV imports are managed by Technical Superintendents,
          Fleet Managers and System Admins.
        </p>
      ) : null}

      <p className="mt-3 flex items-center gap-1.5 text-[.75rem] text-slate-400">
        <Ship className="size-3.5" /> All amounts in Philippine pesos (₱). Data as of {formatDateTime(new Date())}{" "}
        (Asia/Manila).
      </p>
    </div>
  );
}
