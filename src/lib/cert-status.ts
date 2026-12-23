// Certificate expiry status rules from the build guide:
//   Green  (VALID)         > 90 days
//   Yellow (EXPIRING_SOON) 30 - 90 days
//   Orange (CRITICAL)      < 30 days
//   Red    (EXPIRED)       already past expiry

import type { CertStatusKey } from "./constants";
import { daysUntil } from "./dates";

// Shared thresholds: below 30 days is CRITICAL, up to 90 days is EXPIRING_SOON.
// The daily digest uses the same window so both views always agree.
export const CERT_CRITICAL_DAYS = 30;
export const CERT_ATTENTION_DAYS = 90;

export function getCertStatus(expiryDate: Date | string): { status: CertStatusKey; days: number } {
  const days = daysUntil(expiryDate);
  let status: CertStatusKey;
  if (days < 0) status = "EXPIRED";
  else if (days < CERT_CRITICAL_DAYS) status = "CRITICAL";
  else if (days <= CERT_ATTENTION_DAYS) status = "EXPIRING_SOON";
  else status = "VALID";
  return { status, days };
}

export function certCountdownLabel(days: number): string {
  if (days < 0) return `Expired ${Math.abs(days)}d ago`;
  if (days === 0) return "Expires today";
  return `${days} days left`;
}

export function certActionLabel(status: CertStatusKey): string {
  switch (status) {
    case "VALID":
      return "Valid — no action needed";
    case "EXPIRING_SOON":
      return "Expiring soon — start renewal";
    case "CRITICAL":
      return "Critical — renew immediately";
    case "EXPIRED":
      return "Expired — stop-gap / renew now";
  }
}
