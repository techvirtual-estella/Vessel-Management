"use server";

import { revalidatePath } from "next/cache";
import type { PriorityLevel, TaskStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireActionUser, type SessionUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { logAudit } from "@/lib/audit";
import { ActionError, runAction, type ActionResult } from "@/lib/action-result";
import { fdOptionalString, fdString, isOneOf } from "@/lib/form";
import { DRILL_TYPES, DRILL_TYPE_META, TASK_STATUSES, TASK_STATUS_LABELS } from "@/lib/constants";
import { formatDate, formatDateTime, isValidDateOnly, parseDateOnly, todayIso } from "@/lib/dates";
import { normalizePriorityOverride } from "@/lib/priority";
import { notifyAssignment } from "@/lib/notifications";

type TaskOwner = { createdById: string | null; assigneeId: string | null; sourceType: string | null };

function canEditTask(user: SessionUser, task: TaskOwner): boolean {
  if (user.role === "SYSTEM_ADMIN") return true;
  if (task.createdById === user.id) return true;
  if (task.assigneeId === user.id) return true;
  // Auto-created certificate renewal tasks have no creator; certificate managers can maintain them.
  if (task.sourceType === "CERT_RENEWAL" && can(user.role, "certificates.manage")) return true;
  return false;
}

type ParsedTask = {
  title: string;
  description: string | null;
  vesselId: string | null;
  vesselName: string | null;
  assigneeId: string | null;
  dueDate: Date | null;
  urgencyOverride: PriorityLevel | null;
  importanceOverride: PriorityLevel | null;
};

async function parseTask(fd: FormData): Promise<ParsedTask> {
  const title = fdString(fd, "title");
  if (title.length < 3) throw new ActionError("Enter a task title (at least 3 characters).");
  if (title.length > 200) throw new ActionError("Task title is too long (max 200 characters).");

  const description = fdOptionalString(fd, "description");
  if (description && description.length > 2000) throw new ActionError("Description is too long (max 2000 characters).");

  const vesselId = fdOptionalString(fd, "vesselId");
  let vesselName: string | null = null;
  if (vesselId) {
    const vessel = await prisma.vessel.findUnique({ where: { id: vesselId }, select: { name: true } });
    if (!vessel) throw new ActionError("The selected vessel no longer exists.");
    vesselName = vessel.name;
  }

  const assigneeId = fdOptionalString(fd, "assigneeId");
  if (assigneeId) {
    const assignee = await prisma.user.findUnique({ where: { id: assigneeId }, select: { id: true, active: true } });
    if (!assignee) throw new ActionError("The selected assignee no longer exists.");
    if (!assignee.active) throw new ActionError("The selected assignee is deactivated.");
  }

  const dueRaw = fdOptionalString(fd, "dueDate");
  let dueDate: Date | null = null;
  if (dueRaw) {
    if (!isValidDateOnly(dueRaw)) throw new ActionError("Enter a valid due date.");
    dueDate = parseDateOnly(dueRaw);
  }

  return {
    title,
    description,
    vesselId,
    vesselName,
    assigneeId,
    dueDate,
    urgencyOverride: normalizePriorityOverride(fdString(fd, "urgencyOverride")) as PriorityLevel | null,
    importanceOverride: normalizePriorityOverride(fdString(fd, "importanceOverride")) as PriorityLevel | null,
  };
}

export async function createTaskAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requireActionUser();
    const parsed = await parseTask(fd);

    const created = await prisma.task.create({
      data: {
        title: parsed.title,
        description: parsed.description,
        vesselId: parsed.vesselId,
        createdById: user.id,
        assigneeId: parsed.assigneeId,
        dueDate: parsed.dueDate,
        urgencyOverride: parsed.urgencyOverride,
        importanceOverride: parsed.importanceOverride,
        status: "OPEN",
      },
    });

    await logAudit({
      userId: user.id,
      action: "TASK_CREATED",
      tableName: "tasks",
      recordId: created.id,
      summary: `Task "${parsed.title}" created${parsed.vesselName ? ` on ${parsed.vesselName}` : ""}${parsed.dueDate ? ` (due ${formatDate(parsed.dueDate)})` : ""}`,
    });

    await notifyAssignment({
      assigneeId: parsed.assigneeId,
      actorId: user.id,
      entityType: "task",
      entityId: created.id,
      kind: "TASK",
      title: `Task assigned: ${parsed.title}`,
      body: `${user.name} assigned this task to you${parsed.dueDate ? ` · due ${formatDate(parsed.dueDate)}` : ""}${parsed.vesselName ? ` · ${parsed.vesselName}` : ""}`,
      href: `/tasks?focus=${created.id}`,
    });

    revalidatePath("/", "layout");
    return { message: "Task created.", data: { id: created.id } };
  });
}

export async function updateTaskAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requireActionUser();
    const id = fdString(fd, "id");
    const existing = await prisma.task.findUnique({ where: { id } });
    if (!existing) throw new ActionError("Task not found.");
    if (!canEditTask(user, existing)) {
      throw new ActionError("Only the task creator, assignee, certificate manager (for renewal tasks) or a System Admin can edit this task.");
    }

    const parsed = await parseTask(fd);
    const statusRaw = fdString(fd, "status");
    const status = statusRaw ? statusRaw : existing.status;
    if (!isOneOf(status, TASK_STATUSES)) throw new ActionError("Invalid task status.");

    await prisma.task.update({
      where: { id },
      data: {
        title: parsed.title,
        description: parsed.description,
        vesselId: parsed.vesselId,
        assigneeId: parsed.assigneeId,
        dueDate: parsed.dueDate,
        urgencyOverride: parsed.urgencyOverride,
        importanceOverride: parsed.importanceOverride,
        status: status as TaskStatus,
        completedAt: status === "DONE" ? (existing.status === "DONE" ? existing.completedAt : new Date()) : null,
      },
    });

    const changes: string[] = [];
    if (existing.title !== parsed.title) changes.push("title");
    if ((existing.assigneeId ?? null) !== (parsed.assigneeId ?? null)) changes.push("assignee");
    if (formatDate(existing.dueDate) !== formatDate(parsed.dueDate)) changes.push("due date");
    if (existing.status !== status) changes.push(`status ${TASK_STATUS_LABELS[existing.status]} → ${TASK_STATUS_LABELS[status as TaskStatus]}`);
    if ((existing.urgencyOverride ?? null) !== parsed.urgencyOverride) changes.push("urgency override");
    if ((existing.importanceOverride ?? null) !== parsed.importanceOverride) changes.push("importance override");

    await logAudit({
      userId: user.id,
      action: "TASK_UPDATED",
      tableName: "tasks",
      recordId: id,
      summary: `Task "${parsed.title}" updated${changes.length ? `: ${changes.join("; ")}` : ""}`,
    });

    await notifyAssignment({
      assigneeId: parsed.assigneeId,
      previousAssigneeId: existing.assigneeId,
      actorId: user.id,
      entityType: "task",
      entityId: id,
      kind: "TASK",
      title: `Task assigned: ${parsed.title}`,
      body: `${user.name} assigned this task to you${parsed.dueDate ? ` · due ${formatDate(parsed.dueDate)}` : ""}${parsed.vesselName ? ` · ${parsed.vesselName}` : ""}`,
      href: `/tasks?focus=${id}`,
    });

    revalidatePath("/", "layout");
    return { message: "Task updated.", data: { id } };
  });
}

export async function setTaskStatusAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requireActionUser();
    const id = fdString(fd, "id");
    const status = fdString(fd, "status");
    if (!isOneOf(status, TASK_STATUSES)) throw new ActionError("Invalid task status.");
    const existing = await prisma.task.findUnique({ where: { id } });
    if (!existing) throw new ActionError("Task not found.");
    if (!canEditTask(user, existing)) {
      throw new ActionError("Only the task creator, assignee, certificate manager (for renewal tasks) or a System Admin can change this task.");
    }
    if (existing.status === status) throw new ActionError(`This task is already ${TASK_STATUS_LABELS[status]}.`);

    await prisma.task.update({
      where: { id },
      data: {
        status: status as TaskStatus,
        completedAt: status === "DONE" ? new Date() : null,
      },
    });
    await logAudit({
      userId: user.id,
      action: status === "DONE" ? "TASK_COMPLETED" : "TASK_STATUS_CHANGED",
      tableName: "tasks",
      recordId: id,
      summary: `Task "${existing.title}": ${TASK_STATUS_LABELS[existing.status]} → ${TASK_STATUS_LABELS[status]} (${formatDateTime(new Date())})`,
    });
    revalidatePath("/", "layout");
    return { message: `Task moved to ${TASK_STATUS_LABELS[status]}.`, data: { id } };
  });
}

export async function deleteTaskAction(id: string): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requireActionUser();
    const existing = await prisma.task.findUnique({ where: { id } });
    if (!existing) throw new ActionError("Task not found.");
    if (!canEditTask(user, existing)) {
      throw new ActionError("Only the task creator, assignee, certificate manager (for renewal tasks) or a System Admin can delete this task.");
    }
    await prisma.notification.deleteMany({ where: { entityType: "task", entityId: id } }).catch(() => undefined);
    await prisma.task.delete({ where: { id } });
    await logAudit({
      userId: user.id,
      action: "TASK_DELETED",
      tableName: "tasks",
      recordId: id,
      summary: `Task "${existing.title}" deleted`,
    });
    revalidatePath("/", "layout");
    return { message: "Task deleted.", data: { id } };
  });
}

/**
 * One-click conversion of a computed due drill into a standalone task.
 * Deduped by (vessel, drill type) through Task.sourceType/sourceRef.
 */
export async function convertDrillDueToTaskAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requireActionUser();
    const vesselId = fdString(fd, "vesselId");
    const drillType = fdString(fd, "drillType");
    const dueRaw = fdString(fd, "dueDate");
    if (!vesselId) throw new ActionError("Choose a vessel.");
    if (!isOneOf(drillType, DRILL_TYPES)) throw new ActionError("Choose a valid drill type.");
    if (!isValidDateOnly(dueRaw)) throw new ActionError("Enter a valid drill due date.");

    const vessel = await prisma.vessel.findUnique({ where: { id: vesselId }, select: { id: true, name: true } });
    if (!vessel) throw new ActionError("Vessel not found.");

    const sourceRef = `${vesselId}:${drillType}`;
    const existing = await prisma.task.findFirst({
      where: { sourceType: "DRILL_DUE", sourceRef },
      select: { id: true, title: true, status: true },
    });
    if (existing) {
      throw new ActionError(
        existing.status === "DONE"
          ? `A completed task already exists for this drill ("${existing.title}"). Reopen it from the Tasks page if another cycle is needed.`
          : `A task already exists for this drill ("${existing.title}") — open it on the Tasks page.`,
      );
    }

    const meta = DRILL_TYPE_META[drillType];
    const dueDate = parseDateOnly(dueRaw);
    const title = `${meta.label} due — ${vessel.name}`;
    const created = await prisma.task.create({
      data: {
        title,
        description: `Auto-created from the safety drill due list (due ${formatDate(dueDate)}${dueRaw < todayIso() ? ", overdue" : ""}). Assign an owner, set priority or adjust the due date as needed.`,
        vesselId,
        createdById: user.id,
        dueDate,
        status: "OPEN",
        sourceType: "DRILL_DUE",
        sourceRef,
      },
    });
    await logAudit({
      userId: user.id,
      action: "TASK_CREATED_FROM_DRILL",
      tableName: "tasks",
      recordId: created.id,
      summary: `Drill due item converted to task "${title}" (due ${formatDate(dueDate)})`,
    });
    revalidatePath("/", "layout");
    return { message: `Task created for ${vessel.name}: ${meta.label}.`, data: { id: created.id } };
  });
}
