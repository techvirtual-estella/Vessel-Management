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

export type DigestResult = {
  ranAt: Date;
  matchedCount: number;
  body: string;
  logFile: string;
  /** True when today's digest already existed and was returned instead of re-run. */
  alreadyRan: boolean;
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

/**
 * Builds the daily certificate expiry digest, appends it to LOG_DIR/expiry-digest.log
 * and stores the run in digest_runs so the Settings page can show the latest digest.
 *
 * One digest per portal day: DigestRun.runDate is unique, so repeat or concurrent
 * triggers return the day's existing digest instead of creating duplicates.
 *
 * Local-hosting mode is "log to file only": no email is sent. The recipient list
 * from Settings is printed in the digest header so delivery can be wired up later.
 */
export async function runExpiryDigest(
  trigger: "cron" | "manual",
  triggeredBy?: { id: string; name: string },
): Promise<DigestResult> {
  const settings = await getSettings();
  const now = new Date();
  const logDir = path.resolve(/*turbopackIgnore: true*/ process.env.LOG_DIR || "./logs");
  const logFile = path.join(logDir, "expiry-digest.log");
  const runDate = parseDateOnly(todayIso());

  // Daily lock: if a digest already exists for today, return it unchanged.
  const existing = await prisma.digestRun.findUnique({ where: { runDate } });
  if (existing) {
    return {
      ranAt: existing.ranAt,
      matchedCount: existing.matchedCount,
      body: existing.body,
      logFile,
      alreadyRan: true,
    };
  }

  // Same 90-day attention window as getCertStatus() (cert-status.ts), filtered in SQL.
  const attentionCutoff = parseDateOnly(addDaysIso(todayIso(), CERT_ATTENTION_DAYS));

  const [certs, overdueNcrs, pendingWos] = await Promise.all([
    prisma.certificate.findMany({
      where: { lifecycle: "ACTIVE", expiryDate: { lte: attentionCutoff } },
      include: { vessel: { select: { name: true } } },
      orderBy: { expiryDate: "asc" },
    }),
    prisma.auditNcr.findMany({
      where: { status: { in: ["OPEN", "IN_PROGRESS"] } },
      include: { vessel: { select: { name: true } } },
      orderBy: { dueDate: "asc" },
    }),
    prisma.defectWorkOrder.findMany({
      where: { status: "PENDING_APPROVAL" },
      include: { vessel: { select: { name: true } } },
      orderBy: { createdAt: "asc" },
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

  const overdue = overdueNcrs.filter((n) => daysUntil(n.dueDate) < 0);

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
  lines.push("Delivery  : log-to-file only — no email sent while the portal is hosted locally");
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
  lines.push("");
  lines.push(`-- End of digest --`);
  lines.push("");

  const body = lines.join("\n");

  try {
    const run = await prisma.digestRun.create({
      data: {
        runDate,
        trigger: trigger === "cron" ? "cron" : `manual${triggeredBy ? `: ${triggeredBy.name}` : ""}`,
        matchedCount: items.length,
        body,
      },
    });
    await mkdir(logDir, { recursive: true });
    await appendFile(logFile, body + "\n", "utf8");
    return { ranAt: run.ranAt, matchedCount: items.length, body, logFile, alreadyRan: false };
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
        };
      }
    }
    throw error;
  }
}
