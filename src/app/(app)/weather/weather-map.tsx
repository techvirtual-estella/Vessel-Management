"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  PH_MAP_BOUNDS,
  PH_PORTS,
  PH_REGION_BOUNDS,
  type PhPort,
  type PhRegion,
} from "@/lib/ph-ports";
import {
  nearestGridPoint,
  WEATHER_GRID_STEP_DEG,
  WEATHER_RISK_COLORS,
  weatherCodeLabel,
  weatherLayerColor,
  weatherLayerValue,
  weatherRiskTone,
  type MacroWeather,
  type WeatherLayer,
} from "@/lib/weather-shared";
import type { WeatherSelection } from "./weather-types";

type WeatherMapProps = {
  macro: MacroWeather | null;
  layer: WeatherLayer;
  region: PhRegion | "ALL";
  selected: WeatherSelection | null;
  pinMode: boolean;
  distanceMode: boolean;
  highlightOperators: string[];
  onSelectPort: (port: PhPort) => void;
  onPinLocation: (latitude: number, longitude: number) => void;
  onToggleDistance: () => void;
};

type DistanceUnit = "nm" | "km";

const WEATHER_DISTANCE_UNIT_STORAGE_KEY = "weather-distance-unit";
const METERS_PER_NM = 1852;
const EARTH_RADIUS_M = 6_371_000;
const KM_PER_NM = 1.852;

function haversineNm(a: L.LatLng, b: L.LatLng): number {
  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return (2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h))) / METERS_PER_NM;
}

function formatDistance(nm: number, unit: DistanceUnit): string {
  return `${(unit === "nm" ? nm : nm * KM_PER_NM).toFixed(1)} ${unit}`;
}

type DistanceState = {
  points: L.LatLng[];
  redo: L.LatLng[];
};

function removeLastDistancePoint(state: DistanceState): DistanceState {
  if (state.points.length === 0) return state;
  return {
    points: state.points.slice(0, -1),
    redo: [...state.redo, state.points[state.points.length - 1]],
  };
}

function restoreDistancePoint(state: DistanceState): DistanceState {
  if (state.redo.length === 0) return state;
  return {
    points: [...state.points, state.redo[state.redo.length - 1]],
    redo: state.redo.slice(0, -1),
  };
}

function pinIcon(): L.DivIcon {
  return L.divIcon({
    className: "weather-pin-icon",
    html: `<div style="width:30px;height:30px;transform:rotate(-45deg);border-radius:50% 50% 50% 0;background:#0f766e;border:3px solid #ffffff;box-shadow:0 4px 12px rgba(15,23,42,.35);display:flex;align-items:center;justify-content:center;"><div style="width:8px;height:8px;border-radius:9999px;background:#ffffff;transform:rotate(45deg);"></div></div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 27],
  });
}

export default function WeatherMap({
  macro,
  layer,
  region,
  selected,
  pinMode,
  distanceMode,
  highlightOperators,
  onSelectPort,
  onPinLocation,
  onToggleDistance,
}: WeatherMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const gridLayerRef = useRef<L.LayerGroup | null>(null);
  const portLayerRef = useRef<L.LayerGroup | null>(null);
  const selectionLayerRef = useRef<L.LayerGroup | null>(null);
  const distanceLayerRef = useRef<L.LayerGroup | null>(null);
  const previewLineRef = useRef<L.Polyline | null>(null);
  const prevSelectedRef = useRef<WeatherSelection | null>(null);
  const onSelectPortRef = useRef(onSelectPort);
  const onPinLocationRef = useRef(onPinLocation);
  const onToggleDistanceRef = useRef(onToggleDistance);
  const pinModeRef = useRef(pinMode);
  const distanceModeRef = useRef(distanceMode);
  const distancePointsRef = useRef<L.LatLng[]>([]);
  const [distanceState, setDistanceState] = useState<DistanceState>({ points: [], redo: [] });
  const distancePoints = distanceState.points;
  const redoStack = distanceState.redo;
  const [distanceUnit, setDistanceUnit] = useState<DistanceUnit>(() => {
    if (typeof window === "undefined") return "nm";
    try {
      return window.localStorage.getItem(WEATHER_DISTANCE_UNIT_STORAGE_KEY) === "km" ? "km" : "nm";
    } catch {
      return "nm";
    }
  });

  useEffect(() => {
    onSelectPortRef.current = onSelectPort;
  }, [onSelectPort]);

  useEffect(() => {
    onPinLocationRef.current = onPinLocation;
  }, [onPinLocation]);

  useEffect(() => {
    onToggleDistanceRef.current = onToggleDistance;
  }, [onToggleDistance]);

  useEffect(() => {
    try {
      window.localStorage.setItem(WEATHER_DISTANCE_UNIT_STORAGE_KEY, distanceUnit);
    } catch {
      // Storage may be unavailable (private mode); the unit simply won't persist.
    }
  }, [distanceUnit]);

  useEffect(() => {
    distancePointsRef.current = distancePoints;
  }, [distancePoints]);

  useEffect(() => {
    pinModeRef.current = pinMode;
    distanceModeRef.current = distanceMode;
    const map = mapRef.current;
    if (map) map.getContainer().style.cursor = pinMode || distanceMode ? "crosshair" : "";
    if (!distanceMode) previewLineRef.current?.setLatLngs([]);
  }, [pinMode, distanceMode]);

  // Backspace undoes the last point and Enter mirrors the "Measuring…" button whenever the
  // distance toolbar is visible. Text fields keep their own keyboard behavior, and Enter
  // yields to focused controls (buttons, links) so it activates them as usual.
  useEffect(() => {
    const isTextEntryTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      return (
        target.isContentEditable ||
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT"
      );
    };
    const isInteractiveTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      return Boolean(
        target.closest("button, a, [role='button'], [role='link'], [role='menuitem']"),
      );
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key !== "Backspace" && event.key !== "Enter") return;
      if (isTextEntryTarget(event.target)) return;

      if (event.key === "Backspace") {
        if (distancePointsRef.current.length === 0) return;
        event.preventDefault();
        previewLineRef.current?.setLatLngs([]);
        setDistanceState(removeLastDistancePoint);
        return;
      }

      // Enter acts as the distance toolbar button: finish while measuring, resume once done.
      if (isInteractiveTarget(event.target) || event.repeat) return;
      if (!distanceModeRef.current && distancePointsRef.current.length === 0) return;
      event.preventDefault();
      onToggleDistanceRef.current();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Create the Leaflet map once.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const map = L.map(container, {
      center: [12.5, 121.5],
      zoom: 5,
      minZoom: 4,
      maxZoom: 15,
      zoomSnap: 0.5,
      attributionControl: true,
    });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);

    gridLayerRef.current = L.layerGroup().addTo(map);
    portLayerRef.current = L.layerGroup().addTo(map);
    selectionLayerRef.current = L.layerGroup().addTo(map);
    distanceLayerRef.current = L.layerGroup().addTo(map);
    previewLineRef.current = L.polyline([], {
      color: "#4338ca",
      weight: 2,
      dashArray: "6 6",
      opacity: 0.85,
      interactive: false,
    }).addTo(map);
    map.fitBounds(PH_MAP_BOUNDS, { padding: [18, 18] });

    const handleClick = (event: L.LeafletMouseEvent) => {
      if (distanceModeRef.current) {
        // A fresh point starts a new branch, so any redo history is discarded.
        setDistanceState((state) => ({ points: [...state.points, event.latlng], redo: [] }));
        return;
      }
      if (pinModeRef.current) {
        onPinLocationRef.current(event.latlng.lat, event.latlng.lng);
      }
    };
    const handleMouseMove = (event: L.LeafletMouseEvent) => {
      const preview = previewLineRef.current;
      if (!preview || !distanceModeRef.current) return;
      const points = distancePointsRef.current;
      preview.setLatLngs(points.length > 0 ? [points[points.length - 1], event.latlng] : []);
    };
    map.on("click", handleClick);
    map.on("mousemove", handleMouseMove);
    mapRef.current = map;

    return () => {
      map.off("click", handleClick);
      map.off("mousemove", handleMouseMove);
      map.remove();
      mapRef.current = null;
      gridLayerRef.current = null;
      portLayerRef.current = null;
      selectionLayerRef.current = null;
      distanceLayerRef.current = null;
      previewLineRef.current = null;
    };
  }, []);

  // Draw the measured distance legs.
  useEffect(() => {
    const group = distanceLayerRef.current;
    if (!group) return;
    group.clearLayers();
    for (let i = 0; i < distancePoints.length; i++) {
      const point = distancePoints[i];
      if (i > 0) {
        L.polyline([distancePoints[i - 1], point], {
          color: "#4338ca",
          weight: 3,
          opacity: 0.9,
          interactive: false,
        }).addTo(group);
      }
      L.circleMarker(point, {
        radius: 4,
        weight: 2,
        color: "#ffffff",
        fillColor: "#4338ca",
        fillOpacity: 0.95,
        interactive: false,
      }).addTo(group);
    }
  }, [distancePoints]);

  // Coarse forecast grid overlay for the active layer.
  useEffect(() => {
    const group = gridLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (!macro) return;
    const half = (macro.gridStepDeg || WEATHER_GRID_STEP_DEG) / 2;

    for (const point of macro.points) {
      const value = weatherLayerValue(point, layer);
      const color = weatherLayerColor(layer, value);
      const rectangle = L.rectangle(
        [
          [point.latitude - half, point.longitude - half],
          [point.latitude + half, point.longitude + half],
        ],
        {
          stroke: false,
          fillColor: color,
          fillOpacity: value === null ? 0.12 : 0.42,
          interactive: true,
        },
      );

      const lines = [
        `<strong>${weatherCodeLabel(point.weatherCode)}</strong>`,
        `Temp ${point.temperatureC !== null ? `${point.temperatureC.toFixed(1)}°C` : "—"}`,
        `Wind ${point.windSpeedKn !== null ? `${point.windSpeedKn.toFixed(0)} kn` : "—"} · gust ${
          point.windGustKn !== null ? `${point.windGustKn.toFixed(0)} kn` : "—"
        }`,
        `Rain ${point.precipitationMm !== null ? `${point.precipitationMm.toFixed(1)} mm` : "—"}`,
        point.waveHeightM !== null ? `Waves ${point.waveHeightM.toFixed(1)} m` : null,
        point.time ? `Model time ${point.time.replace("T", " ")}` : null,
      ].filter((line): line is string => Boolean(line));

      rectangle.bindTooltip(lines.join("<br>"), {
        sticky: true,
        opacity: 0.97,
        className: "weather-map-tooltip",
      });
      rectangle.addTo(group);
    }
  }, [macro, layer]);

  // Clickable port markers filtered by island group.
  useEffect(() => {
    const group = portLayerRef.current;
    if (!group) return;
    group.clearLayers();
    const points = macro?.points ?? [];
    const highlightActive = highlightOperators.length > 0;

    for (const port of PH_PORTS) {
      if (region !== "ALL" && port.region !== region) continue;
      const matchesHighlight =
        !highlightActive ||
        (port.roRo === true && (port.operators ?? []).some((operator) => highlightOperators.includes(operator)));
      const gridPoint = nearestGridPoint(points, port.latitude, port.longitude);
      const tone = weatherRiskTone(gridPoint);
      const marker = L.circleMarker([port.latitude, port.longitude], {
        radius: matchesHighlight ? 6 : 4,
        weight: 2,
        color: "#ffffff",
        opacity: matchesHighlight ? 1 : 0.35,
        fillColor: matchesHighlight ? WEATHER_RISK_COLORS[tone] : "#94a3b8",
        fillOpacity: matchesHighlight ? 0.95 : 0.45,
      });

      const lines = [`<strong>${port.name}</strong>`, `${port.city}, ${port.province}`];
      if (port.roRo && port.operators && port.operators.length > 0) {
        lines.push(`RoRo: ${port.operators.join(", ")}`);
      }
      if (gridPoint) {
        lines.push(
          `${weatherCodeLabel(gridPoint.weatherCode)} · ${
            gridPoint.temperatureC !== null ? `${gridPoint.temperatureC.toFixed(1)}°C` : "—"
          }`,
        );
        lines.push(
          `Wind ${gridPoint.windSpeedKn !== null ? `${gridPoint.windSpeedKn.toFixed(0)} kn` : "—"} · gust ${
            gridPoint.windGustKn !== null ? `${gridPoint.windGustKn.toFixed(0)} kn` : "—"
          }`,
        );
        if (gridPoint.waveHeightM !== null) lines.push(`Waves ${gridPoint.waveHeightM.toFixed(1)} m`);
      }
      lines.push("Click to open local forecast");

      marker.bindTooltip(lines.join("<br>"), {
        direction: "top",
        offset: L.point(0, -6),
        opacity: 0.97,
        className: "weather-map-tooltip",
      });
      marker.on("click", () => {
        // In distance mode the map click handler adds this point instead.
        if (distanceModeRef.current) return;
        onSelectPortRef.current(port);
      });
      marker.addTo(group);
    }
  }, [macro, region, highlightOperators]);

  // Region quick-filter moves the macro view.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (region === "ALL") {
      map.flyToBounds(PH_MAP_BOUNDS, { padding: [18, 18], duration: 0.7 });
    } else {
      map.flyToBounds(PH_REGION_BOUNDS[region], { padding: [20, 20], duration: 0.7 });
    }
  }, [region]);

  // Selected port or custom pin: zoom in and drop the pin.
  useEffect(() => {
    const map = mapRef.current;
    const group = selectionLayerRef.current;
    if (!map || !group) return;
    group.clearLayers();
    if (!selected) {
      if (prevSelectedRef.current) {
        prevSelectedRef.current = null;
        map.flyToBounds(PH_MAP_BOUNDS, { padding: [18, 18], duration: 0.9 });
      }
      return;
    }
    prevSelectedRef.current = selected;

    const marker = L.marker([selected.latitude, selected.longitude], {
      icon: pinIcon(),
      zIndexOffset: 1000,
    });
    marker.bindTooltip(selected.name, {
      direction: "top",
      offset: L.point(0, -24),
      opacity: 0.97,
      className: "weather-map-tooltip",
    });
    marker.addTo(group);
    map.flyTo([selected.latitude, selected.longitude], 11, { duration: 1.1 });
  }, [selected]);

  const totalNm = useMemo(
    () =>
      distancePoints
        .slice(1)
        .reduce((sum, point, index) => sum + haversineNm(distancePoints[index], point), 0),
    [distancePoints],
  );
  const legCount = Math.max(0, distancePoints.length - 1);
  const measurementLabel =
    distancePoints.length === 1
      ? "1 point"
      : `${formatDistance(totalNm, distanceUnit)} · ${legCount} ${legCount === 1 ? "leg" : "legs"}`;
  const distanceLabel =
    distancePoints.length === 0
      ? "Click the map to start measuring"
      : distanceMode
        ? distancePoints.length === 1
          ? "1 point · click to add more"
          : measurementLabel
        : `Done · ${measurementLabel}`;

  const undoDistancePoint = () => {
    previewLineRef.current?.setLatLngs([]);
    setDistanceState(removeLastDistancePoint);
  };

  const redoDistancePoint = () => {
    previewLineRef.current?.setLatLngs([]);
    setDistanceState(restoreDistancePoint);
  };

  const clearDistance = () => {
    previewLineRef.current?.setLatLngs([]);
    setDistanceState({ points: [], redo: [] });
  };

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="weather-map h-full w-full" aria-label="Philippines weather map" />
      {distanceMode || distancePoints.length > 0 ? (
        <div className="pointer-events-auto absolute right-3 top-3 z-[1000] flex flex-wrap items-center gap-2 rounded-lg border border-indigo-200 bg-white/95 px-2.5 py-1.5 text-xs shadow-lg backdrop-blur">
          <span
            className={
              distanceMode
                ? "font-semibold text-slate-800 tabular-nums"
                : "font-semibold text-emerald-700 tabular-nums"
            }
          >
            {distanceLabel}
          </span>
          <div className="flex overflow-hidden rounded-md border border-slate-200">
            {(["nm", "km"] as const).map((unit) => (
              <button
                key={unit}
                type="button"
                onClick={() => setDistanceUnit(unit)}
                aria-pressed={distanceUnit === unit}
                className={
                  distanceUnit === unit
                    ? "bg-indigo-600 px-2 py-0.5 text-[.7rem] font-semibold text-white"
                    : "bg-white px-2 py-0.5 text-[.7rem] font-medium text-slate-600 hover:bg-slate-50"
                }
              >
                {unit}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={undoDistancePoint}
            disabled={distancePoints.length === 0}
            title="Remove the last point (Backspace)"
            className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[.7rem] font-medium text-slate-700 transition-colors hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-800 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Undo
          </button>
          <button
            type="button"
            onClick={redoDistancePoint}
            disabled={redoStack.length === 0}
            title="Restore the last undone point"
            className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[.7rem] font-medium text-slate-700 transition-colors hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-800 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Redo
          </button>
          <button
            type="button"
            onClick={clearDistance}
            disabled={distancePoints.length === 0}
            className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[.7rem] font-medium text-slate-700 transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Clear
          </button>
        </div>
      ) : null}
    </div>
  );
}
