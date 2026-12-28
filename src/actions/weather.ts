"use server";

import { requireActionUser } from "@/lib/auth";
import { ActionError, runAction, type ActionResult } from "@/lib/action-result";
import { getPhPort } from "@/lib/ph-ports";
import { getLocationWeather, getMacroWeather } from "@/lib/weather";
import type { LocationWeather, MacroWeather } from "@/lib/weather-shared";

export type WeatherPinInput = {
  portId?: string;
  latitude?: number;
  longitude?: number;
  force?: boolean;
};

export type WeatherPinResult = {
  name: string;
  portId: string | null;
  latitude: number;
  longitude: number;
  weather: LocationWeather;
};

export async function fetchWeatherForPinAction(
  input: WeatherPinInput,
): Promise<ActionResult<WeatherPinResult>> {
  return runAction(async () => {
    await requireActionUser();

    let name: string;
    let portId: string | null = null;
    let latitude: number;
    let longitude: number;

    if (typeof input.portId === "string" && input.portId.trim()) {
      const port = getPhPort(input.portId.trim());
      if (!port) throw new ActionError("Choose a valid Philippine port.");
      name = port.name;
      portId = port.id;
      latitude = port.latitude;
      longitude = port.longitude;
    } else if (typeof input.latitude === "number" && typeof input.longitude === "number") {
      name = "Pinned location";
      latitude = input.latitude;
      longitude = input.longitude;
    } else {
      throw new ActionError("Choose a port or pin a location on the map.");
    }

    const force = input.force === true;
    const weather = await getLocationWeather(latitude, longitude, { force });

    const message = weather.stale
      ? "Live weather is unavailable right now; showing the last cached forecast."
      : force
        ? "Weather updated."
        : undefined;

    return {
      message,
      data: {
        name,
        portId,
        latitude: weather.latitude,
        longitude: weather.longitude,
        weather,
      },
    };
  });
}

export async function refreshMacroWeatherAction(
  input: { force?: boolean } = {},
): Promise<ActionResult<MacroWeather>> {
  return runAction(async () => {
    await requireActionUser();
    const force = input.force === true;
    const macro = await getMacroWeather({ force });
    return {
      message: macro.stale
        ? "Live weather is unavailable; showing the last cached overview."
        : "Philippines weather overview updated.",
      data: macro,
    };
  });
}
