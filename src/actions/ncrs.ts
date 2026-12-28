"use server";

import { revalidatePath } from "next/cache";
import type { AuditType, NcrStatus, PriorityLevel, Severity } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { ActionError, runAction, type ActionResult } from "@/lib/action-result";
import { fdFile, fdOptionalString, fdString, isOneOf } from "@/lib/form";
import {
  AUDIT_TYPES,
  AUDIT_TYPE_LABELS,
  NCR_STATUSES,
  NCR_STATUS_LABELS,
  SEVERITIES,
  SEVERITY_LABELS,
} from "@/lib/constants";
import { formatDate, isValidDateOnly, parseDateOnly } from "@/lib/dates";
import { nextNcrNumber } from "@/lib/numbering";
import { removeStoredBytes, storeUpload } from "@/lib/storage";
import { normalizePriorityOverride } from "@/lib/priority";
import { notifyAssignment } from "@/lib/notifications";

type ParsedNcr = {
  vesselId: string;
  vesselName: string;
  auditType: AuditType;
  finding: string;
  severity: Severity;
  assignedToId: string | null;
  dueDate: Date;
  rootCause: string | null;
  correctiveAction: string | null;
  urgencyOverride: PriorityLevel | null;
  importanceOverride: PriorityLevel | null;
};

async function parseNcr(fd: FormData): Promise<ParsedNcr> {
  const vesselId = fdString(fd, "vesselId");
  const vessel = await prisma.vessel.findUnique({ where: { id: vesselId }, select: { id: true, name: true } });
  if (!vessel) throw new ActionError("Choose a vessel.");

  const auditType = fdString(fd, "auditType");
  if (!isOneOf(auditType, AUDIT_TYPES)) throw new ActionError("Choose an audit type.");

  const finding = fdString(fd, "finding");
  if (finding.length < 5) throw new ActionError("Describe the audit finding.");
  if (finding.length > 3000) throw new ActionError("Finding is too long (max 3000 characters).");

  const severity = fdString(fd, "severity");
  if (!isOneOf(severity, SEVERITIES)) throw new ActionError("Choose a severity.");

  const assignedToId = fdOptionalString(fd, "assignedToId");
  if (assignedToId) {
    const assignee = await prisma.user.findUnique({ where: { id: assignedToId }, select: { id: true } });
    if (!assignee) throw new ActionError("The selected assignee no longer exists.");
  }

  const dueRaw = fdString(fd, "dueDate");
  if (!isValidDateOnly(dueRaw)) throw new ActionError("Enter a valid target closure date.");

  return {
    vesselId,
    vesselName: vessel.name,
    auditType: auditType as AuditType,
    finding,
    severity: severity as Severity,
    assignedToId,
    dueDate: parseDateOnly(dueRaw),
    rootCause: fdOptionalString(fd, "rootCause"),
    correctiveAction: fdOptionalString(fd, "correctiveAction"),
    urgencyOverride: normalizePriorityOverride(fdString(fd, "urgencyOverride")) as PriorityLevel | null,
    importanceOverride: normalizePriorityOverride(fdString(fd, "importanceOverride")) as PriorityLevel | null,
  };
}

export async function createNcrAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("audits.manage");
    const parsed = await parseNcr(fd);
    const ncrNumber = await nextNcrNumber();

    const created = await prisma.auditNcr.create({
      data: {
        ncrNumber,
        vesselId: parsed.vesselId,
        auditType: parsed.auditType,
        finding: parsed.finding,
        severity: parsed.severity,
        assignedToId: parsed.assignedToId,
        dueDate: parsed.dueDate,
        rootCause: parsed.rootCause,
        correctiveAction: parsed.correctiveAction,
        urgencyOverride: parsed.urgencyOverride,
        importanceOverride: parsed.importanceOverride,
        status: "OPEN",
      },
    });
    await logAudit({
      userId: user.id,
      action: "NCR_CREATED",
      tableName: "audits_ncrs",
      recordId: created.id,
      summary: `${ncrNumber} raised on ${parsed.vesselName} (${AUDIT_TYPE_LABELS[parsed.auditType]}, ${SEVERITY_LABELS[parsed.severity]}): ${parsed.finding.slice(0, 90)}`,
    });
    await notifyAssignment({
      assigneeId: parsed.assignedToId,
      actorId: user.id,
      entityType: "ncr",
      entityId: created.id,
      title: `NCR assigned: ${ncrNumber}`,
      body: `${parsed.vesselName} · ${SEVERITY_LABELS[parsed.severity]} · due ${formatDate(parsed.dueDate)}`,
      href: `/audits?focus=${created.id}`,
    });
    revalidatePath("/", "layout");
    return { message: `${ncrNumber} logged.`, data: { id: created.id } };
  });
}

export async function updateNcrAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("audits.manage");
    const id = fdString(fd, "id");
    const existing = await prisma.auditNcr.findUnique({ where: { id } });
    if (!existing) throw new ActionError("NCR not found.");
    const parsed = await parseNcr(fd);

    await prisma.auditNcr.update({
      where: { id },
      data: {
        vesselId: parsed.vesselId,
        auditType: parsed.auditType,
        finding: parsed.finding,
        severity: parsed.severity,
        assignedToId: parsed.assignedToId,
        dueDate: parsed.dueDate,
        rootCause: parsed.rootCause,
        correctiveAction: parsed.correctiveAction,
        urgencyOverride: parsed.urgencyOverride,
        importanceOverride: parsed.importanceOverride,
      },
    });
    await logAudit({
      userId: user.id,
      action: "NCR_UPDATED",
      tableName: "audits_ncrs",
      recordId: id,
      summary: `${existing.ncrNumber} updated (${SEVERITY_LABELS[parsed.severity]}, due ${formatDate(parsed.dueDate)})`,
    });
    await notifyAssignment({
      assigneeId: parsed.assignedToId,
      previousAssigneeId: existing.assignedToId,
      actorId: user.id,
      entityType: "ncr",
      entityId: id,
      title: `NCR assigned: ${existing.ncrNumber}`,
      body: `${parsed.vesselName} · ${SEVERITY_LABELS[parsed.severity]} · due ${formatDate(parsed.dueDate)}`,
      href: `/audits?focus=${id}`,
    });
    revalidatePath("/", "layout");
    return { message: `${existing.ncrNumber} updated.`, data: { id } };
  });
}

export async function setNcrStatusAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("audits.manage");
    const id = fdString(fd, "id");
    const status = fdString(fd, "status");
    const closureNotes = fdString(fd, "closureNotes");
    if (!isOneOf(status, NCR_STATUSES)) throw new ActionError("Invalid NCR status.");

    const existing = await prisma.auditNcr.findUnique({ where: { id } });
    if (!existing) throw new ActionError("NCR not found.");
    if (existing.status === status) throw new ActionError(`This NCR is already ${NCR_STATUS_LABELS[status]}.`);

    if (status === "CLOSED") {
      if (closureNotes.length < 3) {
        throw new ActionError("Add closure notes describing the corrective action and verification.");
      }
      await prisma.auditNcr.update({
        where: { id },
        data: { status: "CLOSED", closureNotes, closedAt: new Date(), closedById: user.id },
      });
      await logAudit({
        userId: user.id,
        action: "NCR_CLOSED",
        tableName: "audits_ncrs",
        recordId: id,
        summary: `${existing.ncrNumber} closed — ${closureNotes.slice(0, 100)}`,
      });
      revalidatePath("/", "layout");
      return { message: `${existing.ncrNumber} closed.`, data: { id } };
    }

    await prisma.auditNcr.update({
      where: { id },
      data: { status: status as NcrStatus, closureNotes: null, closedAt: null, closedById: null },
    });
    await logAudit({
      userId: user.id,
      action: "NCR_STATUS_CHANGED",
      tableName: "audits_ncrs",
      recordId: id,
      summary: `${existing.ncrNumber}: ${NCR_STATUS_LABELS[existing.status]} → ${NCR_STATUS_LABELS[status]}`,
    });
    revalidatePath("/", "layout");
    return { message: `${existing.ncrNumber} moved to ${NCR_STATUS_LABELS[status]}.`, data: { id } };
  });
}

export async function uploadNcrEvidenceAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("audits.manage");
    const ncrId = fdString(fd, "ncrId");
    const caption = fdOptionalString(fd, "caption");
    const file = fdFile(fd, "file");
    if (!file) throw new ActionError("Choose a photo or PDF to attach as evidence.");

    const ncr = await prisma.auditNcr.findUnique({ where: { id: ncrId }, select: { id: true, ncrNumber: true } });
    if (!ncr) throw new ActionError("NCR not found.");

    const stored = await storeUpload(file, "evidence", user.id);
    const evidence = await prisma.ncrEvidence.create({
      data: { ncrId, fileId: stored.id, caption },
    });
    await logAudit({
      userId: user.id,
      action: "NCR_EVIDENCE_UPLOADED",
      tableName: "audits_ncrs",
      recordId: ncrId,
      summary: `${ncr.ncrNumber}: evidence "${stored.originalName}" attached${caption ? ` — ${caption}` : ""}`,
    });
    revalidatePath("/", "layout");
    return { message: "Evidence attached.", data: { id: evidence.id } };
  });
}

export async function deleteNcrEvidenceAction(evidenceId: string): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("audits.manage");
    const evidence = await prisma.ncrEvidence.findUnique({
      where: { id: evidenceId },
      include: { file: true, ncr: { select: { ncrNumber: true } } },
    });
    if (!evidence) throw new ActionError("Evidence not found.");

    await prisma.ncrEvidence.delete({ where: { id: evidenceId } });
    const remaining = await prisma.ncrEvidence.count({ where: { fileId: evidence.fileId } });
    if (remaining === 0) {
      await removeStoredBytes(evidence.file.storageKey);
      await prisma.storedFile.delete({ where: { id: evidence.fileId } }).catch(() => undefined);
    }
    await logAudit({
      userId: user.id,
      action: "NCR_EVIDENCE_REMOVED",
      tableName: "audits_ncrs",
      recordId: evidence.ncrId,
      summary: `${evidence.ncr.ncrNumber}: evidence "${evidence.file.originalName}" removed`,
    });
    revalidatePath("/", "layout");
    return { message: "Evidence removed.", data: { id: evidenceId } };
  });
}
