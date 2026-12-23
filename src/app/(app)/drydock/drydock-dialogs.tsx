"use client";

import { useState, type FormEvent } from "react";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { deleteDrydockAction, saveDrydockAction } from "@/actions/drydock";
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
import { DRYDOCK_STATUSES, DRYDOCK_STATUS_LABELS } from "@/lib/constants";
import { formatDate, todayIso } from "@/lib/dates";
import { formatPeso } from "@/lib/format";

export type DrydockVesselOption = { id: string; name: string };

export type DrydockJobRow = {
  id: string;
  jobNumber: string;
  vesselId: string;
  vesselName: string;
  yard: string;
  scope: string;
  status: string;
  plannedStartDate: string;
  plannedEndDate: string;
  actualStartDate: string;
  actualEndDate: string;
  estimatedCost: number;
  actualCost: number | null;
  notes: string;
  postedToOpex: boolean;
};

function DrydockFormFields({
  vessels,
  defaults,
}: {
  vessels: DrydockVesselOption[];
  defaults?: Partial<DrydockJobRow>;
}) {
  const [status, setStatus] = useState(defaults?.status ?? "PLANNED");
  const needsActualStart = status === "IN_PROGRESS" || status === "COMPLETED";
  const needsActualEnd = status === "COMPLETED";

  return (
    <div className="grid gap-3.5 sm:grid-cols-2">
      <Field label="Vessel" htmlFor="dd-vessel" required>
        <SelectNative id="dd-vessel" name="vesselId" defaultValue={defaults?.vesselId ?? vessels[0]?.id ?? ""} required>
          {vessels.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </SelectNative>
      </Field>
      <Field label="Status" htmlFor="dd-status" required hint="In Progress moves the vessel to Drydock; completing or cancelling returns it to In Service when no other job is active.">
        <SelectNative id="dd-status" name="status" value={status} onChange={(e) => setStatus(e.target.value)} required>
          {DRYDOCK_STATUSES.map((s) => (
            <option key={s} value={s}>
              {DRYDOCK_STATUS_LABELS[s]}
            </option>
          ))}
        </SelectNative>
      </Field>
      <Field label="Shipyard / facility" htmlFor="dd-yard" required className="sm:col-span-2">
        <Input
          id="dd-yard"
          name="yard"
          defaultValue={defaults?.yard ?? ""}
          placeholder="e.g. Keppel Batangas Shipyard"
          maxLength={160}
          required
        />
      </Field>
      <Field label="Scope of work" htmlFor="dd-scope" required className="sm:col-span-2">
        <Textarea
          id="dd-scope"
          name="scope"
          rows={3}
          defaultValue={defaults?.scope ?? ""}
          placeholder="e.g. Hull blasting and painting, sea chest cleaning, anode renewal, tail shaft survey, class special survey items."
          maxLength={2000}
          required
        />
      </Field>
      <Field label="Planned start" htmlFor="dd-planned-start" required>
        <Input
          id="dd-planned-start"
          name="plannedStartDate"
          type="date"
          defaultValue={defaults?.plannedStartDate ?? todayIso()}
          required
        />
      </Field>
      <Field label="Planned end" htmlFor="dd-planned-end" required>
        <Input
          id="dd-planned-end"
          name="plannedEndDate"
          type="date"
          defaultValue={defaults?.plannedEndDate ?? ""}
          required
        />
      </Field>
      <Field label={needsActualStart ? "Actual start" : "Actual start — optional"} htmlFor="dd-actual-start" required={needsActualStart}>
        <Input
          id="dd-actual-start"
          name="actualStartDate"
          type="date"
          defaultValue={defaults?.actualStartDate ?? ""}
          required={needsActualStart}
        />
      </Field>
      <Field label={needsActualEnd ? "Actual end" : "Actual end — optional"} htmlFor="dd-actual-end" required={needsActualEnd}>
        <Input
          id="dd-actual-end"
          name="actualEndDate"
          type="date"
          defaultValue={defaults?.actualEndDate ?? ""}
          required={needsActualEnd}
        />
      </Field>
      <Field label="Estimated cost (₱)" htmlFor="dd-estimated" required>
        <Input
          id="dd-estimated"
          name="estimatedCost"
          type="number"
          step="0.01"
          min="0"
          defaultValue={defaults?.estimatedCost ?? ""}
          placeholder="e.g. 4800000.00"
          required
        />
      </Field>
      <Field
        label="Actual cost (₱) — optional"
        htmlFor="dd-actual-cost"
        hint="A positive actual cost is auto-posted to OPEX as a Drydock entry and kept in sync."
      >
        <Input
          id="dd-actual-cost"
          name="actualCost"
          type="number"
          step="0.01"
          min="0"
          defaultValue={defaults?.actualCost ?? ""}
          placeholder="e.g. 5125000.00"
        />
      </Field>
      <Field label="Notes" htmlFor="dd-notes" className="sm:col-span-2">
        <Textarea
          id="dd-notes"
          name="notes"
          rows={2}
          defaultValue={defaults?.notes ?? ""}
          placeholder="Class survey items, yard contact, warranty remarks…"
          maxLength={1000}
        />
      </Field>
    </div>
  );
}

export function DrydockDialogButton({
  vessels,
  job,
  variant = "default",
  size = "default",
  label,
}: {
  vessels: DrydockVesselOption[];
  job?: DrydockJobRow;
  variant?: "default" | "outline" | "secondary";
  size?: "default" | "sm";
  label?: string;
}) {
  const editing = Boolean(job);
  const [open, setOpen] = useState(false);
  const { busy, run } = useAction();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    if (job?.id) fd.set("id", job.id);
    await run(() => saveDrydockAction(fd), { onSuccess: () => setOpen(false) });
  }

  return (
    <>
      <Button type="button" variant={variant} size={size} onClick={() => setOpen(true)} disabled={vessels.length === 0}>
        {editing ? <Pencil className="size-3.5" /> : <Plus className="size-4" />}
        {label ?? (editing ? "Edit" : "Schedule drydock")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing ? `Edit ${job?.jobNumber}` : "Schedule drydock job"}</DialogTitle>
            <DialogDescription>
              {editing
                ? `${job?.vesselName} · ${job?.yard}. The job number stays fixed; changes are written to the audit log.`
                : `Record planned vs. actual drydocking dates. The job number (DD-${todayIso().slice(0, 4)}-…) is assigned on save.`}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={onSubmit} className="space-y-4">
            <DrydockFormFields vessels={vessels} defaults={job} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                {editing ? "Save changes" : "Save drydock job"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function DrydockRowActions({
  job,
  vessels,
  canManage,
}: {
  job: DrydockJobRow;
  vessels: DrydockVesselOption[];
  canManage: boolean;
}) {
  const [deleting, setDeleting] = useState(false);
  const { busy, run } = useAction();

  if (!canManage) return <span className="text-xs text-slate-400">—</span>;

  async function onDelete() {
    const result = await run(() => deleteDrydockAction(job.id));
    if (result?.ok) setDeleting(false);
  }

  return (
    <div className="flex items-center justify-end gap-1.5">
      <DrydockDialogButton vessels={vessels} job={job} variant="outline" size="sm" label="Edit" />
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        disabled={busy}
        onClick={() => setDeleting(true)}
        aria-label={`Delete drydock job ${job.jobNumber} for ${job.vesselName}`}
        title="Delete job"
        className="text-slate-500 hover:bg-red-50 hover:text-red-600"
      >
        <Trash2 className="size-3.5" />
      </Button>
      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete drydock job {job.jobNumber}?</AlertDialogTitle>
            <AlertDialogDescription>
              {job.vesselName} · {job.yard} · {formatDate(job.plannedStartDate)} → {formatDate(job.plannedEndDate)}
              {job.actualCost !== null && job.actualCost > 0
                ? ` · The linked OPEX Drydock entry (${formatPeso(job.actualCost)}) will also be removed.`
                : ""}{" "}
              This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep job</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={onDelete}>
              <Trash2 className="size-4" /> Delete job
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
