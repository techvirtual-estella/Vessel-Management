"use client";

import { useState, type FormEvent } from "react";
import { ListTodo, Loader2, Plus, Trash2 } from "lucide-react";
import { deleteDrillAction, logDrillAction } from "@/actions/drills";
import { convertDrillDueToTaskAction } from "@/actions/tasks";
import { Field } from "@/components/shared/field";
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
import { DRILL_TYPES, DRILL_TYPE_META } from "@/lib/constants";
import { todayIso } from "@/lib/dates";

export type DrillVesselOption = { id: string; name: string };

/** One-click conversion of a due/overdue/missing drill into a standalone to-do task. */
export function ConvertDrillTaskButton({
  vesselId,
  drillType,
  dueDate,
  label,
}: {
  vesselId: string;
  drillType: string;
  dueDate: string;
  label: string;
}) {
  const { busy, run } = useAction();
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      disabled={busy}
      aria-label={`Convert to task: ${label}`}
      title="Convert to task (adds to the Tasks to-do list)"
      className="size-7 text-slate-400 hover:bg-teal-50 hover:text-teal-700"
      onClick={() => {
        const fd = new FormData();
        fd.set("vesselId", vesselId);
        fd.set("drillType", drillType);
        fd.set("dueDate", dueDate);
        void run(() => convertDrillDueToTaskAction(fd));
      }}
    >
      {busy ? <Loader2 className="size-3.5 animate-spin" /> : <ListTodo className="size-4" />}
    </Button>
  );
}

export function LogDrillButton({
  vessels,
  defaultVesselId,
  defaultDrillType,
  label,
  variant = "default",
  size = "default",
  compact = false,
}: {
  vessels: DrillVesselOption[];
  defaultVesselId?: string;
  defaultDrillType?: string;
  label?: string;
  variant?: "default" | "outline" | "secondary" | "ghost";
  size?: "default" | "sm";
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { busy, run } = useAction();
  const today = todayIso();
  const initialVessel =
    defaultVesselId && vessels.some((v) => v.id === defaultVesselId)
      ? defaultVesselId
      : (vessels[0]?.id ?? "");
  const initialType = defaultDrillType ?? "FIRE";

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    await run(() => logDrillAction(fd), { onSuccess: () => setOpen(false) });
  }

  const trigger = compact ? (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      onClick={() => setOpen(true)}
      disabled={vessels.length === 0}
      aria-label={label ?? "Log drill"}
      title={label ?? "Log drill"}
      className="size-7 text-slate-400 hover:bg-teal-50 hover:text-teal-700"
    >
      <Plus className="size-4" />
    </Button>
  ) : (
    <Button type="button" variant={variant} size={size} onClick={() => setOpen(true)} disabled={vessels.length === 0}>
      <Plus className="size-4" />
      {label ?? "Log drill"}
    </Button>
  );

  return (
    <>
      {trigger}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Log a safety drill</DialogTitle>
            <DialogDescription>
              Record a completed drill. The readiness matrix recalculates the next due date from the drill interval.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="grid gap-3.5 sm:grid-cols-2">
              <Field label="Vessel" htmlFor="drill-vessel" required>
                <SelectNative id="drill-vessel" name="vesselId" defaultValue={initialVessel} required>
                  {vessels.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </SelectNative>
              </Field>
              <Field label="Drill type" htmlFor="drill-type" required>
                <SelectNative id="drill-type" name="drillType" defaultValue={initialType} required>
                  {DRILL_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {DRILL_TYPE_META[type].label} (every {DRILL_TYPE_META[type].intervalDays} days)
                    </option>
                  ))}
                </SelectNative>
              </Field>
              <Field label="Date completed" htmlFor="drill-date" required hint="Cannot be in the future." className="sm:col-span-2">
                <Input id="drill-date" name="completedDate" type="date" defaultValue={today} max={today} required />
              </Field>
              <Field label="Remarks" htmlFor="drill-remarks" className="sm:col-span-2">
                <Textarea
                  id="drill-remarks"
                  name="remarks"
                  rows={3}
                  placeholder="Participants, scenarios exercised, equipment used, observations / deficiencies…"
                />
              </Field>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                Log drill
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function DeleteDrillButton({ drillId, label }: { drillId: string; label: string }) {
  const [open, setOpen] = useState(false);
  const { busy, run } = useAction();

  async function onDelete() {
    const result = await run(() => deleteDrillAction(drillId));
    if (result?.ok) setOpen(false);
  }

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={() => setOpen(true)}
        disabled={busy}
        aria-label={`Delete drill log: ${label}`}
        title="Delete drill log entry"
        className="size-7 text-slate-400 hover:bg-red-50 hover:text-red-600"
      >
        <Trash2 className="size-3.5" />
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this drill log entry?</AlertDialogTitle>
            <AlertDialogDescription>
              {label}. This removes the entry from the readiness matrix and the drill log. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep entry</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={onDelete}>
              <Trash2 className="size-4" /> Delete entry
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
