"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  CalendarDays,
  CheckCircle2,
  ListTodo,
  Loader2,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  Ship,
  Trash2,
  User,
  X,
} from "lucide-react";
import {
  createTaskAction,
  deleteTaskAction,
  setTaskStatusAction,
  updateTaskAction,
} from "@/actions/tasks";
import { EmptyState } from "@/components/shared/empty-state";
import { Field } from "@/components/shared/field";
import { PriorityOverrideFields, PriorityBadges, type UserOptionLike } from "@/components/shared/priority";
import { SelectNative } from "@/components/shared/select-native";
import { useAction } from "@/components/shared/use-action";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  PRIORITY_LEVEL_LABELS,
  QUADRANTS,
  QUADRANT_META,
  TASK_STATUSES,
  TASK_STATUS_LABELS,
  type PriorityLevelKey,
  type QuadrantKey,
  type TaskStatusKey,
} from "@/lib/constants";
import { formatDate } from "@/lib/dates";
import { cn } from "@/lib/utils";

export type TaskRow = {
  id: string;
  title: string;
  description: string;
  status: string;
  dueDate: string | null;
  dueDays: number | null;
  vesselId: string;
  vesselName: string | null;
  assigneeId: string;
  assigneeName: string | null;
  createdById: string | null;
  createdByName: string;
  urgencyOverride: string;
  importanceOverride: string;
  urgency: PriorityLevelKey;
  importance: PriorityLevelKey;
  suggested: { urgency: PriorityLevelKey; importance: PriorityLevelKey };
  quadrant: QuadrantKey;
  overridden: boolean;
  canEdit: boolean;
  sourceType: string | null;
  sourceCertificateId: string | null;
  createdAt: string;
  dueSoonCutoff: string;
};

type VesselOption = { id: string; name: string };

const STATUS_TONES: Record<string, "blue" | "yellow" | "green" | "slate"> = {
  OPEN: "blue",
  IN_PROGRESS: "yellow",
  DONE: "green",
};

function StatusPill({ status }: { status: string }) {
  const key = status as TaskStatusKey;
  const tone = STATUS_TONES[status] ?? "slate";
  const classes = {
    blue: "bg-blue-50 text-blue-700 ring-blue-600/20",
    yellow: "bg-yellow-50 text-yellow-800 ring-yellow-600/30",
    green: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
    slate: "bg-slate-100 text-slate-700 ring-slate-500/15",
  }[tone];
  return (
    <span className={`inline-flex h-5 w-fit shrink-0 items-center rounded-full px-2 py-0.5 text-[.75rem] font-medium whitespace-nowrap ring-1 ring-inset ${classes}`}>
      {TASK_STATUS_LABELS[key] ?? status}
    </span>
  );
}

function DueLabel({ row }: { row: TaskRow }) {
  if (!row.dueDate) return <span className="text-slate-400">No due date</span>;
  const overdue = row.status !== "DONE" && row.dueDays !== null && row.dueDays < 0;
  const soon = row.status !== "DONE" && row.dueDays !== null && row.dueDays >= 0 && row.dueDays <= 7;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap",
        overdue ? "font-medium text-red-600" : soon ? "font-medium text-amber-700" : "text-slate-600",
      )}
    >
      <CalendarDays className="size-3.5 shrink-0" />
      {formatDate(row.dueDate)}
      {row.status !== "DONE" && row.dueDays !== null && row.dueDays < 0 ? ` (${Math.abs(row.dueDays)}d overdue)` : ""}
      {row.status !== "DONE" && row.dueDays === 0 ? " (today)" : ""}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Create / edit dialog                                                       */
/* -------------------------------------------------------------------------- */

export function TaskDialogButton({
  task,
  users,
  vessels,
  variant = "default",
  size = "default",
  label,
}: {
  task?: TaskRow;
  users: UserOptionLike[];
  vessels: VesselOption[];
  variant?: "default" | "outline" | "secondary" | "ghost";
  size?: "default" | "sm" | "icon-sm";
  label?: string;
}) {
  const editing = Boolean(task);
  const renewalTask = task?.sourceType === "CERT_RENEWAL";
  const [open, setOpen] = useState(false);
  const { busy, run } = useAction();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fd = new FormData(form);
    if (task) {
      fd.set("id", task.id);
      await run(() => updateTaskAction(fd), { onSuccess: () => setOpen(false) });
    } else {
      await run(() => createTaskAction(fd), {
        onSuccess: () => {
          form.reset();
          setOpen(false);
        },
      });
    }
  }

  return (
    <>
      <Button type="button" variant={variant} size={size} onClick={() => setOpen(true)}>
        {editing ? <Pencil className="size-3.5" /> : <Plus className="size-4" />}
        {label ?? (editing ? "Edit" : "New task")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit task" : "New task"}</DialogTitle>
            <DialogDescription>
              {editing
                ? renewalTask
                  ? "Update the notes, status or manual urgency / importance override. Managed certificate fields stay in sync from the Certificate Vault."
                  : "Update the to-do details, owner, due date or manual urgency / importance override."
                : "Add a to-do item. Any signed-in user can create and assign tasks; the assignee is notified immediately."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={onSubmit} className="space-y-4">
            <Field label="Title" htmlFor="task-title" required>
              <Input
                id="task-title"
                name="title"
                defaultValue={task?.title ?? ""}
                placeholder="e.g. Renew Load Line Certificate survey booking"
                required
                minLength={3}
                maxLength={200}
                readOnly={renewalTask}
                aria-readonly={renewalTask || undefined}
                className={renewalTask ? "bg-slate-50 text-slate-500" : undefined}
              />
            </Field>
            <Field label="Description / notes" htmlFor="task-description">
              <Textarea
                id="task-description"
                name="description"
                rows={3}
                defaultValue={task?.description ?? ""}
                placeholder="Optional details, next steps or links."
                maxLength={2000}
              />
            </Field>
            <div className="grid gap-3.5 sm:grid-cols-2">
              <Field label="Vessel (optional)" htmlFor="task-vessel">
                <SelectNative
                  id="task-vessel"
                  name="vesselId"
                  defaultValue={task?.vesselId ?? ""}
                  disabled={renewalTask}
                  className={renewalTask ? "bg-slate-50 text-slate-500" : undefined}
                >
                  <option value="">No specific vessel</option>
                  {vessels.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </SelectNative>
                {renewalTask ? <input type="hidden" name="vesselId" value={task?.vesselId ?? ""} /> : null}
              </Field>
              <Field
                label="Assignee (optional)"
                htmlFor="task-assignee"
                hint={
                  renewalTask
                    ? "Set the responsible owner on the certificate to change the assignee."
                    : "Reassignment sends the new assignee an in-app notification."
                }
              >
                <SelectNative
                  id="task-assignee"
                  name="assigneeId"
                  defaultValue={task?.assigneeId ?? ""}
                  disabled={renewalTask}
                  className={renewalTask ? "bg-slate-50 text-slate-500" : undefined}
                >
                  <option value="">Unassigned</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </SelectNative>
                {renewalTask ? <input type="hidden" name="assigneeId" value={task?.assigneeId ?? ""} /> : null}
              </Field>
              <Field label="Due date (optional)" htmlFor="task-due">
                <Input
                  id="task-due"
                  name="dueDate"
                  type="date"
                  defaultValue={task?.dueDate ?? ""}
                  readOnly={renewalTask}
                  aria-readonly={renewalTask || undefined}
                  className={renewalTask ? "bg-slate-50 text-slate-500" : undefined}
                />
              </Field>
              {editing ? (
                <Field label="Status" htmlFor="task-status">
                  <SelectNative id="task-status" name="status" defaultValue={task?.status ?? "OPEN"}>
                    {TASK_STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {TASK_STATUS_LABELS[status]}
                      </option>
                    ))}
                  </SelectNative>
                </Field>
              ) : null}
            </div>
            {task?.sourceType === "CERT_RENEWAL" ? (
              <p className="rounded-lg border border-teal-200 bg-teal-50/60 px-3 py-2 text-xs leading-relaxed text-teal-800">
                This task is linked to a certificate renewal. Its title, due date, vessel and assignee stay in sync with the
                certificate; status, description and priority overrides are kept as you set them here.
              </p>
            ) : null}
            <PriorityOverrideFields
              urgencyOverride={task?.urgencyOverride ?? ""}
              importanceOverride={task?.importanceOverride ?? ""}
              suggested={task?.suggested}
              idPrefix="task-priority"
              hint="Leave Auto to classify from the due date and task importance (High for certificate renewals, Medium for other tasks). Choosing Low / Medium / High stores a manual override."
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                {editing ? "Save task" : "Create task"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function NewTaskButton({
  users,
  vessels,
}: {
  users: UserOptionLike[];
  vessels: VesselOption[];
}) {
  return <TaskDialogButton users={users} vessels={vessels} label="New task" />;
}

/* -------------------------------------------------------------------------- */
/* Delete confirmation                                                        */
/* -------------------------------------------------------------------------- */

function DeleteTaskButton({ task }: { task: TaskRow }) {
  const [open, setOpen] = useState(false);
  const { busy, run } = useAction();
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        title="Delete task"
        aria-label={`Delete task ${task.title}`}
        onClick={() => setOpen(true)}
      >
        <Trash2 className="size-3.5 text-slate-400" />
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this task?</AlertDialogTitle>
            <AlertDialogDescription>
              &ldquo;{task.title}&rdquo; will be permanently removed. This action is recorded in the audit log.
              {task.sourceType === "CERT_RENEWAL"
                ? " If the certificate is still active inside the 90-day renewal window, a renewal task will be recreated automatically on the next sync."
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(event) => {
                event.preventDefault();
                void run(() => deleteTaskAction(task.id), { onSuccess: () => setOpen(false) });
              }}
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              Delete task
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* Main client view                                                           */
/* -------------------------------------------------------------------------- */

export function TasksClient({
  rows,
  users,
  vessels,
  focusId,
  openCount,
  overdueCount,
}: {
  rows: TaskRow[];
  users: UserOptionLike[];
  vessels: VesselOption[];
  focusId: string;
  openCount: number;
  overdueCount: number;
}) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [assigneeFilter, setAssigneeFilter] = useState("");
  const [quadrantFilter, setQuadrantFilter] = useState("");
  const { busy, run } = useAction();

  useEffect(() => {
    if (!focusId) return;
    const el = document.getElementById(`task-${focusId}`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [focusId]);

  const searchFiltered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (assigneeFilter && r.assigneeId !== assigneeFilter) return false;
      if (q) {
        const haystack = [r.title, r.description, r.vesselName ?? "", r.assigneeName ?? "", r.createdByName]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [rows, query, assigneeFilter]);

  const listRows = useMemo(() => {
    return searchFiltered.filter((r) => {
      if (statusFilter) {
        if (statusFilter === "ACTIVE" ? r.status === "DONE" : r.status !== statusFilter) return false;
      }
      if (quadrantFilter && r.quadrant !== quadrantFilter) return false;
      return true;
    });
  }, [searchFiltered, statusFilter, quadrantFilter]);

  const matrixRows = searchFiltered.filter((r) => r.status !== "DONE");
  const doneCount = rows.filter((r) => r.status === "DONE").length;
  const hasFilters = Boolean(query || statusFilter || assigneeFilter || quadrantFilter);
  const unassignedCount = rows.filter((r) => r.status !== "DONE" && !r.assigneeId).length;

  return (
    <div className="space-y-5">
      {/* KPI strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="text-[.75rem] font-semibold tracking-[0.06em] text-slate-500 uppercase">Active tasks</div>
          <div className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">{openCount}</div>
          <div className="mt-0.5 text-xs text-slate-500">{doneCount} completed</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="text-[.75rem] font-semibold tracking-[0.06em] text-slate-500 uppercase">Overdue</div>
          <div className={cn("mt-1 text-2xl font-semibold tabular-nums", overdueCount > 0 ? "text-red-600" : "text-slate-900")}>
            {overdueCount}
          </div>
          <div className="mt-0.5 text-xs text-slate-500">Open tasks past due date</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="text-[.75rem] font-semibold tracking-[0.06em] text-slate-500 uppercase">Do First</div>
          <div className="mt-1 text-2xl font-semibold text-red-600 tabular-nums">
            {matrixRows.filter((r) => r.quadrant === "DO_FIRST").length}
          </div>
          <div className="mt-0.5 text-xs text-slate-500">Urgent + important active tasks</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="text-[.75rem] font-semibold tracking-[0.06em] text-slate-500 uppercase">Unassigned</div>
          <div className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">{unassignedCount}</div>
          <div className="mt-0.5 text-xs text-slate-500">Active tasks without an owner</div>
        </div>
      </div>

      {/* Eisenhower 2x2 matrix */}
      <section>
        <div className="mb-2.5 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-[1.0625rem] font-semibold text-slate-900">Eisenhower matrix</h2>
            <p className="text-xs text-slate-500">
              Active (not done) tasks placed by urgency and importance. Medium counts as urgent / important.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[.75rem] text-slate-500">
            <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-red-500" /> Do First</span>
            <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-blue-500" /> Schedule</span>
            <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-orange-500" /> Delegate</span>
            <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-slate-400" /> Later</span>
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {QUADRANTS.map((quadrant) => {
            const meta = QUADRANT_META[quadrant];
            const items = matrixRows.filter((r) => r.quadrant === quadrant);
            const borderTone =
              quadrant === "DO_FIRST"
                ? "border-t-red-500"
                : quadrant === "SCHEDULE"
                  ? "border-t-blue-500"
                  : quadrant === "DELEGATE"
                    ? "border-t-orange-500"
                    : "border-t-slate-400";
            return (
              <div
                key={quadrant}
                className={cn(
                  "rounded-xl border border-t-4 border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]",
                  borderTone,
                )}
              >
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 px-4 py-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className={cn("size-2 rounded-full", meta.dotClass)} />
                      <h3 className="text-sm font-semibold text-slate-900">{meta.label}</h3>
                      <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[.7188rem] font-semibold text-slate-600 tabular-nums">
                        {items.length}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {meta.action} · {meta.description}
                    </p>
                  </div>
                </div>
                {items.length === 0 ? (
                  <p className="px-4 py-5 text-xs text-slate-400">No active tasks in this quadrant.</p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {items.map((task) => (
                      <li key={task.id} className="px-4 py-2.5">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="text-[.9688rem] leading-snug font-medium text-slate-800">{task.title}</div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[.75rem] text-slate-500">
                              <DueLabel row={task} />
                              {task.vesselName ? (
                                <span className="inline-flex items-center gap-1">
                                  <Ship className="size-3" /> {task.vesselName}
                                </span>
                              ) : null}
                              <span className="inline-flex items-center gap-1">
                                <User className="size-3" /> {task.assigneeName ?? "Unassigned"}
                              </span>
                              {task.sourceType === "CERT_RENEWAL" ? (
                                <span className="inline-flex items-center gap-1 text-teal-700">
                                  Certificate renewal
                                </span>
                              ) : null}
                            </div>
                          </div>
                          <PriorityBadges
                            urgency={task.urgency}
                            importance={task.importance}
                            urgencyOverridden={Boolean(task.urgencyOverride)}
                            importanceOverridden={Boolean(task.importanceOverride)}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Filters + to-do list */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-100 px-4 py-3.5">
          <div>
            <h2 className="text-[1.0625rem] font-semibold text-slate-900">To-do list</h2>
            <p className="text-xs text-slate-500">
              {listRows.length} of {rows.length} task(s) shown. Status changes and edits are recorded in the audit log.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-slate-400" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search tasks…"
                className="h-9 w-52 pl-8"
                aria-label="Search tasks"
              />
            </div>
            <SelectNative
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-9 w-36"
              aria-label="Filter by status"
            >
              <option value="">All statuses</option>
              <option value="ACTIVE">Active (not done)</option>
              {TASK_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {TASK_STATUS_LABELS[s]}
                </option>
              ))}
            </SelectNative>
            <SelectNative
              value={assigneeFilter}
              onChange={(e) => setAssigneeFilter(e.target.value)}
              className="h-9 w-44"
              aria-label="Filter by assignee"
            >
              <option value="">All assignees</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </SelectNative>
            <SelectNative
              value={quadrantFilter}
              onChange={(e) => setQuadrantFilter(e.target.value)}
              className="h-9 w-40"
              aria-label="Filter by quadrant"
            >
              <option value="">All quadrants</option>
              {QUADRANTS.map((q) => (
                <option key={q} value={q}>
                  {QUADRANT_META[q].label}
                </option>
              ))}
            </SelectNative>
            {hasFilters ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setQuery("");
                  setStatusFilter("");
                  setAssigneeFilter("");
                  setQuadrantFilter("");
                }}
              >
                <X className="size-3.5" /> Clear
              </Button>
            ) : null}
          </div>
        </div>

        {listRows.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={ListTodo}
              compact
              title={rows.length === 0 ? "No tasks yet" : "No tasks match these filters"}
              description={
                rows.length === 0
                  ? "Create a to-do task, convert a due safety drill from the Audits & NCRs page, or add an active certificate inside the 90-day renewal window. Certificate renewal tasks appear here automatically."
                  : "Adjust the search, status, assignee or quadrant filters."
              }
              action={
                rows.length === 0 ? <TaskDialogButton users={users} vessels={vessels} label="New task" /> : undefined
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-left text-[.75rem] font-semibold tracking-[0.06em] whitespace-nowrap text-slate-500 uppercase">
                  <th className="px-4 py-3">Task</th>
                  <th className="px-3 py-3">Priority</th>
                  <th className="px-3 py-3">Due</th>
                  <th className="px-3 py-3">Vessel</th>
                  <th className="px-3 py-3">Assignee</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {listRows.map((task) => {
                  const focused = task.id === focusId;
                  const nextAction =
                    task.status === "DONE"
                      ? { label: "Reopen", status: "OPEN", icon: RotateCcw }
                      : task.status === "OPEN"
                        ? { label: "Start", status: "IN_PROGRESS", icon: Play }
                        : { label: "Done", status: "DONE", icon: CheckCircle2 };
                  const NextIcon = nextAction.icon;
                  return (
                    <tr
                      key={task.id}
                      id={`task-${task.id}`}
                      className={cn(
                        "align-top transition-colors hover:bg-slate-50/60",
                        focused ? "bg-teal-50/60 ring-1 ring-inset ring-teal-300" : "",
                        task.status === "DONE" ? "opacity-75" : "",
                      )}
                    >
                      <td className="max-w-[340px] px-4 py-3.5">
                        <div className={cn("text-[.9688rem] font-medium text-slate-800", task.status === "DONE" ? "line-through" : "")}>
                          {task.title}
                        </div>
                        {task.description ? (
                          <div className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-500">{task.description}</div>
                        ) : null}
                        <div className="mt-1 text-[.75rem] text-slate-400">
                          {task.sourceType === "CERT_RENEWAL" ? (
                            <>
                              <span className="text-teal-700">Auto · certificate renewal</span>
                              {task.sourceCertificateId ? (
                                <>
                                  {" · "}
                                  <Link
                                    href={`/certificates?focus=${task.sourceCertificateId}`}
                                    className="font-medium text-teal-700 hover:underline"
                                  >
                                    View certificate
                                  </Link>
                                </>
                              ) : null}
                            </>
                          ) : (
                            <>
                              Created by {task.createdByName}
                              {task.sourceType === "DRILL_DUE" ? " · from drill due list" : ""}
                            </>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-3.5">
                        <PriorityBadges
                          urgency={task.urgency}
                          importance={task.importance}
                          urgencyOverridden={Boolean(task.urgencyOverride)}
                          importanceOverridden={Boolean(task.importanceOverride)}
                        />
                        <div className="mt-1 text-[.7188rem] text-slate-400">
                          {task.overridden
                            ? "Manual override"
                            : `Auto: U ${PRIORITY_LEVEL_LABELS[task.suggested.urgency]} / I ${PRIORITY_LEVEL_LABELS[task.suggested.importance]}`}
                        </div>
                      </td>
                      <td className="px-3 py-3.5 text-[.8438rem] whitespace-nowrap">
                        <DueLabel row={task} />
                      </td>
                      <td className="px-3 py-3.5 text-[.8438rem] text-slate-600">{task.vesselName ?? "—"}</td>
                      <td className="px-3 py-3.5 text-[.8438rem] text-slate-600">
                        {task.assigneeName ?? <span className="text-slate-400">Unassigned</span>}
                      </td>
                      <td className="px-3 py-3.5">
                        <StatusPill status={task.status} />
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center justify-end gap-1">
                          {task.canEdit ? (
                            <>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={busy}
                                onClick={() => {
                                  const fd = new FormData();
                                  fd.set("id", task.id);
                                  fd.set("status", nextAction.status);
                                  void run(() => setTaskStatusAction(fd));
                                }}
                              >
                                <NextIcon className="size-3.5" />
                                {nextAction.label}
                              </Button>
                              <TaskDialogButton
                                task={task}
                                users={users}
                                vessels={vessels}
                                variant="ghost"
                                size="sm"
                                label="Edit"
                              />
                              <DeleteTaskButton task={task} />
                            </>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[.75rem] text-slate-400" title="Only the creator, assignee, certificate manager (for renewal tasks) or a System Admin can edit or delete this task">
                              View only
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
