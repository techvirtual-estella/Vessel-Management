"use client";

import { useState, type FormEvent } from "react";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { deleteEquipmentAction, saveEquipmentAction } from "@/actions/equipment";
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
import { EQUIPMENT_CATEGORIES, EQUIPMENT_CATEGORY_LABELS } from "@/lib/constants";

export type EquipmentRow = {
  id: string;
  vesselId: string;
  vesselName: string;
  category: string;
  name: string;
  model: string;
  serialNumber: string;
  runningHours: string;
  lastServiceDate: string;
  notes: string;
  linkedDefects: number;
};

export type EquipmentVesselOption = { id: string; name: string };

function EquipmentFormFields({
  vessels,
  defaults,
}: {
  vessels: EquipmentVesselOption[];
  defaults?: Partial<EquipmentRow>;
}) {
  return (
    <div className="grid gap-3.5 sm:grid-cols-2">
      <Field label="Vessel" htmlFor="eq-vessel" required>
        <SelectNative id="eq-vessel" name="vesselId" defaultValue={defaults?.vesselId ?? vessels[0]?.id ?? ""} required>
          {vessels.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </SelectNative>
      </Field>
      <Field label="Category" htmlFor="eq-category" required>
        <SelectNative id="eq-category" name="category" defaultValue={defaults?.category ?? "MAIN_ENGINES"} required>
          {EQUIPMENT_CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {EQUIPMENT_CATEGORY_LABELS[cat]}
            </option>
          ))}
        </SelectNative>
      </Field>
      <Field label="Equipment name" htmlFor="eq-name" required className="sm:col-span-2">
        <Input
          id="eq-name"
          name="name"
          defaultValue={defaults?.name ?? ""}
          placeholder="e.g. Main Engine No. 1"
          required
          minLength={2}
        />
      </Field>
      <Field label="Make / model" htmlFor="eq-model">
        <Input id="eq-model" name="model" defaultValue={defaults?.model ?? ""} placeholder="e.g. Caterpillar 3512B" />
      </Field>
      <Field label="Serial number" htmlFor="eq-serial">
        <Input id="eq-serial" name="serialNumber" defaultValue={defaults?.serialNumber ?? ""} placeholder="e.g. CAT-3512B-88121" />
      </Field>
      <Field label="Running hours" htmlFor="eq-hours">
        <Input
          id="eq-hours"
          name="runningHours"
          type="number"
          step="0.1"
          min="0"
          defaultValue={defaults?.runningHours ?? ""}
          placeholder="e.g. 28450"
        />
      </Field>
      <Field label="Last service date" htmlFor="eq-service">
        <Input id="eq-service" name="lastServiceDate" type="date" defaultValue={defaults?.lastServiceDate ?? ""} />
      </Field>
      <Field label="Notes" htmlFor="eq-notes" className="sm:col-span-2">
        <Textarea id="eq-notes" name="notes" rows={2} defaultValue={defaults?.notes ?? ""} placeholder="Overhaul history, remarks…" />
      </Field>
    </div>
  );
}

export function EquipmentDialogButton({
  vessels,
  equipment,
  variant = "default",
  size = "default",
  label,
}: {
  vessels: EquipmentVesselOption[];
  equipment?: EquipmentRow;
  variant?: "default" | "outline" | "secondary";
  size?: "default" | "sm";
  label?: string;
}) {
  const editing = Boolean(equipment);
  const [open, setOpen] = useState(false);
  const { busy, run } = useAction();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    if (equipment?.id) fd.set("id", equipment.id);
    await run(() => saveEquipmentAction(fd), { onSuccess: () => setOpen(false) });
  }

  return (
    <>
      <Button type="button" variant={variant} size={size} onClick={() => setOpen(true)}>
        {editing ? <Pencil className="size-3.5" /> : <Plus className="size-4" />}
        {label ?? (editing ? "Edit" : "Add equipment")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{editing ? `Edit ${equipment?.name}` : "Add equipment"}</DialogTitle>
            <DialogDescription>
              {editing
                ? "Update the equipment record. Past service dates help flag overdue maintenance."
                : "Register machinery, ramps, life-saving or fire-fighting equipment so defects can be linked to it."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={onSubmit} className="space-y-4">
            <EquipmentFormFields vessels={vessels} defaults={equipment} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                {editing ? "Save changes" : "Add equipment"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function EquipmentRowActions({
  item,
  vessels,
  canManage,
}: {
  item: EquipmentRow;
  vessels: EquipmentVesselOption[];
  canManage: boolean;
}) {
  const [deleting, setDeleting] = useState(false);
  const { busy, run } = useAction();

  if (!canManage) return <span className="text-xs text-slate-400">—</span>;

  return (
    <div className="flex items-center justify-end gap-1.5">
      <EquipmentDialogButton vessels={vessels} equipment={item} variant="outline" size="sm" label="Edit" />
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        disabled={busy || item.linkedDefects > 0}
        title={
          item.linkedDefects > 0
            ? `Cannot delete: ${item.linkedDefects} work order(s) reference this equipment`
            : "Delete equipment"
        }
        aria-label={`Delete ${item.name}`}
        onClick={() => setDeleting(true)}
        className="text-slate-500 hover:bg-red-50 hover:text-red-600"
      >
        <Trash2 className="size-3.5" />
      </Button>

      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {item.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {item.vesselName} · {item.category.replace(/_/g, " ")}. This removes the equipment record from the
              vessel. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => run(() => deleteEquipmentAction(item.id))}>
              <Trash2 className="size-4" /> Delete equipment
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
