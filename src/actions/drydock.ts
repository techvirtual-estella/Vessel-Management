"use server";

import { revalidatePath } from "next/cache";
import type { DrydockStatus, JobOrderStatus, Prisma, PriorityLevel, Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { ActionError, runAction, type ActionResult } from "@/lib/action-result";
import { fdNumber, fdOptionalString, fdString, isOneOf } from "@/lib/form";
import {
  DRYDOCK_STATUSES,
  DRYDOCK_STATUS_LABELS,
  JOB_ORDER_STATUSES,
  JOB_ORDER_STATUS_LABELS,
} from "@/lib/constants";
import { formatDate, isValidDateOnly, parseDateOnly, todayIso } from "@/lib/dates";
import { formatPeso } from "@/lib/format";
import { nextDrydockNumber } from "@/lib/numbering";
import { normalizePriorityOverride } from "@/lib/priority";
import { notifyAssignment } from "@/lib/notifications";

type VesselStatusChange = { from: string; to: string } | null;

/**
 * Fleet Manager authority: only the Fleet Manager or a System Admin may move a
 * running vessel into dry-dock by setting a job's status to IN_PROGRESS.
 */
function canStartDrydock(role: Role): boolean {
  return role === "FLEET_MANAGER" || role === "SYSTEM_ADMIN";
}

/**
 * The Drydock Superintendent is the existing TECHNICAL_SUPERINTENDENT role
 * (plus System Admin, who can access everything).
 */
function canReviewPlan(role: Role): boolean {
  return role === "TECHNICAL_SUPERINTENDENT" || role === "SYSTEM_ADMIN";
}

function parseDrydock(fd: FormData) {
  const vesselId = fdString(fd, "vesselId");
  if (!vesselId) throw new ActionError("Choose a vessel.");

  const yard = fdString(fd, "yard");
  if (!yard) throw new ActionError("Enter the shipyard or drydock facility.");
  if (yard.length > 160) throw new ActionError("Shipyard name is too long (max 160 characters).");

  const scope = fdString(fd, "scope");
  if (!scope) throw new ActionError("Describe the drydock scope of work.");

  const statusRaw = fdString(fd, "status");
  if (!isOneOf(statusRaw, DRYDOCK_STATUSES)) throw new ActionError("Choose a valid drydock status.");
  const status = statusRaw as DrydockStatus;

  const plannedStartRaw = fdString(fd, "plannedStartDate");
  const plannedEndRaw = fdString(fd, "plannedEndDate");
  if (!isValidDateOnly(plannedStartRaw) || !isValidDateOnly(plannedEndRaw)) {
    throw new ActionError("Enter valid planned start and end dates.");
  }
  if (plannedEndRaw < plannedStartRaw) {
    throw new ActionError("Planned end date cannot be before the planned start date.");
  }

  const actualStartRaw = fdString(fd, "actualStartDate");
  const actualEndRaw = fdString(fd, "actualEndDate");
  if (actualStartRaw && !isValidDateOnly(actualStartRaw)) throw new ActionError("Enter a valid actual start date.");
  if (actualEndRaw && !isValidDateOnly(actualEndRaw)) throw new ActionError("Enter a valid actual end date.");
  if (!actualStartRaw && actualEndRaw) {
    throw new ActionError("Record the actual start date before the actual end date.");
  }
  if (actualStartRaw && actualEndRaw && actualEndRaw < actualStartRaw) {
    throw new ActionError("Actual end date cannot be before the actual start date.");
  }
  if (status === "IN_PROGRESS" && !actualStartRaw) {
    throw new ActionError("In-progress jobs need an actual start date.");
  }
  if (status === "COMPLETED" && (!actualStartRaw || !actualEndRaw)) {
    throw new ActionError("Completed jobs need both an actual start date and an actual end date.");
  }

  return {
    vesselId,
    yard,
    scope,
    status,
    plannedStartDate: parseDateOnly(plannedStartRaw),
    plannedEndDate: parseDateOnly(plannedEndRaw),
    actualStartDate: actualStartRaw ? parseDateOnly(actualStartRaw) : null,
    actualEndDate: actualEndRaw ? parseDateOnly(actualEndRaw) : null,
    notes: fdOptionalString(fd, "notes"),
  };
}

/**
 * Keeps the linked OPEX DRYDOCK entry in sync with the job's summed actual
 * cost across its job orders. A positive total has exactly one linked
 * FuelOpexLog (DRYDOCK); a zero/empty total removes the linked entry.
 */
async function syncDrydockOpex(
  tx: Prisma.TransactionClient,
  job: {
    jobId: string;
    jobNumber: string;
    vesselId: string;
    yard: string;
    scope: string;
    actualStartDate: Date | null;
    actualEndDate: Date | null;
    plannedEndDate: Date;
    opexLogId: string | null;
  },
  userId: string,
): Promise<string | null> {
  const sums = await tx.jobOrder.aggregate({
    where: { jobId: job.jobId },
    _sum: { actualCost: true },
  });
  const actualTotal = sums._sum.actualCost !== null ? Number(sums._sum.actualCost) : 0;

  if (actualTotal <= 0) {
    if (job.opexLogId) {
      await tx.fuelOpexLog.deleteMany({ where: { id: job.opexLogId } });
    }
    return null;
  }

  const data = {
    vesselId: job.vesselId,
    entryDate: job.actualEndDate ?? job.actualStartDate ?? job.plannedEndDate,
    category: "DRYDOCK" as const,
    amount: actualTotal,
    liters: null,
    notes: `Drydock ${job.jobNumber} — ${job.yard}: ${job.scope}`.slice(0, 500),
  };

  if (job.opexLogId) {
    const existing = await tx.fuelOpexLog.findUnique({ where: { id: job.opexLogId }, select: { id: true } });
    if (existing) {
      await tx.fuelOpexLog.update({ where: { id: existing.id }, data });
      return existing.id;
    }
  }

  const created = await tx.fuelOpexLog.create({
    data: { ...data, createdById: userId },
    select: { id: true },
  });
  return created.id;
}

/**
 * Vessel status integration: an in-progress job puts the vessel into DRYDOCK;
 * when no in-progress job remains the vessel returns to IN_SERVICE.
 */
async function applyVesselStatus(
  tx: Prisma.TransactionClient,
  vesselId: string,
  jobStatus: DrydockStatus,
  jobId: string,
): Promise<VesselStatusChange> {
  const vessel = await tx.vessel.findUnique({ where: { id: vesselId }, select: { id: true, status: true } });
  if (!vessel) return null;

  if (jobStatus === "IN_PROGRESS") {
    if (vessel.status === "DRYDOCK") return null;
    await tx.vessel.update({ where: { id: vesselId }, data: { status: "DRYDOCK" } });
    return { from: vessel.status, to: "DRYDOCK" };
  }

  if (vessel.status === "DRYDOCK") {
    const otherActive = await tx.drydockJob.count({
      where: { vesselId, status: "IN_PROGRESS", id: { not: jobId } },
    });
    if (otherActive === 0) {
      await tx.vessel.update({ where: { id: vesselId }, data: { status: "IN_SERVICE" } });
      return { from: vessel.status, to: "IN_SERVICE" };
    }
  }
  return null;
}

export async function saveDrydockAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("drydock.manage");
    const id = fdString(fd, "id");
    const parsed = parseDrydock(fd);
    const vessel = await prisma.vessel.findUnique({
      where: { id: parsed.vesselId },
      select: { id: true, name: true },
    });
    if (!vessel) throw new ActionError("Choose a vessel.");

    const summary = `${vessel.name} — ${parsed.yard}, ${formatDate(parsed.plannedStartDate)} → ${formatDate(parsed.plannedEndDate)} (${DRYDOCK_STATUS_LABELS[parsed.status]})`;

    if (id) {
      const existing = await prisma.drydockJob.findUnique({
        where: { id },
        select: {
          id: true,
          jobNumber: true,
          opexLogId: true,
          vesselId: true,
          yard: true,
          scope: true,
          plannedStartDate: true,
          plannedEndDate: true,
          notes: true,
          status: true,
          planStatus: true,
          releasedAt: true,
          vessel: { select: { name: true } },
        },
      });
      if (!existing) throw new ActionError("Drydock job not found.");
      if (existing.releasedAt) {
        throw new ActionError("This drydock job has been released into Drydock History and is read-only.");
      }
      if (parsed.status === "IN_PROGRESS" && existing.status !== "IN_PROGRESS" && !canStartDrydock(user.role)) {
        throw new ActionError(
          "Only a Fleet Manager or System Admin can move a vessel into drydock (set the job to In Progress).",
        );
      }

      // Plan fields: vessel, shipyard, scope, planned window and notes.
      const planDetailsChanged =
        existing.vesselId !== parsed.vesselId ||
        existing.yard !== parsed.yard ||
        existing.scope !== parsed.scope ||
        existing.plannedStartDate.getTime() !== parsed.plannedStartDate.getTime() ||
        existing.plannedEndDate.getTime() !== parsed.plannedEndDate.getTime() ||
        (existing.notes ?? null) !== (parsed.notes ?? null);

      if (existing.planStatus === "APPROVED" && planDetailsChanged) {
        throw new ActionError(
          "This pre-drydock plan is approved and locked. Choose Revise plan to start a revision — the revised plan needs Drydock Superintendent approval again before it replaces the approved plan. Status and actual dates can still be updated.",
        );
      }

      // Revision footprint: edits after a revision request move the plan to REVISED; plan edits made
      // while awaiting review keep the plan SUBMITTED but are stamped so the reviewer sees what changed.
      const underRevision = existing.planStatus === "REVISION_REQUIRED" || existing.planStatus === "REVISED";
      const editedWhileSubmitted = existing.planStatus === "SUBMITTED" && planDetailsChanged;
      const revisionData = underRevision
        ? { planStatus: "REVISED" as const, revisedAt: new Date(), revisedById: user.id }
        : editedWhileSubmitted
          ? { revisedAt: new Date(), revisedById: user.id }
          : {};

      const { vesselChange, previousVesselChange } = await prisma.$transaction(async (tx) => {
        // If the job moved to another vessel, release the previous vessel first.
        const previousVesselChange =
          existing.vesselId !== parsed.vesselId
            ? await applyVesselStatus(tx, existing.vesselId, "CANCELLED", id)
            : null;
        await tx.drydockJob.update({
          where: { id },
          data: { ...parsed, ...revisionData },
        });
        const opexLogId = await syncDrydockOpex(
          tx,
          {
            jobId: id,
            jobNumber: existing.jobNumber,
            vesselId: parsed.vesselId,
            yard: parsed.yard,
            scope: parsed.scope,
            actualStartDate: parsed.actualStartDate,
            actualEndDate: parsed.actualEndDate,
            plannedEndDate: parsed.plannedEndDate,
            opexLogId: existing.opexLogId,
          },
          user.id,
        );
        if (opexLogId !== existing.opexLogId) {
          await tx.drydockJob.update({ where: { id }, data: { opexLogId } });
        }
        const change = await applyVesselStatus(tx, parsed.vesselId, parsed.status, id);
        return { vesselChange: change, previousVesselChange };
      });

      await logAudit({
        userId: user.id,
        action: "DRYDOCK_UPDATED",
        tableName: "drydock_jobs",
        recordId: id,
        summary: `Updated ${existing.jobNumber}: ${summary}${
          underRevision ? " (revised after review)" : editedWhileSubmitted ? " (plan edited while awaiting review)" : ""
        }`,
      });
      if (previousVesselChange) {
        await logAudit({
          userId: user.id,
          action: "VESSEL_STATUS_CHANGED",
          tableName: "vessels",
          recordId: existing.vesselId,
          summary: `${existing.vessel.name} status ${previousVesselChange.from} → ${previousVesselChange.to} (drydock ${existing.jobNumber} reassigned)`,
        });
      }
      if (vesselChange) {
        await logAudit({
          userId: user.id,
          action: "VESSEL_STATUS_CHANGED",
          tableName: "vessels",
          recordId: parsed.vesselId,
          summary: `${vessel.name} status ${vesselChange.from} → ${vesselChange.to} (drydock ${existing.jobNumber})`,
        });
      }
      revalidatePath("/", "layout");
      return { message: `Drydock job ${existing.jobNumber} updated.`, data: { id } };
    }

    if (parsed.status === "IN_PROGRESS" && !canStartDrydock(user.role)) {
      throw new ActionError(
        "Only a Fleet Manager or System Admin can move a vessel into drydock (set the job to In Progress).",
      );
    }

    const jobNumber = await nextDrydockNumber();
    const { job, vesselChange } = await prisma.$transaction(async (tx) => {
      const created = await tx.drydockJob.create({
        data: { jobNumber, ...parsed, createdById: user.id, planStatus: "DRAFT" },
        select: { id: true },
      });
      const change = await applyVesselStatus(tx, parsed.vesselId, parsed.status, created.id);
      return { job: created, vesselChange: change };
    });

    await logAudit({
      userId: user.id,
      action: "DRYDOCK_CREATED",
      tableName: "drydock_jobs",
      recordId: job.id,
      summary: `Scheduled ${jobNumber}: ${summary} — pre-drydock plan starts as Draft`,
    });
    if (vesselChange) {
      await logAudit({
        userId: user.id,
        action: "VESSEL_STATUS_CHANGED",
        tableName: "vessels",
        recordId: parsed.vesselId,
        summary: `${vessel.name} status ${vesselChange.from} → ${vesselChange.to} (drydock ${jobNumber})`,
      });
    }
    revalidatePath("/", "layout");
    return { message: `Drydock job ${jobNumber} saved. Add job orders to build the pre-drydock plan.`, data: { id: job.id } };
  });
}

export async function deleteDrydockAction(id: string): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("drydock.manage");
    const existing = await prisma.drydockJob.findUnique({
      where: { id },
      include: { vessel: { select: { name: true } } },
    });
    if (!existing) throw new ActionError("Drydock job not found.");
    if (existing.releasedAt) {
      throw new ActionError("Released drydock jobs are archived in Drydock History and cannot be deleted.");
    }
    if (existing.planStatus === "SUBMITTED") {
      throw new ActionError("This plan is awaiting review and cannot be deleted.");
    }

    const vesselChange = await prisma.$transaction(async (tx) => {
      if (existing.opexLogId) {
        await tx.fuelOpexLog.deleteMany({ where: { id: existing.opexLogId } });
      }
      await tx.drydockJob.delete({ where: { id } });
      return applyVesselStatus(tx, existing.vesselId, "CANCELLED", id);
    });

    await logAudit({
      userId: user.id,
      action: "DRYDOCK_DELETED",
      tableName: "drydock_jobs",
      recordId: id,
      summary: `Deleted ${existing.jobNumber}: ${existing.vessel.name} — ${existing.yard} (${formatDate(existing.plannedStartDate)} → ${formatDate(existing.plannedEndDate)})`,
    });
    if (vesselChange) {
      await logAudit({
        userId: user.id,
        action: "VESSEL_STATUS_CHANGED",
        tableName: "vessels",
        recordId: existing.vesselId,
        summary: `${existing.vessel.name} status ${vesselChange.from} → ${vesselChange.to} (drydock ${existing.jobNumber} removed)`,
      });
    }
    revalidatePath("/", "layout");
    return { message: `Drydock job ${existing.jobNumber} deleted.`, data: { id } };
  });
}

// ---------------------------------------------------------------------------
// Pre-drydock plan workflow: submit → review (approve / request revision)
// ---------------------------------------------------------------------------

export async function submitDrydockPlanAction(id: string): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("drydock.manage");
    const job = await prisma.drydockJob.findUnique({
      where: { id },
      select: {
        id: true,
        jobNumber: true,
        planStatus: true,
        releasedAt: true,
        revisionCount: true,
        vessel: { select: { name: true } },
        _count: { select: { jobOrders: { where: { status: { not: "CANCELLED" } } } } },
      },
    });
    if (!job) throw new ActionError("Drydock job not found.");
    if (job.releasedAt) throw new ActionError("This drydock job has been released and is read-only.");
    if (job.planStatus === "SUBMITTED") {
      throw new ActionError("This plan has already been submitted and is awaiting review.");
    }
    if (job.planStatus === "APPROVED") {
      throw new ActionError("This pre-drydock plan has already been approved.");
    }
    if (job._count.jobOrders === 0) {
      throw new ActionError("Add at least one job order before submitting the pre-drydock plan.");
    }

    await prisma.drydockJob.update({
      where: { id },
      data: { planStatus: "SUBMITTED", submittedAt: new Date(), submittedById: user.id },
    });

    await logAudit({
      userId: user.id,
      action: "DRYDOCK_PLAN_SUBMITTED",
      tableName: "drydock_jobs",
      recordId: id,
      summary: `Submitted pre-drydock plan ${job.jobNumber} (${job.vessel.name}) for Drydock Superintendent review${
        job.planStatus === "REVISED" || job.revisionCount > 0 ? ` — revision ${Math.max(job.revisionCount, 1)}` : ""
      }`,
    });
    revalidatePath("/", "layout");
    return { message: `Pre-drydock plan ${job.jobNumber} submitted for Drydock Superintendent review.`, data: { id } };
  });
}

export async function reviewDrydockPlanAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("drydock.manage");
    if (!canReviewPlan(user.role)) {
      throw new ActionError(
        "Only the Drydock Superintendent (Technical Superintendent) or a System Admin can review the pre-drydock plan.",
      );
    }
    const id = fdString(fd, "id");
    const decision = fdString(fd, "decision");
    if (decision !== "approve" && decision !== "revise") throw new ActionError("Choose Approve or Request revision.");
    const comments = fdOptionalString(fd, "comments");
    if (decision === "revise" && !comments) {
      throw new ActionError("Add a comment explaining what the planner needs to revise.");
    }
    if (comments && comments.length > 1000) throw new ActionError("Review comments are too long (max 1000 characters).");

    const job = await prisma.drydockJob.findUnique({
      where: { id },
      select: {
        id: true,
        jobNumber: true,
        planStatus: true,
        releasedAt: true,
        vessel: { select: { name: true } },
      },
    });
    if (!job) throw new ActionError("Drydock job not found.");
    if (job.releasedAt) throw new ActionError("This drydock job has been released and is read-only.");
    if (job.planStatus !== "SUBMITTED") throw new ActionError("Only a submitted plan can be reviewed.");

    const now = new Date();
    if (decision === "approve") {
      await prisma.$transaction(async (tx) => {
        await tx.jobOrder.updateMany({ where: { jobId: id }, data: { revisedAt: null } });
        await tx.drydockJob.update({
          where: { id },
          data: {
            planStatus: "APPROVED",
            reviewedAt: now,
            reviewedById: user.id,
            reviewComments: comments,
          },
        });
      });
      await logAudit({
        userId: user.id,
        action: "DRYDOCK_PLAN_APPROVED",
        tableName: "drydock_jobs",
        recordId: id,
        summary: `Approved pre-drydock plan ${job.jobNumber} (${job.vessel.name})${comments ? ` — ${comments}` : ""}`,
      });
      revalidatePath("/", "layout");
      return { message: `Pre-drydock plan ${job.jobNumber} approved.`, data: { id } };
    }

    await prisma.$transaction(async (tx) => {
      await tx.jobOrder.updateMany({ where: { jobId: id }, data: { revisedAt: null } });
      await tx.drydockJob.update({
        where: { id },
        data: {
          planStatus: "REVISION_REQUIRED",
          reviewedAt: now,
          reviewedById: user.id,
          reviewComments: comments,
          revisionCount: { increment: 1 },
          revisedAt: null,
          revisedById: null,
        },
      });
    });
    await logAudit({
      userId: user.id,
      action: "DRYDOCK_PLAN_REVISION_REQUESTED",
      tableName: "drydock_jobs",
      recordId: id,
      summary: `Requested revision of pre-drydock plan ${job.jobNumber} (${job.vessel.name}) — ${comments}`,
    });
    revalidatePath("/", "layout");
    return { message: `Revision requested for ${job.jobNumber}; the planner can now update the plan.`, data: { id } };
  });
}

/**
 * Post-approval revision: an approved plan is locked, so Fleet Manager, System
 * Admin or the Superintendent starts a revision first. The plan becomes REVISED
 * (editable) and must be resubmitted and approved again before the revision
 * replaces the previously approved plan.
 */
export async function startDrydockPlanRevisionAction(id: string): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("drydock.manage");
    const job = await prisma.drydockJob.findUnique({
      where: { id },
      select: {
        id: true,
        jobNumber: true,
        planStatus: true,
        releasedAt: true,
        revisionCount: true,
        vessel: { select: { name: true } },
      },
    });
    if (!job) throw new ActionError("Drydock job not found.");
    if (job.releasedAt) throw new ActionError("This drydock job has been released and is read-only.");
    if (job.planStatus !== "APPROVED") {
      throw new ActionError("Only an approved pre-drydock plan can be revised.");
    }

    const now = new Date();
    const nextRevision = job.revisionCount + 1;
    await prisma.$transaction(async (tx) => {
      // A fresh revision round: pending amber tags from earlier rounds are cleared.
      await tx.jobOrder.updateMany({ where: { jobId: id }, data: { revisedAt: null } });
      await tx.drydockJob.update({
        where: { id },
        data: {
          planStatus: "REVISED",
          revisionCount: { increment: 1 },
          revisedAt: now,
          revisedById: user.id,
          reviewedAt: null,
          reviewedById: null,
          reviewComments: null,
          submittedAt: null,
          submittedById: null,
        },
      });
    });

    await logAudit({
      userId: user.id,
      action: "DRYDOCK_PLAN_REVISION_STARTED",
      tableName: "drydock_jobs",
      recordId: id,
      summary: `Started revision ${nextRevision} of approved pre-drydock plan ${job.jobNumber} (${job.vessel.name}) — needs Drydock Superintendent approval again`,
    });
    revalidatePath("/", "layout");
    return {
      message: `Revision ${nextRevision} started for ${job.jobNumber} — edit the job orders and plan details, then resubmit for Drydock Superintendent approval.`,
      data: { id },
    };
  });
}

// ---------------------------------------------------------------------------
// Job orders — planned repair work items, sequenced by repair order
// ---------------------------------------------------------------------------

async function parseJobOrderPlan(fd: FormData) {
  const name = fdString(fd, "name");
  if (!name) throw new ActionError("Enter the job order name.");
  if (name.length > 200) throw new ActionError("Job order name is too long (max 200 characters).");

  const sequence = fdNumber(fd, "sequence");
  if (sequence === null || !Number.isInteger(sequence) || sequence < 1 || sequence > 999) {
    throw new ActionError("Enter a repair order number (a whole number, 1 or higher).");
  }

  const estimatedCost = fdNumber(fd, "estimatedCost");
  if (estimatedCost === null || estimatedCost < 0) {
    throw new ActionError("Enter an estimated cost for the job order (zero is allowed).");
  }

  const contractor = fdOptionalString(fd, "contractor");
  if (contractor && contractor.length > 120) {
    throw new ActionError("Contractor name is too long (max 120 characters).");
  }

  // Per-order planned window; both blank means the order inherits the job's planned window.
  const startRaw = fdString(fd, "startDate");
  const endRaw = fdString(fd, "endDate");
  if ((startRaw && !isValidDateOnly(startRaw)) || (endRaw && !isValidDateOnly(endRaw))) {
    throw new ActionError("Enter valid start and end dates for the job order.");
  }
  if (Boolean(startRaw) !== Boolean(endRaw)) {
    throw new ActionError(
      "Enter both the start and end date for the job order, or leave both blank to use the drydock job's window.",
    );
  }
  if (startRaw && endRaw && endRaw < startRaw) {
    throw new ActionError("Job order end date cannot be before its start date.");
  }

  const description = fdOptionalString(fd, "description");
  if (description && description.length > 2000) {
    throw new ActionError("Job order description is too long (max 2000 characters).");
  }
  const notes = fdOptionalString(fd, "notes");
  if (notes && notes.length > 1000) throw new ActionError("Notes are too long (max 1000 characters).");

  const assignedToId = fdOptionalString(fd, "assignedToId");
  if (assignedToId) {
    const assignee = await prisma.user.findUnique({ where: { id: assignedToId }, select: { id: true } });
    if (!assignee) throw new ActionError("The selected assignee no longer exists.");
  }

  return {
    name,
    sequence,
    estimatedCost: Math.round(estimatedCost * 100) / 100,
    contractor,
    startDate: startRaw ? parseDateOnly(startRaw) : null,
    endDate: endRaw ? parseDateOnly(endRaw) : null,
    description,
    notes,
    assignedToId,
    urgencyOverride: normalizePriorityOverride(fdString(fd, "urgencyOverride")) as PriorityLevel | null,
    importanceOverride: normalizePriorityOverride(fdString(fd, "importanceOverride")) as PriorityLevel | null,
  };
}

function parseJobOrderActual(fd: FormData) {
  const statusRaw = fdString(fd, "status");
  if (!isOneOf(statusRaw, JOB_ORDER_STATUSES)) throw new ActionError("Choose a valid job order status.");
  const status = statusRaw as JobOrderStatus;

  const actualRaw = fdNumber(fd, "actualCost");
  if (actualRaw !== null && actualRaw < 0) throw new ActionError("Actual cost cannot be negative.");

  // Progress tracking: manual entry in the actual drydock chart.
  const daysSpentRaw = fdNumber(fd, "daysSpent");
  if (daysSpentRaw !== null && (!Number.isInteger(daysSpentRaw) || daysSpentRaw < 0 || daysSpentRaw > 3650)) {
    throw new ActionError("Enter days spent as a whole number (0 or higher).");
  }
  const percentRaw = fdNumber(fd, "percentDone");
  const percentDone = percentRaw === null ? 0 : percentRaw;
  if (!Number.isInteger(percentDone) || percentDone < 0 || percentDone > 100) {
    throw new ActionError("Enter % done as a whole number from 0 to 100.");
  }

  const notes = fdOptionalString(fd, "notes");
  if (notes && notes.length > 1000) throw new ActionError("Notes are too long (max 1000 characters).");

  return {
    status,
    actualCost: actualRaw === null ? null : Math.round(actualRaw * 100) / 100,
    daysSpent: daysSpentRaw,
    percentDone,
    notes,
  };
}

export async function saveJobOrderAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("drydock.manage");
    const jobId = fdString(fd, "jobId");
    if (!jobId) throw new ActionError("Choose a drydock job.");
    const orderId = fdString(fd, "id");
    const mode = fdString(fd, "mode") === "actual" ? "actual" : "plan";

    const job = await prisma.drydockJob.findUnique({
      where: { id: jobId },
      select: {
        id: true,
        jobNumber: true,
        planStatus: true,
        releasedAt: true,
        vesselId: true,
        yard: true,
        scope: true,
        plannedEndDate: true,
        actualStartDate: true,
        actualEndDate: true,
        opexLogId: true,
        vessel: { select: { name: true } },
      },
    });
    if (!job) throw new ActionError("Drydock job not found.");
    if (job.releasedAt) {
      throw new ActionError("This drydock job has been released into Drydock History and is read-only.");
    }
    // Plan edits are allowed before approval (Draft, Submitted, Revision requested, Revised).
    // Once approved, the plan is locked until someone starts a revision. Actuals stay editable.
    if (mode === "plan" && job.planStatus === "APPROVED") {
      throw new ActionError(
        "This pre-drydock plan is approved and locked. Choose Revise plan to start a revision — the revised plan needs Drydock Superintendent approval again before it replaces the approved job orders.",
      );
    }

    const now = new Date();

    if (mode === "plan") {
      const parsed = await parseJobOrderPlan(fd);
      const previous = orderId
        ? await prisma.jobOrder.findFirst({ where: { id: orderId, jobId }, select: { assignedToId: true } })
        : null;
      const underRevision = job.planStatus === "REVISION_REQUIRED" || job.planStatus === "REVISED";
      const editedWhileSubmitted = job.planStatus === "SUBMITTED";
      const flagRevised = underRevision || editedWhileSubmitted;

      const saved = await prisma.$transaction(async (tx) => {
        let savedId = orderId;
        if (orderId) {
          const existing = await tx.jobOrder.findFirst({ where: { id: orderId, jobId }, select: { id: true } });
          if (!existing) throw new ActionError("Job order not found on this drydock job.");
          await tx.jobOrder.update({
            where: { id: orderId },
            data: { ...parsed, ...(flagRevised ? { revisedAt: now } : {}) },
          });
        } else {
          const created = await tx.jobOrder.create({
            data: { jobId, ...parsed, ...(flagRevised ? { revisedAt: now } : {}) },
            select: { id: true },
          });
          savedId = created.id;
        }
        if (underRevision) {
          await tx.drydockJob.update({
            where: { id: jobId },
            data: { planStatus: "REVISED", revisedAt: now, revisedById: user.id },
          });
        } else if (editedWhileSubmitted) {
          // Still awaiting review: keep SUBMITTED, stamp the change for the reviewer.
          await tx.drydockJob.update({
            where: { id: jobId },
            data: { revisedAt: now, revisedById: user.id },
          });
        }
        return savedId;
      });

      await logAudit({
        userId: user.id,
        action: orderId ? "JOB_ORDER_UPDATED" : "JOB_ORDER_CREATED",
        tableName: "job_orders",
        recordId: saved,
        summary: `${orderId ? "Updated" : "Added"} job order #${parsed.sequence} ${parsed.name} on ${job.jobNumber} (${job.vessel.name}) — est. ${formatPeso(parsed.estimatedCost)}${
          underRevision ? " (revised after review)" : editedWhileSubmitted ? " (edited while awaiting review)" : ""
        }`,
      });
      await notifyAssignment({
        assigneeId: parsed.assignedToId,
        previousAssigneeId: previous?.assignedToId ?? null,
        actorId: user.id,
        entityType: "job_order",
        entityId: saved,
        title: `Job order assigned: ${job.jobNumber} · ${parsed.name}`,
        body: `${job.vessel.name} · est. ${formatPeso(parsed.estimatedCost)}${parsed.endDate ? ` · ends ${formatDate(parsed.endDate)}` : ""}`,
        href: `/drydock?focus=${saved}`,
      });
      revalidatePath("/", "layout");
      return {
        message: orderId ? `Job order updated on ${job.jobNumber}.` : `Job order added to ${job.jobNumber}.`,
        data: { id: saved },
      };
    }

    // Actual drydock chart: status + actual cost entry per job order
    if (!orderId) throw new ActionError("Choose a job order to update.");
    const parsed = parseJobOrderActual(fd);
    const existing = await prisma.jobOrder.findFirst({
      where: { id: orderId, jobId },
      select: { id: true, name: true, sequence: true },
    });
    if (!existing) throw new ActionError("Job order not found on this drydock job.");

    await prisma.$transaction(async (tx) => {
      await tx.jobOrder.update({
        where: { id: orderId },
        data: {
          status: parsed.status,
          actualCost: parsed.actualCost,
          daysSpent: parsed.daysSpent,
          percentDone: parsed.percentDone,
          notes: parsed.notes,
        },
      });
      const opexLogId = await syncDrydockOpex(
        tx,
        {
          jobId,
          jobNumber: job.jobNumber,
          vesselId: job.vesselId,
          yard: job.yard,
          scope: job.scope,
          actualStartDate: job.actualStartDate,
          actualEndDate: job.actualEndDate,
          plannedEndDate: job.plannedEndDate,
          opexLogId: job.opexLogId,
        },
        user.id,
      );
      if (opexLogId !== job.opexLogId) {
        await tx.drydockJob.update({ where: { id: jobId }, data: { opexLogId } });
      }
    });

    await logAudit({
      userId: user.id,
      action: "JOB_ORDER_UPDATED",
      tableName: "job_orders",
      recordId: orderId,
      summary: `Updated job order #${existing.sequence} ${existing.name} on ${job.jobNumber} (${job.vessel.name}) — ${JOB_ORDER_STATUS_LABELS[parsed.status]}${
        parsed.actualCost !== null ? `, actual ${formatPeso(parsed.actualCost)}` : ""
      }, ${parsed.percentDone}% done${parsed.daysSpent !== null ? `, ${parsed.daysSpent} day(s) spent` : ""}`,
    });
    revalidatePath("/", "layout");
    return { message: `Job order updated on ${job.jobNumber}.`, data: { id: orderId } };
  });
}

export async function deleteJobOrderAction(orderId: string): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("drydock.manage");
    const existing = await prisma.jobOrder.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        jobId: true,
        sequence: true,
        name: true,
        job: {
          select: {
            jobNumber: true,
            planStatus: true,
            releasedAt: true,
            vessel: { select: { name: true } },
          },
        },
      },
    });
    if (!existing) throw new ActionError("Job order not found.");
    if (existing.job.releasedAt) {
      throw new ActionError("This drydock job has been released into Drydock History and is read-only.");
    }
    if (existing.job.planStatus === "APPROVED") {
      throw new ActionError(
        "This pre-drydock plan is approved and locked. Choose Revise plan to start a revision — the revised plan needs Drydock Superintendent approval again before it replaces the approved job orders.",
      );
    }

    const now = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.jobOrder.delete({ where: { id: orderId } });
      const underRevision =
        existing.job.planStatus === "REVISION_REQUIRED" || existing.job.planStatus === "REVISED";
      const editedWhileSubmitted = existing.job.planStatus === "SUBMITTED";
      if (underRevision) {
        await tx.drydockJob.update({
          where: { id: existing.jobId },
          data: { planStatus: "REVISED", revisedAt: now, revisedById: user.id },
        });
      } else if (editedWhileSubmitted) {
        await tx.drydockJob.update({
          where: { id: existing.jobId },
          data: { revisedAt: now, revisedById: user.id },
        });
      }
      // Actual totals may have changed: resync OPEX.
      const job = await tx.drydockJob.findUnique({
        where: { id: existing.jobId },
        select: {
          id: true,
          jobNumber: true,
          vesselId: true,
          yard: true,
          scope: true,
          plannedEndDate: true,
          actualStartDate: true,
          actualEndDate: true,
          opexLogId: true,
        },
      });
      if (!job) return;
      const opexLogId = await syncDrydockOpex(
        tx,
        {
          jobId: job.id,
          jobNumber: job.jobNumber,
          vesselId: job.vesselId,
          yard: job.yard,
          scope: job.scope,
          actualStartDate: job.actualStartDate,
          actualEndDate: job.actualEndDate,
          plannedEndDate: job.plannedEndDate,
          opexLogId: job.opexLogId,
        },
        user.id,
      );
      if (opexLogId !== job.opexLogId) {
        await tx.drydockJob.update({ where: { id: job.id }, data: { opexLogId } });
      }
    });

    await logAudit({
      userId: user.id,
      action: "JOB_ORDER_DELETED",
      tableName: "job_orders",
      recordId: orderId,
      summary: `Deleted job order #${existing.sequence} ${existing.name} from ${existing.job.jobNumber} (${existing.job.vessel.name})`,
    });
    revalidatePath("/", "layout");
    return { message: `Job order deleted from ${existing.job.jobNumber}.`, data: { id: orderId } };
  });
}

export async function moveJobOrderAction(
  orderId: string,
  direction: "up" | "down",
): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("drydock.manage");
    const order = await prisma.jobOrder.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        jobId: true,
        name: true,
        sequence: true,
        job: {
          select: {
            jobNumber: true,
            planStatus: true,
            releasedAt: true,
            vessel: { select: { name: true } },
          },
        },
      },
    });
    if (!order) throw new ActionError("Job order not found.");
    if (order.job.releasedAt) {
      throw new ActionError("This drydock job has been released into Drydock History and is read-only.");
    }
    if (order.job.planStatus === "APPROVED") {
      throw new ActionError(
        "This pre-drydock plan is approved and locked. Choose Revise plan to start a revision — the revised plan needs Drydock Superintendent approval again before it replaces the approved job orders.",
      );
    }

    const siblings = await prisma.jobOrder.findMany({
      where: { jobId: order.jobId },
      orderBy: [{ sequence: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      select: { id: true, sequence: true },
    });
    const index = siblings.findIndex((s) => s.id === orderId);
    const target = direction === "up" ? index - 1 : index + 1;
    if (index < 0 || target < 0 || target >= siblings.length) {
      throw new ActionError(direction === "up" ? "This job order is already first." : "This job order is already last.");
    }
    const reordered = [...siblings];
    [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
    const changed = reordered
      .map((row, i) => ({ id: row.id, sequence: i + 1, previous: row.sequence }))
      .filter((row) => row.sequence !== row.previous);

    const underRevision = order.job.planStatus === "REVISION_REQUIRED" || order.job.planStatus === "REVISED";
    const editedWhileSubmitted = order.job.planStatus === "SUBMITTED";
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      for (const row of changed) {
        await tx.jobOrder.update({ where: { id: row.id }, data: { sequence: row.sequence } });
      }
      if (underRevision || editedWhileSubmitted) {
        await tx.jobOrder.updateMany({
          where: { id: { in: [siblings[index].id, siblings[target].id] } },
          data: { revisedAt: now },
        });
        if (underRevision) {
          await tx.drydockJob.update({
            where: { id: order.jobId },
            data: { planStatus: "REVISED", revisedAt: now, revisedById: user.id },
          });
        } else {
          await tx.drydockJob.update({
            where: { id: order.jobId },
            data: { revisedAt: now, revisedById: user.id },
          });
        }
      }
    });

    await logAudit({
      userId: user.id,
      action: "JOB_ORDER_UPDATED",
      tableName: "job_orders",
      recordId: orderId,
      summary: `Reordered job order ${order.name} (${direction}) on ${order.job.jobNumber} (${order.job.vessel.name})`,
    });
    revalidatePath("/", "layout");
    return { message: `Repair order updated on ${order.job.jobNumber}.`, data: { id: orderId } };
  });
}

// ---------------------------------------------------------------------------
// Release Vessel — archive the completed job into Drydock History
// ---------------------------------------------------------------------------

export async function releaseDrydockJobAction(
  id: string,
  acknowledgeOpenOrders = false,
): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("drydock.manage");
    const job = await prisma.drydockJob.findUnique({
      where: { id },
      select: {
        id: true,
        jobNumber: true,
        status: true,
        releasedAt: true,
        vesselId: true,
        vessel: { select: { name: true } },
        yard: true,
        scope: true,
        plannedEndDate: true,
        actualStartDate: true,
        actualEndDate: true,
        opexLogId: true,
        jobOrders: { select: { name: true, status: true }, orderBy: { sequence: "asc" } },
      },
    });
    if (!job) throw new ActionError("Drydock job not found.");
    if (job.releasedAt) throw new ActionError("This drydock job has already been released.");

    // Smart release: the job itself may be Completed, or every non-cancelled job
    // order is Completed (the job is then auto-completed with actual end today).
    const activeOrders = job.jobOrders.filter((o) => o.status !== "CANCELLED");
    const allOrdersDone = activeOrders.length > 0 && activeOrders.every((o) => o.status === "COMPLETED");
    const needsCompletion = job.status !== "COMPLETED";
    if (needsCompletion && !allOrdersDone) {
      throw new ActionError(
        "Only completed drydock jobs can be released. Complete all job orders (or set the job status to Completed) first.",
      );
    }
    if (needsCompletion && !job.actualStartDate) {
      throw new ActionError("Record the actual start date for the drydock job before releasing it.");
    }
    const completionDate = job.actualEndDate ?? parseDateOnly(todayIso());

    const openOrders = job.jobOrders.filter((o) => o.status === "PLANNED" || o.status === "IN_PROGRESS");
    if (openOrders.length > 0 && !acknowledgeOpenOrders) {
      throw new ActionError(
        `${openOrders.length} job order(s) are still open (${openOrders
          .slice(0, 3)
          .map((o) => o.name)
          .join(", ")}${openOrders.length > 3 ? "…" : ""}). Confirm to release the vessel anyway.`,
      );
    }

    const vesselChange = await prisma.$transaction(async (tx) => {
      await tx.drydockJob.update({
        where: { id },
        data: {
          releasedAt: new Date(),
          releasedById: user.id,
          ...(needsCompletion ? { status: "COMPLETED" as const, actualEndDate: completionDate } : {}),
        },
      });
      if (needsCompletion) {
        // The actual end date may have changed: keep the linked OPEX entry date in sync.
        const opexLogId = await syncDrydockOpex(
          tx,
          {
            jobId: id,
            jobNumber: job.jobNumber,
            vesselId: job.vesselId,
            yard: job.yard,
            scope: job.scope,
            actualStartDate: job.actualStartDate,
            actualEndDate: completionDate,
            plannedEndDate: job.plannedEndDate,
            opexLogId: job.opexLogId,
          },
          user.id,
        );
        if (opexLogId !== job.opexLogId) {
          await tx.drydockJob.update({ where: { id }, data: { opexLogId } });
        }
      }
      // The vessel already returned to IN_SERVICE at COMPLETED; this is a safety net.
      return applyVesselStatus(tx, job.vesselId, "COMPLETED", id);
    });

    await logAudit({
      userId: user.id,
      action: "DRYDOCK_RELEASED",
      tableName: "drydock_jobs",
      recordId: id,
      summary: `Released Vessel — ${job.jobNumber} (${job.vessel.name})${
        needsCompletion ? ` marked Completed (actual end ${formatDate(completionDate)}) and` : ""
      } archived to Drydock History${openOrders.length > 0 ? ` with ${openOrders.length} open job order(s)` : ""}`,
    });
    if (vesselChange) {
      await logAudit({
        userId: user.id,
        action: "VESSEL_STATUS_CHANGED",
        tableName: "vessels",
        recordId: job.vesselId,
        summary: `${job.vessel.name} status ${vesselChange.from} → ${vesselChange.to} (drydock ${job.jobNumber} released)`,
      });
    }
    revalidatePath("/", "layout");
    return {
      message: `${job.jobNumber} released${needsCompletion ? " (marked Completed)" : ""}. The vessel's drydock record now appears in Drydock History.`,
      data: { id },
    };
  });
}
