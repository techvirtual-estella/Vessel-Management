"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentType } from "react";
import {
  Crosshair,
  Droplets,
  Layers,
  Link2,
  Loader2,
  MapPin,
  Ruler,
  Search,
  Ship,
  Waves,
  Wind,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  fetchWeatherForPinAction,
  refreshMacroWeatherAction,
} from "@/actions/weather";
import {
  PH_PORTS,
  PH_REGION_LABELS,
  RO_RO_PORTS,
  RORO_OPERATORS,
  type PhPort,
  type PhRegion,
} from "@/lib/ph-ports";
import {
  WEATHER_LAYERS,
  weatherLayerLegend,
  type LocationWeather,
  type MacroWeather,
  type WeatherLayer,
} from "@/lib/weather-shared";
import { ForecastPanel } from "./forecast-panel";
import { MacroSummary } from "./macro-summary";
import type { WeatherSelection } from "./weather-types";

const WeatherMap = dynamic(() => import("./weather-map"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-slate-50 text-xs text-slate-500">
      <Loader2 className="size-5 animate-spin text-teal-600" />
      Loading map…
    </div>
  ),
});

const LAYER_ICONS: Record<WeatherLayer, ComponentType<{ className?: string }>> = {
  wind: Wind,
  rain: Droplets,
  waves: Waves,
};

const REGION_OPTIONS: { value: PhRegion | "ALL"; label: string }[] = [
  { value: "ALL", label: "All" },
  { value: "LUZON", label: PH_REGION_LABELS.LUZON },
  { value: "VISAYAS", label: PH_REGION_LABELS.VISAYAS },
  { value: "MINDANAO", label: PH_REGION_LABELS.MINDANAO },
];

const AUTO_REFRESH_MS = 5 * 60 * 1000;
const WEATHER_OPERATOR_STORAGE_KEY = "weather-operator";
const WEATHER_OPERATOR_CHANGE_EVENT = "weather-operator-change";
let operatorMemoryFallback: string | null = null;

function subscribeOperatorStorage(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(WEATHER_OPERATOR_CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(WEATHER_OPERATOR_CHANGE_EVENT, onChange);
  };
}

function readOperatorStorage(): string {
  try {
    return window.localStorage.getItem(WEATHER_OPERATOR_STORAGE_KEY) ?? "[]";
  } catch {
    return operatorMemoryFallback ?? "[]";
  }
}

function serverOperatorSnapshot(): string {
  return "[]";
}

function writeOperatorStorage(serialized: string): void {
  try {
    window.localStorage.setItem(WEATHER_OPERATOR_STORAGE_KEY, serialized);
  } catch {
    // Storage may be unavailable (private mode); keep the session value in memory.
    operatorMemoryFallback = serialized;
  }
}

function portSelection(port: PhPort): WeatherSelection {
  return {
    kind: "port",
    portId: port.id,
    name: port.name,
    subtitle: `${port.city}, ${port.province} · ${PH_REGION_LABELS[port.region]}`,
    latitude: port.latitude,
    longitude: port.longitude,
    region: port.region,
  };
}

function pinSelection(latitude: number, longitude: number): WeatherSelection {
  return {
    kind: "pin",
    portId: null,
    name: "Pinned location",
    subtitle: "Custom map point",
    latitude,
    longitude,
    region: null,
  };
}

export function WeatherClient({
  initialMacro,
  initialMacroError,
  initialSelection,
  initialWeather,
  initialWeatherError,
}: {
  initialMacro: MacroWeather | null;
  initialMacroError: string | null;
  initialSelection: WeatherSelection | null;
  initialWeather: LocationWeather | null;
  initialWeatherError: string | null;
}) {
  const [macro, setMacro] = useState<MacroWeather | null>(initialMacro);
  const [macroError, setMacroError] = useState<string | null>(initialMacroError);
  const [macroLoading, setMacroLoading] = useState(false);
  const [layer, setLayer] = useState<WeatherLayer>("wind");
  const [region, setRegion] = useState<PhRegion | "ALL">("ALL");
  const [selection, setSelection] = useState<WeatherSelection | null>(initialSelection);
  const [weather, setWeather] = useState<LocationWeather | null>(initialWeather);
  const [weatherError, setWeatherError] = useState<string | null>(initialWeatherError);
  const [loading, setLoading] = useState(false);
  const [pinMode, setPinMode] = useState(false);
  const [distanceMode, setDistanceMode] = useState(false);
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const requestSeqRef = useRef(0);

  // Persisted operator highlights (localStorage) read through an external store so
  // SSR renders the default and hydration picks up the stored selection.
  const storedOperators = useSyncExternalStore(
    subscribeOperatorStorage,
    readOperatorStorage,
    serverOperatorSnapshot,
  );
  const highlightOperators = useMemo<string[]>(() => {
    try {
      const parsed: unknown = JSON.parse(storedOperators);
      return Array.isArray(parsed)
        ? parsed.filter((name): name is string => RORO_OPERATORS.includes(name as string))
        : [];
    } catch {
      return [];
    }
  }, [storedOperators]);

  function persistOperators(next: string[]) {
    writeOperatorStorage(JSON.stringify(next));
    window.dispatchEvent(new Event(WEATHER_OPERATOR_CHANGE_EVENT));
  }

  function toggleOperator(name: string) {
    persistOperators(
      highlightOperators.includes(name)
        ? highlightOperators.filter((item) => item !== name)
        : [...highlightOperators, name],
    );
  }

  // Pin mode and distance mode are mutually exclusive.
  function togglePinMode() {
    const next = !pinMode;
    setPinMode(next);
    if (next) setDistanceMode(false);
  }

  function toggleDistanceMode() {
    const next = !distanceMode;
    setDistanceMode(next);
    if (next) setPinMode(false);
  }

  // Keep the URL shareable: /weather?port=slug or /weather?lat=..&lon=..
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    params.delete("port");
    params.delete("lat");
    params.delete("lon");
    if (selection?.kind === "port") {
      params.set("port", selection.portId);
    } else if (selection?.kind === "pin") {
      params.set("lat", selection.latitude.toFixed(4));
      params.set("lon", selection.longitude.toFixed(4));
    }
    const query = params.toString();
    const nextUrl = `${window.location.pathname}${query ? `?${query}` : ""}`;
    window.history.replaceState(null, "", nextUrl);
  }, [selection]);

  const loadWeather = useCallback(
    async (
      target: WeatherSelection,
      opts: { force?: boolean; silent?: boolean } = {},
    ) => {
      const seq = ++requestSeqRef.current;
      if (!opts.silent) {
        setLoading(true);
        setWeatherError(null);
      }
      try {
        const result = await fetchWeatherForPinAction({
          portId: target.kind === "port" ? target.portId : undefined,
          latitude: target.kind === "pin" ? target.latitude : undefined,
          longitude: target.kind === "pin" ? target.longitude : undefined,
          force: opts.force === true,
        });
        if (seq !== requestSeqRef.current) return;
        if (!result.ok) {
          setWeatherError(result.error);
          if (!opts.silent) toast.error(result.error);
          return;
        }
        if (result.data) {
          setWeather(result.data.weather);
          setWeatherError(null);
          if (!opts.silent && opts.force) {
            if (result.data.weather.stale) {
              toast.info(result.message ?? "Showing the last cached forecast.");
            } else {
              toast.success(result.message ?? "Weather updated.");
            }
          }
        }
      } catch {
        if (seq !== requestSeqRef.current) return;
        const message = "Could not refresh weather. Check your connection and try again.";
        if (!opts.silent) {
          setWeatherError(message);
          toast.error(message);
        }
      } finally {
        if (seq === requestSeqRef.current && !opts.silent) setLoading(false);
      }
    },
    [],
  );

  const selectPort = useCallback(
    (port: PhPort) => {
      const next = portSelection(port);
      setSelection(next);
      setPinMode(false);
      setSearch("");
      setSearchOpen(false);
      setWeather(null);
      setWeatherError(null);
      void loadWeather(next);
    },
    [loadWeather],
  );

  const handlePinLocation = useCallback(
    (latitude: number, longitude: number) => {
      const next = pinSelection(
        Math.round(latitude * 10000) / 10000,
        Math.round(longitude * 10000) / 10000,
      );
      setSelection(next);
      setPinMode(false);
      setWeather(null);
      setWeatherError(null);
      void loadWeather(next);
    },
    [loadWeather],
  );

  const handleBack = useCallback(() => {
    requestSeqRef.current += 1;
    setSelection(null);
    setWeather(null);
    setWeatherError(null);
    setLoading(false);
    setPinMode(false);
    setRegion("ALL");
  }, []);

  const handleRefresh = useCallback(() => {
    if (!selection) return;
    void loadWeather(selection, { force: true });
  }, [selection, loadWeather]);

  const refreshMacro = useCallback(
    async (force: boolean, opts: { silent?: boolean } = {}) => {
      if (!opts.silent) {
        setMacroLoading(true);
        setMacroError(null);
      }
      try {
        const result = await refreshMacroWeatherAction({ force });
        if (!result.ok) {
          if (!opts.silent) {
            setMacroError(result.error);
            toast.error(result.error);
          } else if (!macro) {
            setMacroError(result.error);
          }
          return;
        }
        if (result.data) {
          setMacro(result.data);
          setMacroError(null);
          if (!opts.silent) {
            if (result.data.stale) toast.info(result.message ?? "Showing the last cached overview.");
            else toast.success(result.message ?? "Overview updated.");
          }
        }
      } catch {
        if (!opts.silent) {
          const message = "Could not refresh the Philippines overview. Please try again.";
          setMacroError(message);
          toast.error(message);
        }
      } finally {
        if (!opts.silent) setMacroLoading(false);
      }
    },
    [macro],
  );

  const handleMacroRefresh = useCallback(() => {
    void refreshMacro(true);
  }, [refreshMacro]);

  // Auto-refresh the page data every 5 minutes while the tab is visible.
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void refreshMacro(false, { silent: true });
      if (selection) void loadWeather(selection, { silent: true });
    }, AUTO_REFRESH_MS);
    return () => window.clearInterval(interval);
  }, [selection, loadWeather, refreshMacro]);

  const searchMatches = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return [];
    return PH_PORTS.filter((port) =>
      `${port.name} ${port.city} ${port.province} ${port.id}`.toLowerCase().includes(query),
    ).slice(0, 8);
  }, [search]);

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && searchMatches.length > 0) {
      event.preventDefault();
      selectPort(searchMatches[0]);
    } else if (event.key === "Escape") {
      setSearchOpen(false);
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast.success("Weather link copied.");
    } catch {
      toast.error("Could not copy the link. Copy the address bar URL instead.");
    }
  };

  const legend = weatherLayerLegend(layer);
  const activeLayerLabel = WEATHER_LAYERS.find((item) => item.value === layer)?.label ?? "Wind";

  const panelWrapperClass = selection
    ? "fixed inset-x-0 bottom-0 z-[1200] h-[min(82vh,680px)] shadow-[0_-12px_40px_rgba(15,23,42,0.25)] [&>div]:rounded-b-none [&>div]:rounded-t-2xl lg:static lg:z-auto lg:h-[calc(100vh-380px)] lg:min-h-[520px] lg:shadow-none lg:[&>div]:rounded-b-xl"
    : "h-[460px] lg:h-[calc(100vh-380px)] lg:min-h-[520px]";

  return (
    <div className="space-y-4">
      <MacroSummary
        macro={macro}
        error={macroError}
        loading={macroLoading}
        onRefresh={handleMacroRefresh}
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start">
        <section className="min-w-0 rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="space-y-3 p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setSearchOpen(true);
                  }}
                  onFocus={() => {
                    if (search.trim()) setSearchOpen(true);
                  }}
                  onBlur={() => window.setTimeout(() => setSearchOpen(false), 120)}
                  onKeyDown={handleSearchKeyDown}
                  placeholder="Search a Philippine port…"
                  aria-label="Search a Philippine port"
                  className="h-9 w-full rounded-lg border border-input bg-white pr-8 pl-8 text-sm text-foreground shadow-xs outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40"
                />
                {search ? (
                  <button
                    type="button"
                    aria-label="Clear port search"
                    onClick={() => {
                      setSearch("");
                      setSearchOpen(false);
                    }}
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700"
                  >
                    <X className="size-3.5" />
                  </button>
                ) : null}
                {searchOpen && search.trim() ? (
                  <div className="absolute top-full left-0 z-[1100] mt-1 w-full overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
                    {searchMatches.length > 0 ? (
                      searchMatches.map((port) => (
                        <button
                          key={port.id}
                          type="button"
                          onMouseDown={(event) => {
                            event.preventDefault();
                            selectPort(port);
                          }}
                          className="flex w-full items-start gap-2 px-3 py-2 text-left transition-colors hover:bg-teal-50"
                        >
                          <MapPin className="mt-0.5 size-3.5 shrink-0 text-slate-400" />
                          <span className="min-w-0">
                            <span className="block truncate text-xs font-medium text-slate-800">{port.name}</span>
                            <span className="block truncate text-[.75rem] text-slate-500">
                              {port.city}, {port.province} · {PH_REGION_LABELS[port.region]}
                            </span>
                          </span>
                        </button>
                      ))
                    ) : (
                      <div className="px-3 py-2 text-xs text-slate-500">No matching Philippine port.</div>
                    )}
                  </div>
                ) : null}
              </div>

              <button
                type="button"
                onClick={togglePinMode}
                aria-pressed={pinMode}
                className={
                  pinMode
                    ? "inline-flex h-9 items-center gap-1.5 rounded-lg border border-teal-500 bg-teal-50 px-3 text-xs font-semibold text-teal-800"
                    : "inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800"
                }
              >
                <Crosshair className="size-3.5" />
                {pinMode ? "Click map to pin…" : "Pin a point"}
              </button>

              <button
                type="button"
                onClick={toggleDistanceMode}
                aria-pressed={distanceMode}
                title={
                  distanceMode
                    ? "Finish measuring (Enter) — the points stay on the map"
                    : "Click the map to measure distances; press Enter to resume"
                }
                className={
                  distanceMode
                    ? "inline-flex h-9 items-center gap-1.5 rounded-lg border border-indigo-500 bg-indigo-50 px-3 text-xs font-semibold text-indigo-800"
                    : "inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-800"
                }
              >
                <Ruler className="size-3.5" />
                {distanceMode ? "Measuring…" : "Measure distance"}
              </button>

              <button
                type="button"
                onClick={() => void handleCopyLink()}
                title="Copy a shareable link to this weather view"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800"
              >
                <Link2 className="size-3.5" />
                Copy link
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-0.5 text-[.75rem] font-medium text-slate-500">Region</span>
                {REGION_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setRegion(option.value)}
                    className={
                      region === option.value
                        ? "rounded-md bg-[#0c2140] px-2.5 py-1 text-xs font-semibold text-white"
                        : "rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
                    }
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-0.5 inline-flex items-center gap-1 text-[.75rem] font-medium text-slate-500">
                  <Layers className="size-3.5" /> Layer
                </span>
                {WEATHER_LAYERS.map((item) => {
                  const Icon = LAYER_ICONS[item.value];
                  const active = layer === item.value;
                  return (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() => setLayer(item.value)}
                      aria-pressed={active}
                      className={
                        active
                          ? "inline-flex items-center gap-1 rounded-md bg-teal-700 px-2.5 py-1 text-xs font-semibold text-white"
                          : "inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
                      }
                    >
                      <Icon className="size-3.5" />
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-0.5 inline-flex items-center gap-1 text-[.75rem] font-medium text-slate-500">
                <Ship className="size-3.5" /> RoRo operator
              </span>
              {RORO_OPERATORS.map((name) => {
                const active = highlightOperators.includes(name);
                return (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleOperator(name)}
                    className={
                      active
                        ? "rounded-md bg-[#0c2140] px-2.5 py-1 text-xs font-semibold text-white"
                        : "rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
                    }
                  >
                    {name}
                  </button>
                );
              })}
              {highlightOperators.length > 0 ? (
                <button
                  type="button"
                  onClick={() => persistOperators([])}
                  className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-900"
                >
                  Clear
                </button>
              ) : null}
              {highlightOperators.length > 0 ? (
                <span className="text-[.7rem] text-slate-400">
                  {RO_RO_PORTS.filter((port) =>
                    highlightOperators.some((name) => port.operators?.includes(name)),
                  ).length} ports highlighted
                </span>
              ) : null}
            </div>

            {pinMode ? (
              <div className="rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs text-teal-900">
                Pin mode is on. Click anywhere on the map to load a forecast for that point.
              </div>
            ) : null}

            {distanceMode ? (
              <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-900">
                Distance mode is on. Click ports or map points to add legs; press Backspace or use Undo,
                Redo, Clear and the nm/km toggle in the map toolbar. Press Enter or click
                &ldquo;Measuring…&rdquo; again to finish &mdash; the points stay on the map (Enter
                resumes when done).
              </div>
            ) : null}
          </div>

          <div className="relative h-[56vh] min-h-[360px] overflow-hidden border-y border-slate-100 bg-slate-100 lg:h-[calc(100vh-430px)] lg:min-h-[440px]">
            <WeatherMap
              macro={macro}
              layer={layer}
              region={region}
              selected={selection}
              pinMode={pinMode}
              distanceMode={distanceMode}
              highlightOperators={highlightOperators}
              onSelectPort={selectPort}
              onPinLocation={handlePinLocation}
              onToggleDistance={toggleDistanceMode}
            />
          </div>

          <div className="space-y-2 px-3.5 py-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span className="text-[.75rem] font-semibold text-slate-600">{activeLayerLabel} legend</span>
              {legend.map((item) => (
                <span key={item.label} className="inline-flex items-center gap-1 text-[.75rem] text-slate-500">
                  <span
                    className="size-3 rounded-sm ring-1 ring-slate-300/70"
                    style={{ backgroundColor: item.color }}
                  />
                  {item.label}
                </span>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[.75rem] text-slate-500">
              <span>
                Port markers:{" "}
                <span className="inline-flex items-center gap-1">
                  <span className="size-2.5 rounded-full bg-teal-600" /> normal
                </span>{" "}
                <span className="inline-flex items-center gap-1">
                  <span className="size-2.5 rounded-full bg-amber-600" /> watch
                </span>{" "}
                <span className="inline-flex items-center gap-1">
                  <span className="size-2.5 rounded-full bg-red-700" /> warning
                </span>
              </span>
              <span>
                Overview: coarse Open-Meteo forecast model grid ({macro?.gridStepDeg ?? 1}° cells) — not live radar or
                satellite. Map tiles © OpenStreetMap contributors.
              </span>
            </div>
          </div>
        </section>

        <div className={panelWrapperClass}>
          {selection ? (
            <div className="pointer-events-none absolute top-1.5 left-1/2 z-10 h-1 w-10 -translate-x-1/2 rounded-full bg-slate-300 lg:hidden" />
          ) : null}
          <ForecastPanel
            selection={selection}
            weather={weather}
            error={weatherError}
            loading={loading}
            onRefresh={handleRefresh}
            onBack={handleBack}
            onSelectPort={selectPort}
          />
        </div>
      </div>
    </div>
  );
}
