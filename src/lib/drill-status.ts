// Drill-readiness status (client-safe).

import { addDaysIso, daysUntil } from "./dates";

export type DrillStatusKey = "CURRENT" | "DUE_SOON" | "OVERDUE" | "NO_RECORD";

export const DRILL_STATUS_LABELS: Record<DrillStatusKey, string> = {
  CURRENT: "Current",
  DUE_SOON: "Due soon",
  OVERDUE: "Overdue",
  NO_RECORD: "No record",
};

export type DrillStatusInfo = {
  status: DrillStatusKey;
  nextDue: string | null;
  daysToDue: number | null;
  daysSince: number | null;
};

/** Status of a recurring drill given its interval and most recent completion date. */
export function getDrillStatus(
  intervalDays: number,
  lastCompleted: Date | string | null | undefined,
): DrillStatusInfo {
  if (!lastCompleted) {
    return { status: "NO_RECORD", nextDue: null, daysToDue: null, daysSince: null };
  }
  const lastIso =
    typeof lastCompleted === "string" ? lastCompleted.slice(0, 10) : lastCompleted.toISOString().slice(0, 10);
  const nextDue = addDaysIso(lastIso, intervalDays);
  const daysToDue = daysUntil(nextDue);
  const daysSince = -daysUntil(lastIso);
  const status: DrillStatusKey = daysToDue < 0 ? "OVERDUE" : daysToDue <= 7 ? "DUE_SOON" : "CURRENT";
  return { status, nextDue, daysToDue, daysSince };
}
