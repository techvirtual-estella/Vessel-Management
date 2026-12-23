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
