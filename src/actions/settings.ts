"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { ActionError, runAction, type ActionResult } from "@/lib/action-result";
import { fdString, isValidEmail } from "@/lib/form";
import { saveSettings } from "@/lib/settings";
import { runExpiryDigest } from "@/lib/digest";

export async function updateSettingsAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requirePermission("settings.manage");

    const companyName = fdString(fd, "companyName");
    if (companyName.length < 2) throw new ActionError("Enter the company / fleet name.");

    const thresholdRaw = fdString(fd, "approvalThreshold").replace(/[₱,\s]/g, "");
    const approvalThreshold = Number(thresholdRaw);
    if (!Number.isFinite(approvalThreshold) || approvalThreshold < 0) {
      throw new ActionError("Enter a valid approval threshold amount.");
    }

    const recipients = fdString(fd, "digestRecipients")
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const invalid = recipients.filter((e) => !isValidEmail(e));
    if (invalid.length > 0) throw new ActionError(`Invalid email address: ${invalid[0]}`);
    if (recipients.length === 0) throw new ActionError("Add at least one digest recipient.");

    const alertDays = fdString(fd, "expiryAlertDays")
      .split(/[,\s]+/)
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n > 0 && n <= 365);
    if (alertDays.length === 0) throw new ActionError("Enter at least one expiry alert day (e.g. 90, 60, 30, 7).");

    await saveSettings({
      companyName,
      approvalThreshold: String(Math.round(approvalThreshold * 100) / 100),
      digestRecipients: recipients.join(", "),
      expiryAlertDays: Array.from(new Set(alertDays)).sort((a, b) => b - a).join(", "),
    });
    await logAudit({
      userId: user.id,
      action: "SETTINGS_UPDATED",
      tableName: "settings",
      recordId: "portal",
      summary: `Portal settings updated (threshold ₱${approvalThreshold.toLocaleString("en-PH")}, ${recipients.length} digest recipient(s))`,
    });
    revalidatePath("/", "layout");
    return { message: "Settings saved." };
  });
}

export async function runDigestNowAction(): Promise<ActionResult<{ matchedCount: number }>> {
  return runAction(async () => {
    const user = await requirePermission("settings.manage");
    const result = await runExpiryDigest("manual", { id: user.id, name: user.name });
    await logAudit({
      userId: user.id,
      action: "DIGEST_RUN",
      tableName: "digest_runs",
      recordId: "expiry",
      summary: result.alreadyRan
        ? `Expiry digest already generated today — ${result.matchedCount} certificate(s) need attention`
        : `Expiry digest run manually — ${result.matchedCount} certificate(s) need attention`,
    });
    revalidatePath("/", "layout");
    return {
      message: result.alreadyRan
        ? `Today's expiry digest was already generated — ${result.matchedCount} certificate(s) need attention.`
        : `Digest written to logs/expiry-digest.log — ${result.matchedCount} certificate(s) need attention.`,
      data: { matchedCount: result.matchedCount },
    };
  });
}
