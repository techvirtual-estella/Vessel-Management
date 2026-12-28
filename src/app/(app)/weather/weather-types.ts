import type { PhRegion } from "@/lib/ph-ports";

export type WeatherSelection =
  | {
      kind: "port";
      portId: string;
      name: string;
      subtitle: string;
      latitude: number;
      longitude: number;
      region: PhRegion;
    }
  | {
      kind: "pin";
      portId: null;
      name: string;
      subtitle: string;
      latitude: number;
      longitude: number;
      region: null;
    };

export function selectionKey(selection: WeatherSelection | null): string {
  if (!selection) return "none";
  if (selection.kind === "port") return `port:${selection.portId}`;
  return `pin:${selection.latitude.toFixed(3)},${selection.longitude.toFixed(3)}`;
}
