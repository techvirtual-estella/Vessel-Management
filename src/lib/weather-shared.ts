// Client-safe weather types, display helpers and pilot advisory thresholds.
// Live data comes from Open-Meteo; this module never fetches anything.

export type WeatherLayer = "wind" | "rain" | "waves";

export const WEATHER_LAYERS: { value: WeatherLayer; label: string; unit: string }[] = [
  { value: "wind", label: "Wind", unit: "kn" },
  { value: "rain", label: "Rain", unit: "mm" },
  { value: "waves", label: "Waves", unit: "m" },
];

export const WEATHER_GRID_STEP_DEG = 1;

export type WeatherCurrent = {
  time: string;
  weatherCode: number;
  temperatureC: number | null;
  feelsLikeC: number | null;
  humidityPct: number | null;
  precipitationMm: number | null;
  visibilityKm: number | null;
  cloudCoverPct: number | null;
  windSpeedKn: number | null;
  windGustKn: number | null;
  windDirectionDeg: number | null;
  pressureHpa: number | null;
};

export type MarineCurrent = {
  time: string;
  waveHeightM: number | null;
  waveDirectionDeg: number | null;
  wavePeriodS: number | null;
  swellHeightM: number | null;
  swellDirectionDeg: number | null;
  swellPeriodS: number | null;
  seaSurfaceTempC: number | null;
};

export type WeatherHourlyPoint = {
  time: string;
  weatherCode: number | null;
  temperatureC: number | null;
  feelsLikeC: number | null;
  precipitationProbabilityPct: number | null;
  precipitationMm: number | null;
  windSpeedKn: number | null;
  windGustKn: number | null;
  windDirectionDeg: number | null;
  visibilityKm: number | null;
  cloudCoverPct: number | null;
  waveHeightM: number | null;
  wavePeriodS: number | null;
  swellHeightM: number | null;
};

export type WeatherDailyPoint = {
  date: string;
  weatherCode: number | null;
  temperatureMaxC: number | null;
  temperatureMinC: number | null;
  precipitationSumMm: number | null;
  precipitationProbabilityPct: number | null;
  windMaxKn: number | null;
  windGustMaxKn: number | null;
  windDirectionDeg: number | null;
  sunrise: string | null;
  sunset: string | null;
  uvIndexMax: number | null;
  waveHeightMaxM: number | null;
  wavePeriodMaxS: number | null;
  swellHeightMaxM: number | null;
};

export type LocationWeather = {
  latitude: number;
  longitude: number;
  fetchedAt: string;
  expiresAt: string;
  stale: boolean;
  current: WeatherCurrent;
  marine: MarineCurrent | null;
  hourly: WeatherHourlyPoint[];
  daily: WeatherDailyPoint[];
};

export type WeatherGridPoint = {
  latitude: number;
  longitude: number;
  time: string | null;
  weatherCode: number | null;
  temperatureC: number | null;
  windSpeedKn: number | null;
  windGustKn: number | null;
  precipitationMm: number | null;
  waveHeightM: number | null;
};

export type MacroWeather = {
  fetchedAt: string;
  expiresAt: string;
  stale: boolean;
  gridStepDeg: number;
  points: WeatherGridPoint[];
};

export type WeatherAdvisoryTone = "yellow" | "orange" | "red" | "blue" | "slate";

export type WeatherAdvisory = {
  label: string;
  tone: WeatherAdvisoryTone;
};

const WEATHER_CODE_LABELS: Record<number, string> = {
  0: "Clear sky",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Depositing rime fog",
  51: "Light drizzle",
  53: "Moderate drizzle",
  55: "Dense drizzle",
  56: "Light freezing drizzle",
  57: "Dense freezing drizzle",
  61: "Slight rain",
  63: "Moderate rain",
  65: "Heavy rain",
  66: "Light freezing rain",
  67: "Heavy freezing rain",
  71: "Slight snow",
  73: "Moderate snow",
  75: "Heavy snow",
  77: "Snow grains",
  80: "Slight rain showers",
  81: "Moderate rain showers",
  82: "Violent rain showers",
  85: "Slight snow showers",
  86: "Heavy snow showers",
  95: "Thunderstorm",
  96: "Thunderstorm with slight hail",
  99: "Thunderstorm with heavy hail",
};

export function weatherCodeLabel(code: number | null | undefined): string {
  if (code === null || code === undefined) return "Conditions unavailable";
  return WEATHER_CODE_LABELS[code] ?? `Weather code ${code}`;
}

export function isThunderstormCode(code: number | null | undefined): boolean {
  return code === 95 || code === 96 || code === 99;
}

export function windDirectionLabel(deg: number | null | undefined): string {
  if (deg === null || deg === undefined || !Number.isFinite(deg)) return "—";
  const directions = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  const index = Math.round((((deg % 360) + 360) % 360) / 22.5) % 16;
  return directions[index];
}

export function nearestGridPoint(
  points: WeatherGridPoint[],
  latitude: number,
  longitude: number,
): WeatherGridPoint | null {
  let best: WeatherGridPoint | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const point of points) {
    const dLat = point.latitude - latitude;
    const dLon = point.longitude - longitude;
    const distance = dLat * dLat + dLon * dLon;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = point;
    }
  }
  return best;
}

type ScaleStop = { upTo: number; color: string; label: string };

const LAYER_SCALES: Record<WeatherLayer, { stops: ScaleStop[] }> = {
  wind: {
    stops: [
      { upTo: 5, color: "#dbeafe", label: "0–5 kn" },
      { upTo: 10, color: "#bae6fd", label: "5–10 kn" },
      { upTo: 15, color: "#7dd3fc", label: "10–15 kn" },
      { upTo: 20, color: "#38bdf8", label: "15–20 kn" },
      { upTo: 25, color: "#fbbf24", label: "20–25 kn" },
      { upTo: 35, color: "#fb923c", label: "25–35 kn" },
      { upTo: Number.POSITIVE_INFINITY, color: "#dc2626", label: "35+ kn" },
    ],
  },
  rain: {
    stops: [
      { upTo: 0.1, color: "#f1f5f9", label: "Dry (<0.1 mm)" },
      { upTo: 0.5, color: "#e0f2fe", label: "0.1–0.5 mm" },
      { upTo: 1, color: "#bae6fd", label: "0.5–1 mm" },
      { upTo: 2.5, color: "#38bdf8", label: "1–2.5 mm" },
      { upTo: 5, color: "#2563eb", label: "2.5–5 mm" },
      { upTo: 10, color: "#7c3aed", label: "5–10 mm" },
      { upTo: Number.POSITIVE_INFINITY, color: "#be185d", label: "10+ mm" },
    ],
  },
  waves: {
    stops: [
      { upTo: 0.5, color: "#e0f2fe", label: "Calm (<0.5 m)" },
      { upTo: 1, color: "#bae6fd", label: "0.5–1 m" },
      { upTo: 1.5, color: "#7dd3fc", label: "1–1.5 m" },
      { upTo: 2.5, color: "#38bdf8", label: "1.5–2.5 m" },
      { upTo: 4, color: "#fb923c", label: "2.5–4 m" },
      { upTo: Number.POSITIVE_INFINITY, color: "#dc2626", label: "4+ m" },
    ],
  },
};

export function weatherLayerValue(point: WeatherGridPoint, layer: WeatherLayer): number | null {
  switch (layer) {
    case "wind":
      return point.windSpeedKn;
    case "rain":
      return point.precipitationMm;
    case "waves":
      return point.waveHeightM;
  }
}

export function weatherLayerColor(layer: WeatherLayer, value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "#cbd5e1";
  const stops = LAYER_SCALES[layer].stops;
  for (const stop of stops) {
    if (value <= stop.upTo) return stop.color;
  }
  return stops[stops.length - 1].color;
}

export function weatherLayerLegend(layer: WeatherLayer): { label: string; color: string }[] {
  return LAYER_SCALES[layer].stops.map((stop) => ({ label: stop.label, color: stop.color }));
}

export type WeatherRiskTone = "normal" | "watch" | "warning";

export const WEATHER_RISK_COLORS: Record<WeatherRiskTone, string> = {
  normal: "#0d9488",
  watch: "#d97706",
  warning: "#dc2626",
};

export function weatherRiskTone(point: WeatherGridPoint | null | undefined): WeatherRiskTone {
  if (!point) return "normal";
  const wind = point.windSpeedKn ?? 0;
  const gust = point.windGustKn ?? 0;
  const wave = point.waveHeightM ?? 0;
  const rain = point.precipitationMm ?? 0;
  const code = point.weatherCode ?? 0;
  if (gust >= 48 || wind >= 34 || wave >= 4 || isThunderstormCode(code)) return "warning";
  if (gust >= 30 || wind >= 20 || wave >= 2.5 || rain >= 5 || code >= 65) return "watch";
  return "normal";
}

/**
 * Pilot advisory thresholds derived from the raw forecast. These are not
 * official PAGASA warning signals — the UI always labels them as advisory.
 */
export function buildAdvisories(weather: LocationWeather): WeatherAdvisory[] {
  const advisories: WeatherAdvisory[] = [];
  const seen = new Set<string>();
  const add = (label: string, tone: WeatherAdvisoryTone) => {
    if (seen.has(label)) return;
    seen.add(label);
    advisories.push({ label, tone });
  };

  const wind = weather.current.windSpeedKn ?? 0;
  const gust = weather.current.windGustKn ?? 0;
  if (wind >= 34 || gust >= 48) add("Gale-force wind", "red");
  else if (wind >= 20 || gust >= 30) add("Strong wind", "yellow");

  const wave = weather.marine?.waveHeightM ?? 0;
  if (wave >= 4) add("Very rough seas", "red");
  else if (wave >= 2.5) add("Rough seas", "orange");

  const upcoming = weather.hourly.slice(0, 3);
  const upcomingRain = Math.max(0, ...upcoming.map((h) => h.precipitationMm ?? 0));
  const heavyRain = (weather.current.precipitationMm ?? 0) >= 7.5 || upcomingRain >= 7.5;
  if (heavyRain) add("Heavy rain", "blue");

  const thunder = isThunderstormCode(weather.current.weatherCode) || upcoming.some((h) => isThunderstormCode(h.weatherCode));
  if (thunder) add("Thunderstorm", "red");

  const visibility = weather.current.visibilityKm;
  if (visibility !== null) {
    if (visibility <= 1) add("Very low visibility", "red");
    else if (visibility <= 4) add("Low visibility", "yellow");
  }

  return advisories;
}
