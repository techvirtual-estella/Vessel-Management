"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { ActionError, runAction, type ActionResult } from "@/lib/action-result";
import { fdOptionalString, fdString, isValidEmail } from "@/lib/form";
import { saveSettings } from "@/lib/settings";
import { runExpiryDigest } from "@/lib/digest";
import { getMailConfig, sendMail } from "@/lib/mail";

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

export async function runDigestNowAction(): Promise<ActionResult<{ matchedCount: number; emailStatus: string }>> {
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
        : `Expiry digest run manually — ${result.matchedCount} certificate(s) need attention; email ${result.emailStatus.toLowerCase()}`,
    });
    revalidatePath("/", "layout");
    const delivery =
      result.emailStatus === "SENT"
        ? "Email sent to configured recipients and responsible users"
        : result.emailStatus === "FAILED"
          ? `Email delivery failed (${result.emailError ?? "SMTP error"}) — digest and in-app notifications were still saved`
          : "Email not configured — digest logged and in-app notifications created";
    return {
      message: result.alreadyRan
        ? `Today's expiry digest was already generated — ${result.matchedCount} certificate(s) need attention.`
        : `${delivery}. ${result.matchedCount} certificate(s) flagged, ${result.notifiedCount} in-app notification(s).`,
      data: { matchedCount: result.matchedCount, emailStatus: result.emailStatus },
    };
  });
}

export async function sendTestEmailAction(fd: FormData): Promise<ActionResult<{ to: string }>> {
  return runAction(async () => {
    const user = await requirePermission("settings.manage");
    const config = getMailConfig();
    if (!config.configured) {
      throw new ActionError(
        `Email not configured. Set ${config.missing.join(", ") || "SMTP_HOST and MAIL_FROM"} in .env and restart the app.`,
      );
    }
    const to = fdOptionalString(fd, "to") ?? user.email;
    if (!isValidEmail(to)) throw new ActionError("Enter a valid recipient email address.");
    const result = await sendMail({
      to,
      subject: "[VesselPortal] SMTP test email",
      text: `This is a test email from the Vessel Management Portal.\n\nSent to ${to} at ${new Date().toISOString()} after SMTP was configured.`,
    });
    if (result.status !== "SENT") {
      throw new ActionError(result.error ?? "SMTP test failed.");
    }
    await logAudit({
      userId: user.id,
      action: "TEST_EMAIL_SENT",
      tableName: "settings",
      recordId: "smtp",
      summary: `SMTP test email sent to ${to}`,
    });
    return { message: `Test email sent to ${to}.`, data: { to } };
  });
}
