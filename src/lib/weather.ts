import "server-only";

import { Prisma, type WeatherCache } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ActionError } from "@/lib/action-result";
import {
  WEATHER_GRID_STEP_DEG,
  type LocationWeather,
  type MacroWeather,
  type MarineCurrent,
  type WeatherCurrent,
  type WeatherDailyPoint,
  type WeatherGridPoint,
  type WeatherHourlyPoint,
} from "@/lib/weather-shared";

export const WEATHER_TTL_MS = 15 * 60 * 1000;
export const WEATHER_REFRESH_COOLDOWN_MS = 5 * 60 * 1000;
const FETCH_TIMEOUT_MS = 10_000;

const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const MARINE_URL = "https://marine-api.open-meteo.com/v1/marine";
const MACRO_CACHE_KEY = "macro:ph:v2";
const GRID_BATCH_SIZE = 40;

// Centres of 1-degree cells covering 5–21°N and 116–128°E (192 cells).
const GRID_LAT_CENTRES = [
  5.5, 6.5, 7.5, 8.5, 9.5, 10.5, 11.5, 12.5, 13.5, 14.5, 15.5, 16.5, 17.5, 18.5, 19.5, 20.5,
];
const GRID_LON_CENTRES = [116.5, 117.5, 118.5, 119.5, 120.5, 121.5, 122.5, 123.5, 124.5, 125.5, 126.5, 127.5];

type RawRecord = Record<string, unknown>;

function asRecord(value: unknown): RawRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as RawRecord)
    : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function str(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function numAt(values: unknown, index: number): number | null {
  return num(asArray(values)[index]);
}

function strAt(values: unknown, index: number): string | null {
  return str(asArray(values)[index]);
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function roundCoordinate(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function normalizeCoordinates(latitude: number, longitude: number): { latitude: number; longitude: number } {
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new ActionError("Enter valid latitude and longitude coordinates.");
  }
  return { latitude: roundCoordinate(latitude), longitude: roundCoordinate(longitude) };
}

function locationCacheKey(latitude: number, longitude: number): string {
  return `loc:${latitude.toFixed(3)},${longitude.toFixed(3)}`;
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(`Open-Meteo returned HTTP ${response.status}`);
  }
  return response.json();
}

function weatherParams(latitude: number, longitude: number): URLSearchParams {
  return new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    timezone: "Asia/Manila",
    wind_speed_unit: "kn",
    forecast_days: "7",
  });
}

type RawForecast = {
  current: RawRecord;
  hourly: RawRecord;
  daily: RawRecord;
};

type RawMarine = {
  current: RawRecord;
  hourly: RawRecord;
  daily: RawRecord;
};

function parseForecastResponse(raw: unknown): RawForecast {
  const root = asRecord(raw);
  return {
    current: asRecord(root.current),
    hourly: asRecord(root.hourly),
    daily: asRecord(root.daily),
  };
}

function parseMarineResponse(raw: unknown): RawMarine {
  const root = asRecord(raw);
  return {
    current: asRecord(root.current),
    hourly: asRecord(root.hourly),
    daily: asRecord(root.daily),
  };
}

function marineHourlyMap(raw: RawMarine): Map<string, { waveHeightM: number | null; wavePeriodS: number | null; swellHeightM: number | null }> {
  const map = new Map<string, { waveHeightM: number | null; wavePeriodS: number | null; swellHeightM: number | null }>();
  const times = asArray(raw.hourly.time);
  for (let i = 0; i < times.length; i++) {
    const time = str(times[i]);
    if (!time) continue;
    map.set(time, {
      waveHeightM: numAt(raw.hourly.wave_height, i),
      wavePeriodS: numAt(raw.hourly.wave_period, i),
      swellHeightM: numAt(raw.hourly.swell_wave_height, i),
    });
  }
  return map;
}

function marineDailyMap(raw: RawMarine): Map<string, { waveHeightMaxM: number | null; wavePeriodMaxS: number | null; swellHeightMaxM: number | null }> {
  const map = new Map<string, { waveHeightMaxM: number | null; wavePeriodMaxS: number | null; swellHeightMaxM: number | null }>();
  const dates = asArray(raw.daily.time);
  for (let i = 0; i < dates.length; i++) {
    const date = strAt(raw.daily.time, i);
    if (!date) continue;
    map.set(date, {
      waveHeightMaxM: numAt(raw.daily.wave_height_max, i),
      wavePeriodMaxS: numAt(raw.daily.wave_period_max, i),
      swellHeightMaxM: numAt(raw.daily.swell_wave_height_max, i),
    });
  }
  return map;
}

function buildLocationWeather(
  latitude: number,
  longitude: number,
  forecastRaw: RawForecast,
  marineRaw: RawMarine | null,
  fetchedAt: Date,
): LocationWeather {
  const f = forecastRaw.current;
  const current: WeatherCurrent = {
    time: str(f.time) ?? "",
    weatherCode: num(f.weather_code) ?? 0,
    temperatureC: num(f.temperature_2m),
    feelsLikeC: num(f.apparent_temperature),
    humidityPct: num(f.relative_humidity_2m),
    precipitationMm: num(f.precipitation),
    visibilityKm: num(f.visibility) === null ? null : (num(f.visibility) as number) / 1000,
    cloudCoverPct: num(f.cloud_cover),
    windSpeedKn: num(f.wind_speed_10m),
    windGustKn: num(f.wind_gusts_10m),
    windDirectionDeg: num(f.wind_direction_10m),
    pressureHpa: num(f.pressure_msl),
  };

  let marine: MarineCurrent | null = null;
  if (marineRaw) {
    const m = marineRaw.current;
    if (Object.keys(m).length > 0) {
      marine = {
        time: str(m.time) ?? current.time,
        waveHeightM: num(m.wave_height),
        waveDirectionDeg: num(m.wave_direction),
        wavePeriodS: num(m.wave_period),
        swellHeightM: num(m.swell_wave_height),
        swellDirectionDeg: num(m.swell_wave_direction),
        swellPeriodS: num(m.swell_wave_period),
        seaSurfaceTempC: num(m.sea_surface_temperature),
      };
    }
  }

  const marineHourly = marineRaw ? marineHourlyMap(marineRaw) : new Map();
  const marineDaily = marineRaw ? marineDailyMap(marineRaw) : new Map();

  const hourlyTimes = asArray(forecastRaw.hourly.time).map((value) => str(value) ?? "");
  const currentHour = current.time ? `${current.time.slice(0, 13)}:00` : "";
  let startIndex = hourlyTimes.findIndex((time) => time >= currentHour);
  if (startIndex < 0) startIndex = 0;
  const endIndex = Math.min(hourlyTimes.length, startIndex + 48);
  const hourly: WeatherHourlyPoint[] = [];
  for (let i = startIndex; i < endIndex; i++) {
    const time = hourlyTimes[i];
    const marineAtTime = marineHourly.get(time);
    hourly.push({
      time,
      weatherCode: numAt(forecastRaw.hourly.weather_code, i),
      temperatureC: numAt(forecastRaw.hourly.temperature_2m, i),
      feelsLikeC: numAt(forecastRaw.hourly.apparent_temperature, i),
      precipitationProbabilityPct: numAt(forecastRaw.hourly.precipitation_probability, i),
      precipitationMm: numAt(forecastRaw.hourly.precipitation, i),
      windSpeedKn: numAt(forecastRaw.hourly.wind_speed_10m, i),
      windGustKn: numAt(forecastRaw.hourly.wind_gusts_10m, i),
      windDirectionDeg: numAt(forecastRaw.hourly.wind_direction_10m, i),
      visibilityKm: numAt(forecastRaw.hourly.visibility, i) === null ? null : (numAt(forecastRaw.hourly.visibility, i) as number) / 1000,
      cloudCoverPct: numAt(forecastRaw.hourly.cloud_cover, i),
      waveHeightM: marineAtTime?.waveHeightM ?? null,
      wavePeriodS: marineAtTime?.wavePeriodS ?? null,
      swellHeightM: marineAtTime?.swellHeightM ?? null,
    });
  }

  const dailyDates = asArray(forecastRaw.daily.time);
  const daily: WeatherDailyPoint[] = [];
  for (let i = 0; i < dailyDates.length; i++) {
    const date = strAt(forecastRaw.daily.time, i);
    if (!date) continue;
    const marineDay = marineDaily.get(date);
    daily.push({
      date,
      weatherCode: numAt(forecastRaw.daily.weather_code, i),
      temperatureMaxC: numAt(forecastRaw.daily.temperature_2m_max, i),
      temperatureMinC: numAt(forecastRaw.daily.temperature_2m_min, i),
      precipitationSumMm: numAt(forecastRaw.daily.precipitation_sum, i),
      precipitationProbabilityPct: numAt(forecastRaw.daily.precipitation_probability_max, i),
      windMaxKn: numAt(forecastRaw.daily.wind_speed_10m_max, i),
      windGustMaxKn: numAt(forecastRaw.daily.wind_gusts_10m_max, i),
      windDirectionDeg: numAt(forecastRaw.daily.wind_direction_10m_dominant, i),
      sunrise: strAt(forecastRaw.daily.sunrise, i),
      sunset: strAt(forecastRaw.daily.sunset, i),
      uvIndexMax: numAt(forecastRaw.daily.uv_index_max, i),
      waveHeightMaxM: marineDay?.waveHeightMaxM ?? null,
      wavePeriodMaxS: marineDay?.wavePeriodMaxS ?? null,
      swellHeightMaxM: marineDay?.swellHeightMaxM ?? null,
    });
  }

  return {
    latitude,
    longitude,
    fetchedAt: fetchedAt.toISOString(),
    expiresAt: new Date(fetchedAt.getTime() + WEATHER_TTL_MS).toISOString(),
    stale: false,
    current,
    marine,
    hourly,
    daily,
  };
}

async function fetchLocationWeather(latitude: number, longitude: number): Promise<{
  forecastRaw: RawForecast;
  marineRaw: RawMarine | null;
}> {
  const forecastParams = weatherParams(latitude, longitude);
  forecastParams.set(
    "current",
    [
      "weather_code",
      "temperature_2m",
      "apparent_temperature",
      "relative_humidity_2m",
      "precipitation",
      "visibility",
      "cloud_cover",
      "wind_speed_10m",
      "wind_direction_10m",
      "wind_gusts_10m",
      "pressure_msl",
    ].join(","),
  );
  forecastParams.set(
    "hourly",
    [
      "weather_code",
      "temperature_2m",
      "apparent_temperature",
      "precipitation_probability",
      "precipitation",
      "wind_speed_10m",
      "wind_gusts_10m",
      "wind_direction_10m",
      "visibility",
      "cloud_cover",
    ].join(","),
  );
  forecastParams.set(
    "daily",
    [
      "weather_code",
      "temperature_2m_max",
      "temperature_2m_min",
      "precipitation_sum",
      "precipitation_probability_max",
      "wind_speed_10m_max",
      "wind_gusts_10m_max",
      "wind_direction_10m_dominant",
      "sunrise",
      "sunset",
      "uv_index_max",
    ].join(","),
  );

  const marineParams = weatherParams(latitude, longitude);
  marineParams.set(
    "current",
    [
      "wave_height",
      "wave_direction",
      "wave_period",
      "swell_wave_height",
      "swell_wave_direction",
      "swell_wave_period",
      "sea_surface_temperature",
    ].join(","),
  );
  marineParams.set("hourly", ["wave_height", "wave_period", "swell_wave_height"].join(","));
  marineParams.set("daily", ["wave_height_max", "wave_period_max", "swell_wave_height_max"].join(","));

  const forecastPromise = fetchJson(`${FORECAST_URL}?${forecastParams.toString()}`).then(parseForecastResponse);
  const marinePromise = fetchJson(`${MARINE_URL}?${marineParams.toString()}`)
    .then(parseMarineResponse)
    .catch((error) => {
      console.warn("[weather] marine forecast unavailable", error instanceof Error ? error.message : error);
      return null;
    });

  const [forecastRaw, marineRaw] = await Promise.all([forecastPromise, marinePromise]);
  return { forecastRaw, marineRaw };
}

type CachedRow = WeatherCache | null;

function payloadFromRow<T>(row: CachedRow): T | null {
  if (!row || row.payload === null || row.payload === undefined) return null;
  if (typeof row.payload !== "object") return null;
  return row.payload as unknown as T;
}

async function recordFailure(
  cacheKey: string,
  kind: string,
  label: string | null,
  latitude: number | null,
  longitude: number | null,
  error: unknown,
): Promise<void> {
  const now = new Date();
  const message = (error instanceof Error ? error.message : String(error)).slice(0, 500);
  try {
    await prisma.weatherCache.upsert({
      where: { cacheKey },
      create: {
        cacheKey,
        kind,
        label,
        latitude,
        longitude,
        expiresAt: now,
        lastAttemptAt: now,
        lastError: message,
      },
      update: {
        lastAttemptAt: now,
        lastError: message,
      },
    });
  } catch (cacheError) {
    console.error("[weather] could not record cache failure", cacheError);
  }
}

function cooldownMessage(elapsedMs: number): string {
  const remainingMs = Math.max(0, WEATHER_REFRESH_COOLDOWN_MS - elapsedMs);
  const minutes = Math.max(1, Math.ceil(remainingMs / 60_000));
  return `Weather was refreshed recently. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}

export async function getLocationWeather(
  rawLatitude: number,
  rawLongitude: number,
  opts: { force?: boolean } = {},
): Promise<LocationWeather> {
  const { latitude, longitude } = normalizeCoordinates(rawLatitude, rawLongitude);
  const cacheKey = locationCacheKey(latitude, longitude);
  const now = Date.now();

  const row = await prisma.weatherCache.findUnique({ where: { cacheKey } });
  const cached = payloadFromRow<LocationWeather>(row);
  const isFresh = Boolean(cached && row && row.expiresAt.getTime() > now);

  if (isFresh && !opts.force && cached) {
    return { ...cached, stale: false };
  }

  if (opts.force && row) {
    const elapsed = now - row.lastAttemptAt.getTime();
    if (elapsed < WEATHER_REFRESH_COOLDOWN_MS) {
      throw new ActionError(cooldownMessage(elapsed));
    }
  } else if (!opts.force && row && cached) {
    const elapsed = now - row.lastAttemptAt.getTime();
    if (elapsed < WEATHER_REFRESH_COOLDOWN_MS) {
      return { ...cached, stale: true };
    }
  }

  let fetched: { forecastRaw: RawForecast; marineRaw: RawMarine | null };
  try {
    fetched = await fetchLocationWeather(latitude, longitude);
  } catch (error) {
    await recordFailure(cacheKey, "LOCATION", null, latitude, longitude, error);
    if (cached) return { ...cached, stale: true };
    throw new ActionError("Weather service is temporarily unavailable. Please try again shortly.");
  }

  const fetchedAt = new Date();
  const payload = buildLocationWeather(latitude, longitude, fetched.forecastRaw, fetched.marineRaw, fetchedAt);
  const expiresAt = new Date(fetchedAt.getTime() + WEATHER_TTL_MS);

  await prisma.weatherCache.upsert({
    where: { cacheKey },
    create: {
      cacheKey,
      kind: "LOCATION",
      label: null,
      latitude,
      longitude,
      payload: payload as unknown as Prisma.InputJsonValue,
      fetchedAt,
      expiresAt,
      lastAttemptAt: fetchedAt,
      lastError: null,
    },
    update: {
      label: null,
      latitude,
      longitude,
      payload: payload as unknown as Prisma.InputJsonValue,
      fetchedAt,
      expiresAt,
      lastAttemptAt: fetchedAt,
      lastError: null,
    },
  });

  return payload;
}

type GridCenter = { latitude: number; longitude: number };

function gridCenters(): GridCenter[] {
  const centres: GridCenter[] = [];
  for (const latitude of GRID_LAT_CENTRES) {
    for (const longitude of GRID_LON_CENTRES) {
      centres.push({ latitude, longitude });
    }
  }
  return centres;
}

async function fetchGridForecastChunk(points: GridCenter[]): Promise<WeatherGridPoint[]> {
  const params = new URLSearchParams({
    latitude: points.map((point) => point.latitude).join(","),
    longitude: points.map((point) => point.longitude).join(","),
    current: "weather_code,temperature_2m,wind_speed_10m,wind_gusts_10m,precipitation",
    timezone: "Asia/Manila",
    wind_speed_unit: "kn",
  });
  const raw = await fetchJson(`${FORECAST_URL}?${params.toString()}`);
  const list = Array.isArray(raw) ? raw : [raw];
  return points.map((point, index) => {
    const current = asRecord(asRecord(list[index]).current);
    return {
      latitude: point.latitude,
      longitude: point.longitude,
      time: str(current.time),
      weatherCode: num(current.weather_code),
      temperatureC: num(current.temperature_2m),
      windSpeedKn: num(current.wind_speed_10m),
      windGustKn: num(current.wind_gusts_10m),
      precipitationMm: num(current.precipitation),
      waveHeightM: null,
    };
  });
}

async function fetchGridMarineChunk(points: GridCenter[]): Promise<{ latitude: number; longitude: number; waveHeightM: number | null }[]> {
  const params = new URLSearchParams({
    latitude: points.map((point) => point.latitude).join(","),
    longitude: points.map((point) => point.longitude).join(","),
    current: "wave_height",
    timezone: "Asia/Manila",
  });
  const raw = await fetchJson(`${MARINE_URL}?${params.toString()}`);
  const list = Array.isArray(raw) ? raw : [raw];
  return points.map((point, index) => ({
    latitude: point.latitude,
    longitude: point.longitude,
    waveHeightM: num(asRecord(asRecord(list[index]).current).wave_height),
  }));
}

async function fetchMacroSnapshot(): Promise<MacroWeather> {
  const centres = gridCenters();
  const batches = chunk(centres, GRID_BATCH_SIZE);

  const forecastPromise = Promise.all(batches.map((batch) => fetchGridForecastChunk(batch)));
  const marinePromise = Promise.all(
    batches.map((batch) =>
      fetchGridMarineChunk(batch).catch((error) => {
        console.warn("[weather] marine grid unavailable", error instanceof Error ? error.message : error);
        return batch.map((point) => ({ latitude: point.latitude, longitude: point.longitude, waveHeightM: null }));
      }),
    ),
  );

  const [forecastBatches, marineBatches] = await Promise.all([forecastPromise, marinePromise]);
  const forecastPoints = forecastBatches.flat();
  const marinePoints = marineBatches.flat();
  const waveByKey = new Map(
    marinePoints.map((point) => [`${point.latitude},${point.longitude}`, point.waveHeightM] as const),
  );

  const points: WeatherGridPoint[] = forecastPoints.map((point) => ({
    ...point,
    waveHeightM: waveByKey.get(`${point.latitude},${point.longitude}`) ?? null,
  }));

  const fetchedAt = new Date();
  return {
    fetchedAt: fetchedAt.toISOString(),
    expiresAt: new Date(fetchedAt.getTime() + WEATHER_TTL_MS).toISOString(),
    stale: false,
    gridStepDeg: WEATHER_GRID_STEP_DEG,
    points,
  };
}

export async function getMacroWeather(opts: { force?: boolean; bypassCooldown?: boolean } = {}): Promise<MacroWeather> {
  const caches = await prisma.weatherCache.findUnique({ where: { cacheKey: MACRO_CACHE_KEY } });
  const cached = payloadFromRow<MacroWeather>(caches);
  const now = Date.now();
  const isFresh = Boolean(cached && caches && caches.expiresAt.getTime() > now);

  if (isFresh && !opts.force && cached) {
    return { ...cached, stale: false };
  }

  if (opts.force && caches && !opts.bypassCooldown) {
    const elapsed = now - caches.lastAttemptAt.getTime();
    if (elapsed < WEATHER_REFRESH_COOLDOWN_MS) {
      throw new ActionError(cooldownMessage(elapsed));
    }
  } else if (!opts.force && caches && cached) {
    const elapsed = now - caches.lastAttemptAt.getTime();
    if (elapsed < WEATHER_REFRESH_COOLDOWN_MS) {
      return { ...cached, stale: true };
    }
  }

  let snapshot: MacroWeather;
  try {
    snapshot = await fetchMacroSnapshot();
  } catch (error) {
    await recordFailure(MACRO_CACHE_KEY, "MACRO", "Philippines overview", null, null, error);
    if (cached) return { ...cached, stale: true };
    throw new ActionError("Weather overview is temporarily unavailable. Please try again shortly.");
  }

  const fetchedAt = new Date(snapshot.fetchedAt);
  const expiresAt = new Date(snapshot.expiresAt);
  await prisma.weatherCache.upsert({
    where: { cacheKey: MACRO_CACHE_KEY },
    create: {
      cacheKey: MACRO_CACHE_KEY,
      kind: "MACRO",
      label: "Philippines overview",
      payload: snapshot as unknown as Prisma.InputJsonValue,
      fetchedAt,
      expiresAt,
      lastAttemptAt: fetchedAt,
      lastError: null,
    },
    update: {
      label: "Philippines overview",
      payload: snapshot as unknown as Prisma.InputJsonValue,
      fetchedAt,
      expiresAt,
      lastAttemptAt: fetchedAt,
      lastError: null,
    },
  });

  return snapshot;
}

/** Scheduler warm-up: refresh the macro snapshot without the manual refresh cooldown. */
export async function warmMacroWeather(): Promise<MacroWeather> {
  return getMacroWeather({ force: true, bypassCooldown: true });
}
