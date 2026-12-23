"use server";

import { revalidatePath } from "next/cache";
import type { OpexCategory } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { ActionError, runAction, type ActionResult } from "@/lib/action-result";
import { fdNumber, fdOptionalString, fdString, isOneOf } from "@/lib/form";
import { OPEX_CATEGORIES, OPEX_CATEGORY_LABELS } from "@/lib/constants";
import { formatDate, isValidDateOnly, parseDateOnly } from "@/lib/dates";
import { formatLiters, formatPeso } from "@/lib/format";

function parseOpex(fd: FormData) {
  const entryRaw = fdString(fd, "entryDate");
  if (!isValidDateOnly(entryRaw)) throw new ActionError("Enter a valid entry date.");
  const category = fdString(fd, "category");
  if (!isOneOf(category, OPEX_CATEGORIES)) throw new ActionError("Choose a valid cost category.");
  const amount = fdNumber(fd, "amount");
  if (amount === null || amount <= 0) throw new ActionError("Enter an amount greater than zero.");
  const liters = fdNumber(fd, "liters");
  if (liters !== null && liters < 0) throw new ActionError("Liters cannot be negative.");
  if (category === "FUEL" && (liters === null || liters <= 0)) {
    throw new ActionError("Fuel entries need the volume in liters.");
  }
  return {
    entryDate: parseDateOnly(entryRaw),
    category: category as OpexCategory,
    amount: Math.round(amount * 100) / 100,
    liters: liters === null || liters === 0 ? null : Math.round(liters * 100) / 100,
    notes: fdOptionalString(fd, "notes"),
  };
}

export async function saveOpexAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("opex.manage");
    const id = fdString(fd, "id");
    const vesselId = fdString(fd, "vesselId");
    const vessel = await prisma.vessel.findUnique({ where: { id: vesselId }, select: { id: true, name: true } });
    if (!vessel) throw new ActionError("Choose a vessel.");
    const parsed = parseOpex(fd);

    const summary = `${vessel.name} — ${OPEX_CATEGORY_LABELS[parsed.category]} ${formatPeso(parsed.amount)}${parsed.liters ? `, ${formatLiters(parsed.liters)}` : ""} (${formatDate(parsed.entryDate)})`;

    if (id) {
      const existing = await prisma.fuelOpexLog.findUnique({
        where: { id },
        include: {
          bunkerEntry: { select: { id: true } },
          drydockJob: { select: { jobNumber: true } },
        },
      });
      if (!existing) throw new ActionError("OPEX entry not found.");
      if (existing.bunkerEntry) {
        throw new ActionError(
          "This entry was auto-posted from Bunkering Logs. Edit or delete the bunker record there to keep both in sync.",
        );
      }
      if (existing.drydockJob) {
        throw new ActionError(
          `This entry was auto-posted from the job orders of drydock job ${existing.drydockJob.jobNumber}. Update the actual job-order costs there to keep both in sync.`,
        );
      }
      await prisma.fuelOpexLog.update({
        where: { id },
        data: { vesselId, ...parsed },
      });
      await logAudit({
        userId: user.id,
        action: "OPEX_UPDATED",
        tableName: "fuel_opex_logs",
        recordId: id,
        summary: `Updated: ${summary}`,
      });
      revalidatePath("/", "layout");
      return { message: "OPEX entry updated.", data: { id } };
    }

    const created = await prisma.fuelOpexLog.create({
      data: { vesselId, ...parsed, createdById: user.id },
    });
    await logAudit({
      userId: user.id,
      action: "OPEX_CREATED",
      tableName: "fuel_opex_logs",
      recordId: created.id,
      summary: `Recorded: ${summary}`,
    });
    revalidatePath("/", "layout");
    return { message: "OPEX entry recorded.", data: { id: created.id } };
  });
}

export async function deleteOpexAction(id: string): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("opex.manage");
    const existing = await prisma.fuelOpexLog.findUnique({
      where: { id },
      include: {
        vessel: { select: { name: true } },
        bunkerEntry: { select: { id: true } },
        drydockJob: { select: { jobNumber: true } },
      },
    });
    if (!existing) throw new ActionError("OPEX entry not found.");
    if (existing.bunkerEntry) {
      throw new ActionError(
        "This entry was auto-posted from Bunkering Logs. Delete the bunker record there to remove both.",
      );
    }
    if (existing.drydockJob) {
      throw new ActionError(
        `This entry was auto-posted from the job orders of drydock job ${existing.drydockJob.jobNumber}. Delete the drydock job there to remove both.`,
      );
    }
    await prisma.fuelOpexLog.delete({ where: { id } });
    await logAudit({
      userId: user.id,
      action: "OPEX_DELETED",
      tableName: "fuel_opex_logs",
      recordId: id,
      summary: `Deleted: ${existing.vessel.name} — ${OPEX_CATEGORY_LABELS[existing.category]} ${formatPeso(existing.amount)} (${formatDate(existing.entryDate)})`,
    });
    revalidatePath("/", "layout");
    return { message: "OPEX entry deleted.", data: { id } };
  });
}

// ---------------------------------------------------------------------------
// CSV import
// Expected columns: vessel, date, category, amount, liters, notes
// ---------------------------------------------------------------------------

export type OpexImportRow = {
  row: number;
  vessel: string;
  date: string;
  category: string;
  amount: string;
  liters: string;
  notes: string;
};

const CATEGORY_ALIASES: Record<string, OpexCategory> = {
  fuel: "FUEL",
  diesel: "FUEL",
  bunker: "FUEL",
  repair: "REPAIR",
  repairs: "REPAIR",
  drydock: "DRYDOCK",
  drydocking: "DRYDOCK",
  crew: "CREW",
  crewing: "CREW",
  other: "OTHER",
  others: "OTHER",
};

function parseMoney(raw: string): number | null {
  const cleaned = raw.replace(/[₱,\s]/g, "").replace(/^PHP/i, "").replace(/^P/i, "");
  if (cleaned === "") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export async function importOpexAction(
  rows: OpexImportRow[],
): Promise<ActionResult<{ imported: number; errors: string[] }>> {
  return runAction(async () => {
    const user = await requirePermission("opex.manage");
    if (!Array.isArray(rows) || rows.length === 0) throw new ActionError("No rows to import.");
    if (rows.length > 1000) throw new ActionError("Import is limited to 1,000 rows at a time.");

    const vessels = await prisma.vessel.findMany({ select: { id: true, name: true, imoNumber: true } });
    const byName = new Map(vessels.map((v) => [v.name.trim().toLowerCase(), v.id]));
    const byImo = new Map(
      vessels.filter((v) => v.imoNumber).map((v) => [v.imoNumber!.trim().toLowerCase(), v.id]),
    );

    const valid: {
      vesselId: string;
      entryDate: Date;
      category: OpexCategory;
      amount: number;
      liters: number | null;
      notes: string | null;
    }[] = [];
    const errors: string[] = [];

    for (const r of rows) {
      const label = `Row ${r.row}`;
      try {
        const vesselId =
          byName.get(r.vessel.trim().toLowerCase()) ?? byImo.get(r.vessel.trim().toLowerCase());
        if (!vesselId) throw new Error(`unknown vessel "${r.vessel}"`);

        const dateRaw = r.date.trim().replace(/\//g, "-");
        if (!isValidDateOnly(dateRaw)) throw new Error(`invalid date "${r.date}" (use YYYY-MM-DD)`);

        const catKey = r.category.trim().toLowerCase().replace(/[\s_-]+/g, " ");
        const category = CATEGORY_ALIASES[catKey];
        if (!category) throw new Error(`invalid category "${r.category}" (Fuel, Repair, Drydock, Crew, Other)`);

        const amount = parseMoney(r.amount);
        if (amount === null || amount <= 0) throw new Error(`invalid amount "${r.amount}"`);

        const liters = parseMoney(r.liters);
        if (liters !== null && liters < 0) throw new Error(`invalid liters "${r.liters}"`);
        if (category === "FUEL" && (liters === null || liters <= 0)) {
          throw new Error("fuel rows need liters");
        }

        valid.push({
          vesselId,
          entryDate: parseDateOnly(dateRaw),
          category,
          amount: Math.round(amount * 100) / 100,
          liters: liters === null || liters === 0 ? null : Math.round(liters * 100) / 100,
          notes: r.notes.trim() || null,
        });
      } catch (e) {
        errors.push(`${label}: ${e instanceof Error ? e.message : "invalid row"}`);
      }
    }

    if (valid.length > 0) {
      await prisma.fuelOpexLog.createMany({
        data: valid.map((v) => ({ ...v, createdById: user.id })),
      });
      await logAudit({
        userId: user.id,
        action: "OPEX_IMPORTED",
        tableName: "fuel_opex_logs",
        recordId: "bulk",
        summary: `CSV import: ${valid.length} OPEX/fuel entr${valid.length === 1 ? "y" : "ies"} added${errors.length ? `, ${errors.length} row(s) skipped` : ""}`,
      });
      revalidatePath("/", "layout");
    }

    return {
      message:
        errors.length === 0
          ? `Imported ${valid.length} entr${valid.length === 1 ? "y" : "ies"}.`
          : `Imported ${valid.length} row(s); ${errors.length} row(s) skipped.`,
      data: { imported: valid.length, errors },
    };
  });
}
