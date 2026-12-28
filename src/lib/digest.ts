import "server-only";
import path from "node:path";
import { appendFile, mkdir } from "node:fs/promises";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { getSettings } from "./settings";
import { addDaysIso, APP_TZ, daysUntil, formatDate, formatNow, parseDateOnly, todayIso } from "./dates";
import { formatPeso } from "./format";
import { certCountdownLabel, CERT_ATTENTION_DAYS, CERT_CRITICAL_DAYS, getCertStatus } from "./cert-status";
import type { CertStatusKey } from "./constants";
import { getMailConfig, appUrl, sendMail, textToHtml, type MailDeliveryStatus } from "./mail";
import { createNotification } from "./notifications";
import { syncCertificateRenewalTasks } from "./certificate-tasks";

export type DigestResult = {
  ranAt: Date;
  matchedCount: number;
  body: string;
  logFile: string;
  /** True when today's digest already existed and was returned instead of re-run. */
  alreadyRan: boolean;
  emailStatus: MailDeliveryStatus;
  emailError: string | null;
  notifiedCount: number;
};

type DigestItem = {
  vesselName: string;
  docType: string;
  certNumber: string;
  expiryDate: Date;
  days: number;
  status: CertStatusKey;
};

type Bucket = { key: string; label: string; test: (item: DigestItem) => boolean };

type AssignedItem = {
  entityType: string;
  entityId: string;
  label: string;
  detail: string;
  href: string;
  overdue?: boolean;
};

type AssigneeSummary = {
  user: { id: string; name: string; email: string };
  items: AssignedItem[];
};

const BUCKETS: Bucket[] = [
  { key: "expired", label: "EXPIRED", test: ({ status }) => status === "EXPIRED" },
  { key: "d7", label: "0-7 DAYS LEFT — 7-day alert mark", test: ({ days }) => days >= 0 && days <= 7 },
  {
    key: "d30",
    label: `8-${CERT_CRITICAL_DAYS} DAYS LEFT — ${CERT_CRITICAL_DAYS}-day alert mark`,
    test: ({ days }) => days > 7 && days <= CERT_CRITICAL_DAYS,
  },
  { key: "d60", label: "31-60 DAYS LEFT — 60-day alert mark", test: ({ days }) => days > CERT_CRITICAL_DAYS && days <= 60 },
  {
    key: "d90",
    label: `61-${CERT_ATTENTION_DAYS} DAYS LEFT — ${CERT_ATTENTION_DAYS}-day alert mark`,
    test: ({ days }) => days > 60 && days <= CERT_ATTENTION_DAYS,
  },
];

function normalizeStatus(value: string): MailDeliveryStatus {
  return value === "SENT" || value === "FAILED" || value === "SKIPPED" ? value : "SKIPPED";
}

/**
 * Builds the daily digest, appends it to LOG_DIR/expiry-digest.log, stores the
 * run in digest_runs, creates in-app notifications for responsible users' items
 * and sends email via SMTP when configured (log-only fallback otherwise).
 *
 * One digest per portal day: DigestRun.runDate is unique, so repeat or
 * concurrent triggers return the day's existing digest instead of duplicates.
 */
export async function runExpiryDigest(
  trigger: "cron" | "manual",
  triggeredBy?: { id: string; name: string },
): Promise<DigestResult> {
  // Keep the Tasks matrix in sync with the 90-day certificate renewal window
  // even when today's digest already ran.
  await syncCertificateRenewalTasks({ actorId: triggeredBy?.id ?? null });
  const settings = await getSettings();
  const now = new Date();
  const logDir = path.resolve(/*turbopackIgnore: true*/ process.env.LOG_DIR || "./logs");
  const logFile = path.join(logDir, "expiry-digest.log");
  const runDate = parseDateOnly(todayIso());
  const today = todayIso();
  const mailConfig = getMailConfig();

  // Daily lock: if a digest already exists for today, return it unchanged.
  const existing = await prisma.digestRun.findUnique({ where: { runDate } });
  if (existing) {
    return {
      ranAt: existing.ranAt,
      matchedCount: existing.matchedCount,
      body: existing.body,
      logFile,
      alreadyRan: true,
      emailStatus: normalizeStatus(existing.emailStatus),
      emailError: existing.emailError,
      notifiedCount: existing.notifiedCount,
    };
  }

  // Same 90-day attention window as getCertStatus() (cert-status.ts), filtered in SQL.
  const attentionCutoff = parseDateOnly(addDaysIso(todayIso(), CERT_ATTENTION_DAYS));

  const [certs, openNcrs, pendingWos, assignedWos, assignedJobOrders, openTasks] = await Promise.all([
    prisma.certificate.findMany({
      where: { lifecycle: "ACTIVE", expiryDate: { lte: attentionCutoff } },
      include: {
        vessel: { select: { name: true } },
        responsibleUser: { select: { id: true, name: true, email: true } },
      },
      orderBy: { expiryDate: "asc" },
    }),
    prisma.auditNcr.findMany({
      where: { status: { in: ["OPEN", "IN_PROGRESS"] } },
      include: {
        vessel: { select: { name: true } },
        assignedTo: { select: { id: true, name: true, email: true } },
      },
      orderBy: { dueDate: "asc" },
    }),
    prisma.defectWorkOrder.findMany({
      where: { status: "PENDING_APPROVAL" },
      include: { vessel: { select: { name: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.defectWorkOrder.findMany({
      where: {
        assignedToId: { not: null },
        status: { in: ["REPORTED", "PENDING_APPROVAL", "IN_PROGRESS"] },
      },
      include: {
        vessel: { select: { name: true } },
        assignedTo: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.jobOrder.findMany({
      where: {
        assignedToId: { not: null },
        status: { in: ["PLANNED", "IN_PROGRESS"] },
        job: { status: { not: "CANCELLED" } },
      },
      include: {
        assignedTo: { select: { id: true, name: true, email: true } },
        job: {
          select: {
            jobNumber: true,
            plannedEndDate: true,
            vessel: { select: { name: true } },
          },
        },
      },
      orderBy: { endDate: "asc" },
    }),
    prisma.task.findMany({
      where: { assigneeId: { not: null }, status: { in: ["OPEN", "IN_PROGRESS"] } },
      include: {
        assignee: { select: { id: true, name: true, email: true } },
        vessel: { select: { name: true } },
      },
      orderBy: { dueDate: "asc" },
    }),
  ]);

  const items: DigestItem[] = certs.map((c) => {
    const { status, days } = getCertStatus(c.expiryDate);
    return {
      vesselName: c.vessel.name,
      docType: c.docType,
      certNumber: c.certNumber,
      expiryDate: c.expiryDate,
      days,
      status,
    };
  });

  const overdue = openNcrs.filter((n) => daysUntil(n.dueDate) < 0);

  // Build per-responsible-user summaries of the items they own.
  const summaries = new Map<string, AssigneeSummary>();
  const addAssigned = (
    user: { id: string; name: string; email: string } | null,
    item: AssignedItem,
  ) => {
    if (!user) return;
    let summary = summaries.get(user.id);
    if (!summary) {
      summary = { user, items: [] };
      summaries.set(user.id, summary);
    }
    summary.items.push(item);
  };

  for (const cert of certs) {
    if (!cert.responsibleUser) continue;
    const { days, status } = getCertStatus(cert.expiryDate);
    addAssigned(cert.responsibleUser, {
      entityType: "certificate",
      entityId: cert.id,
      label: `${cert.docType} — ${cert.vessel.name}`,
      detail: `Cert No. ${cert.certNumber} · expires ${formatDate(cert.expiryDate)} (${certCountdownLabel(days)} · ${status.replace("_", " ")})`,
      href: `/certificates?focus=${cert.id}`,
      overdue: status === "EXPIRED",
    });
  }
  for (const ncr of openNcrs) {
    if (!ncr.assignedTo) continue;
    const days = daysUntil(ncr.dueDate);
    addAssigned(ncr.assignedTo, {
      entityType: "ncr",
      entityId: ncr.id,
      label: `${ncr.ncrNumber} — ${ncr.vessel.name}`,
      detail: `${ncr.severity} · due ${formatDate(ncr.dueDate)} (${days < 0 ? `${Math.abs(days)} days overdue` : `${days} day(s) left`})`,
      href: `/audits?focus=${ncr.id}`,
      overdue: days < 0,
    });
  }
  for (const wo of assignedWos) {
    addAssigned(wo.assignedTo, {
      entityType: "work_order",
      entityId: wo.id,
      label: `${wo.woNumber} — ${wo.vessel.name}`,
      detail: `${wo.status.replace(/_/g, " ")} · ${wo.severity} · estimate ${formatPeso(wo.costEstimate)}`,
      href: `/maintenance?focus=${wo.id}`,
    });
  }
  for (const jo of assignedJobOrders) {
    addAssigned(jo.assignedTo, {
      entityType: "job_order",
      entityId: jo.id,
      label: `${jo.job.jobNumber} · ${jo.name} — ${jo.job.vessel.name}`,
      detail: `${jo.status.replace(/_/g, " ")} · ends ${formatDate(jo.endDate ?? jo.job.plannedEndDate)}`,
      href: `/drydock?focus=${jo.id}`,
    });
  }
  for (const task of openTasks) {
    addAssigned(task.assignee, {
      entityType: "task",
      entityId: task.id,
      label: task.title,
      detail: `${task.status.replace(/_/g, " ")}${task.dueDate ? ` · due ${formatDate(task.dueDate)}` : " · no due date"}${task.vessel ? ` · ${task.vessel.name}` : ""}`,
      href: `/tasks?focus=${task.id}`,
      overdue: task.dueDate ? daysUntil(task.dueDate) < 0 : false,
    });
  }

  const lines: string[] = [];
  const hr = "=".repeat(72);
  const thin = "-".repeat(72);
  lines.push(hr);
  lines.push("DAILY CERTIFICATE EXPIRY DIGEST");
  lines.push(`Generated : ${formatNow(now)} (${APP_TZ})`);
  lines.push(
    `Trigger   : ${trigger === "cron" ? "Scheduled daily job (08:00 AM)" : `Manual run${triggeredBy ? ` by ${triggeredBy.name}` : ""}`}`,
  );
  lines.push(`Recipients: ${settings.digestRecipients.join(", ") || "(none configured)"}`);
  lines.push(
    `Delivery  : ${
      mailConfig.configured
        ? `SMTP email (${mailConfig.host}:${mailConfig.port})`
        : "log-to-file only — Email not configured (set SMTP_HOST / MAIL_FROM in .env)"
    }`,
  );
  if (mailConfig.configured) {
    lines.push(
      `Assigned  : ${summaries.size} responsible user(s), ${Array.from(summaries.values()).reduce((sum, s) => sum + s.items.length, 0)} assigned item(s)`,
    );
  }
  lines.push(hr);
  lines.push("");

  const counts = BUCKETS.map((b) => items.filter((i) => b.test(i)).length);
  lines.push(
    `Certificate attention summary: ${items.length} active certificate(s) within ${CERT_ATTENTION_DAYS} days on ${new Set(items.map((i) => i.vesselName)).size} vessel(s).`,
  );
  lines.push(
    `  Expired: ${counts[0]} | 0-7 days: ${counts[1]} | 8-${CERT_CRITICAL_DAYS} days: ${counts[2]} | 31-60 days: ${counts[3]} | 61-${CERT_ATTENTION_DAYS} days: ${counts[4]}`,
  );
  lines.push("");

  if (items.length === 0) {
    lines.push(`No active certificates expire within the next ${CERT_ATTENTION_DAYS} days.`);
    lines.push("");
  }

  BUCKETS.forEach((bucket, index) => {
    lines.push(`[${bucket.label}]  (${counts[index]})`);
    const bucketItems = items.filter((i) => bucket.test(i));
    if (bucketItems.length === 0) {
      lines.push("  (none)");
    } else {
      for (const item of bucketItems) {
        lines.push(
          `  - ${item.vesselName} | ${item.docType} | Cert No. ${item.certNumber} | expires ${formatDate(item.expiryDate)} (${certCountdownLabel(item.days)})`,
        );
      }
    }
    lines.push("");
  });

  lines.push(thin);
  lines.push("OTHER OPERATIONAL EXCEPTIONS (for information)");
  lines.push(`  Overdue open NCRs: ${overdue.length}`);
  for (const ncr of overdue) {
    lines.push(
      `    - ${ncr.ncrNumber} | ${ncr.vessel.name} | ${ncr.auditType} | ${ncr.severity} | due ${formatDate(ncr.dueDate)} (${Math.abs(daysUntil(ncr.dueDate))} days overdue)`,
    );
  }
  const pendingTotal = pendingWos.reduce((sum, wo) => sum + Number(wo.costEstimate), 0);
  lines.push(
    `  Work orders awaiting approval: ${pendingWos.length}${pendingWos.length > 0 ? ` (total estimate ${formatPeso(pendingTotal)})` : ""}`,
  );
  for (const wo of pendingWos) {
    lines.push(`    - ${wo.woNumber} | ${wo.vessel.name} | ${wo.severity} | ${formatPeso(wo.costEstimate)}`);
  }
  if (assignedJobOrders.length > 0) {
    lines.push(`  Assigned drydock job orders still open: ${assignedJobOrders.length}`);
    for (const jo of assignedJobOrders) {
      lines.push(
        `    - ${jo.job.jobNumber} | ${jo.job.vessel.name} | ${jo.name} | ${jo.status} | ends ${formatDate(jo.endDate ?? jo.job.plannedEndDate)}`,
      );
    }
  }
  if (openTasks.length > 0) {
    lines.push(`  Open assigned to-do tasks: ${openTasks.length}`);
    for (const task of openTasks) {
      lines.push(
        `    - ${task.title} | ${task.assignee?.name ?? "?"} | ${task.status}${task.dueDate ? ` | due ${formatDate(task.dueDate)}` : ""}`,
      );
    }
  }
  lines.push("");
  lines.push(`-- End of digest --`);
  lines.push("");

  const body = lines.join("\n");

  let run;
  try {
    run = await prisma.digestRun.create({
      data: {
        runDate,
        trigger: trigger === "cron" ? "cron" : `manual${triggeredBy ? `: ${triggeredBy.name}` : ""}`,
        matchedCount: items.length,
        body,
        emailStatus: "SKIPPED",
      },
    });
  } catch (error) {
    // Another trigger created today's row first (unique runDate) — return it.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const winner = await prisma.digestRun.findUnique({ where: { runDate } });
      if (winner) {
        return {
          ranAt: winner.ranAt,
          matchedCount: winner.matchedCount,
          body: winner.body,
          logFile,
          alreadyRan: true,
          emailStatus: normalizeStatus(winner.emailStatus),
          emailError: winner.emailError,
          notifiedCount: winner.notifiedCount,
        };
      }
    }
    throw error;
  }

  // Log first so the digest is preserved even if notifications/email fail.
  try {
    await mkdir(logDir, { recursive: true });
    await appendFile(logFile, body + "\n", "utf8");
  } catch (error) {
    console.error("[digest] failed to append log file", error);
  }

  // In-app notifications: one per assigned item per person per day (deduped).
  let notifiedCount = 0;
  for (const summary of summaries.values()) {
    for (const item of summary.items) {
      const ok = await createNotification({
        userId: summary.user.id,
        kind: "DIGEST",
        title: `Daily digest: ${item.label}`,
        body: item.detail,
        href: item.href,
        entityType: item.entityType,
        entityId: item.entityId,
        dedupeKey: `digest:${item.entityType}:${item.entityId}:${today}`,
      });
      if (ok) notifiedCount += 1;
    }
  }

  // Email delivery (only when SMTP is configured). Failures never discard the digest.
  let emailStatus: MailDeliveryStatus = "SKIPPED";
  let emailError: string | null = null;

  if (mailConfig.configured) {
    const results: Array<{ to: string; status: MailDeliveryStatus; error: string | null }> = [];
    const fullResult = await sendMail({
      to: settings.digestRecipients,
      subject: `[${settings.companyName}] Daily certificate expiry digest — ${formatDate(runDate)}`,
      text: body,
      html: textToHtml(body, `${items.length} certificate(s) need attention`),
    });
    results.push({ to: settings.digestRecipients.join(", "), status: fullResult.status, error: fullResult.error });

    for (const summary of summaries.values()) {
      if (summary.items.length === 0) continue;
      const summaryLines = [
        `Daily VesselPortal digest — items assigned to ${summary.user.name}`,
        `${formatDate(runDate)} (${APP_TZ})`,
        "",
        ...summary.items.map((item) => `- [${item.entityType.replace("_", " ")}] ${item.label}\n  ${item.detail}\n  ${appUrl(item.href)}`),
        "",
        "Open the portal to review and update these items.",
      ];
      const text = summaryLines.join("\n");
      const result = await sendMail({
        to: summary.user.email,
        subject: `[${settings.companyName}] ${summary.items.length} assigned item(s) in today's digest`,
        text,
        html: textToHtml(text, `${summary.items.length} assigned item(s) need your attention`),
      });
      results.push({ to: summary.user.email, status: result.status, error: result.error });
    }

    const failed = results.filter((r) => r.status === "FAILED");
    const sent = results.filter((r) => r.status === "SENT");
    if (failed.length > 0) {
      emailStatus = "FAILED";
      emailError = failed
        .map((f) => `${f.to}: ${f.error ?? "send failed"}`)
        .join("; ")
        .slice(0, 800);
      // If some emails went out, still treat the run as failed so the UI shows the issue.
    } else if (sent.length > 0) {
      emailStatus = "SENT";
    } else {
      emailStatus = "SKIPPED";
      const skipped = results.find((r) => r.status === "SKIPPED");
      emailError = skipped?.error ?? null;
    }
  } else {
    emailError = "Email not configured";
  }

  try {
    await prisma.digestRun.update({
      where: { id: run.id },
      data: { emailStatus, emailError, notifiedCount },
    });
  } catch (error) {
    console.error("[digest] failed to store delivery status", error);
  }

  return {
    ranAt: run.ranAt,
    matchedCount: items.length,
    body,
    logFile,
    alreadyRan: false,
    emailStatus,
    emailError,
    notifiedCount,
  };
}
