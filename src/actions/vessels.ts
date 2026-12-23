"use server";

import { revalidatePath } from "next/cache";
import type { VesselStatus, VesselType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { ActionError, runAction, type ActionResult } from "@/lib/action-result";
import { fdNumber, fdOptionalString, fdString, isOneOf } from "@/lib/form";
import {
  VESSEL_STATUSES,
  VESSEL_STATUS_LABELS,
  VESSEL_TYPES,
  VESSEL_TYPE_LABELS,
} from "@/lib/constants";

export async function saveVesselAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requirePermission("vessels.manage");
    const id = fdString(fd, "id");
    const name = fdString(fd, "name");
    if (name.length < 2) throw new ActionError("Vessel name is required.");

    const type = fdString(fd, "type");
    if (!isOneOf(type, VESSEL_TYPES)) throw new ActionError("Choose a valid vessel type.");
    const status = fdString(fd, "status");
    if (!isOneOf(status, VESSEL_STATUSES)) throw new ActionError("Choose a valid vessel status.");

    const imoNumber = fdOptionalString(fd, "imoNumber");
    if (imoNumber && !/^[A-Za-z0-9\-/ ]{3,30}$/.test(imoNumber)) {
      throw new ActionError("IMO / Official Number should be 3-30 letters, digits, dashes or slashes.");
    }
    const grossTonnage = fdNumber(fd, "grossTonnage");
    if (grossTonnage !== null && grossTonnage < 0) throw new ActionError("Gross tonnage cannot be negative.");
    const yearBuilt = fdNumber(fd, "yearBuilt");
    if (yearBuilt !== null && (!Number.isInteger(yearBuilt) || yearBuilt < 1850 || yearBuilt > 2100)) {
      throw new ActionError("Year built looks invalid.");
    }

    const data = {
      name,
      imoNumber,
      callSign: fdOptionalString(fd, "callSign"),
      type: type as VesselType,
      status: status as VesselStatus,
      grossTonnage,
      mainEngineMake: fdOptionalString(fd, "mainEngineMake"),
      mainEngineModel: fdOptionalString(fd, "mainEngineModel"),
      auxGenerators: fdOptionalString(fd, "auxGenerators"),
      yearBuilt: yearBuilt !== null ? Math.trunc(yearBuilt) : null,
      notes: fdOptionalString(fd, "notes"),
    };

    if (id) {
      const existing = await prisma.vessel.findUnique({ where: { id } });
      if (!existing) throw new ActionError("Vessel not found.");
      await prisma.vessel.update({ where: { id }, data });
      const statusChanged = existing.status !== status;
      await logAudit({
        userId: user.id,
        action: statusChanged ? "VESSEL_STATUS_CHANGED" : "VESSEL_UPDATED",
        tableName: "vessels",
        recordId: id,
        summary: statusChanged
          ? `${name}: ${VESSEL_STATUS_LABELS[existing.status]} → ${VESSEL_STATUS_LABELS[status as keyof typeof VESSEL_STATUS_LABELS]}`
          : `Vessel profile updated (${name})`,
      });
      revalidatePath("/", "layout");
      return {
        message: statusChanged ? `${name} moved to ${VESSEL_STATUS_LABELS[status]}.` : `${name} updated.`,
        data: { id },
      };
    }

    const created = await prisma.vessel.create({ data });
    await logAudit({
      userId: user.id,
      action: "VESSEL_CREATED",
      tableName: "vessels",
      recordId: created.id,
      summary: `Vessel added: ${name} (${VESSEL_TYPE_LABELS[type]}, ${VESSEL_STATUS_LABELS[status]})`,
    });
    revalidatePath("/", "layout");
    return { message: `${name} added to the fleet.`, data: { id: created.id } };
  });
}
