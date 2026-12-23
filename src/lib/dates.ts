// Date helpers. Date-only values are stored as UTC midnight and formatted as UTC,
// while "today" is resolved in the portal timezone (Asia/Manila by default).

export const APP_TZ = process.env.APP_TIMEZONE || "Asia/Manila";

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Today's date (YYYY-MM-DD) in the portal timezone. */
export function todayIso(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function isValidDateOnly(value: string): boolean {
  if (!DATE_ONLY_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Parse a YYYY-MM-DD input into a UTC-midnight Date. */
export function parseDateOnly(value: string): Date {
  return new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
}

/** Convert a Date or ISO string to YYYY-MM-DD (UTC for date-only values). */
export function toIsoDate(value: Date | string | null | undefined): string {
  if (!value) return "";
  if (typeof value === "string") return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

/** Whole days from today (portal timezone) until the target date. Negative = overdue. */
export function daysUntil(target: Date | string): number {
  const targetUtc =
    typeof target === "string"
      ? parseDateOnly(target).getTime()
      : Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), target.getUTCDate());
  const todayUtc = parseDateOnly(todayIso()).getTime();
  return Math.round((targetUtc - todayUtc) / 86_400_000);
}

/** Add (or subtract) days from a date-only value and return YYYY-MM-DD. */
export function addDaysIso(base: Date | string, days: number): string {
  const d = typeof base === "string" ? parseDateOnly(base) : new Date(base.getTime());
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "22 Dec 2026" — date-only fields formatted in UTC to avoid timezone drift. */
export function formatDate(value: Date | string | null | undefined): string {
  if (!value) return "—";
  let d: Date;
  if (typeof value === "string") {
    d = DATE_ONLY_RE.test(value) ? parseDateOnly(value) : new Date(value);
    if (Number.isNaN(d.getTime())) return "—";
    if (!DATE_ONLY_RE.test(value)) {
      return new Intl.DateTimeFormat("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: APP_TZ,
      }).format(d);
    }
  } else {
    d = value;
  }
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(d);
}

/** "22 Dec 2026, 14:05" — timestamps shown in portal timezone. */
export function formatDateTime(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: APP_TZ,
  }).format(d);
}

/** "22 Dec 2026, 14:05" in the portal timezone, for a UTC-midnight date-only value is NOT used; use formatDate. */

/** Current timestamp formatted in the portal timezone. */
export function formatNow(date: Date = new Date()): string {
  return formatDateTime(date);
}

export function formatTime(value: Date | string): string {
  const d = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: APP_TZ,
  }).format(d);
}

export function timeAgo(value: Date | string): string {
  const d = typeof value === "string" ? new Date(value) : value;
  const sec = Math.max(1, Math.floor((Date.now() - d.getTime()) / 1000));
  if (sec < 60) return "just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.floor(h / 24);
  if (days < 30) return `${days}d ago`;
  return formatDate(d);
}

/** Month key "YYYY-MM" from a date-only value. */
export function monthKey(value: Date | string): string {
  return toIsoDate(value).slice(0, 7);
}

/** "2026-07" -> "Jul 2026" */
export function monthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, (m || 1) - 1, 1)));
}

/** ["2026-07", ..., "2026-12"] — last n months including the current month. */
export function lastNMonthKeys(n: number): string[] {
  const [y0, m0] = todayIso().slice(0, 7).split("-").map(Number);
  const keys: string[] = [];
  let y = y0;
  let m = m0;
  for (let i = 0; i < n; i++) {
    keys.unshift(`${y}-${String(m).padStart(2, "0")}`);
    m -= 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
  }
  return keys;
}

/** Current year in the portal timezone. */
export function currentYear(): number {
  return Number(todayIso().slice(0, 4));
}

/** Weekday initials indexed by ISO weekday with Monday = 0 … Sunday = 6. */
export const WEEKDAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"] as const;

/** Monday-based weekday index (0 = Monday … 6 = Sunday) for a date-only value (UTC). */
export function mondayIndex(value: Date | string): number {
  const d = typeof value === "string" ? parseDateOnly(value) : value;
  return (d.getUTCDay() + 6) % 7;
}

/**
 * Inclusive count of Monday–Friday working days between two date-only values
 * (Philippines standard work week). Returns null when either date is missing
 * or invalid, or when the end date falls before the start date.
 */
export function businessDaysBetween(
  startIso: string | null | undefined,
  endIso: string | null | undefined,
): number | null {
  if (!startIso || !endIso) return null;
  if (!isValidDateOnly(startIso) || !isValidDateOnly(endIso)) return null;
  if (endIso < startIso) return null;
  let count = 0;
  const endMs = parseDateOnly(endIso).getTime();
  for (let ms = parseDateOnly(startIso).getTime(); ms <= endMs; ms += 86_400_000) {
    if (mondayIndex(new Date(ms)) < 5) count++;
  }
  return count;
}

/** Monday on or before the given date (UTC midnight). Weeks start on Monday (Philippines standard). */
export function startOfWeekMonday(value: Date | string): Date {
  const d = typeof value === "string" ? parseDateOnly(value) : new Date(value.getTime());
  d.setUTCDate(d.getUTCDate() - mondayIndex(d));
  return d;
}

/** Monday on or before the given date as YYYY-MM-DD. */
export function weekStartIso(value: Date | string): string {
  return toIsoDate(startOfWeekMonday(value));
}

export type DayCell = {
  iso: string;
  day: number;
  weekday: string; // single-letter weekday, Monday-first: M T W T F S S
  weekdayIndex: number; // 0 = Monday … 6 = Sunday
  dayLabel: string; // e.g. "23 W"
  inYear: boolean;
};

export type WeekRow = {
  weekStart: string; // Monday YYYY-MM-DD (may fall in the previous year)
  weekNumber: number; // ISO week number of the Monday
  days: DayCell[]; // always 7 cells, Monday → Sunday
};

function isoWeekNumber(date: Date): number {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
}

/**
 * Full-year week grid: rows start on the Monday on or before 1 January and
 * run through the week containing 31 December. Each day cell exposes the
 * "day + weekday letter" label (e.g. "23 W") and whether it falls in the year.
 */
export function yearWeekGrid(year: number): WeekRow[] {
  const yearStart = new Date(Date.UTC(year, 0, 1));
  const yearEnd = new Date(Date.UTC(year, 11, 31));
  const firstMonday = startOfWeekMonday(yearStart);
  const lastMonday = startOfWeekMonday(yearEnd);
  const rows: WeekRow[] = [];
  for (let ms = firstMonday.getTime(); ms <= lastMonday.getTime(); ms += 7 * 86_400_000) {
    const monday = new Date(ms);
    const days: DayCell[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(ms + i * 86_400_000);
      const iso = d.toISOString().slice(0, 10);
      const day = d.getUTCDate();
      const weekdayIndex = i;
      const weekday = WEEKDAY_LETTERS[i];
      days.push({
        iso,
        day,
        weekday,
        weekdayIndex,
        dayLabel: `${day} ${weekday}`,
        inYear: d.getUTCFullYear() === year,
      });
    }
    rows.push({
      weekStart: monday.toISOString().slice(0, 10),
      weekNumber: isoWeekNumber(monday),
      days,
    });
  }
  return rows;
}
