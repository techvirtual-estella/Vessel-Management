"use client";

import { useState, type FormEvent } from "react";
import { Loader2, Pencil, Plus } from "lucide-react";
import { saveVesselAction } from "@/actions/vessels";
import { Field } from "@/components/shared/field";
import { SelectNative } from "@/components/shared/select-native";
import { useAction } from "@/components/shared/use-action";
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
  VESSEL_STATUSES,
  VESSEL_STATUS_LABELS,
  VESSEL_TYPES,
  VESSEL_TYPE_LABELS,
} from "@/lib/constants";

export type VesselFormValues = {
  id: string;
  name: string;
  imoNumber: string;
  callSign: string;
  type: string;
  status: string;
  grossTonnage: string;
  yearBuilt: string;
  mainEngineMake: string;
  mainEngineModel: string;
  auxGenerators: string;
  notes: string;
};

export function VesselDialogButton({
  vessel,
  label,
  variant = "default",
  size = "default",
}: {
  vessel?: VesselFormValues;
  label?: string;
  variant?: "default" | "outline" | "secondary";
  size?: "default" | "sm";
}) {
  const editing = Boolean(vessel);
  const [open, setOpen] = useState(false);
  const { busy, run } = useAction();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    if (vessel?.id) fd.set("id", vessel.id);
    await run(() => saveVesselAction(fd), {
      onSuccess: () => setOpen(false),
    });
  }

  return (
    <>
      <Button type="button" variant={variant} size={size} onClick={() => setOpen(true)}>
        {editing ? <Pencil className="size-3.5" /> : <Plus className="size-4" />}
        {label ?? (editing ? "Edit vessel" : "Add vessel")}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing ? `Edit ${vessel?.name}` : "Add a vessel"}</DialogTitle>
            <DialogDescription>
              {editing
                ? "Update the vessel profile. Status changes are written to the audit log."
                : "Register a vessel so certificates, equipment, maintenance and audits can be tracked against it."}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={onSubmit} className="space-y-4">
            <div className="grid gap-3.5 sm:grid-cols-2">
              <Field label="Vessel name" htmlFor="vessel-name" required className="sm:col-span-2">
                <Input
                  id="vessel-name"
                  name="name"
                  defaultValue={vessel?.name ?? ""}
                  placeholder="e.g. MV Island Horizon"
                  required
                  minLength={2}
                  maxLength={120}
                />
              </Field>

              <Field label="Vessel type" htmlFor="vessel-type" required>
                <SelectNative id="vessel-type" name="type" defaultValue={vessel?.type ?? "RORO"}>
                  {VESSEL_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {VESSEL_TYPE_LABELS[type]}
                    </option>
                  ))}
                </SelectNative>
              </Field>

              <Field label="Operational status" htmlFor="vessel-status" required>
                <SelectNative id="vessel-status" name="status" defaultValue={vessel?.status ?? "IN_SERVICE"}>
                  {VESSEL_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {VESSEL_STATUS_LABELS[status]}
                    </option>
                  ))}
                </SelectNative>
              </Field>

              <Field label="IMO / Official number" htmlFor="vessel-imo" hint="Unique identifier, if issued.">
                <Input
                  id="vessel-imo"
                  name="imoNumber"
                  defaultValue={vessel?.imoNumber ?? ""}
                  placeholder="e.g. 9876543"
                  maxLength={30}
                />
              </Field>

              <Field label="Call sign" htmlFor="vessel-call-sign">
                <Input
                  id="vessel-call-sign"
                  name="callSign"
                  defaultValue={vessel?.callSign ?? ""}
                  placeholder="e.g. DUH-4821"
                  maxLength={30}
                />
              </Field>

              <Field label="Gross tonnage" htmlFor="vessel-gt">
                <Input
                  id="vessel-gt"
                  name="grossTonnage"
                  type="number"
                  step="0.01"
                  min="0"
                  defaultValue={vessel?.grossTonnage ?? ""}
                  placeholder="e.g. 1250.50"
                />
              </Field>

              <Field label="Year built" htmlFor="vessel-year">
                <Input
                  id="vessel-year"
                  name="yearBuilt"
                  type="number"
                  min="1850"
                  max="2100"
                  step="1"
                  defaultValue={vessel?.yearBuilt ?? ""}
                  placeholder="e.g. 2008"
                />
              </Field>

              <Field label="Main engine make" htmlFor="vessel-me-make">
                <Input
                  id="vessel-me-make"
                  name="mainEngineMake"
                  defaultValue={vessel?.mainEngineMake ?? ""}
                  placeholder="e.g. Caterpillar"
                />
              </Field>

              <Field label="Main engine model / rating" htmlFor="vessel-me-model">
                <Input
                  id="vessel-me-model"
                  name="mainEngineModel"
                  defaultValue={vessel?.mainEngineModel ?? ""}
                  placeholder="e.g. 2 × 3512B Marine Diesel"
                />
              </Field>

              <Field label="Auxiliary generators" htmlFor="vessel-aux" className="sm:col-span-2">
                <Input
                  id="vessel-aux"
                  name="auxGenerators"
                  defaultValue={vessel?.auxGenerators ?? ""}
                  placeholder="e.g. 2 × Cummins 6BT5.9-GM (120 kVA each)"
                />
              </Field>

              <Field label="Notes" htmlFor="vessel-notes" className="sm:col-span-2">
                <Textarea
                  id="vessel-notes"
                  name="notes"
                  rows={3}
                  defaultValue={vessel?.notes ?? ""}
                  placeholder="Routes, class notation, remarks for the management team…"
                />
              </Field>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                {editing ? "Save changes" : "Add vessel"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
