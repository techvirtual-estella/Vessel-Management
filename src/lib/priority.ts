// Client-safe urgency / importance helpers. Overrides are stored as nullable
// PriorityLevel enum values; null means "use the automatic suggestion".

import {
  PRIORITY_LEVELS,
  type PriorityLevelKey,
  type QuadrantKey,
} from "./constants";

export type PriorityPair = {
  urgency: PriorityLevelKey;
  importance: PriorityLevelKey;
};

export type PriorityOverrides = {
  urgencyOverride?: string | null;
  importanceOverride?: string | null;
};

export type PrioritySuggestionInput = {
  /** Days until the item is due / expires (negative = overdue). */
  daysUntilDue?: number | null;
  severity?: string | null;
  cost?: number | null;
  approvalThreshold?: number;
  defaultUrgency?: PriorityLevelKey | null;
  defaultImportance?: PriorityLevelKey | null;
};

export function isPriorityLevel(value: string | null | undefined): value is PriorityLevelKey {
  return (PRIORITY_LEVELS as readonly string[]).includes(value ?? "");
}

/** Convert a form value ("", "AUTO", "LOW"…) to an override (null = Auto). */
export function normalizePriorityOverride(value: string | null | undefined): PriorityLevelKey | null {
  const upper = (value ?? "").trim().toUpperCase();
  return isPriorityLevel(upper) ? upper : null;
}

export function suggestUrgencyFromDays(days: number | null | undefined): PriorityLevelKey {
  if (days === null || days === undefined) return "LOW";
  if (days <= 7) return "HIGH"; // overdue or due within a week
  if (days <= 30) return "MEDIUM";
  return "LOW";
}

export function suggestUrgencyFromSeverity(severity: string | null | undefined): PriorityLevelKey {
  switch ((severity ?? "").toUpperCase()) {
    case "CRITICAL":
    case "HIGH":
      return "HIGH";
    case "MEDIUM":
      return "MEDIUM";
    default:
      return "LOW";
  }
}

export function suggestImportanceFromSeverity(severity: string | null | undefined): PriorityLevelKey {
  switch ((severity ?? "").toUpperCase()) {
    case "CRITICAL":
    case "HIGH":
      return "HIGH";
    case "MEDIUM":
      return "MEDIUM";
    default:
      return "LOW";
  }
}

/**
 * Automatic suggestion for an item.
 * - Urgency: overdue / due in <=7 days = High, 8–30 days = Medium, >30 days or none = Low.
 *   Items without a due date (work orders) fall back to severity.
 * - Importance: Critical/High severity or cost >= approval threshold = High,
 *   Medium = Medium, Low = Low. Certificates/drills default High; tasks default Medium.
 */
export function suggestPriority(input: PrioritySuggestionInput): PriorityPair {
  const hasDue = input.daysUntilDue !== undefined && input.daysUntilDue !== null;
  const urgency: PriorityLevelKey = hasDue
    ? suggestUrgencyFromDays(input.daysUntilDue)
    : input.severity
      ? suggestUrgencyFromSeverity(input.severity)
      : (input.defaultUrgency ?? "LOW");

  let importance: PriorityLevelKey;
  if (input.severity) {
    importance = suggestImportanceFromSeverity(input.severity);
  } else if (input.cost !== undefined && input.cost !== null && input.cost > 0) {
    const threshold = input.approvalThreshold ?? 50_000;
    importance = input.cost >= threshold ? "HIGH" : "MEDIUM";
  } else {
    importance = input.defaultImportance ?? "LOW";
  }

  if (
    input.cost !== undefined &&
    input.cost !== null &&
    input.approvalThreshold !== undefined &&
    input.cost >= input.approvalThreshold
  ) {
    importance = "HIGH";
  }

  return { urgency, importance };
}

export function resolvePriority(suggested: PriorityPair, overrides?: PriorityOverrides | null): PriorityPair {
  const u = overrides?.urgencyOverride;
  const i = overrides?.importanceOverride;
  return {
    urgency: isPriorityLevel(u) ? u : suggested.urgency,
    importance: isPriorityLevel(i) ? i : suggested.importance,
  };
}

export type PriorityInput = PrioritySuggestionInput & PriorityOverrides;

export function resolvePriorityFor(input: PriorityInput): PriorityPair {
  return resolvePriority(suggestPriority(input), input);
}

/**
 * Eisenhower quadrant. Medium counts as urgent/important so that items with
 * a moderate auto-suggestion surface instead of falling into "Later".
 */
export function resolveQuadrant(urgency: PriorityLevelKey, importance: PriorityLevelKey): QuadrantKey {
  const urgent = urgency !== "LOW";
  const important = importance !== "LOW";
  if (urgent && important) return "DO_FIRST";
  if (!urgent && important) return "SCHEDULE";
  if (urgent && !important) return "DELEGATE";
  return "LATER";
}

export function quadrantForPriority(input: PriorityInput): QuadrantKey {
  const pair = resolvePriorityFor(input);
  return resolveQuadrant(pair.urgency, pair.importance);
}

export function isOverridden(overrides?: PriorityOverrides | null): boolean {
  return isPriorityLevel(overrides?.urgencyOverride) || isPriorityLevel(overrides?.importanceOverride);
}
