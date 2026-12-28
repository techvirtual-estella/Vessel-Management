import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { logAudit } from "./audit";
import { notifyAssignment } from "./notifications";
import { CERT_ATTENTION_DAYS, certCountdownLabel } from "./cert-status";
import { daysUntil, formatDate, toIsoDate } from "./dates";

/** Task.sourceType for auto-created certificate renewal to-dos. */
export const CERT_RENEWAL_TASK_SOURCE = "CERT_RENEWAL";

/** Stable dedupe key for one certificate renewal cycle: certificate + expiry date. */
export function certificateRenewalSourceRef(certId: string, expiryDate: Date | string): string {
  return `${certId}:${toIsoDate(expiryDate)}`;
}

/** Parse the certificate id out of a CERT_RENEWAL sourceRef. */
export function certificateIdFromSourceRef(sourceRef: string | null | undefined): string | null {
  if (!sourceRef) return null;
  const id = sourceRef.split(":")[0]?.trim();
  return id || null;
}

export type CertificateTaskSyncResult = {
  created: number;
  updated: number;
  closed: number;
};

type SyncOptions = {
  /** User who triggered the sync (certificate action); omit for scheduled/system runs. */
  actorId?: string | null;
};

/**
 * Synchronizes certificate renewal tasks in the Tasks matrix.
 *
 * - Creates one task per active certificate inside the 90-day attention window
 *   (EXPIRING_SOON, CRITICAL or EXPIRED), deduped by `CERT_RENEWAL` + certId:expiryDate.
 * - Keeps title, due date, vessel and assignee in sync with the certificate.
 * - Auto-closes open auto tasks once the certificate is renewed, archived or its
 *   expiry moves outside the attention window. Manually completed tasks stay done.
 * - Preserves task status, priority overrides and description edits on existing tasks.
 *
 * Safe to call repeatedly; failures are logged and never block the caller.
 */
export async function syncCertificateRenewalTasks(
  options: SyncOptions = {},
): Promise<CertificateTaskSyncResult> {
  const result: CertificateTaskSyncResult = { created: 0, updated: 0, closed: 0 };
  const actorId = options.actorId ?? null;

  try {
    const [certs, existingTasks] = await Promise.all([
      prisma.certificate.findMany({
        where: { lifecycle: "ACTIVE" },
        select: {
          id: true,
          vesselId: true,
          docType: true,
          certNumber: true,
          expiryDate: true,
          responsibleUserId: true,
          vessel: { select: { name: true } },
        },
        orderBy: { expiryDate: "asc" },
      }),
      prisma.task.findMany({
        where: { sourceType: CERT_RENEWAL_TASK_SOURCE },
        select: {
          id: true,
          title: true,
          vesselId: true,
          assigneeId: true,
          dueDate: true,
          status: true,
          sourceRef: true,
        },
      }),
    ]);

    const eligible = new Map<
      string,
      (typeof certs)[number] & { expiryIso: string; days: number }
    >();
    for (const cert of certs) {
      const days = daysUntil(cert.expiryDate);
      if (days > CERT_ATTENTION_DAYS) continue;
      const expiryIso = toIsoDate(cert.expiryDate);
      eligible.set(certificateRenewalSourceRef(cert.id, expiryIso), { ...cert, expiryIso, days });
    }

    const existingByRef = new Map<string, (typeof existingTasks)[number]>();
    for (const task of existingTasks) {
      if (task.sourceRef) existingByRef.set(task.sourceRef, task);
    }

    // Create or update renewal tasks for eligible active certificates.
    for (const [sourceRef, cert] of eligible) {
      const existing = existingByRef.get(sourceRef);
      const title = `Renew ${cert.docType} — ${cert.vessel.name}`;
      const assigneeId = cert.responsibleUserId ?? null;

      if (!existing) {
        let createdId: string;
        try {
          const created = await prisma.task.create({
            data: {
              title,
              description: `Auto-created from Certificate Vault: ${cert.docType} (Cert No. ${cert.certNumber}) expires ${formatDate(cert.expiryDate)} (${certCountdownLabel(cert.days)}). Renew before expiry; title, due date and owner stay in sync with the certificate.`,
              vesselId: cert.vesselId,
              createdById: null,
              assigneeId,
              dueDate: cert.expiryDate,
              status: "OPEN",
              sourceType: CERT_RENEWAL_TASK_SOURCE,
              sourceRef,
            },
            select: { id: true },
          });
          createdId = created.id;
        } catch (error) {
          // A concurrent sync created the same cycle first.
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") continue;
          throw error;
        }
        result.created += 1;
        await logAudit({
          userId: actorId,
          action: "TASK_AUTO_CREATED",
          tableName: "tasks",
          recordId: createdId,
          summary: `Auto-created certificate renewal task "${title}" (expires ${formatDate(cert.expiryDate)}, ${certCountdownLabel(cert.days)})`,
        });
        await notifyAssignment({
          assigneeId,
          actorId,
          entityType: "task",
          entityId: createdId,
          kind: "TASK",
          title: `Renewal task assigned: ${cert.docType}`,
          body: `${cert.vessel.name} · Cert No. ${cert.certNumber} · expires ${formatDate(cert.expiryDate)} (${certCountdownLabel(cert.days)})`,
          href: `/tasks?focus=${createdId}`,
        });
        continue;
      }

      // A manually completed renewal task stays done; a renewal/expiry edit creates
      // a new sourceRef for the new cycle instead of reopening the old task.
      if (existing.status === "DONE") continue;

      const existingDue = existing.dueDate ? toIsoDate(existing.dueDate) : "";
      const changed =
        existing.title !== title ||
        existing.vesselId !== cert.vesselId ||
        (existing.assigneeId ?? null) !== assigneeId ||
        existingDue !== cert.expiryIso;
      if (!changed) continue;

      await prisma.task.update({
        where: { id: existing.id },
        data: {
          title,
          vesselId: cert.vesselId,
          assigneeId,
          dueDate: cert.expiryDate,
        },
      });
      result.updated += 1;
      await logAudit({
        userId: actorId,
        action: "TASK_AUTO_UPDATED",
        tableName: "tasks",
        recordId: existing.id,
        summary: `Certificate renewal task "${title}" synced (expires ${formatDate(cert.expiryDate)})`,
      });
      await notifyAssignment({
        assigneeId,
        previousAssigneeId: existing.assigneeId,
        actorId,
        entityType: "task",
        entityId: existing.id,
        kind: "TASK",
        title: `Renewal task assigned: ${cert.docType}`,
        body: `${cert.vessel.name} · Cert No. ${cert.certNumber} · expires ${formatDate(cert.expiryDate)}`,
        href: `/tasks?focus=${existing.id}`,
      });
    }

    // Close open auto tasks whose certificate is renewed/archived or no longer due.
    for (const task of existingTasks) {
      if (task.status === "DONE") continue;
      if (task.sourceRef && eligible.has(task.sourceRef)) continue;
      await prisma.task.update({
        where: { id: task.id },
        data: { status: "DONE", completedAt: new Date() },
      });
      result.closed += 1;
      await logAudit({
        userId: actorId,
        action: "TASK_AUTO_CLOSED",
        tableName: "tasks",
        recordId: task.id,
        summary: `Auto-closed certificate renewal task "${task.title}" — certificate is no longer active or outside the ${CERT_ATTENTION_DAYS}-day renewal window`,
      });
    }
  } catch (error) {
    console.error("[certificate-tasks] sync failed", error);
  }

  return result;
}
