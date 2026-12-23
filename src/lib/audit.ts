import "server-only";
import { prisma } from "./prisma";

export type AuditEntry = {
  userId?: string | null;
  action: string;
  tableName: string;
  recordId: string;
  summary?: string | null;
};

/**
 * Writes an entry to audit_logs. Logging failures are reported to the server
 * console but never roll back the business operation.
 */
export async function logAudit(entry: AuditEntry): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        userId: entry.userId ?? null,
        action: entry.action,
        tableName: entry.tableName,
        recordId: entry.recordId,
        summary: entry.summary ?? null,
      },
    });
  } catch (error) {
    console.error("[audit] failed to write audit log", error);
  }
}
