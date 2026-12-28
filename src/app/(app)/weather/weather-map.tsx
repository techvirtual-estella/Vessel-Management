"use client";

import { useEffect, useRef } from "react";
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
  onSelectPort: (port: PhPort) => void;
  onPinLocation: (latitude: number, longitude: number) => void;
};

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
  onSelectPort,
  onPinLocation,
}: WeatherMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const gridLayerRef = useRef<L.LayerGroup | null>(null);
  const portLayerRef = useRef<L.LayerGroup | null>(null);
  const selectionLayerRef = useRef<L.LayerGroup | null>(null);
  const prevSelectedRef = useRef<WeatherSelection | null>(null);
  const onSelectPortRef = useRef(onSelectPort);
  const onPinLocationRef = useRef(onPinLocation);
  const pinModeRef = useRef(pinMode);

  useEffect(() => {
    onSelectPortRef.current = onSelectPort;
  }, [onSelectPort]);

  useEffect(() => {
    onPinLocationRef.current = onPinLocation;
  }, [onPinLocation]);

  useEffect(() => {
    pinModeRef.current = pinMode;
    const map = mapRef.current;
    if (map) map.getContainer().style.cursor = pinMode ? "crosshair" : "";
  }, [pinMode]);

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
    map.fitBounds(PH_MAP_BOUNDS, { padding: [18, 18] });

    const handleClick = (event: L.LeafletMouseEvent) => {
      if (pinModeRef.current) {
        onPinLocationRef.current(event.latlng.lat, event.latlng.lng);
      }
    };
    map.on("click", handleClick);
    mapRef.current = map;

    return () => {
      map.off("click", handleClick);
      map.remove();
      mapRef.current = null;
      gridLayerRef.current = null;
      portLayerRef.current = null;
      selectionLayerRef.current = null;
    };
  }, []);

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

    for (const port of PH_PORTS) {
      if (region !== "ALL" && port.region !== region) continue;
      const gridPoint = nearestGridPoint(points, port.latitude, port.longitude);
      const tone = weatherRiskTone(gridPoint);
      const marker = L.circleMarker([port.latitude, port.longitude], {
        radius: 6,
        weight: 2,
        color: "#ffffff",
        fillColor: WEATHER_RISK_COLORS[tone],
        fillOpacity: 0.95,
      });

      const lines = [`<strong>${port.name}</strong>`, `${port.city}, ${port.province}`];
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
        onSelectPortRef.current(port);
      });
      marker.addTo(group);
    }
  }, [macro, region]);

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

  return <div ref={containerRef} className="weather-map h-full w-full" aria-label="Philippines weather map" />;
}
