import "server-only";
import type { NotificationKind, Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { todayIso } from "./dates";

export type CreateNotificationInput = {
  userId: string;
  kind?: NotificationKind;
  title: string;
  body?: string | null;
  href?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  /** When set, one notification per user + dedupeKey (upsert). */
  dedupeKey?: string | null;
};

/**
 * Creates (or refreshes) an in-app notification. Never throws: notification
 * failures must not roll back the business action that triggered them.
 */
export async function createNotification(input: CreateNotificationInput): Promise<boolean> {
  if (!input.userId) return false;
  try {
    const data = {
      kind: input.kind ?? "ASSIGNMENT",
      title: input.title,
      body: input.body ?? null,
      href: input.href ?? null,
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
    };
    if (input.dedupeKey) {
      await prisma.notification.upsert({
        where: { userId_dedupeKey: { userId: input.userId, dedupeKey: input.dedupeKey } },
        create: { ...data, userId: input.userId, dedupeKey: input.dedupeKey },
        update: data,
      });
    } else {
      await prisma.notification.create({ data: { ...data, userId: input.userId } });
    }
    return true;
  } catch (error) {
    console.error("[notifications] failed to create notification", error);
    return false;
  }
}

/**
 * Immediate in-app notification when an item is assigned or reassigned.
 * Skips no-op reassignments and self-assignment; dedupes per person/item/day.
 */
export async function notifyAssignment(input: {
  assigneeId: string | null | undefined;
  previousAssigneeId?: string | null;
  actorId?: string | null;
  entityType: string;
  entityId: string;
  title: string;
  body?: string | null;
  href?: string | null;
  kind?: NotificationKind;
  /** Set false to allow repeated notifications the same day (e.g. status changes). */
  oncePerDay?: boolean;
}): Promise<void> {
  const assigneeId = input.assigneeId ?? null;
  if (!assigneeId) return;
  if (assigneeId === (input.previousAssigneeId ?? null)) return;
  if (input.actorId && assigneeId === input.actorId) return;

  const dedupeKey =
    input.oncePerDay === false
      ? null
      : `assign:${input.entityType}:${input.entityId}:${todayIso()}`;
  await createNotification({
    userId: assigneeId,
    kind: input.kind ?? "ASSIGNMENT",
    title: input.title,
    body: input.body ?? null,
    href: input.href ?? null,
    entityType: input.entityType,
    entityId: input.entityId,
    dedupeKey,
  });
}

export async function getUnreadNotificationCount(userId: string): Promise<number> {
  try {
    return await prisma.notification.count({ where: { userId, readAt: null } });
  } catch (error) {
    console.error("[notifications] unread count failed", error);
    return 0;
  }
}

export async function markUserNotificationsRead(
  userId: string,
  options?: { id?: string },
): Promise<Prisma.BatchPayload> {
  return prisma.notification.updateMany({
    where: { userId, readAt: null, ...(options?.id ? { id: options.id } : {}) },
    data: { readAt: new Date() },
  });
}
