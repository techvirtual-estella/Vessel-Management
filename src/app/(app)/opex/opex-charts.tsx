"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { OPEX_CATEGORIES, OPEX_CATEGORY_LABELS, type OpexCategoryKey } from "@/lib/constants";
import { formatLiters, formatNumber, formatPeso, formatPesoCompact } from "@/lib/format";

export type FuelChartPoint = {
  month: string;
  label: string;
  liters: number;
  fuelCost: number;
  phpPerLiter: number | null;
};

export type OpexChartPoint = {
  month: string;
  label: string;
  FUEL: number;
  REPAIR: number;
  DRYDOCK: number;
  CREW: number;
  OTHER: number;
  total: number;
};

const CATEGORY_COLORS: Record<OpexCategoryKey, string> = {
  FUEL: "#0284c7",
  REPAIR: "#f97316",
  DRYDOCK: "#8b5cf6",
  CREW: "#14b8a6",
  OTHER: "#94a3b8",
};

type TooltipItem = {
  name?: string | number;
  value?: number | string | (number | string)[];
  dataKey?: string | number;
  color?: string;
  payload?: Record<string, unknown>;
};

function FuelTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: TooltipItem[];
}) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload as unknown as FuelChartPoint | undefined;
  if (!point) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg">
      <div className="mb-1 font-semibold text-slate-800">{point.label}</div>
      <div className="space-y-0.5 text-slate-600">
        <div className="flex items-center justify-between gap-6">
          <span>Fuel purchased</span>
          <span className="font-medium text-slate-900 tabular-nums">{formatLiters(point.liters)}</span>
        </div>
        <div className="flex items-center justify-between gap-6">
          <span>Fuel spend</span>
          <span className="font-medium text-slate-900 tabular-nums">{formatPeso(point.fuelCost)}</span>
        </div>
        {point.phpPerLiter !== null ? (
          <div className="flex items-center justify-between gap-6">
            <span>Blended price</span>
            <span className="font-medium text-slate-900 tabular-nums">₱{point.phpPerLiter.toFixed(2)} / L</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function OpexTooltip({ active, payload }: { active?: boolean; payload?: TooltipItem[] }) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload as unknown as OpexChartPoint | undefined;
  if (!point) return null;
  const lines = OPEX_CATEGORIES.filter((cat) => point[cat] > 0);
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg">
      <div className="mb-1 flex items-center justify-between gap-6">
        <span className="font-semibold text-slate-800">{point.label}</span>
        <span className="font-semibold text-slate-900 tabular-nums">{formatPeso(point.total)}</span>
      </div>
      <div className="space-y-0.5 text-slate-600">
        {lines.map((cat) => (
          <div key={cat} className="flex items-center justify-between gap-6">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full" style={{ backgroundColor: CATEGORY_COLORS[cat] }} />
              {OPEX_CATEGORY_LABELS[cat]}
            </span>
            <span className="font-medium text-slate-900 tabular-nums">{formatPeso(point[cat])}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

const axisTick = { fontSize: 11, fill: "#64748b" };

export function OpexCharts({
  fuelData,
  opexData,
}: {
  fuelData: FuelChartPoint[];
  opexData: OpexChartPoint[];
}) {
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <section className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5">
        <div className="mb-1">
          <h2 className="text-sm font-semibold text-slate-900">Fuel purchased per month</h2>
          <p className="mt-0.5 text-xs text-slate-500">Litres bunkered, with spend and blended ₱/L in the tooltip</p>
        </div>
        <div className="mt-3 h-[260px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={fuelData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="28%">
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={{ stroke: "#e2e8f0" }} />
              <YAxis
                tick={axisTick}
                tickLine={false}
                axisLine={false}
                width={56}
                tickFormatter={(value: number) => formatNumber(value)}
              />
              <Tooltip content={<FuelTooltip />} cursor={{ fill: "rgba(148,163,184,0.12)" }} />
              <Bar dataKey="liters" name="Litres" fill="#0e7490" radius={[4, 4, 0, 0]} maxBarSize={44} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5">
        <div className="mb-1">
          <h2 className="text-sm font-semibold text-slate-900">OPEX by category per month</h2>
          <p className="mt-0.5 text-xs text-slate-500">Stacked spend in pesos across fuel, repair, drydock, crew and other</p>
        </div>
        <div className="mt-3 h-[260px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={opexData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="28%">
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={{ stroke: "#e2e8f0" }} />
              <YAxis
                tick={axisTick}
                tickLine={false}
                axisLine={false}
                width={58}
                tickFormatter={(value: number) => formatPesoCompact(value)}
              />
              <Tooltip content={<OpexTooltip />} cursor={{ fill: "rgba(148,163,184,0.12)" }} />
              <Legend
                iconType="circle"
                iconSize={8}
                wrapperStyle={{ fontSize: 11, paddingTop: 6 }}
                formatter={(value: string) => (
                  <span className="text-[.75rem] text-slate-600">
                    {OPEX_CATEGORY_LABELS[value as OpexCategoryKey] ?? value}
                  </span>
                )}
              />
              {OPEX_CATEGORIES.map((cat) => (
                <Bar
                  key={cat}
                  dataKey={cat}
                  name={cat}
                  stackId="opex"
                  fill={CATEGORY_COLORS[cat]}
                  maxBarSize={44}
                  radius={cat === "OTHER" ? [3, 3, 0, 0] : [0, 0, 0, 0]}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>
    </div>
  );
}
