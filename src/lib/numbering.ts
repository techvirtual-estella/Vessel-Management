import "server-only";
import { prisma } from "./prisma";
import { currentYear } from "./dates";

async function nextSequence(existing: string[], prefix: string, pad: number): Promise<string> {
  let max = 0;
  for (const value of existing) {
    const n = Number.parseInt(value.slice(prefix.length), 10);
    if (Number.isFinite(n) && n > max) max = n;
  }
  return `${prefix}${String(max + 1).padStart(pad, "0")}`;
}

/** e.g. WO-2026-0007 */
export async function nextWorkOrderNumber(): Promise<string> {
  const prefix = `WO-${currentYear()}-`;
  const rows = await prisma.defectWorkOrder.findMany({
    where: { woNumber: { startsWith: prefix } },
    select: { woNumber: true },
  });
  return nextSequence(rows.map((r) => r.woNumber), prefix, 4);
}

/** e.g. NCR-2026-004 */
export async function nextNcrNumber(): Promise<string> {
  const prefix = `NCR-${currentYear()}-`;
  const rows = await prisma.auditNcr.findMany({
    where: { ncrNumber: { startsWith: prefix } },
    select: { ncrNumber: true },
  });
  return nextSequence(rows.map((r) => r.ncrNumber), prefix, 3);
}

/** e.g. DD-2026-001 */
export async function nextDrydockNumber(): Promise<string> {
  const prefix = `DD-${currentYear()}-`;
  const rows = await prisma.drydockJob.findMany({
    where: { jobNumber: { startsWith: prefix } },
    select: { jobNumber: true },
  });
  return nextSequence(rows.map((r) => r.jobNumber), prefix, 3);
}
