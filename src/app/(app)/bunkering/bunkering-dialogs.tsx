"use client";

import { useState, type FormEvent } from "react";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { deleteBunkerAction, saveBunkerAction } from "@/actions/bunkering";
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
import {
  BUNKER_GRADES,
  BUNKER_GRADE_META,
  bunkerMetersToLiters,
  type BunkerGradeKey,
} from "@/lib/constants";
import { formatDate, todayIso } from "@/lib/dates";
import { formatLiters, formatNumber, formatPeso } from "@/lib/format";

export type BunkerVesselOption = { id: string; name: string };

export type BunkerRow = {
  id: string;
  vesselId: string;
  vesselName: string;
  bunkerDate: string;
  port: string;
  grade: string;
  quantityMt: number;
  pricePerMt: number;
  totalCost: number;
  supplier: string;
  reference: string;
  remarks: string;
  postedToOpex: boolean;
};

function BunkerFormFields({
  vessels,
  defaults,
}: {
  vessels: BunkerVesselOption[];
  defaults?: Partial<BunkerRow>;
}) {
  const [grade, setGrade] = useState(defaults?.grade ?? "VLSFO");
  const [quantity, setQuantity] = useState(defaults?.quantityMt !== undefined ? String(defaults.quantityMt) : "");
  const [price, setPrice] = useState(defaults?.pricePerMt !== undefined ? String(defaults.pricePerMt) : "");

  const qtyNum = Number(quantity);
  const priceNum = Number(price);
  const totalPreview =
    Number.isFinite(qtyNum) && Number.isFinite(priceNum) && qtyNum > 0 && priceNum > 0
      ? Math.round(qtyNum * priceNum * 100) / 100
      : null;
  const litersPreview =
    totalPreview !== null ? bunkerMetersToLiters(qtyNum, grade as BunkerGradeKey) : null;

  return (
    <div className="grid gap-3.5 sm:grid-cols-2">
      <Field label="Vessel" htmlFor="bk-vessel" required>
        <SelectNative id="bk-vessel" name="vesselId" defaultValue={defaults?.vesselId ?? vessels[0]?.id ?? ""} required>
          {vessels.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </SelectNative>
      </Field>
      <Field label="Bunkering date" htmlFor="bk-date" required>
        <Input id="bk-date" name="bunkerDate" type="date" defaultValue={defaults?.bunkerDate ?? todayIso()} required />
      </Field>
      <Field label="Port" htmlFor="bk-port" required>
        <Input
          id="bk-port"
          name="port"
          defaultValue={defaults?.port ?? ""}
          placeholder="e.g. Batangas Anchorage"
          maxLength={120}
          required
        />
      </Field>
      <Field label="Fuel grade" htmlFor="bk-grade" required>
        <SelectNative id="bk-grade" name="grade" value={grade} onChange={(e) => setGrade(e.target.value)} required>
          {BUNKER_GRADES.map((g) => (
            <option key={g} value={g}>
              {BUNKER_GRADE_META[g].label}
            </option>
          ))}
        </SelectNative>
      </Field>
      <Field label="Quantity (MT)" htmlFor="bk-quantity" required>
        <Input
          id="bk-quantity"
          name="quantityMt"
          type="number"
          step="0.01"
          min="0.01"
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
          placeholder="e.g. 450"
          required
        />
      </Field>
      <Field label="Price per MT (₱)" htmlFor="bk-price" required>
        <Input
          id="bk-price"
          name="pricePerMt"
          type="number"
          step="0.01"
          min="0.01"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          placeholder="e.g. 58500.00"
          required
        />
      </Field>
      <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs text-slate-600 sm:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium text-slate-700">Total cost</span>
          <span className="text-[1.0625rem] font-semibold text-slate-900 tabular-nums">
            {totalPreview !== null ? formatPeso(totalPreview) : "—"}
          </span>
        </div>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[.7813rem] text-slate-500">
          <span>Saving also posts a linked FUEL entry to OPEX &amp; Fuel (kept in sync on edit and delete).</span>
          {litersPreview !== null ? <span>OPEX volume ≈ {formatLiters(litersPreview)}</span> : null}
        </div>
        <div className="mt-1 text-[.75rem] text-slate-400">
          OPEX liters are estimated from the grade density ({BUNKER_GRADE_META[grade as BunkerGradeKey]?.litersPerMt ?? 1000} L per MT).
        </div>
      </div>
      <Field label="Supplier" htmlFor="bk-supplier">
        <Input
          id="bk-supplier"
          name="supplier"
          defaultValue={defaults?.supplier ?? ""}
          placeholder="e.g. Petron Corporation"
          maxLength={160}
        />
      </Field>
      <Field label="BDN / invoice reference" htmlFor="bk-reference">
        <Input
          id="bk-reference"
          name="reference"
          defaultValue={defaults?.reference ?? ""}
          placeholder="e.g. BDN-2026-0451"
          maxLength={80}
        />
      </Field>
      <Field label="Remarks" htmlFor="bk-remarks" className="sm:col-span-2">
        <Textarea
          id="bk-remarks"
          name="remarks"
          rows={2}
          defaultValue={defaults?.remarks ?? ""}
          placeholder="Delivery notes, barge name, sample seals, etc."
          maxLength={1000}
        />
      </Field>
    </div>
  );
}

export function BunkerDialogButton({
  vessels,
  entry,
  variant = "default",
  size = "default",
  label,
}: {
  vessels: BunkerVesselOption[];
  entry?: BunkerRow;
  variant?: "default" | "outline" | "secondary";
  size?: "default" | "sm";
  label?: string;
}) {
  const editing = Boolean(entry);
  const [open, setOpen] = useState(false);
  const { busy, run } = useAction();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    if (entry?.id) fd.set("id", entry.id);
    await run(() => saveBunkerAction(fd), { onSuccess: () => setOpen(false) });
  }

  return (
    <>
      <Button type="button" variant={variant} size={size} onClick={() => setOpen(true)} disabled={vessels.length === 0}>
        {editing ? <Pencil className="size-3.5" /> : <Plus className="size-4" />}
        {label ?? (editing ? "Edit" : "Record bunkering")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit bunker entry" : "Record bunkering"}</DialogTitle>
            <DialogDescription>
              {editing
                ? `${entry?.vesselName} · ${entry ? formatNumber(entry.quantityMt, 2) : ""} MT ${BUNKER_GRADE_META[entry?.grade as BunkerGradeKey]?.shortLabel ?? entry?.grade} · ${entry ? formatDate(entry.bunkerDate) : ""}. The linked OPEX FUEL entry is updated too.`
                : "Log a fuel purchase with quantity in metric tons and price per MT. Total cost is calculated and posted to OPEX & Fuel automatically."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={onSubmit} className="space-y-4">
            <BunkerFormFields vessels={vessels} defaults={entry} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                {editing ? "Save changes" : "Record bunkering"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function BunkerRowActions({
  entry,
  vessels,
  canManage,
}: {
  entry: BunkerRow;
  vessels: BunkerVesselOption[];
  canManage: boolean;
}) {
  const [deleting, setDeleting] = useState(false);
  const { busy, run } = useAction();

  if (!canManage) return <span className="text-xs text-slate-400">—</span>;

  async function onDelete() {
    const result = await run(() => deleteBunkerAction(entry.id));
    if (result?.ok) setDeleting(false);
  }

  return (
    <div className="flex items-center justify-end gap-1.5">
      <BunkerDialogButton vessels={vessels} entry={entry} variant="outline" size="sm" label="Edit" />
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        disabled={busy}
        onClick={() => setDeleting(true)}
        aria-label={`Delete bunker entry of ${formatNumber(entry.quantityMt, 2)} MT for ${entry.vesselName}`}
        title="Delete entry"
        className="text-slate-500 hover:bg-red-50 hover:text-red-600"
      >
        <Trash2 className="size-3.5" />
      </Button>
      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this bunker entry?</AlertDialogTitle>
            <AlertDialogDescription>
              {entry.vesselName} · {formatNumber(entry.quantityMt, 2)} MT{" "}
              {BUNKER_GRADE_META[entry.grade as BunkerGradeKey]?.shortLabel ?? entry.grade} ·{" "}
              {formatPeso(entry.totalCost)} on {formatDate(entry.bunkerDate)}. Its linked OPEX FUEL entry is removed
              too. This cannot be undone.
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
    </div>
  );
}
