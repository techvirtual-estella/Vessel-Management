"use client";

import { useState } from "react";
import {
  ArrowLeft,
  Clock,
  CloudSun,
  Droplets,
  Eye,
  Gauge,
  Info,
  Loader2,
  MapPin,
  RefreshCw,
  Thermometer,
  Waves,
  Wind,
} from "lucide-react";
import { Pill } from "@/components/shared/badges";
import { WeatherIcon } from "@/components/shared/weather-icon";
import { formatDateTime } from "@/lib/dates";
import { getPhPort, PH_PORTS, type PhPort } from "@/lib/ph-ports";
import {
  buildAdvisories,
  windDirectionLabel,
  weatherCodeLabel,
  type LocationWeather,
} from "@/lib/weather-shared";
import type { WeatherSelection } from "./weather-types";

type ForecastTab = "live" | "hourly" | "daily";

const POPULAR_PORT_IDS = [
  "manila",
  "batangas",
  "subic",
  "cebu",
  "iloilo",
  "bacolod",
  "cagayan-de-oro",
  "davao",
];

function fmt(value: number | null | undefined, digits = 0, unit = ""): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${value.toFixed(digits)}${unit}`;
}

function dayLabel(date: string): string {
  const formatted = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
  return formatted.replace(",", "");
}

function hourLabel(time: string): string {
  const datePart = time.slice(0, 10);
  const timePart = time.slice(11, 16);
  if (!datePart || !timePart) return time;
  return `${dayLabel(datePart)} · ${timePart}`;
}

function hasMarineData(weather: LocationWeather): boolean {
  const marine = weather.marine;
  if (!marine) return false;
  return [
    marine.waveHeightM,
    marine.waveDirectionDeg,
    marine.wavePeriodS,
    marine.swellHeightM,
    marine.swellPeriodS,
    marine.seaSurfaceTempC,
  ].some((value) => value !== null);
}

function Metric({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: string;
  hint?: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-[.75rem] font-medium text-slate-500">
        {icon}
        {label}
      </div>
      <div className="mt-0.5 text-[.9375rem] font-semibold tabular-nums text-slate-900">{value}</div>
      {hint ? <div className="mt-0.5 text-[.75rem] leading-snug text-slate-500">{hint}</div> : null}
    </div>
  );
}

function CurrentConditions({ weather }: { weather: LocationWeather }) {
  const current = weather.current;
  const advisories = buildAdvisories(weather);
  const uvToday = weather.daily[0]?.uvIndexMax ?? null;

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-xl bg-gradient-to-br from-[#0c2140] via-[#102b4e] to-[#0e5a73] p-4 text-white shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/15">
              <WeatherIcon code={current.weatherCode} className="size-8 text-teal-200" />
            </div>
            <div>
              <div className="text-[2.125rem] leading-none font-semibold tracking-tight">
                {fmt(current.temperatureC, 1, "°C")}
              </div>
              <div className="mt-1 text-sm font-medium text-sky-100">{weatherCodeLabel(current.weatherCode)}</div>
              <div className="mt-0.5 text-xs text-sky-200/75">
                Feels like {fmt(current.feelsLikeC, 1, "°C")}
              </div>
            </div>
          </div>
          <div className="text-right text-xs text-sky-100/80">
            <div className="font-medium">Open-Meteo</div>
            <div className="mt-0.5">Asia/Manila</div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
          <div className="rounded-lg bg-white/10 px-2.5 py-2">
            <div className="text-sky-200/75">Wind</div>
            <div className="mt-0.5 font-semibold tabular-nums">{fmt(current.windSpeedKn, 0, " kn")}</div>
          </div>
          <div className="rounded-lg bg-white/10 px-2.5 py-2">
            <div className="text-sky-200/75">Gusts</div>
            <div className="mt-0.5 font-semibold tabular-nums">{fmt(current.windGustKn, 0, " kn")}</div>
          </div>
          <div className="rounded-lg bg-white/10 px-2.5 py-2">
            <div className="text-sky-200/75">Direction</div>
            <div className="mt-0.5 font-semibold tabular-nums">
              {windDirectionLabel(current.windDirectionDeg)}
              {current.windDirectionDeg !== null ? ` ${Math.round(current.windDirectionDeg)}°` : ""}
            </div>
          </div>
          <div className="rounded-lg bg-white/10 px-2.5 py-2">
            <div className="text-sky-200/75">Rain now</div>
            <div className="mt-0.5 font-semibold tabular-nums">{fmt(current.precipitationMm, 1, " mm")}</div>
          </div>
        </div>
      </div>

      {advisories.length > 0 ? (
        <div>
          <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <Info className="size-3.5" />
            Pilot advisories
          </div>
          <div className="flex flex-wrap gap-1.5">
            {advisories.map((advisory) => (
              <Pill key={advisory.label} tone={advisory.tone} dot>
                {advisory.label}
              </Pill>
            ))}
          </div>
          <p className="mt-1.5 text-[.75rem] leading-relaxed text-slate-500">
            Derived from forecast thresholds for planning only — not official PAGASA warning signals.
          </p>
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200/80 bg-emerald-50/60 px-3 py-2 text-xs text-emerald-800">
          <CloudSun className="size-4 shrink-0" />
          No pilot wind, wave, rain or visibility advisory thresholds are currently exceeded.
        </div>
      )}

      <div>
        <div className="mb-1.5 text-xs font-semibold tracking-wide text-slate-500 uppercase">Current details</div>
        <div className="grid gap-2 sm:grid-cols-2">
          <Metric
            label="Visibility"
            value={fmt(current.visibilityKm, 1, " km")}
            icon={<Eye className="size-3.5" />}
          />
          <Metric
            label="Humidity"
            value={fmt(current.humidityPct, 0, "%")}
            icon={<Droplets className="size-3.5" />}
          />
          <Metric
            label="Pressure"
            value={fmt(current.pressureHpa, 0, " hPa")}
            icon={<Gauge className="size-3.5" />}
          />
          <Metric
            label="Cloud cover"
            value={fmt(current.cloudCoverPct, 0, "%")}
            icon={<CloudSun className="size-3.5" />}
          />
          <Metric
            label="Wind / gusts"
            value={`${fmt(current.windSpeedKn, 0)} / ${fmt(current.windGustKn, 0)} kn`}
            hint={`From ${windDirectionLabel(current.windDirectionDeg)}`}
            icon={<Wind className="size-3.5" />}
          />
          <Metric
            label="UV index max today"
            value={fmt(uvToday, 1)}
            icon={<Thermometer className="size-3.5" />}
          />
        </div>
      </div>

      <div>
        <div className="mb-1.5 text-xs font-semibold tracking-wide text-slate-500 uppercase">Marine conditions</div>
        {hasMarineData(weather) && weather.marine ? (
          <div className="grid gap-2 sm:grid-cols-2">
            <Metric
              label="Wave height"
              value={fmt(weather.marine.waveHeightM, 1, " m")}
              hint={
                weather.marine.wavePeriodS !== null
                  ? `Period ${fmt(weather.marine.wavePeriodS, 1, " s")} · ${windDirectionLabel(weather.marine.waveDirectionDeg)}`
                  : undefined
              }
              icon={<Waves className="size-3.5" />}
            />
            <Metric
              label="Swell"
              value={fmt(weather.marine.swellHeightM, 1, " m")}
              hint={
                weather.marine.swellPeriodS !== null
                  ? `Period ${fmt(weather.marine.swellPeriodS, 1, " s")} · ${windDirectionLabel(weather.marine.swellDirectionDeg)}`
                  : undefined
              }
              icon={<Waves className="size-3.5" />}
            />
            <Metric
              label="Sea surface temperature"
              value={fmt(weather.marine.seaSurfaceTempC, 1, "°C")}
              icon={<Thermometer className="size-3.5" />}
            />
            <Metric
              label="Wave direction"
              value={
                weather.marine.waveDirectionDeg !== null
                  ? `${windDirectionLabel(weather.marine.waveDirectionDeg)} (${Math.round(weather.marine.waveDirectionDeg)}°)`
                  : "—"
              }
              icon={<MapPin className="size-3.5" />}
            />
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 px-3 py-3 text-xs text-slate-500">
            Marine wave/swell data is not available for this map point. Open-water forecasts are generally
            available for coastal and offshore locations.
          </div>
        )}
      </div>
    </div>
  );
}

function HourlyForecast({ weather }: { weather: LocationWeather }) {
  const rows = weather.hourly.filter((_, index) => index % 3 === 0).slice(0, 16);
  if (rows.length === 0) {
    return <div className="text-sm text-slate-500">Hourly forecast is unavailable for this point.</div>;
  }
  return (
    <div className="space-y-2">
      <div className="text-xs text-slate-500">Next 48 hours, every 3 hours · Asia/Manila time</div>
      <div className="overflow-hidden rounded-lg border border-slate-200">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] border-collapse text-left text-xs">
            <thead className="bg-slate-50 text-[.75rem] font-semibold text-slate-500">
              <tr>
                <th className="px-3 py-2 font-medium">Time</th>
                <th className="px-3 py-2 font-medium">Conditions</th>
                <th className="px-3 py-2 text-right font-medium">Temp</th>
                <th className="px-3 py-2 text-right font-medium">Wind</th>
                <th className="px-3 py-2 text-right font-medium">Rain</th>
                <th className="px-3 py-2 text-right font-medium">Waves</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((hour, index) => (
                <tr
                  key={hour.time}
                  className={index % 2 === 0 ? "border-t border-slate-100 bg-white" : "border-t border-slate-100 bg-slate-50/40"}
                >
                  <td className="px-3 py-2 font-medium whitespace-nowrap text-slate-700">{hourLabel(hour.time)}</td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-1.5 text-slate-700">
                      <WeatherIcon code={hour.weatherCode} className="size-4 shrink-0 text-slate-500" />
                      <span className="truncate">{weatherCodeLabel(hour.weatherCode)}</span>
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-slate-700">{fmt(hour.temperatureC, 1, "°")}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-slate-700">
                    {fmt(hour.windSpeedKn, 0, " kn")}
                    <div className="text-[.75rem] text-slate-500">gust {fmt(hour.windGustKn, 0, " kn")}</div>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-slate-700">
                    {fmt(hour.precipitationProbabilityPct, 0, "%")}
                    <div className="text-[.75rem] text-slate-500">{fmt(hour.precipitationMm, 1, " mm")}</div>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-slate-700">{fmt(hour.waveHeightM, 1, " m")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function DailyForecast({ weather }: { weather: LocationWeather }) {
  if (weather.daily.length === 0) {
    return <div className="text-sm text-slate-500">Daily forecast is unavailable for this point.</div>;
  }
  return (
    <div className="space-y-2">
      <div className="text-xs text-slate-500">7-day forecast · Asia/Manila time</div>
      {weather.daily.map((day) => (
        <div key={day.date} className="rounded-lg border border-slate-200 bg-white px-3 py-2.5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-sm font-semibold text-slate-800">{dayLabel(day.date)}</div>
              <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                <WeatherIcon code={day.weatherCode} className="size-4 text-slate-500" />
                {weatherCodeLabel(day.weatherCode)}
              </div>
            </div>
            <div className="text-right tabular-nums">
              <div className="text-sm font-semibold text-slate-800">{fmt(day.temperatureMaxC, 1, "°")}</div>
              <div className="text-xs text-slate-500">min {fmt(day.temperatureMinC, 1, "°")}</div>
            </div>
          </div>
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[.75rem] text-slate-500">
            <span>Rain {fmt(day.precipitationProbabilityPct, 0, "%")} · {fmt(day.precipitationSumMm, 1, " mm")}</span>
            <span>Wind {fmt(day.windMaxKn, 0, " kn")} · gust {fmt(day.windGustMaxKn, 0, " kn")}</span>
            {day.waveHeightMaxM !== null ? <span>Waves up to {fmt(day.waveHeightMaxM, 1, " m")}</span> : null}
            {day.uvIndexMax !== null ? <span>UV {fmt(day.uvIndexMax, 1)}</span> : null}
          </div>
        </div>
      ))}
    </div>
  );
}

export function ForecastPanel({
  selection,
  weather,
  error,
  loading,
  onRefresh,
  onBack,
  onSelectPort,
}: {
  selection: WeatherSelection | null;
  weather: LocationWeather | null;
  error: string | null;
  loading: boolean;
  onRefresh: () => void;
  onBack: () => void;
  onSelectPort: (port: PhPort) => void;
}) {
  const [tab, setTab] = useState<ForecastTab>("live");

  if (!selection) {
    const popularPorts = POPULAR_PORT_IDS.map((id) => getPhPort(id)).filter((port): port is PhPort => Boolean(port));
    return (
      <div className="flex h-full flex-col rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex size-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700 ring-1 ring-teal-600/15">
          <CloudSun className="size-5" />
        </div>
        <h2 className="mt-3 text-base font-semibold text-slate-900">Select a port to zoom in</h2>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-500">
          The map shows a coarse whole-Philippines weather overview from Open-Meteo model data. Click a port
          marker, choose a port from the selector, or pin any point on the map to see local conditions, marine
          data, an hourly outlook and a 7-day forecast.
        </p>
        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-xs leading-relaxed text-slate-600">
          <span className="font-medium text-slate-700">Macro view:</span> coloured cells are forecast-model
          samples on a 2° grid — not live radar or satellite imagery. Use the layer buttons above the map to
          switch between wind, rain, waves and temperature.
        </div>

        <div className="mt-5">
          <div className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Quick ports</div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {popularPorts.map((port) => (
              <button
                key={port.id}
                type="button"
                onClick={() => onSelectPort(port)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800"
              >
                <MapPin className="size-3.5 text-slate-400" />
                {port.name.replace(/^Port of /, "")}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-auto pt-5">
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[.75rem] text-slate-500">
            <span>{PH_PORTS.length} Philippine ports</span>
            <span>·</span>
            <span>
              {PH_REGIONS_COUNT} island groups
            </span>
            <span>·</span>
            <span>15-minute cache</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="border-b border-slate-100 px-4 py-3">
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-lg px-1.5 py-1 -ml-1.5 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
          >
            <ArrowLeft className="size-3.5" />
            Back to Philippines
          </button>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
            Refresh
          </button>
        </div>

        <div className="mt-2 flex items-start gap-2.5">
          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#0c2140] text-teal-300">
            <MapPin className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-base font-semibold text-slate-900">{selection.name}</h2>
              {weather?.stale ? (
                <Pill tone="yellow" dot>
                  Cached
                </Pill>
              ) : weather ? (
                <Pill tone="green" dot>
                  Live
                </Pill>
              ) : null}
            </div>
            <div className="mt-0.5 truncate text-xs text-slate-500">{selection.subtitle}</div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[.75rem] text-slate-500">
              <span className="font-mono">
                {selection.latitude.toFixed(4)}, {selection.longitude.toFixed(4)}
              </span>
              {weather ? (
                <span className="inline-flex items-center gap-1">
                  <Clock className="size-3" />
                  Updated {formatDateTime(weather.fetchedAt)}
                </span>
              ) : null}
              {loading ? <span className="text-teal-700">Updating…</span> : null}
            </div>
          </div>
        </div>

        {weather?.stale ? (
          <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            The live weather provider is temporarily unavailable. Showing the last cached forecast
            {weather.fetchedAt ? ` from ${formatDateTime(weather.fetchedAt)}` : ""}.
          </div>
        ) : null}

        {error && weather ? (
          <div className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
            {error}
          </div>
        ) : null}

        <div className="mt-3 flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          {(
            [
              ["live", "Live"],
              ["hourly", "Hourly"],
              ["daily", "7-Day"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setTab(value)}
              className={
                tab === value
                  ? "flex-1 rounded-md bg-white px-2 py-1.5 text-xs font-semibold text-slate-900 shadow-sm"
                  : "flex-1 rounded-md px-2 py-1.5 text-xs font-medium text-slate-500 transition-colors hover:text-slate-800"
              }
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {loading && !weather ? (
          <div className="space-y-3">
            <div className="h-36 animate-pulse rounded-xl bg-slate-100" />
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="h-16 animate-pulse rounded-lg bg-slate-100" />
              <div className="h-16 animate-pulse rounded-lg bg-slate-100" />
              <div className="h-16 animate-pulse rounded-lg bg-slate-100" />
              <div className="h-16 animate-pulse rounded-lg bg-slate-100" />
            </div>
            <div className="flex items-center justify-center gap-2 py-6 text-xs text-slate-500">
              <Loader2 className="size-4 animate-spin" />
              Loading local forecast…
            </div>
          </div>
        ) : error && !weather ? (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-4 text-sm text-red-800">
            <div className="font-semibold">Weather unavailable</div>
            <p className="mt-1 text-xs leading-relaxed">{error}</p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-red-800 disabled:opacity-60"
              >
                {loading ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
                Try again
              </button>
              <button
                type="button"
                onClick={onBack}
                className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-800 transition-colors hover:bg-red-100"
              >
                Back to Philippines
              </button>
            </div>
          </div>
        ) : weather ? (
          <>
            {tab === "live" ? <CurrentConditions weather={weather} /> : null}
            {tab === "hourly" ? <HourlyForecast weather={weather} /> : null}
            {tab === "daily" ? <DailyForecast weather={weather} /> : null}
          </>
        ) : (
          <div className="text-sm text-slate-500">Choose a port to load weather.</div>
        )}
      </div>

      <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-2.5 text-[.75rem] text-slate-500">
        Forecast data from{" "}
        <a
          href="https://open-meteo.com/"
          target="_blank"
          rel="noreferrer"
          className="font-medium text-slate-700 underline decoration-slate-300 underline-offset-2 hover:text-teal-800"
        >
          Open-Meteo
        </a>{" "}
        · Advisory info only · Check{" "}
        <a
          href="https://www.pagasa.dost.gov.ph/"
          target="_blank"
          rel="noreferrer"
          className="font-medium text-slate-700 underline decoration-slate-300 underline-offset-2 hover:text-teal-800"
        >
          PAGASA
        </a>{" "}
        for official forecasts and warnings.
      </div>
    </div>
  );
}

const PH_REGIONS_COUNT = new Set(PH_PORTS.map((port) => port.region)).size;
