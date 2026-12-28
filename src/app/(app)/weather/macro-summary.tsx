"use client";

import { Clock, Droplets, ExternalLink, Info, Loader2, RefreshCw, Waves, Wind } from "lucide-react";
import { Pill } from "@/components/shared/badges";
import { formatDateTime } from "@/lib/dates";
import { isThunderstormCode, weatherRiskTone, type MacroWeather } from "@/lib/weather-shared";

function fmt(value: number | null | undefined, digits = 0, unit = ""): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${value.toFixed(digits)}${unit}`;
}

function StatCard({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: string;
  hint?: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-slate-200/80 bg-white px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-[.75rem] font-medium text-slate-500">
        {icon}
        {label}
      </div>
      <div className="mt-0.5 text-[1rem] leading-tight font-semibold tabular-nums text-slate-900">{value}</div>
      {hint ? <div className="mt-0.5 text-[.75rem] leading-snug text-slate-500">{hint}</div> : null}
    </div>
  );
}

export function MacroSummary({
  macro,
  error,
  loading,
  onRefresh,
}: {
  macro: MacroWeather | null;
  error: string | null;
  loading: boolean;
  onRefresh: () => void;
}) {
  const points = macro?.points ?? [];
  const withWind = points.filter((point) => point.windSpeedKn !== null);
  const windiest = withWind.reduce<(typeof points)[number] | null>(
    (best, point) => (!best || (point.windSpeedKn ?? 0) > (best.windSpeedKn ?? 0) ? point : best),
    null,
  );
  const withWaves = points.filter((point) => point.waveHeightM !== null);
  const highestWave = withWaves.reduce<(typeof points)[number] | null>(
    (best, point) => (!best || (point.waveHeightM ?? 0) > (best.waveHeightM ?? 0) ? point : best),
    null,
  );
  const heaviestRain = points.reduce<(typeof points)[number] | null>(
    (best, point) => (!best || (point.precipitationMm ?? 0) > (best.precipitationMm ?? 0) ? point : best),
    null,
  );
  const watchCells = points.filter((point) => weatherRiskTone(point) === "watch").length;
  const warningCells = points.filter((point) => weatherRiskTone(point) === "warning").length;
  const thunderCells = points.filter((point) => isThunderstormCode(point.weatherCode)).length;
  const avgTempValues = points
    .map((point) => point.temperatureC)
    .filter((value): value is number => value !== null && Number.isFinite(value));
  const avgTemp =
    avgTempValues.length > 0 ? avgTempValues.reduce((sum, value) => sum + value, 0) / avgTempValues.length : null;

  return (
    <section className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Nationwide summary</h2>
            <Pill tone="blue">Model overview</Pill>
            {macro?.stale ? (
              <Pill tone="yellow" dot>
                Cached
              </Pill>
            ) : macro ? (
              <Pill tone="green" dot>
                Live
              </Pill>
            ) : null}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[.75rem] text-slate-500">
            {macro ? (
              <span className="inline-flex items-center gap-1">
                <Clock className="size-3" />
                Updated {formatDateTime(macro.fetchedAt)}
              </span>
            ) : null}
            <span>Coarse {macro?.gridStepDeg ?? 1}° Open-Meteo model grid · not live radar or satellite</span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
            Refresh overview
          </button>
        </div>
      </div>

      {error ? (
        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {error}
        </div>
      ) : null}

      {!macro ? (
        <div className="mt-3 rounded-lg border border-dashed border-slate-300 bg-slate-50/70 px-3 py-4 text-center text-xs text-slate-500">
          {loading ? (
            <span className="inline-flex items-center gap-2">
              <Loader2 className="size-4 animate-spin" /> Loading Philippines weather overview…
            </span>
          ) : (
            "The Philippines weather overview is unavailable right now. Port forecasts still work when selected."
          )}
        </div>
      ) : (
        <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Strongest wind"
            value={fmt(windiest?.windSpeedKn, 0, " kn")}
            hint={
              windiest
                ? `Gust ${fmt(windiest.windGustKn, 0, " kn")} near ${windiest.latitude.toFixed(1)}°N ${windiest.longitude.toFixed(1)}°E`
                : undefined
            }
            icon={<Wind className="size-3.5" />}
          />
          <StatCard
            label="Highest waves"
            value={fmt(highestWave?.waveHeightM, 1, " m")}
            hint={
              highestWave
                ? `Near ${highestWave.latitude.toFixed(1)}°N ${highestWave.longitude.toFixed(1)}°E`
                : "Marine grid unavailable"
            }
            icon={<Waves className="size-3.5" />}
          />
          <StatCard
            label="Heaviest rain"
            value={fmt(heaviestRain?.precipitationMm, 1, " mm")}
            hint={
              heaviestRain
                ? `Near ${heaviestRain.latitude.toFixed(1)}°N ${heaviestRain.longitude.toFixed(1)}°E`
                : undefined
            }
            icon={<Droplets className="size-3.5" />}
          />
          <StatCard
            label="Watch / warning cells"
            value={`${watchCells} / ${warningCells}`}
            hint={`${thunderCells} thunderstorm cell${thunderCells === 1 ? "" : "s"} · avg ${fmt(avgTemp, 1, "°C")}`}
            icon={<Info className="size-3.5" />}
          />
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[.75rem] text-slate-500">
        <span>
          Advisory overview only. Check{" "}
          <a
            href="https://www.pagasa.dost.gov.ph/"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-0.5 font-medium text-slate-700 underline decoration-slate-300 underline-offset-2 hover:text-teal-800"
          >
            PAGASA <ExternalLink className="size-3" />
          </a>{" "}
          for official forecasts and warnings.
        </span>
        <span>
          Data from{" "}
          <a
            href="https://open-meteo.com/"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-0.5 font-medium text-slate-700 underline decoration-slate-300 underline-offset-2 hover:text-teal-800"
          >
            Open-Meteo <ExternalLink className="size-3" />
          </a>
        </span>
      </div>
    </section>
  );
}
