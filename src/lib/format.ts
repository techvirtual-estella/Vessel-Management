// Number / currency / display formatting helpers (client-safe).

type Numeric = number | string | { toString(): string } | null | undefined;

export function toNumber(value: Numeric): number {
  if (value === null || value === undefined) return 0;
  const n = typeof value === "number" ? value : Number(value.toString());
  return Number.isFinite(n) ? n : 0;
}

/** "₱1,234,567.00" */
export function formatPeso(value: Numeric): string {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(toNumber(value));
}

/** Compact peso for KPI cards: ₱1.24M / ₱245K */
export function formatPesoCompact(value: Numeric): string {
  const n = toNumber(value);
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `₱${(n / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `₱${(n / 1_000).toFixed(1)}K`;
  return formatPeso(n);
}

export function formatNumber(value: Numeric, fractionDigits = 0): string {
  return new Intl.NumberFormat("en-PH", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(toNumber(value));
}

/** "45,000 L" */
export function formatLiters(value: Numeric): string {
  const n = toNumber(value);
  return `${formatNumber(n, n % 1 === 0 ? 0 : 1)} L`;
}

/** "28,450 h" */
export function formatHours(value: Numeric): string {
  const n = toNumber(value);
  return `${formatNumber(n, n % 1 === 0 ? 0 : 1)} h`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function initials(name: string): string {
  const parts = name
    .replace(/^(Capt\.|Engr\.|Atty\.|Mr\.|Ms\.|Mrs\.|Dr\.)\s+/i, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** "PENDING_APPROVAL" -> "Pending Approval" (fallback for unknown keys). */
export function humanizeKey(key: string): string {
  return key
    .toLowerCase()
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}
