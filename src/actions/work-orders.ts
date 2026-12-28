"use server";

import { revalidatePath } from "next/cache";
import type { PriorityLevel, Severity, WorkOrderStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { ActionError, runAction, type ActionResult } from "@/lib/action-result";
import { fdNumber, fdOptionalString, fdString, isOneOf } from "@/lib/form";
import { SEVERITIES, SEVERITY_LABELS } from "@/lib/constants";
import { formatPeso } from "@/lib/format";
import { nextWorkOrderNumber } from "@/lib/numbering";
import { normalizePriorityOverride } from "@/lib/priority";
import { notifyAssignment } from "@/lib/notifications";

type ParsedWorkOrder = {
  vesselId: string;
  vesselName: string;
  equipmentId: string | null;
  severity: Severity;
  description: string;
  costEstimate: number;
  downtimeHours: number;
  assignedToId: string | null;
  urgencyOverride: PriorityLevel | null;
  importanceOverride: PriorityLevel | null;
};

async function parseWorkOrder(fd: FormData): Promise<ParsedWorkOrder> {
  const vesselId = fdString(fd, "vesselId");
  const vessel = await prisma.vessel.findUnique({ where: { id: vesselId }, select: { id: true, name: true } });
  if (!vessel) throw new ActionError("Choose a vessel.");

  const equipmentId = fdOptionalString(fd, "equipmentId");
  if (equipmentId) {
    const equipment = await prisma.equipment.findUnique({ where: { id: equipmentId }, select: { vesselId: true } });
    if (!equipment) throw new ActionError("The selected equipment no longer exists.");
    if (equipment.vesselId !== vesselId) throw new ActionError("The selected equipment belongs to a different vessel.");
  }

  const severity = fdString(fd, "severity");
  if (!isOneOf(severity, SEVERITIES)) throw new ActionError("Choose a severity.");

  const description = fdString(fd, "description");
  if (description.length < 5) throw new ActionError("Describe the defect or repair needed.");
  if (description.length > 2000) throw new ActionError("Description is too long (max 2000 characters).");

  const costEstimate = fdNumber(fd, "costEstimate") ?? 0;
  if (costEstimate < 0) throw new ActionError("Cost estimate cannot be negative.");
  const downtimeHours = fdNumber(fd, "downtimeHours") ?? 0;
  if (downtimeHours < 0) throw new ActionError("Downtime hours cannot be negative.");

  const assignedToId = fdOptionalString(fd, "assignedToId");
  if (assignedToId) {
    const assignee = await prisma.user.findUnique({ where: { id: assignedToId }, select: { id: true } });
    if (!assignee) throw new ActionError("The selected assignee no longer exists.");
  }

  return {
    vesselId,
    vesselName: vessel.name,
    equipmentId,
    severity: severity as Severity,
    description,
    costEstimate: Math.round(costEstimate * 100) / 100,
    downtimeHours,
    assignedToId,
    urgencyOverride: normalizePriorityOverride(fdString(fd, "urgencyOverride")) as PriorityLevel | null,
    importanceOverride: normalizePriorityOverride(fdString(fd, "importanceOverride")) as PriorityLevel | null,
  };
}

export async function createWorkOrderAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("defects.manage");
    const parsed = await parseWorkOrder(fd);
    const woNumber = await nextWorkOrderNumber();

    const created = await prisma.defectWorkOrder.create({
      data: {
        woNumber,
        vesselId: parsed.vesselId,
        equipmentId: parsed.equipmentId,
        severity: parsed.severity,
        description: parsed.description,
        costEstimate: parsed.costEstimate,
        downtimeHours: parsed.downtimeHours,
        assignedToId: parsed.assignedToId,
        urgencyOverride: parsed.urgencyOverride,
        importanceOverride: parsed.importanceOverride,
        status: "REPORTED",
        reportedById: user.id,
      },
    });
    await logAudit({
      userId: user.id,
      action: "WORK_ORDER_CREATED",
      tableName: "defects_work_orders",
      recordId: created.id,
      summary: `${woNumber} reported on ${parsed.vesselName} (${SEVERITY_LABELS[parsed.severity]}): ${parsed.description.slice(0, 90)}`,
    });
    await notifyAssignment({
      assigneeId: parsed.assignedToId,
      actorId: user.id,
      entityType: "work_order",
      entityId: created.id,
      title: `Work order assigned: ${woNumber}`,
      body: `${parsed.vesselName} · ${SEVERITY_LABELS[parsed.severity]} · estimate ${formatPeso(parsed.costEstimate)}`,
      href: `/maintenance?focus=${created.id}`,
    });
    revalidatePath("/", "layout");
    return { message: `${woNumber} logged.`, data: { id: created.id } };
  });
}

export async function updateWorkOrderAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("defects.manage");
    const id = fdString(fd, "id");
    const existing = await prisma.defectWorkOrder.findUnique({ where: { id } });
    if (!existing) throw new ActionError("Work order not found.");
    if (existing.status !== "REPORTED" && existing.status !== "REJECTED") {
      throw new ActionError("Only work orders that are Reported or Rejected can be edited.");
    }

    const parsed = await parseWorkOrder(fd);
    await prisma.defectWorkOrder.update({
      where: { id },
      data: {
        vesselId: parsed.vesselId,
        equipmentId: parsed.equipmentId,
        severity: parsed.severity,
        description: parsed.description,
        costEstimate: parsed.costEstimate,
        downtimeHours: parsed.downtimeHours,
        assignedToId: parsed.assignedToId,
        urgencyOverride: parsed.urgencyOverride,
        importanceOverride: parsed.importanceOverride,
      },
    });
    await logAudit({
      userId: user.id,
      action: "WORK_ORDER_UPDATED",
      tableName: "defects_work_orders",
      recordId: id,
      summary: `${existing.woNumber} updated (estimate ${formatPeso(parsed.costEstimate)}, ${SEVERITY_LABELS[parsed.severity]})`,
    });
    await notifyAssignment({
      assigneeId: parsed.assignedToId,
      previousAssigneeId: existing.assignedToId,
      actorId: user.id,
      entityType: "work_order",
      entityId: id,
      title: `Work order assigned: ${existing.woNumber}`,
      body: `${parsed.vesselName} · ${SEVERITY_LABELS[parsed.severity]} · estimate ${formatPeso(parsed.costEstimate)}`,
      href: `/maintenance?focus=${id}`,
    });
    revalidatePath("/", "layout");
    return { message: `${existing.woNumber} updated.`, data: { id } };
  });
}

export async function submitWorkOrderAction(id: string): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("defects.manage");
    const existing = await prisma.defectWorkOrder.findUnique({ where: { id } });
    if (!existing) throw new ActionError("Work order not found.");
    if (existing.status !== "REPORTED" && existing.status !== "REJECTED") {
      throw new ActionError("Only Reported or Rejected work orders can be submitted for approval.");
    }
    if (Number(existing.costEstimate) <= 0) {
      throw new ActionError("Enter a cost estimate before submitting for approval.");
    }
    await prisma.defectWorkOrder.update({
      where: { id },
      data: {
        status: "PENDING_APPROVAL",
        submittedAt: new Date(),
        approvedById: null,
        approvedAt: null,
        approvalComment: null,
      },
    });
    await logAudit({
      userId: user.id,
      action: "WORK_ORDER_SUBMITTED",
      tableName: "defects_work_orders",
      recordId: id,
      summary: `${existing.woNumber} submitted for approval — estimate ${formatPeso(existing.costEstimate)}`,
    });
    revalidatePath("/", "layout");
    return { message: `${existing.woNumber} submitted for approval.`, data: { id } };
  });
}

export async function withdrawWorkOrderAction(id: string): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("defects.manage");
    const existing = await prisma.defectWorkOrder.findUnique({ where: { id } });
    if (!existing) throw new ActionError("Work order not found.");
    if (existing.status !== "PENDING_APPROVAL") throw new ActionError("Only work orders pending approval can be withdrawn.");
    await prisma.defectWorkOrder.update({
      where: { id },
      data: { status: "REPORTED", submittedAt: null },
    });
    await logAudit({
      userId: user.id,
      action: "WORK_ORDER_WITHDRAWN",
      tableName: "defects_work_orders",
      recordId: id,
      summary: `${existing.woNumber} withdrawn from approval`,
    });
    revalidatePath("/", "layout");
    return { message: `${existing.woNumber} withdrawn for editing.`, data: { id } };
  });
}

export async function decideWorkOrderAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("defects.approve");
    const id = fdString(fd, "id");
    const decision = fdString(fd, "decision");
    const comment = fdString(fd, "comment");
    const existing = await prisma.defectWorkOrder.findUnique({ where: { id } });
    if (!existing) throw new ActionError("Work order not found.");
    if (existing.status !== "PENDING_APPROVAL") {
      throw new ActionError("This work order is no longer awaiting approval. Refresh the page.");
    }
    if (decision !== "APPROVE" && decision !== "REJECT") throw new ActionError("Invalid decision.");
    if (decision === "REJECT" && comment.length < 3) {
      throw new ActionError("Add a short reason when rejecting a work order.");
    }

    const now = new Date();
    const nextStatus: WorkOrderStatus = decision === "APPROVE" ? "IN_PROGRESS" : "REJECTED";
    await prisma.defectWorkOrder.update({
      where: { id },
      data: {
        status: nextStatus,
        approvedById: user.id,
        approvedAt: now,
        approvalComment: comment || null,
        ...(decision === "APPROVE" ? { startedAt: now } : {}),
      },
    });
    await logAudit({
      userId: user.id,
      action: decision === "APPROVE" ? "WORK_ORDER_APPROVED" : "WORK_ORDER_REJECTED",
      tableName: "defects_work_orders",
      recordId: id,
      summary: `${existing.woNumber} ${decision === "APPROVE" ? "approved" : "rejected"} — ${formatPeso(existing.costEstimate)}${comment ? ` — "${comment}"` : ""}`,
    });
    revalidatePath("/", "layout");
    return {
      message:
        decision === "APPROVE"
          ? `${existing.woNumber} approved and moved to In Progress.`
          : `${existing.woNumber} rejected.`,
      data: { id },
    };
  });
}

export async function closeWorkOrderAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("defects.manage");
    const id = fdString(fd, "id");
    const existing = await prisma.defectWorkOrder.findUnique({ where: { id } });
    if (!existing) throw new ActionError("Work order not found.");
    if (existing.status !== "IN_PROGRESS") throw new ActionError("Only work orders In Progress can be closed.");

    const actualRaw = fdNumber(fd, "actualCost");
    const actualCost = actualRaw === null ? Number(existing.costEstimate) : actualRaw;
    if (actualCost < 0) throw new ActionError("Actual cost cannot be negative.");
    const downtimeRaw = fdNumber(fd, "downtimeHours");
    const downtimeHours = downtimeRaw === null ? Number(existing.downtimeHours) : downtimeRaw;
    if (downtimeHours < 0) throw new ActionError("Downtime hours cannot be negative.");
    const closureNotes = fdString(fd, "closureNotes");
    if (closureNotes.length < 3) throw new ActionError("Add closure notes describing the work completed.");

    await prisma.defectWorkOrder.update({
      where: { id },
      data: {
        status: "CLOSED",
        closedAt: new Date(),
        actualCost,
        downtimeHours,
        closureNotes,
      },
    });
    await logAudit({
      userId: user.id,
      action: "WORK_ORDER_CLOSED",
      tableName: "defects_work_orders",
      recordId: id,
      summary: `${existing.woNumber} closed — actual cost ${formatPeso(actualCost)} (estimate ${formatPeso(existing.costEstimate)})`,
    });
    revalidatePath("/", "layout");
    return { message: `${existing.woNumber} closed.`, data: { id } };
  });
}

export async function reopenWorkOrderAction(id: string): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("defects.manage");
    const existing = await prisma.defectWorkOrder.findUnique({ where: { id } });
    if (!existing) throw new ActionError("Work order not found.");
    if (existing.status !== "REJECTED") throw new ActionError("Only rejected work orders can be reopened.");
    await prisma.defectWorkOrder.update({
      where: { id },
      data: {
        status: "REPORTED",
        submittedAt: null,
        approvedById: null,
        approvedAt: null,
        approvalComment: null,
      },
    });
    await logAudit({
      userId: user.id,
      action: "WORK_ORDER_REOPENED",
      tableName: "defects_work_orders",
      recordId: id,
      summary: `${existing.woNumber} reopened for revision`,
    });
    revalidatePath("/", "layout");
    return { message: `${existing.woNumber} reopened.`, data: { id } };
  });
}
