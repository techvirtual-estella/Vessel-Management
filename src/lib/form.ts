// Small FormData parsing helpers for server actions.

export function fdString(fd: FormData, key: string): string {
  const value = fd.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export function fdOptionalString(fd: FormData, key: string): string | null {
  const value = fdString(fd, key);
  return value === "" ? null : value;
}

export function fdNumber(fd: FormData, key: string): number | null {
  const raw = fdString(fd, key);
  if (raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

export function fdFile(fd: FormData, key: string): File | null {
  const value = fd.get(key);
  if (value && typeof value === "object" && "arrayBuffer" in value) {
    const file = value as File;
    if (file.size > 0) return file;
  }
  return null;
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function isOneOf<T extends string>(value: string, allowed: readonly T[]): value is T {
  return (allowed as readonly string[]).includes(value);
}
