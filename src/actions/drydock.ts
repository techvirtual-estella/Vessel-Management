"use server";

import { revalidatePath } from "next/cache";
import type { DrydockStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { ActionError, runAction, type ActionResult } from "@/lib/action-result";
import { fdNumber, fdOptionalString, fdString, isOneOf } from "@/lib/form";
import { DRYDOCK_STATUSES, DRYDOCK_STATUS_LABELS } from "@/lib/constants";
import { formatDate, isValidDateOnly, parseDateOnly } from "@/lib/dates";
import { formatPeso } from "@/lib/format";
import { nextDrydockNumber } from "@/lib/numbering";

type VesselStatusChange = { from: string; to: string } | null;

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

  const estimatedCost = fdNumber(fd, "estimatedCost");
  if (estimatedCost === null || estimatedCost < 0) {
    throw new ActionError("Enter an estimated cost (zero is allowed).");
  }
  const actualCost = fdNumber(fd, "actualCost");
  if (actualCost !== null && actualCost < 0) throw new ActionError("Actual cost cannot be negative.");

  return {
    vesselId,
    yard,
    scope,
    status,
    plannedStartDate: parseDateOnly(plannedStartRaw),
    plannedEndDate: parseDateOnly(plannedEndRaw),
    actualStartDate: actualStartRaw ? parseDateOnly(actualStartRaw) : null,
    actualEndDate: actualEndRaw ? parseDateOnly(actualEndRaw) : null,
    estimatedCost: Math.round(estimatedCost * 100) / 100,
    actualCost: actualCost === null ? null : Math.round(actualCost * 100) / 100,
    notes: fdOptionalString(fd, "notes"),
  };
}

/**
 * Keeps the linked OPEX DRYDOCK entry in sync with the job's actual cost.
 * A job with a positive actual cost has exactly one linked FuelOpexLog (DRYDOCK);
 * clearing the actual cost removes the linked entry.
 */
async function syncDrydockOpex(
  tx: Prisma.TransactionClient,
  job: {
    jobNumber: string;
    vesselId: string;
    yard: string;
    scope: string;
    actualCost: number | null;
    actualStartDate: Date | null;
    actualEndDate: Date | null;
    plannedEndDate: Date;
    opexLogId: string | null;
  },
  userId: string,
): Promise<string | null> {
  if (job.actualCost === null || job.actualCost <= 0) {
    if (job.opexLogId) {
      await tx.fuelOpexLog.deleteMany({ where: { id: job.opexLogId } });
    }
    return null;
  }

  const data = {
    vesselId: job.vesselId,
    entryDate: job.actualEndDate ?? job.actualStartDate ?? job.plannedEndDate,
    category: "DRYDOCK" as const,
    amount: job.actualCost,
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
          vessel: { select: { name: true } },
        },
      });
      if (!existing) throw new ActionError("Drydock job not found.");

      const { vesselChange, previousVesselChange } = await prisma.$transaction(async (tx) => {
        // If the job moved to another vessel, release the previous vessel first.
        const previousVesselChange =
          existing.vesselId !== parsed.vesselId
            ? await applyVesselStatus(tx, existing.vesselId, "CANCELLED", id)
            : null;
        const opexLogId = await syncDrydockOpex(
          tx,
          {
            jobNumber: existing.jobNumber,
            vesselId: parsed.vesselId,
            yard: parsed.yard,
            scope: parsed.scope,
            actualCost: parsed.actualCost,
            actualStartDate: parsed.actualStartDate,
            actualEndDate: parsed.actualEndDate,
            plannedEndDate: parsed.plannedEndDate,
            opexLogId: existing.opexLogId,
          },
          user.id,
        );
        await tx.drydockJob.update({
          where: { id },
          data: { ...parsed, opexLogId },
        });
        const change = await applyVesselStatus(tx, parsed.vesselId, parsed.status, id);
        return { vesselChange: change, previousVesselChange };
      });

      await logAudit({
        userId: user.id,
        action: "DRYDOCK_UPDATED",
        tableName: "drydock_jobs",
        recordId: id,
        summary: `Updated ${existing.jobNumber}: ${summary}`,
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

    const jobNumber = await nextDrydockNumber();
    const { job, vesselChange } = await prisma.$transaction(async (tx) => {
      const opexLogId = await syncDrydockOpex(
        tx,
        {
          jobNumber,
          vesselId: parsed.vesselId,
          yard: parsed.yard,
          scope: parsed.scope,
          actualCost: parsed.actualCost,
          actualStartDate: parsed.actualStartDate,
          actualEndDate: parsed.actualEndDate,
          plannedEndDate: parsed.plannedEndDate,
          opexLogId: null,
        },
        user.id,
      );
      const created = await tx.drydockJob.create({
        data: { jobNumber, ...parsed, opexLogId, createdById: user.id },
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
      summary: `Scheduled ${jobNumber}: ${summary}${parsed.estimatedCost > 0 ? ` · est. ${formatPeso(parsed.estimatedCost)}` : ""}`,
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
    return { message: `Drydock job ${jobNumber} saved.`, data: { id: job.id } };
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
