import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { ActionError } from "@/lib/action-result";
import { getPhPort, PH_REGION_LABELS } from "@/lib/ph-ports";
import { getLocationWeather, getMacroWeather } from "@/lib/weather";
import type { LocationWeather, MacroWeather } from "@/lib/weather-shared";
import { PageHeader } from "@/components/shared/page-header";
import { WeatherClient } from "./weather-client";
import type { WeatherSelection } from "./weather-types";

export const metadata: Metadata = { title: "Weather" };
export const dynamic = "force-dynamic";

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ActionError) return error.message;
  return fallback;
}

export default async function WeatherPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireUser();
  const params = await searchParams;

  let selection: WeatherSelection | null = null;
  const portParam = one(params.port);
  const port = getPhPort(portParam);
  if (port) {
    selection = {
      kind: "port",
      portId: port.id,
      name: port.name,
      subtitle: `${port.city}, ${port.province} · ${PH_REGION_LABELS[port.region]}`,
      latitude: port.latitude,
      longitude: port.longitude,
      region: port.region,
    };
  } else {
    const latRaw = one(params.lat);
    const lonRaw = one(params.lon);
    if (latRaw && lonRaw) {
      const latitude = Number(latRaw);
      const longitude = Number(lonRaw);
      if (
        Number.isFinite(latitude) &&
        Number.isFinite(longitude) &&
        latitude >= -90 &&
        latitude <= 90 &&
        longitude >= -180 &&
        longitude <= 180
      ) {
        const roundedLat = Math.round(latitude * 10000) / 10000;
        const roundedLon = Math.round(longitude * 10000) / 10000;
        selection = {
          kind: "pin",
          portId: null,
          name: "Pinned location",
          subtitle: "Custom map point",
          latitude: roundedLat,
          longitude: roundedLon,
          region: null,
        };
      }
    }
  }

  type MacroResult = { macro: MacroWeather | null; error: string | null };
  type WeatherResult = { weather: LocationWeather | null; error: string | null };

  const macroPromise: Promise<MacroResult> = getMacroWeather()
    .then((macro) => ({ macro, error: null }))
    .catch((error: unknown) => ({
      macro: null,
      error: errorMessage(error, "Philippines weather overview is temporarily unavailable."),
    }));

  const weatherPromise: Promise<WeatherResult> = selection
    ? getLocationWeather(selection.latitude, selection.longitude)
        .then((weather) => ({ weather, error: null }))
        .catch((error: unknown) => ({
          weather: null,
          error: errorMessage(error, "Local weather is temporarily unavailable. Please try again shortly."),
        }))
    : Promise.resolve({ weather: null, error: null });

  const [macroResult, weatherResult] = await Promise.all([macroPromise, weatherPromise]);

  return (
    <div>
      <PageHeader
        title="Weather"
        description="Whole-Philippines weather overview from Open-Meteo forecast model data, then zoom into a Philippine port or pinned point for local conditions, marine outlook, hourly detail and a 7-day forecast. Forecasts are advisory only — not official warnings or live radar."
        actions={
          <Link
            href="https://www.pagasa.dost.gov.ph/"
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800"
          >
            PAGASA official forecasts
            <ExternalLink className="size-3.5" />
          </Link>
        }
      />
      <WeatherClient
        initialMacro={macroResult.macro}
        initialMacroError={macroResult.error}
        initialSelection={selection}
        initialWeather={weatherResult.weather}
        initialWeatherError={weatherResult.error}
      />
    </div>
  );
}
