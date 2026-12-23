"use server";

import { revalidatePath } from "next/cache";
import type { BunkerGrade, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { ActionError, runAction, type ActionResult } from "@/lib/action-result";
import { fdNumber, fdOptionalString, fdString, isOneOf } from "@/lib/form";
import { BUNKER_GRADES, BUNKER_GRADE_META, bunkerMetersToLiters } from "@/lib/constants";
import { formatDate, isValidDateOnly, parseDateOnly } from "@/lib/dates";
import { formatNumber, formatPeso } from "@/lib/format";

function parseBunker(fd: FormData) {
  const vesselId = fdString(fd, "vesselId");
  if (!vesselId) throw new ActionError("Choose a vessel.");

  const dateRaw = fdString(fd, "bunkerDate");
  if (!isValidDateOnly(dateRaw)) throw new ActionError("Enter a valid bunkering date.");

  const port = fdString(fd, "port");
  if (!port) throw new ActionError("Enter the bunkering port.");
  if (port.length > 120) throw new ActionError("Port is too long (max 120 characters).");

  const gradeRaw = fdString(fd, "grade");
  if (!isOneOf(gradeRaw, BUNKER_GRADES)) throw new ActionError("Choose a valid fuel grade.");
  const grade = gradeRaw as BunkerGrade;

  const quantityMt = fdNumber(fd, "quantityMt");
  if (quantityMt === null || quantityMt <= 0) throw new ActionError("Enter a quantity greater than zero (metric tons).");

  const pricePerMt = fdNumber(fd, "pricePerMt");
  if (pricePerMt === null || pricePerMt <= 0) throw new ActionError("Enter a price per MT greater than zero.");

  const qtyRounded = Math.round(quantityMt * 100) / 100;
  const priceRounded = Math.round(pricePerMt * 100) / 100;
  const totalCost = Math.round(qtyRounded * priceRounded * 100) / 100;

  const supplier = fdOptionalString(fd, "supplier");
  if (supplier && supplier.length > 160) throw new ActionError("Supplier name is too long (max 160 characters).");
  const reference = fdOptionalString(fd, "reference");
  if (reference && reference.length > 80) throw new ActionError("Reference is too long (max 80 characters).");

  return {
    vesselId,
    bunkerDate: parseDateOnly(dateRaw),
    port,
    grade,
    quantityMt: qtyRounded,
    pricePerMt: priceRounded,
    totalCost,
    supplier,
    reference,
    remarks: fdOptionalString(fd, "remarks"),
  };
}

function opexNotes(parsed: {
  port: string;
  grade: BunkerGrade;
  quantityMt: number;
  pricePerMt: number;
  supplier: string | null;
  reference: string | null;
}): string {
  const meta = BUNKER_GRADE_META[parsed.grade];
  const qty = formatNumber(parsed.quantityMt, parsed.quantityMt % 1 === 0 ? 0 : 2);
  return [
    `Bunkering: ${qty} MT ${meta.shortLabel} @ ${formatPeso(parsed.pricePerMt)}/MT at ${parsed.port}`,
    parsed.supplier ? `Supplier: ${parsed.supplier}` : null,
    parsed.reference ? `Ref: ${parsed.reference}` : null,
  ]
    .filter(Boolean)
    .join(" · ")
    .slice(0, 500);
}

/**
 * Creates or updates the linked OPEX FUEL entry for a bunker record.
 * Liters are derived from the grade's approximate density so OPEX fuel volume
 * and ₱/L charts stay consistent with the bunker quantity in metric tons.
 */
async function syncBunkerOpex(
  tx: Prisma.TransactionClient,
  parsed: ReturnType<typeof parseBunker>,
  existingOpexLogId: string | null,
  userId: string,
): Promise<string> {
  const data = {
    vesselId: parsed.vesselId,
    entryDate: parsed.bunkerDate,
    category: "FUEL" as const,
    amount: parsed.totalCost,
    liters: bunkerMetersToLiters(parsed.quantityMt, parsed.grade),
    notes: opexNotes(parsed),
  };

  if (existingOpexLogId) {
    const existing = await tx.fuelOpexLog.findUnique({ where: { id: existingOpexLogId }, select: { id: true } });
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

function summaryLine(vesselName: string, parsed: ReturnType<typeof parseBunker>): string {
  const meta = BUNKER_GRADE_META[parsed.grade];
  return `${vesselName} — ${formatNumber(parsed.quantityMt, parsed.quantityMt % 1 === 0 ? 0 : 2)} MT ${meta.shortLabel} @ ${formatPeso(parsed.pricePerMt)}/MT = ${formatPeso(parsed.totalCost)} (${parsed.port}, ${formatDate(parsed.bunkerDate)})`;
}

export async function saveBunkerAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("bunkering.manage");
    const id = fdString(fd, "id");
    const parsed = parseBunker(fd);
    const vessel = await prisma.vessel.findUnique({
      where: { id: parsed.vesselId },
      select: { id: true, name: true },
    });
    if (!vessel) throw new ActionError("Choose a vessel.");

    const summary = summaryLine(vessel.name, parsed);

    if (id) {
      const existing = await prisma.bunkerEntry.findUnique({
        where: { id },
        select: { id: true, opexLogId: true },
      });
      if (!existing) throw new ActionError("Bunker entry not found.");

      await prisma.$transaction(async (tx) => {
        const opexLogId = await syncBunkerOpex(tx, parsed, existing.opexLogId, user.id);
        await tx.bunkerEntry.update({
          where: { id },
          data: { ...parsed, opexLogId },
        });
      });

      await logAudit({
        userId: user.id,
        action: "BUNKER_UPDATED",
        tableName: "bunker_entries",
        recordId: id,
        summary: `Updated bunkering: ${summary} (OPEX FUEL entry synced)`,
      });
      revalidatePath("/", "layout");
      return { message: "Bunker entry updated.", data: { id } };
    }

    const created = await prisma.$transaction(async (tx) => {
      const opexLogId = await syncBunkerOpex(tx, parsed, null, user.id);
      return tx.bunkerEntry.create({
        data: { ...parsed, opexLogId, createdById: user.id },
        select: { id: true },
      });
    });

    await logAudit({
      userId: user.id,
      action: "BUNKER_CREATED",
      tableName: "bunker_entries",
      recordId: created.id,
      summary: `Recorded bunkering: ${summary} (posted to OPEX FUEL)`,
    });
    revalidatePath("/", "layout");
    return { message: "Bunker entry recorded and posted to OPEX.", data: { id: created.id } };
  });
}

export async function deleteBunkerAction(id: string): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("bunkering.manage");
    const existing = await prisma.bunkerEntry.findUnique({
      where: { id },
      include: { vessel: { select: { name: true } } },
    });
    if (!existing) throw new ActionError("Bunker entry not found.");

    await prisma.$transaction(async (tx) => {
      await tx.bunkerEntry.delete({ where: { id } });
      if (existing.opexLogId) {
        await tx.fuelOpexLog.deleteMany({ where: { id: existing.opexLogId } });
      }
    });

    await logAudit({
      userId: user.id,
      action: "BUNKER_DELETED",
      tableName: "bunker_entries",
      recordId: id,
      summary: `Deleted bunkering: ${existing.vessel.name} — ${formatNumber(existing.quantityMt, 2)} MT ${BUNKER_GRADE_META[existing.grade].shortLabel} = ${formatPeso(existing.totalCost)} (${existing.port}, ${formatDate(existing.bunkerDate)})`,
    });
    revalidatePath("/", "layout");
    return { message: "Bunker entry and its OPEX FUEL posting were deleted.", data: { id } };
  });
}
