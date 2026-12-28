import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { getActiveUserOptions } from "@/lib/people";
import { addDaysIso, daysUntil, toIsoDate, todayIso } from "@/lib/dates";
import { resolvePriorityFor, suggestPriority } from "@/lib/priority";
import type { PriorityLevelKey, QuadrantKey } from "@/lib/constants";
import { PageHeader } from "@/components/shared/page-header";
import { NewTaskButton, TasksClient, type TaskRow } from "./tasks-client";

export const metadata = { title: "Tasks" };
export const dynamic = "force-dynamic";

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const user = await requireUser();
  const focusId = one(params.focus);

  const [tasks, users, vessels] = await Promise.all([
    prisma.task.findMany({
      include: {
        vessel: { select: { id: true, name: true } },
        assignee: { select: { id: true, name: true } },
        createdBy: { select: { id: true, name: true } },
      },
      orderBy: [{ status: "asc" }, { dueDate: "asc" }, { createdAt: "desc" }],
    }),
    getActiveUserOptions(),
    prisma.vessel.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);

  const rows: TaskRow[] = tasks.map((task) => {
    const dueIso = task.dueDate ? toIsoDate(task.dueDate) : null;
    const dueDays = dueIso ? daysUntil(dueIso) : null;
    const baseInput = {
      daysUntilDue: dueDays,
      defaultImportance: "MEDIUM" as PriorityLevelKey,
    };
    const suggested = suggestPriority(baseInput);
    const resolved = resolvePriorityFor({
      ...baseInput,
      urgencyOverride: task.urgencyOverride,
      importanceOverride: task.importanceOverride,
    });
    const quadrant = (
      resolved.urgency !== "LOW" && resolved.importance !== "LOW"
        ? "DO_FIRST"
        : resolved.urgency === "LOW" && resolved.importance !== "LOW"
          ? "SCHEDULE"
          : resolved.urgency !== "LOW" && resolved.importance === "LOW"
            ? "DELEGATE"
            : "LATER"
    ) as QuadrantKey;
    const canEdit =
      task.createdById === user.id || task.assigneeId === user.id || user.role === "SYSTEM_ADMIN";
    return {
      id: task.id,
      title: task.title,
      description: task.description ?? "",
      status: task.status,
      dueDate: dueIso,
      dueDays,
      vesselId: task.vesselId ?? "",
      vesselName: task.vessel?.name ?? null,
      assigneeId: task.assigneeId ?? "",
      assigneeName: task.assignee?.name ?? null,
      createdById: task.createdById,
      createdByName: task.createdBy.name,
      urgencyOverride: task.urgencyOverride ?? "",
      importanceOverride: task.importanceOverride ?? "",
      urgency: resolved.urgency,
      importance: resolved.importance,
      suggested,
      quadrant,
      overridden: Boolean(task.urgencyOverride || task.importanceOverride),
      canEdit,
      sourceType: task.sourceType ?? null,
      createdAt: task.createdAt.toISOString(),
      dueSoonCutoff: addDaysIso(todayIso(), 7),
    };
  });

  const openCount = rows.filter((r) => r.status !== "DONE").length;
  const overdueCount = rows.filter((r) => r.status !== "DONE" && r.dueDays !== null && r.dueDays < 0).length;

  return (
    <div>
      <PageHeader
        title="Tasks"
        description="Standalone to-do tasks and converted due items, classified by urgency and importance on the Eisenhower matrix. Any signed-in user can create and assign tasks; editing and deleting is limited to the creator, assignee or a System Admin."
        actions={<NewTaskButton users={users} vessels={vessels} />}
      />
      <TasksClient
        rows={rows}
        users={users}
        vessels={vessels}
        focusId={focusId}
        openCount={openCount}
        overdueCount={overdueCount}
      />
    </div>
  );
}
