"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireActionUser } from "@/lib/auth";
import { ActionError, runAction, type ActionResult } from "@/lib/action-result";
import { markUserNotificationsRead } from "@/lib/notifications";

export async function markNotificationReadAction(id: string): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requireActionUser();
    const notification = await prisma.notification.findUnique({ where: { id } });
    if (!notification) throw new ActionError("Notification not found.");
    if (notification.userId !== user.id) throw new ActionError("You can only update your own notifications.");
    if (!notification.readAt) {
      await prisma.notification.update({ where: { id }, data: { readAt: new Date() } });
    }
    revalidatePath("/", "layout");
    return { message: "Marked as read.", data: { id } };
  });
}

export async function markAllNotificationsReadAction(): Promise<ActionResult<{ count: number }>> {
  return runAction(async () => {
    const user = await requireActionUser();
    const result = await markUserNotificationsRead(user.id);
    revalidatePath("/", "layout");
    return {
      message: result.count > 0 ? `${result.count} notification(s) marked as read.` : "All notifications are already read.",
      data: { count: result.count },
    };
  });
}

export async function deleteNotificationAction(id: string): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const user = await requireActionUser();
    const notification = await prisma.notification.findUnique({ where: { id }, select: { userId: true } });
    if (!notification) throw new ActionError("Notification not found.");
    if (notification.userId !== user.id) throw new ActionError("You can only delete your own notifications.");
    await prisma.notification.delete({ where: { id } });
    revalidatePath("/", "layout");
    return { message: "Notification removed.", data: { id } };
  });
}
