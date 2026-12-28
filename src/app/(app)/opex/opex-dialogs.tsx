"use client";

import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { CheckCircle2, FileSpreadsheet, FileUp, Link2, Loader2, Pencil, Plus, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { deleteOpexAction, importOpexAction, saveOpexAction, type OpexImportRow } from "@/actions/opex";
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
import { OPEX_CATEGORIES, OPEX_CATEGORY_LABELS } from "@/lib/constants";
import { formatDate, todayIso } from "@/lib/dates";
import { formatPeso } from "@/lib/format";

export type OpexVesselOption = { id: string; name: string };

export type OpexEntryRow = {
  id: string;
  vesselId: string;
  vesselName: string;
  entryDate: string;
  category: string;
  amount: number;
  liters: number | null;
  notes: string;
  autoPostedFrom?: "bunkering" | "drydock" | null;
};

/* -------------------------------------------------------------------------- */
/* Add / edit entry                                                           */
/* -------------------------------------------------------------------------- */

function OpexFormFields({
  vessels,
  defaults,
}: {
  vessels: OpexVesselOption[];
  defaults?: Partial<OpexEntryRow>;
}) {
  const [category, setCategory] = useState(defaults?.category ?? "FUEL");
  const isFuel = category === "FUEL";

  return (
    <div className="grid gap-3.5 sm:grid-cols-2">
      <Field label="Vessel" htmlFor="opex-vessel" required>
        <SelectNative id="opex-vessel" name="vesselId" defaultValue={defaults?.vesselId ?? vessels[0]?.id ?? ""} required>
          {vessels.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </SelectNative>
      </Field>
      <Field label="Entry date" htmlFor="opex-date" required>
        <Input id="opex-date" name="entryDate" type="date" defaultValue={defaults?.entryDate ?? todayIso()} required />
      </Field>
      <Field label="Cost category" htmlFor="opex-category" required>
        <SelectNative
          id="opex-category"
          name="category"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          required
        >
          {OPEX_CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {OPEX_CATEGORY_LABELS[cat]}
            </option>
          ))}
        </SelectNative>
      </Field>
      <Field label="Amount (₱)" htmlFor="opex-amount" required>
        <Input
          id="opex-amount"
          name="amount"
          type="number"
          step="0.01"
          min="0.01"
          defaultValue={defaults?.amount ?? ""}
          placeholder="e.g. 1250000.00"
          required
        />
      </Field>
      <Field
        label={isFuel ? "Volume (liters)" : "Volume (liters) — optional"}
        htmlFor="opex-liters"
        required={isFuel}
        hint={isFuel ? "Required for fuel entries — used for ₱/L and consumption charts." : "Leave blank for non-fuel costs."}
      >
        <Input
          id="opex-liters"
          name="liters"
          type="number"
          step="0.01"
          min="0"
          defaultValue={defaults?.liters ?? ""}
          placeholder={isFuel ? "e.g. 42000" : "—"}
          required={isFuel}
          key={isFuel ? "fuel" : "other"}
        />
      </Field>
      <Field label="Notes / reference" htmlFor="opex-notes" hint="Supplier, invoice / OR number, port, or remark.">
        <Textarea
          id="opex-notes"
          name="notes"
          rows={2}
          defaultValue={defaults?.notes ?? ""}
          placeholder="e.g. Petron Batangas bunkering — OR #448291"
          maxLength={500}
        />
      </Field>
    </div>
  );
}

export function OpexEntryDialogButton({
  vessels,
  entry,
  variant = "default",
  size = "default",
  label,
}: {
  vessels: OpexVesselOption[];
  entry?: OpexEntryRow;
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
    await run(() => saveOpexAction(fd), { onSuccess: () => setOpen(false) });
  }

  return (
    <>
      <Button type="button" variant={variant} size={size} onClick={() => setOpen(true)} disabled={vessels.length === 0}>
        {editing ? <Pencil className="size-3.5" /> : <Plus className="size-4" />}
        {label ?? (editing ? "Edit" : "Add OPEX / fuel entry")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{editing ? `Edit ${entry?.category === "FUEL" ? "fuel" : "OPEX"} entry` : "Add OPEX / fuel entry"}</DialogTitle>
            <DialogDescription>
              {editing
                ? `${entry?.vesselName} · ${entry ? formatPeso(entry.amount) : ""} · ${entry ? formatDate(entry.entryDate) : ""}. Changes are written to the audit log.`
                : "Record bunkering (fuel with litres) or other operating costs. Entries feed the monthly charts and fleet KPI."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={onSubmit} className="space-y-4">
            <OpexFormFields vessels={vessels} defaults={entry} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                {editing ? "Save changes" : "Record entry"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function OpexRowActions({
  entry,
  vessels,
  canManage,
}: {
  entry: OpexEntryRow;
  vessels: OpexVesselOption[];
  canManage: boolean;
}) {
  const [deleting, setDeleting] = useState(false);
  const { busy, run } = useAction();

  if (entry.autoPostedFrom) {
    const isBunker = entry.autoPostedFrom === "bunkering";
    return (
      <div className="flex justify-end">
        <Link
          href={isBunker ? "/bunkering" : "/drydock"}
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[.75rem] font-medium whitespace-nowrap text-teal-700 transition-colors hover:bg-white hover:underline"
          title={
            isBunker
              ? "Auto-posted from Bunkering Logs — edit or delete the bunker record there"
              : "Auto-posted from a Drydock job — edit or delete the job there"
          }
        >
          <Link2 className="size-3" /> {isBunker ? "Bunkering (linked)" : "Drydock (linked)"}
        </Link>
      </div>
    );
  }

  if (!canManage) return <span className="text-xs text-slate-400">—</span>;

  async function onDelete() {
    const result = await run(() => deleteOpexAction(entry.id));
    if (result?.ok) setDeleting(false);
  }

  return (
    <div className="flex items-center justify-end gap-1.5">
      <OpexEntryDialogButton vessels={vessels} entry={entry} variant="outline" size="sm" label="Edit" />
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        disabled={busy}
        onClick={() => setDeleting(true)}
        aria-label={`Delete ${entry.category} entry of ${formatPeso(entry.amount)} for ${entry.vesselName}`}
        title="Delete entry"
        className="text-slate-500 hover:bg-red-50 hover:text-red-600"
      >
        <Trash2 className="size-3.5" />
      </Button>
      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this OPEX entry?</AlertDialogTitle>
            <AlertDialogDescription>
              {entry.vesselName} · {OPEX_CATEGORY_LABELS[entry.category as keyof typeof OPEX_CATEGORY_LABELS] ?? entry.category}{" "}
              {formatPeso(entry.amount)} on {formatDate(entry.entryDate)}. This removes it from the charts and totals
              and cannot be undone.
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

/* -------------------------------------------------------------------------- */
/* CSV import                                                                 */
/* -------------------------------------------------------------------------- */

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch === "\r") {
      if (src[i + 1] !== "\n") {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = "";
      }
    } else {
      cell += ch;
    }
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ""));
}

const HEADER_ALIASES: Record<string, "vessel" | "date" | "category" | "amount" | "liters" | "notes"> = {
  vessel: "vessel",
  ship: "vessel",
  "vessel name": "vessel",
  date: "date",
  "entry date": "date",
  "expense date": "date",
  category: "category",
  type: "category",
  "cost category": "category",
  amount: "amount",
  "amount (php)": "amount",
  "amount (₱)": "amount",
  "amount (p)": "amount",
  cost: "amount",
  liters: "liters",
  litres: "liters",
  "liters (l)": "liters",
  volume: "liters",
  notes: "notes",
  note: "notes",
  remarks: "notes",
  reference: "notes",
  description: "notes",
};

const TEMPLATE_HEADER = "vessel,date,category,amount,liters,notes";

export function OpexImportButton({ vessels }: { vessels: OpexVesselOption[] }) {
  const [open, setOpen] = useState(false);
  const [fileError, setFileError] = useState("");
  const [rows, setRows] = useState<OpexImportRow[] | null>(null);
  const [fileName, setFileName] = useState("");
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [importedCount, setImportedCount] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const { busy, run } = useAction();

  function reset() {
    setRows(null);
    setFileName("");
    setFileError("");
    setImportErrors([]);
    setImportedCount(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  function closeDialog() {
    setOpen(false);
    reset();
  }

  function downloadTemplate() {
    const first = vessels[0]?.name ?? "MV Island Horizon";
    const second = vessels[1]?.name ?? first;
    const today = todayIso();
    const csv =
      "\uFEFF" +
      [
        TEMPLATE_HEADER,
        `${first},${today},Fuel,1250000.00,42000,Supplier — OR #12345`,
        `${second},${today},Repair,85000.50,,Main engine purifier overhaul`,
        `${first},${today},Crew,210000.00,,Crew wages — second half of month`,
      ].join("\r\n") +
      "\r\n";
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "opex-import-template.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success("Template downloaded.");
  }

  async function onFileChange() {
    const file = fileRef.current?.files?.[0];
    setFileError("");
    setImportErrors([]);
    setImportedCount(null);
    setRows(null);
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setFileError("The CSV file is too large (maximum 2 MB). Split it into smaller files.");
      return;
    }
    try {
      const text = await file.text();
      const table = parseCsv(text);
      if (table.length < 2) {
        setFileError("The file needs a header row and at least one data row.");
        return;
      }
      const header = table[0].map((h) => h.toLowerCase().replace(/\s+/g, " ").trim());
      const map = header.map((h) => HEADER_ALIASES[h] ?? null);
      const required = ["vessel", "date", "category", "amount"] as const;
      const missing = required.filter((key) => !map.includes(key));
      if (missing.length > 0) {
        setFileError(
          `Header row is missing required column(s): ${missing.join(", ")}. Expected: vessel, date, category, amount, liters, notes.`,
        );
        return;
      }
      if (table.length - 1 > 1000) {
        setFileError(`Found ${table.length - 1} data rows. Imports are limited to 1,000 rows at a time.`);
        return;
      }
      const parsed: OpexImportRow[] = table.slice(1).map((cells, idx) => {
        const rec = { vessel: "", date: "", category: "", amount: "", liters: "", notes: "" };
        map.forEach((key, col) => {
          if (key) rec[key] = cells[col] ?? "";
        });
        return { row: idx + 2, ...rec };
      });
      setRows(parsed);
      setFileName(file.name);
    } catch {
      setFileError("Could not read that file. Make sure it is a plain CSV export (UTF-8).");
    }
  }

  async function onImport() {
    if (!rows || rows.length === 0) return;
    const result = await run(() => importOpexAction(rows), { silent: true });
    if (!result) return;
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    const imported = result.data?.imported ?? 0;
    const errors = result.data?.errors ?? [];
    setImportedCount(imported);
    setImportErrors(errors);
    if (errors.length === 0) {
      toast.success(result.message ?? `Imported ${imported} entries.`);
      closeDialog();
    } else if (imported > 0) {
      toast.warning(`Imported ${imported} row(s); ${errors.length} row(s) skipped.`);
      setRows([]);
      if (fileRef.current) fileRef.current.value = "";
    } else {
      toast.error("No rows were imported — review the errors below.");
    }
  }

  const hasImported = importedCount !== null;
  const previewRows = rows ?? [];
  const canImport = previewRows.length > 0 && !busy;

  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)} disabled={vessels.length === 0}>
        <FileUp className="size-3.5" /> Import CSV
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (next) setOpen(true);
          else closeDialog();
        }}
      >
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Import fuel &amp; OPEX entries from CSV</DialogTitle>
            <DialogDescription>
              Columns: <code className="rounded bg-slate-100 px-1 font-mono text-[.75rem]">vessel, date, category, amount, liters, notes</code>{" "}
              — dates as YYYY-MM-DD, categories Fuel / Repair / Drydock / Crew / Other, amounts in ₱ without currency
              symbols (commas are fine). Fuel rows need liters. Rows are validated individually; invalid rows are
              skipped and reported.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <FileSpreadsheet className="size-4 text-teal-700" />
              Start from the template with your vessel names and sample rows.
            </div>
            <Button type="button" variant="outline" size="sm" onClick={downloadTemplate}>
              Download template
            </Button>
          </div>

          {!hasImported || previewRows.length > 0 ? (
            <div className="space-y-1.5">
              <label htmlFor="opex-csv-file" className="block text-[.8438rem] font-medium text-slate-700">
                CSV file
              </label>
              <Input
                ref={fileRef}
                id="opex-csv-file"
                type="file"
                accept=".csv,text/csv"
                onChange={onFileChange}
                disabled={busy}
                className="h-auto py-1.5 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-200"
              />
              {fileError ? (
                <p className="flex items-start gap-1.5 rounded-md bg-red-50 px-2.5 py-2 text-xs text-red-700">
                  <X className="mt-0.5 size-3.5 shrink-0" /> {fileError}
                </p>
              ) : null}
            </div>
          ) : null}

          {previewRows.length > 0 ? (
            <div className="overflow-hidden rounded-lg border border-slate-200">
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-3 py-2 text-xs">
                <span className="font-medium text-slate-700">{fileName}</span>
                <span className="text-slate-500">
                  {previewRows.length} data row{previewRows.length === 1 ? "" : "s"} found
                </span>
              </div>
              <div className="max-h-[260px] overflow-auto">
                <table className="w-full min-w-[640px] text-xs">
                  <thead className="sticky top-0 bg-white">
                    <tr className="border-b border-slate-100 text-left text-[.7188rem] font-semibold tracking-wide text-slate-500 uppercase">
                      <th className="px-3 py-2">Line</th>
                      <th className="px-3 py-2">Vessel</th>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Category</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                      <th className="px-3 py-2 text-right">Liters</th>
                      <th className="px-3 py-2">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {previewRows.slice(0, 8).map((r) => (
                      <tr key={r.row}>
                        <td className="px-3 py-1.5 text-slate-400 tabular-nums">{r.row}</td>
                        <td className="px-3 py-1.5 font-medium text-slate-700">{r.vessel || <span className="text-red-500">missing</span>}</td>
                        <td className="px-3 py-1.5 whitespace-nowrap text-slate-600 tabular-nums">{r.date || <span className="text-red-500">missing</span>}</td>
                        <td className="px-3 py-1.5 text-slate-600">{r.category || <span className="text-red-500">missing</span>}</td>
                        <td className="px-3 py-1.5 text-right text-slate-700 tabular-nums">{r.amount || <span className="text-red-500">missing</span>}</td>
                        <td className="px-3 py-1.5 text-right text-slate-600 tabular-nums">{r.liters || "—"}</td>
                        <td className="max-w-[200px] truncate px-3 py-1.5 text-slate-500" title={r.notes}>
                          {r.notes || "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {previewRows.length > 8 ? (
                <div className="border-t border-slate-100 bg-slate-50/60 px-3 py-1.5 text-[.75rem] text-slate-500">
                  + {previewRows.length - 8} more row(s) will be imported
                </div>
              ) : null}
            </div>
          ) : null}

          {importErrors.length > 0 ? (
            <div className="rounded-lg border border-red-200 bg-red-50/70 p-3">
              <div className="text-xs font-semibold text-red-800">
                {importedCount && importedCount > 0
                  ? `${importedCount} valid row(s) were imported. These rows were skipped:`
                  : "No rows were imported. Fix these and try again:"}
              </div>
              <ul className="mt-1.5 max-h-[160px] space-y-1 overflow-y-auto text-[.7813rem] text-red-700">
                {importErrors.map((err, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <X className="mt-0.5 size-3 shrink-0" /> {err}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {hasImported && (importedCount ?? 0) > 0 ? (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-800">
              <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
              {importedCount} entr{importedCount === 1 ? "y was" : "ies were"} added to the OPEX register.
              {importErrors.length > 0 ? " Fix the skipped rows and import only those." : ""}
            </div>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={closeDialog} disabled={busy}>
              {hasImported ? "Done" : "Cancel"}
            </Button>
            <Button type="button" onClick={onImport} disabled={!canImport}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
              {previewRows.length > 0 ? `Import ${previewRows.length} row${previewRows.length === 1 ? "" : "s"}` : "Import"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
