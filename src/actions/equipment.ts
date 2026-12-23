"use server";

import { revalidatePath } from "next/cache";
import type { EquipmentCategory } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { ActionError, runAction, type ActionResult } from "@/lib/action-result";
import { fdNumber, fdOptionalString, fdString, isOneOf } from "@/lib/form";
import { EQUIPMENT_CATEGORIES, EQUIPMENT_CATEGORY_LABELS } from "@/lib/constants";
import { formatDate, isValidDateOnly, parseDateOnly } from "@/lib/dates";

export async function saveEquipmentAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("equipment.manage");
    const id = fdString(fd, "id");
    const vesselId = fdString(fd, "vesselId");
    const vessel = await prisma.vessel.findUnique({ where: { id: vesselId }, select: { id: true, name: true } });
    if (!vessel) throw new ActionError("Choose a vessel.");

    const category = fdString(fd, "category");
    if (!isOneOf(category, EQUIPMENT_CATEGORIES)) throw new ActionError("Choose a valid equipment category.");
    const name = fdString(fd, "name");
    if (name.length < 2) throw new ActionError("Equipment name is required.");

    const runningHours = fdNumber(fd, "runningHours");
    if (runningHours !== null && runningHours < 0) throw new ActionError("Running hours cannot be negative.");

    const lastServiceRaw = fdString(fd, "lastServiceDate");
    if (lastServiceRaw && !isValidDateOnly(lastServiceRaw)) throw new ActionError("Enter a valid last service date.");

    const data = {
      vesselId,
      category: category as EquipmentCategory,
      name,
      model: fdOptionalString(fd, "model"),
      serialNumber: fdOptionalString(fd, "serialNumber"),
      runningHours,
      lastServiceDate: lastServiceRaw ? parseDateOnly(lastServiceRaw) : null,
      notes: fdOptionalString(fd, "notes"),
    };

    if (id) {
      const existing = await prisma.equipment.findUnique({ where: { id } });
      if (!existing) throw new ActionError("Equipment not found.");
      await prisma.equipment.update({ where: { id }, data });
      await logAudit({
        userId: user.id,
        action: "EQUIPMENT_UPDATED",
        tableName: "equipment",
        recordId: id,
        summary: `${vessel.name} — ${name} (${EQUIPMENT_CATEGORY_LABELS[category]}) updated${lastServiceRaw ? `, last service ${formatDate(lastServiceRaw)}` : ""}`,
      });
      revalidatePath("/", "layout");
      return { message: `${name} updated.`, data: { id } };
    }

    const created = await prisma.equipment.create({ data });
    await logAudit({
      userId: user.id,
      action: "EQUIPMENT_CREATED",
      tableName: "equipment",
      recordId: created.id,
      summary: `${vessel.name} — ${name} added under ${EQUIPMENT_CATEGORY_LABELS[category]}`,
    });
    revalidatePath("/", "layout");
    return { message: `${name} added.`, data: { id: created.id } };
  });
}

export async function deleteEquipmentAction(id: string): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("equipment.manage");
    const existing = await prisma.equipment.findUnique({
      where: { id },
      include: { vessel: { select: { name: true } }, _count: { select: { defects: true } } },
    });
    if (!existing) throw new ActionError("Equipment not found.");
    if (existing._count.defects > 0) {
      throw new ActionError("This equipment has work orders linked to it, so it cannot be deleted.");
    }
    await prisma.equipment.delete({ where: { id } });
    await logAudit({
      userId: user.id,
      action: "EQUIPMENT_DELETED",
      tableName: "equipment",
      recordId: id,
      summary: `${existing.vessel.name} — ${existing.name} removed`,
    });
    revalidatePath("/", "layout");
    return { message: `${existing.name} removed.`, data: { id } };
  });
}
