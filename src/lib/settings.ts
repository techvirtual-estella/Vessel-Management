import "server-only";
import { prisma } from "./prisma";
import { DEFAULT_APPROVAL_THRESHOLD } from "./constants";

export const SETTING_KEYS = {
  companyName: "company_name",
  approvalThreshold: "approval_threshold",
  digestRecipients: "digest_recipients",
  expiryAlertDays: "expiry_alert_days",
} as const;

const DEFAULT_SETTINGS: Record<string, string> = {
  [SETTING_KEYS.companyName]: "Demo Shipping Lines",
  [SETTING_KEYS.approvalThreshold]: String(DEFAULT_APPROVAL_THRESHOLD),
  [SETTING_KEYS.digestRecipients]:
    "compliance@vesselportal.local, fleetmanager@vesselportal.local, executive@vesselportal.local",
  [SETTING_KEYS.expiryAlertDays]: "90,60,30,7",
};

export type AppSettings = {
  companyName: string;
  approvalThreshold: number;
  digestRecipients: string[];
  expiryAlertDays: number[];
};

export async function getSettings(): Promise<AppSettings> {
  let map: Record<string, string> = {};
  try {
    const rows = await prisma.setting.findMany();
    map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  } catch (error) {
    console.error("[settings] could not read settings, using defaults", error);
  }
  const get = (key: string) => map[key] ?? DEFAULT_SETTINGS[key] ?? "";

  const threshold = Number(get(SETTING_KEYS.approvalThreshold));
  const alertDays = get(SETTING_KEYS.expiryAlertDays)
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
  const recipients = get(SETTING_KEYS.digestRecipients)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    companyName: get(SETTING_KEYS.companyName) || DEFAULT_SETTINGS[SETTING_KEYS.companyName],
    approvalThreshold: Number.isFinite(threshold) && threshold >= 0 ? threshold : DEFAULT_APPROVAL_THRESHOLD,
    digestRecipients: recipients,
    expiryAlertDays: alertDays.length > 0 ? alertDays : [90, 60, 30, 7],
  };
}

export async function saveSettings(values: Partial<Record<keyof typeof SETTING_KEYS, string>>): Promise<void> {
  const entries = Object.entries(values);
  for (const [field, value] of entries) {
    if (value === undefined) continue;
    const key = SETTING_KEYS[field as keyof typeof SETTING_KEYS];
    await prisma.setting.upsert({
      where: { key },
      create: { key, value },
      update: { value },
    });
  }
}
