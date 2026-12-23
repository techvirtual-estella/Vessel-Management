"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatNumber, formatPeso, formatPesoCompact } from "@/lib/format";

export type BunkerChartPoint = {
  month: string;
  label: string;
  quantityMt: number;
  spend: number;
  phpPerMt: number | null;
};

type TooltipItem = {
  name?: string | number;
  value?: number | string | (number | string)[];
  dataKey?: string | number;
  color?: string;
  payload?: Record<string, unknown>;
};

function BunkerTooltip({ active, payload }: { active?: boolean; payload?: TooltipItem[] }) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload as unknown as BunkerChartPoint | undefined;
  if (!point) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg">
      <div className="mb-1 font-semibold text-slate-800">{point.label}</div>
      <div className="space-y-0.5 text-slate-600">
        <div className="flex items-center justify-between gap-6">
          <span>Quantity</span>
          <span className="font-medium text-slate-900 tabular-nums">{formatNumber(point.quantityMt, 2)} MT</span>
        </div>
        <div className="flex items-center justify-between gap-6">
          <span>Spend</span>
          <span className="font-medium text-slate-900 tabular-nums">{formatPeso(point.spend)}</span>
        </div>
        {point.phpPerMt !== null ? (
          <div className="flex items-center justify-between gap-6">
            <span>Blended price</span>
            <span className="font-medium text-slate-900 tabular-nums">{formatPeso(point.phpPerMt)} / MT</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

const axisTick = { fontSize: 11, fill: "#64748b" };

export function BunkerCharts({ data }: { data: BunkerChartPoint[] }) {
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <section className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5">
        <div className="mb-1">
          <h2 className="text-sm font-semibold text-slate-900">Bunker spend per month</h2>
          <p className="mt-0.5 text-xs text-slate-500">Total purchase cost in pesos, with MT and blended ₱/MT in the tooltip</p>
        </div>
        <div className="mt-3 h-[260px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="28%">
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={{ stroke: "#e2e8f0" }} />
              <YAxis tick={axisTick} tickLine={false} axisLine={false} width={58} tickFormatter={(value: number) => formatPesoCompact(value)} />
              <Tooltip content={<BunkerTooltip />} cursor={{ fill: "rgba(148,163,184,0.12)" }} />
              <Bar dataKey="spend" name="Spend" fill="#0e7490" radius={[4, 4, 0, 0]} maxBarSize={44} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5">
        <div className="mb-1">
          <h2 className="text-sm font-semibold text-slate-900">Volume bunkered per month</h2>
          <p className="mt-0.5 text-xs text-slate-500">Fuel purchased in metric tons across all grades</p>
        </div>
        <div className="mt-3 h-[260px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="28%">
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={{ stroke: "#e2e8f0" }} />
              <YAxis tick={axisTick} tickLine={false} axisLine={false} width={52} tickFormatter={(value: number) => formatNumber(value)} />
              <Tooltip content={<BunkerTooltip />} cursor={{ fill: "rgba(148,163,184,0.12)" }} />
              <Bar dataKey="quantityMt" name="Quantity (MT)" fill="#0284c7" radius={[4, 4, 0, 0]} maxBarSize={44} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>
    </div>
  );
}
