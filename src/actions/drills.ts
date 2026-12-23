"use server";

import { revalidatePath } from "next/cache";
import type { DrillType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { ActionError, runAction, type ActionResult } from "@/lib/action-result";
import { fdOptionalString, fdString, isOneOf } from "@/lib/form";
import { DRILL_TYPES, DRILL_TYPE_META } from "@/lib/constants";
import { addDaysIso, formatDate, isValidDateOnly, parseDateOnly, todayIso } from "@/lib/dates";

export async function logDrillAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("drills.manage");
    const vesselId = fdString(fd, "vesselId");
    const vessel = await prisma.vessel.findUnique({ where: { id: vesselId }, select: { id: true, name: true } });
    if (!vessel) throw new ActionError("Choose a vessel.");

    const drillType = fdString(fd, "drillType");
    if (!isOneOf(drillType, DRILL_TYPES)) throw new ActionError("Choose a valid drill type.");

    const completedRaw = fdString(fd, "completedDate");
    if (!isValidDateOnly(completedRaw)) throw new ActionError("Enter a valid completion date.");
    if (completedRaw > todayIso()) throw new ActionError("Completion date cannot be in the future.");

    const meta = DRILL_TYPE_META[drillType];
    const created = await prisma.safetyDrill.create({
      data: {
        vesselId,
        drillType: drillType as DrillType,
        completedDate: parseDateOnly(completedRaw),
        // Next due date for the readiness matrix / calendar.
        scheduledDate: parseDateOnly(addDaysIso(completedRaw, meta.intervalDays)),
        conductedById: user.id,
        remarks: fdOptionalString(fd, "remarks"),
      },
    });
    await logAudit({
      userId: user.id,
      action: "DRILL_LOGGED",
      tableName: "safety_drills",
      recordId: created.id,
      summary: `${vessel.name}: ${DRILL_TYPE_META[drillType].label} completed ${formatDate(completedRaw)}`,
    });
    revalidatePath("/", "layout");
    return { message: `${DRILL_TYPE_META[drillType].label} logged for ${vessel.name}.`, data: { id: created.id } };
  });
}

export async function deleteDrillAction(id: string): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("drills.manage");
    const existing = await prisma.safetyDrill.findUnique({
      where: { id },
      include: { vessel: { select: { name: true } } },
    });
    if (!existing) throw new ActionError("Drill log entry not found.");
    await prisma.safetyDrill.delete({ where: { id } });
    await logAudit({
      userId: user.id,
      action: "DRILL_DELETED",
      tableName: "safety_drills",
      recordId: id,
      summary: `${existing.vessel.name}: ${DRILL_TYPE_META[existing.drillType].label} log (${formatDate(existing.completedDate)}) removed`,
    });
    revalidatePath("/", "layout");
    return { message: "Drill log entry removed.", data: { id } };
  });
}
