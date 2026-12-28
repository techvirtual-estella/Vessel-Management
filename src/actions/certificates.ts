"use server";

import { revalidatePath } from "next/cache";
import type { CertificateLifecycle, PriorityLevel } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { ActionError, runAction, type ActionResult } from "@/lib/action-result";
import { fdFile, fdOptionalString, fdString, isOneOf } from "@/lib/form";
import { formatDate, isValidDateOnly, parseDateOnly } from "@/lib/dates";
import { CERT_DOC_TYPES } from "@/lib/constants";
import { storeUpload } from "@/lib/storage";
import { normalizePriorityOverride } from "@/lib/priority";
import { notifyAssignment } from "@/lib/notifications";
import { syncCertificateRenewalTasks } from "@/lib/certificate-tasks";

async function parseCertFields(fd: FormData) {
  const certNumber = fdString(fd, "certNumber");
  if (!certNumber) throw new ActionError("Certificate number is required.");
  if (certNumber.length > 80) throw new ActionError("Certificate number is too long.");
  const issueRaw = fdString(fd, "issueDate");
  const expiryRaw = fdString(fd, "expiryDate");
  if (!isValidDateOnly(issueRaw)) throw new ActionError("Enter a valid issue date.");
  if (!isValidDateOnly(expiryRaw)) throw new ActionError("Enter a valid expiry date.");
  if (expiryRaw < issueRaw) throw new ActionError("Expiry date cannot be earlier than the issue date.");

  const responsibleUserId = fdOptionalString(fd, "responsibleUserId");
  if (responsibleUserId) {
    const responsible = await prisma.user.findUnique({ where: { id: responsibleUserId }, select: { id: true } });
    if (!responsible) throw new ActionError("The selected responsible user no longer exists.");
  }

  return {
    certNumber,
    issueDate: parseDateOnly(issueRaw),
    expiryDate: parseDateOnly(expiryRaw),
    notes: fdOptionalString(fd, "notes"),
    responsibleUserId,
    urgencyOverride: normalizePriorityOverride(fdString(fd, "urgencyOverride")) as PriorityLevel | null,
    importanceOverride: normalizePriorityOverride(fdString(fd, "importanceOverride")) as PriorityLevel | null,
  };
}

/** Registers a brand-new certificate for a vessel + document type. */
export async function createCertificateAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("certificates.manage");

    const vesselId = fdString(fd, "vesselId");
    const vessel = await prisma.vessel.findUnique({ where: { id: vesselId } });
    if (!vessel) throw new ActionError("Choose a vessel.");
    const docType = fdString(fd, "docType");
    if (!isOneOf(docType, CERT_DOC_TYPES)) throw new ActionError("Choose a valid document type.");

    const fields = await parseCertFields(fd);
    const file = fdFile(fd, "file");
    if (!file) throw new ActionError("Attach the signed certificate PDF.");

    const active = await prisma.certificate.findFirst({
      where: { vesselId, docType, lifecycle: "ACTIVE" },
      select: { id: true },
    });
    if (active) {
      throw new ActionError(
        "This vessel already has an active certificate of this type. Use Renew / Replace so the old version is archived.",
      );
    }

    const stored = await storeUpload(file, "certificate", user.id);

    // Version lookup + insert in one transaction; the unique
    // (vesselId, docType, version) index is the final guard against races.
    const { created, version } = await prisma.$transaction(async (tx) => {
      const activeNow = await tx.certificate.findFirst({
        where: { vesselId, docType, lifecycle: "ACTIVE" },
        select: { id: true },
      });
      if (activeNow) {
        throw new ActionError(
          "This vessel already has an active certificate of this type. Use Renew / Replace so the old version is archived.",
        );
      }
      const latest = await tx.certificate.findFirst({
        where: { vesselId, docType },
        orderBy: { version: "desc" },
        select: { id: true, version: true },
      });
      const nextVersion = latest ? latest.version + 1 : 1;
      const row = await tx.certificate.create({
        data: {
          vesselId,
          docType,
          certNumber: fields.certNumber,
          issueDate: fields.issueDate,
          expiryDate: fields.expiryDate,
          notes: fields.notes,
          version: nextVersion,
          lifecycle: "ACTIVE",
          fileId: stored.id,
          replacesId: latest?.id ?? null,
          responsibleUserId: fields.responsibleUserId,
          urgencyOverride: fields.urgencyOverride,
          importanceOverride: fields.importanceOverride,
        },
      });
      return { created: row, version: nextVersion };
    });

    await logAudit({
      userId: user.id,
      action: "CERTIFICATE_CREATED",
      tableName: "certificates",
      recordId: created.id,
      summary: `${vessel.name} — ${docType} v${version} added (expires ${formatDate(fields.expiryDate)})`,
    });
    await notifyAssignment({
      assigneeId: fields.responsibleUserId,
      actorId: user.id,
      entityType: "certificate",
      entityId: created.id,
      title: `Certificate assigned: ${docType}`,
      body: `${vessel.name} · Cert No. ${fields.certNumber} · expires ${formatDate(fields.expiryDate)}`,
      href: `/certificates?focus=${created.id}`,
    });
    await syncCertificateRenewalTasks({ actorId: user.id });
    revalidatePath("/", "layout");
    return { message: `${docType} added for ${vessel.name}.`, data: { id: created.id } };
  });
}

/** Renews / replaces the active certificate: new version becomes active, old one is archived (never deleted). */
export async function renewCertificateAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("certificates.manage");
    const certId = fdString(fd, "certId");
    const old = await prisma.certificate.findUnique({
      where: { id: certId },
      include: { vessel: { select: { name: true } } },
    });
    if (!old) throw new ActionError("Certificate not found.");
    if (old.lifecycle !== "ACTIVE") throw new ActionError("Only an active certificate can be renewed.");

    const fields = await parseCertFields(fd);
    const responsibleUserId = fd.has("responsibleUserId") ? fields.responsibleUserId : old.responsibleUserId;
    const urgencyOverride = fd.has("urgencyOverride") ? fields.urgencyOverride : old.urgencyOverride;
    const importanceOverride = fd.has("importanceOverride") ? fields.importanceOverride : old.importanceOverride;
    const file = fdFile(fd, "file");
    if (!file) throw new ActionError("Attach the signed renewed certificate PDF.");

    const stored = await storeUpload(file, "certificate", user.id);
    const now = new Date();
    const nextVersion = old.version + 1;

    const created = await prisma.$transaction(async (tx) => {
      await tx.certificate.update({
        where: { id: old.id },
        data: { lifecycle: "ARCHIVED" as CertificateLifecycle, archivedAt: now, archivedById: user.id },
      });
      return tx.certificate.create({
        data: {
          vesselId: old.vesselId,
          docType: old.docType,
          certNumber: fields.certNumber,
          issueDate: fields.issueDate,
          expiryDate: fields.expiryDate,
          notes: fields.notes,
          version: nextVersion,
          lifecycle: "ACTIVE",
          fileId: stored.id,
          replacesId: old.id,
          responsibleUserId,
          urgencyOverride,
          importanceOverride,
        },
      });
    });

    await logAudit({
      userId: user.id,
      action: "CERTIFICATE_RENEWED",
      tableName: "certificates",
      recordId: created.id,
      summary: `${old.vessel.name} — ${old.docType}: v${old.version} (expired ${formatDate(old.expiryDate)}) archived → v${nextVersion} active (expires ${formatDate(fields.expiryDate)})`,
    });
    await notifyAssignment({
      assigneeId: responsibleUserId,
      previousAssigneeId: old.responsibleUserId,
      actorId: user.id,
      entityType: "certificate",
      entityId: created.id,
      title: `Certificate assigned: ${old.docType}`,
      body: `${old.vessel.name} · Cert No. ${fields.certNumber} · expires ${formatDate(fields.expiryDate)}`,
      href: `/certificates?focus=${created.id}`,
    });
    await syncCertificateRenewalTasks({ actorId: user.id });
    revalidatePath("/", "layout");
    return {
      message: `${old.docType} renewed — v${nextVersion} is now active.`,
      data: { id: created.id },
    };
  });
}

/** Edits certificate metadata (number, dates, notes). Files are replaced through Renew. */
export async function updateCertificateAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("certificates.manage");
    const id = fdString(fd, "id");
    const existing = await prisma.certificate.findUnique({
      where: { id },
      include: { vessel: { select: { name: true } } },
    });
    if (!existing) throw new ActionError("Certificate not found.");

    const fields = await parseCertFields(fd);
    await prisma.certificate.update({
      where: { id },
      data: {
        certNumber: fields.certNumber,
        issueDate: fields.issueDate,
        expiryDate: fields.expiryDate,
        notes: fields.notes,
        responsibleUserId: fields.responsibleUserId,
        urgencyOverride: fields.urgencyOverride,
        importanceOverride: fields.importanceOverride,
      },
    });

    const changes: string[] = [];
    if (existing.certNumber !== fields.certNumber) changes.push(`number ${existing.certNumber} → ${fields.certNumber}`);
    if (formatDate(existing.expiryDate) !== formatDate(fields.expiryDate)) {
      changes.push(`expiry ${formatDate(existing.expiryDate)} → ${formatDate(fields.expiryDate)}`);
    }
    if (formatDate(existing.issueDate) !== formatDate(fields.issueDate)) {
      changes.push(`issue ${formatDate(existing.issueDate)} → ${formatDate(fields.issueDate)}`);
    }
    if ((existing.responsibleUserId ?? null) !== (fields.responsibleUserId ?? null)) changes.push("responsible owner changed");

    await logAudit({
      userId: user.id,
      action: "CERTIFICATE_UPDATED",
      tableName: "certificates",
      recordId: id,
      summary: `${existing.vessel.name} — ${existing.docType} v${existing.version} edited${changes.length ? `: ${changes.join("; ")}` : ""}`,
    });
    await notifyAssignment({
      assigneeId: fields.responsibleUserId,
      previousAssigneeId: existing.responsibleUserId,
      actorId: user.id,
      entityType: "certificate",
      entityId: id,
      title: `Certificate assigned: ${existing.docType}`,
      body: `${existing.vessel.name} · Cert No. ${fields.certNumber} · expires ${formatDate(fields.expiryDate)}`,
      href: `/certificates?focus=${id}`,
    });
    await syncCertificateRenewalTasks({ actorId: user.id });
    revalidatePath("/", "layout");
    return { message: "Certificate details updated.", data: { id } };
  });
}

/** Archives a certificate (removed from active expiry tracking, kept forever in history). */
export async function archiveCertificateAction(certId: string): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("certificates.manage");
    const existing = await prisma.certificate.findUnique({
      where: { id: certId },
      include: { vessel: { select: { name: true } } },
    });
    if (!existing) throw new ActionError("Certificate not found.");
    if (existing.lifecycle === "ARCHIVED") throw new ActionError("This certificate is already archived.");

    await prisma.certificate.update({
      where: { id: certId },
      data: { lifecycle: "ARCHIVED", archivedAt: new Date(), archivedById: user.id },
    });
    await logAudit({
      userId: user.id,
      action: "CERTIFICATE_ARCHIVED",
      tableName: "certificates",
      recordId: certId,
      summary: `${existing.vessel.name} — ${existing.docType} v${existing.version} archived (no longer tracked as active)`,
    });
    await syncCertificateRenewalTasks({ actorId: user.id });
    revalidatePath("/", "layout");
    return { message: `${existing.docType} archived. The file and history are preserved.`, data: { id: certId } };
  });
}
