"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  FileImage,
  FileText,
  Loader2,
  Paperclip,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import {
  createNcrAction,
  deleteNcrEvidenceAction,
  setNcrStatusAction,
  updateNcrAction,
  uploadNcrEvidenceAction,
} from "@/actions/ncrs";
import {
  AuditTypeBadge,
  NcrStatusBadge,
  SeverityBadge,
  type Tone,
} from "@/components/shared/badges";
import { Field } from "@/components/shared/field";
import {
  PriorityBadges,
  PriorityOverrideFields,
  type UserOptionLike,
} from "@/components/shared/priority";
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
  AUDIT_TYPES,
  AUDIT_TYPE_LABELS,
  SEVERITIES,
  SEVERITY_LABELS,
  type PriorityLevelKey,
} from "@/lib/constants";
import { addDaysIso, daysUntil, formatDate, todayIso } from "@/lib/dates";

export type VesselOption = { id: string; name: string };
export type UserOption = UserOptionLike & { role: string };

export type NcrEvidenceItem = {
  id: string;
  fileId: string;
  fileName: string;
  mimeType: string;
  caption: string;
  uploadedLabel: string;
};

export type NcrRow = {
  id: string;
  ncrNumber: string;
  vesselId: string;
  vesselName: string;
  auditType: string;
  finding: string;
  severity: string;
  status: string;
  assignedToId: string;
  assignedToName: string;
  dueDate: string;
  rootCause: string;
  correctiveAction: string;
  closureNotes: string;
  closedAtLabel: string;
  closedByName: string;
  createdLabel: string;
  urgencyOverride: string;
  importanceOverride: string;
  suggested: { urgency: PriorityLevelKey; importance: PriorityLevelKey };
  urgency: PriorityLevelKey;
  importance: PriorityLevelKey;
  evidence: NcrEvidenceItem[];
};

const FILE_INPUT_CLASS =
  "h-auto py-1.5 text-xs file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-200";

const DUE_BADGE_TONES: Record<string, string> = {
  green: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  yellow: "bg-yellow-50 text-yellow-800 ring-yellow-600/30",
  red: "bg-red-50 text-red-700 ring-red-600/25",
  slate: "bg-slate-100 text-slate-600 ring-slate-500/15",
  blue: "bg-blue-50 text-blue-700 ring-blue-600/20",
};

function DuePill({ status, dueDate }: { status: string; dueDate: string }) {
  let tone: Tone = "slate";
  let label = "";
  if (status === "CLOSED") {
    tone = "green";
    label = "Closed";
  } else {
    const days = daysUntil(dueDate);
    if (days < 0) {
      tone = "red";
      label = `Overdue ${Math.abs(days)}d`;
    } else if (days === 0) {
      tone = "red";
      label = "Due today";
    } else if (days <= 7) {
      tone = "yellow";
      label = `Due in ${days}d`;
    } else {
      tone = "slate";
      label = `Due in ${days}d`;
    }
  }
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center rounded-full px-2 py-0.5 text-[.75rem] font-medium whitespace-nowrap ring-1 ring-inset ${DUE_BADGE_TONES[tone]}`}
    >
      {label}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Shared form fields                                                         */
/* -------------------------------------------------------------------------- */

function NcrFormFields({
  vessels,
  users,
  defaults,
}: {
  vessels: VesselOption[];
  users: UserOption[];
  defaults?: Partial<NcrRow>;
}) {
  const today = todayIso();
  const ownerOptions = [...users];
  if (defaults?.assignedToId && defaults.assignedToName && !ownerOptions.some((u) => u.id === defaults.assignedToId)) {
    ownerOptions.push({ id: defaults.assignedToId, name: defaults.assignedToName, role: "" });
  }

  return (
    <div className="grid gap-3.5 sm:grid-cols-2">
      <Field label="Vessel" htmlFor="ncr-vessel" required>
        <SelectNative id="ncr-vessel" name="vesselId" defaultValue={defaults?.vesselId ?? vessels[0]?.id ?? ""} required>
          {vessels.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </SelectNative>
      </Field>
      <Field label="Audit / inspection source" htmlFor="ncr-audit-type" required>
        <SelectNative id="ncr-audit-type" name="auditType" defaultValue={defaults?.auditType ?? "INTERNAL"} required>
          {AUDIT_TYPES.map((type) => (
            <option key={type} value={type}>
              {AUDIT_TYPE_LABELS[type]}
            </option>
          ))}
        </SelectNative>
      </Field>
      <Field label="Severity" htmlFor="ncr-severity" required>
        <SelectNative id="ncr-severity" name="severity" defaultValue={defaults?.severity ?? "MEDIUM"} required>
          {SEVERITIES.map((sev) => (
            <option key={sev} value={sev}>
              {SEVERITY_LABELS[sev]}
            </option>
          ))}
        </SelectNative>
      </Field>
      <Field label="Owner / assignee" htmlFor="ncr-owner" hint="Person accountable for closing the finding.">
        <SelectNative id="ncr-owner" name="assignedToId" defaultValue={defaults?.assignedToId ?? ""}>
          <option value="">Unassigned</option>
          {ownerOptions.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
              {u.role ? ` — ${u.role.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())}` : ""}
            </option>
          ))}
        </SelectNative>
      </Field>
      <Field label="Target closure date" htmlFor="ncr-due" required>
        <Input
          id="ncr-due"
          name="dueDate"
          type="date"
          defaultValue={defaults?.dueDate ?? addDaysIso(today, 14)}
          required
        />
      </Field>
      <div className="hidden sm:block" />
      <Field label="Finding" htmlFor="ncr-finding" required hint="What the auditor observed — be specific (clause, location, objective evidence)." className="sm:col-span-2">
        <Textarea
          id="ncr-finding"
          name="finding"
          rows={3}
          defaultValue={defaults?.finding ?? ""}
          placeholder="e.g. Fire drill records for Q3 were not signed by the master; liferaft servicing sticker expired."
          required
          minLength={5}
          maxLength={3000}
        />
      </Field>
      <Field label="Root cause (CAPA)" htmlFor="ncr-root-cause" hint="Why did it happen? Added or refined during investigation.">
        <Textarea
          id="ncr-root-cause"
          name="rootCause"
          rows={3}
          defaultValue={defaults?.rootCause ?? ""}
          placeholder="e.g. Drill schedule not handed over during crew change."
        />
      </Field>
      <Field label="Corrective / preventive action (CAPA)" htmlFor="ncr-capa" hint="What will be done to fix it and prevent recurrence.">
        <Textarea
          id="ncr-capa"
          name="correctiveAction"
          rows={3}
          defaultValue={defaults?.correctiveAction ?? ""}
          placeholder="e.g. Re-brief safety officer; add drill log verification to monthly internal audit checklist."
        />
      </Field>
      <div className="sm:col-span-2">
        <PriorityOverrideFields
          urgencyOverride={defaults?.urgencyOverride ?? ""}
          importanceOverride={defaults?.importanceOverride ?? ""}
          suggested={defaults?.suggested}
          idPrefix="ncr-priority"
          hint="Leave Auto to classify from the target closure date and severity. Choosing a level stores a manual override."
        />
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* New NCR                                                                    */
/* -------------------------------------------------------------------------- */

export function NewNcrButton({
  vessels,
  users,
  defaultVesselId,
}: {
  vessels: VesselOption[];
  users: UserOption[];
  defaultVesselId?: string;
}) {
  const [open, setOpen] = useState(false);
  const { busy, run } = useAction();
  const initialVessel =
    defaultVesselId && vessels.some((v) => v.id === defaultVesselId) ? defaultVesselId : (vessels[0]?.id ?? "");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    await run(() => createNcrAction(fd), { onSuccess: () => setOpen(false) });
  }

  return (
    <>
      <Button type="button" onClick={() => setOpen(true)} disabled={vessels.length === 0}>
        <Plus className="size-4" /> Log NCR
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Log a non-conformity (NCR)</DialogTitle>
            <DialogDescription>
              Record a finding from a MARINA, PCG, class, internal or P&amp;I audit. New NCRs start as{" "}
              <strong>Open</strong>; attach evidence photos or PDFs as corrective action progresses.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={onSubmit} className="space-y-4">
            <NcrFormFields vessels={vessels} users={users} defaults={{ vesselId: initialVessel }} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                Log NCR
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* NCR card with workflow, edit, evidence                                     */
/* -------------------------------------------------------------------------- */

export function NcrCard({
  ncr,
  vessels,
  users,
  canManage,
  focused = false,
}: {
  ncr: NcrRow;
  vessels: VesselOption[];
  users: UserOption[];
  canManage: boolean;
  focused?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [closing, setClosing] = useState(false);
  const [closureNotes, setClosureNotes] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadCaption, setUploadCaption] = useState("");
  const [evidenceToDelete, setEvidenceToDelete] = useState<NcrEvidenceItem | null>(null);
  const { busy, run } = useAction();

  const isOpen = ncr.status === "OPEN";
  const isInProgress = ncr.status === "IN_PROGRESS";
  const isClosed = ncr.status === "CLOSED";

  async function onEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    fd.set("id", ncr.id);
    await run(() => updateNcrAction(fd), { onSuccess: () => setEditing(false) });
  }

  async function changeStatus(status: "OPEN" | "IN_PROGRESS") {
    const fd = new FormData();
    fd.set("id", ncr.id);
    fd.set("status", status);
    fd.set("closureNotes", "");
    await run(() => setNcrStatusAction(fd));
  }

  async function closeNcr() {
    const fd = new FormData();
    fd.set("id", ncr.id);
    fd.set("status", "CLOSED");
    fd.set("closureNotes", closureNotes.trim());
    const result = await run(() => setNcrStatusAction(fd));
    if (result?.ok) {
      setClosing(false);
      setClosureNotes("");
    }
  }

  async function onUploadEvidence(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fd = new FormData(form);
    fd.set("ncrId", ncr.id);
    fd.set("caption", uploadCaption.trim());
    const result = await run(() => uploadNcrEvidenceAction(fd));
    if (result?.ok) {
      form.reset();
      setUploadCaption("");
      setUploading(false);
    }
  }

  async function removeEvidence() {
    if (!evidenceToDelete) return;
    const result = await run(() => deleteNcrEvidenceAction(evidenceToDelete.id));
    if (result?.ok) setEvidenceToDelete(null);
  }

  const fileInputId = `ncr-evidence-file-${ncr.id}`;
  const captionInputId = `ncr-evidence-caption-${ncr.id}`;

  return (
    <article
      id={`ncr-${ncr.id}`}
      className={`rounded-xl border bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${
        focused ? "border-teal-300 ring-2 ring-teal-200" : ""
      } ${isClosed ? "border-slate-200/80" : isOpen || isInProgress ? "border-slate-200" : "border-slate-200/80"}`}
    >
      <div className="p-4 sm:p-5">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 basis-64">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-[.875rem] font-semibold text-slate-900">{ncr.ncrNumber}</span>
              <AuditTypeBadge auditType={ncr.auditType} />
              <SeverityBadge severity={ncr.severity} />
              <NcrStatusBadge status={ncr.status} />
              <DuePill status={ncr.status} dueDate={ncr.dueDate} />
              <PriorityBadges
                urgency={ncr.urgency}
                importance={ncr.importance}
                urgencyOverridden={Boolean(ncr.urgencyOverride)}
                importanceOverridden={Boolean(ncr.importanceOverride)}
              />
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
              <Link
                href={`/vessels/${ncr.vesselId}`}
                className="font-medium text-slate-700 hover:text-teal-700 hover:underline"
              >
                {ncr.vesselName}
              </Link>
              <span>·</span>
              <span>
                Owner:{" "}
                <span className={ncr.assignedToName ? "font-medium text-slate-700" : "text-slate-400"}>
                  {ncr.assignedToName || "Unassigned"}
                </span>
              </span>
              <span>·</span>
              <span>Raised {ncr.createdLabel}</span>
            </div>
          </div>

          {canManage ? (
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              {isOpen ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => changeStatus("IN_PROGRESS")}
                  className="h-7 border-amber-200 bg-amber-50 px-2.5 text-xs text-amber-800 hover:border-amber-300 hover:bg-amber-100"
                >
                  <Play className="size-3.5" /> Start progress
                </Button>
              ) : null}
              {isInProgress ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    setClosureNotes("");
                    setClosing(true);
                  }}
                  className="h-7 bg-emerald-600 px-2.5 text-xs text-white hover:bg-emerald-700"
                >
                  <CheckCircle2 className="size-3.5" /> Close NCR
                </Button>
              ) : null}
              {isClosed ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => changeStatus("OPEN")}
                  className="h-7 px-2.5 text-xs text-slate-700"
                >
                  <RotateCcw className="size-3.5" /> Reopen
                </Button>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => setEditing(true)}
                className="h-7 px-2 text-xs text-slate-600"
              >
                <Pencil className="size-3.5" /> Edit
              </Button>
            </div>
          ) : null}
        </div>

        {/* Finding */}
        <div className="mt-3.5">
          <div className="text-[.7188rem] font-semibold tracking-[0.08em] text-slate-400 uppercase">Finding</div>
          <p className="mt-1 text-[.875rem] leading-relaxed whitespace-pre-line text-slate-800">{ncr.finding}</p>
        </div>

        {/* CAPA */}
        {ncr.rootCause || ncr.correctiveAction ? (
          <div className="mt-3.5 grid gap-2.5 sm:grid-cols-2">
            {ncr.rootCause ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5">
                <div className="text-[.7188rem] font-semibold tracking-[0.08em] text-slate-400 uppercase">Root cause</div>
                <p className="mt-1 text-[.8438rem] leading-relaxed whitespace-pre-line text-slate-700">{ncr.rootCause}</p>
              </div>
            ) : null}
            {ncr.correctiveAction ? (
              <div className="rounded-lg border border-teal-200/70 bg-teal-50/40 px-3 py-2.5">
                <div className="text-[.7188rem] font-semibold tracking-[0.08em] text-teal-700/70 uppercase">
                  Corrective / preventive action
                </div>
                <p className="mt-1 text-[.8438rem] leading-relaxed whitespace-pre-line text-slate-700">
                  {ncr.correctiveAction}
                </p>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Due / closure strip */}
        <div className="mt-3.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
          <span
            className={
              !isClosed && daysUntil(ncr.dueDate) < 0 ? "font-medium text-red-600" : "font-medium text-slate-700"
            }
          >
            Target closure: {formatDate(ncr.dueDate)}
          </span>
          {!isClosed ? (
            <span>
              {daysUntil(ncr.dueDate) < 0
                ? `${Math.abs(daysUntil(ncr.dueDate))} day(s) overdue`
                : daysUntil(ncr.dueDate) === 0
                  ? "Due today"
                  : `${daysUntil(ncr.dueDate)} day(s) remaining`}
            </span>
          ) : null}
        </div>

        {isClosed ? (
          <div className="mt-3 flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" />
            <div className="min-w-0 text-[.8438rem] leading-relaxed text-emerald-900">
              <span className="font-semibold">
                Closed {ncr.closedAtLabel}
                {ncr.closedByName ? ` by ${ncr.closedByName}` : ""}
              </span>
              {ncr.closureNotes ? (
                <p className="mt-0.5 whitespace-pre-line text-emerald-800">{ncr.closureNotes}</p>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* Evidence */}
        <div className="mt-4 border-t border-slate-100 pt-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[.7813rem] font-semibold tracking-wide text-slate-500 uppercase">
              <Paperclip className="size-3.5" /> Evidence ({ncr.evidence.length})
            </div>
            {canManage && !uploading ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setUploading(true)}
                className="h-7 px-2.5 text-xs"
              >
                <Plus className="size-3.5" /> Attach evidence
              </Button>
            ) : null}
          </div>

          {ncr.evidence.length === 0 && !uploading ? (
            <p className="mt-2 text-xs text-slate-400">
              No evidence attached yet. Attach photos or PDFs (e.g. corrected logbook page, repair invoice, drill
              photo) to support closure.
            </p>
          ) : null}

          {ncr.evidence.length > 0 ? (
            <ul className="mt-2.5 grid gap-2 sm:grid-cols-2">
              {ncr.evidence.map((ev) => {
                const isImage = ev.mimeType.startsWith("image/");
                return (
                  <li
                    key={ev.id}
                    className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50/60 px-2.5 py-2"
                  >
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-white text-slate-500 ring-1 ring-slate-200">
                      {isImage ? <FileImage className="size-4" /> : <FileText className="size-4" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[.8438rem] font-medium text-slate-800" title={ev.caption || ev.fileName}>
                        {ev.caption || ev.fileName}
                      </div>
                      <div className="truncate text-[.75rem] text-slate-500">
                        {ev.caption ? `${ev.fileName} · ` : ""}
                        {ev.uploadedLabel}
                      </div>
                    </div>
                    <a
                      href={`/api/files/open/${ev.fileId}`}
                      target="_blank"
                      rel="noreferrer"
                      className="shrink-0 text-xs font-medium text-teal-700 hover:underline"
                    >
                      View
                    </a>
                    {canManage ? (
                      <button
                        type="button"
                        onClick={() => setEvidenceToDelete(ev)}
                        disabled={busy}
                        aria-label={`Remove evidence ${ev.caption || ev.fileName}`}
                        title="Remove evidence"
                        className="flex size-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : null}

          {uploading && canManage ? (
            <form
              onSubmit={onUploadEvidence}
              className="mt-2.5 rounded-lg border border-dashed border-slate-300 bg-slate-50/50 p-3"
            >
              <div className="grid gap-2.5 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor={fileInputId} className="block text-[.8125rem] font-medium text-slate-700">
                    File (PDF, JPG, PNG or WebP — max 10 MB) <span className="text-red-500">*</span>
                  </label>
                  <Input
                    id={fileInputId}
                    name="file"
                    type="file"
                    accept="application/pdf,image/jpeg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp"
                    required
                    className={FILE_INPUT_CLASS}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor={captionInputId} className="block text-[.8125rem] font-medium text-slate-700">
                    Caption <span className="font-normal text-slate-400">(optional)</span>
                  </label>
                  <Input
                    id={captionInputId}
                    name="caption"
                    value={uploadCaption}
                    onChange={(e) => setUploadCaption(e.target.value)}
                    placeholder="e.g. Signed drill log, Sept 2026"
                    maxLength={160}
                  />
                </div>
              </div>
              <div className="mt-2.5 flex items-center justify-end gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    setUploading(false);
                    setUploadCaption("");
                  }}
                  className="h-7 px-2.5 text-xs"
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={busy} className="h-7 px-2.5 text-xs">
                  {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Paperclip className="size-3.5" />}
                  Attach evidence
                </Button>
              </div>
            </form>
          ) : null}
        </div>
      </div>

      {/* Edit dialog */}
      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Edit {ncr.ncrNumber}</DialogTitle>
            <DialogDescription>
              Update the finding, owner, due date or CAPA. Status changes are made from the card.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={onEdit} className="space-y-4">
            <NcrFormFields vessels={vessels} users={users} defaults={ncr} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditing(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                Save changes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Close NCR dialog */}
      <Dialog
        open={closing}
        onOpenChange={(open) => {
          setClosing(open);
          if (!open) setClosureNotes("");
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Close {ncr.ncrNumber}?</DialogTitle>
            <DialogDescription>
              {ncr.vesselName} · {ncr.finding.slice(0, 120)}
              {ncr.finding.length > 120 ? "…" : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <label htmlFor={`closure-notes-${ncr.id}`} className="block text-[.8438rem] font-medium text-slate-700">
              Closure notes — corrective action taken &amp; verification <span className="text-red-500">*</span>
            </label>
            <Textarea
              id={`closure-notes-${ncr.id}`}
              value={closureNotes}
              onChange={(e) => setClosureNotes(e.target.value)}
              rows={4}
              placeholder="e.g. Drill logs re-signed by master; safety officer briefed; verified during internal audit on 12 Dec."
              autoFocus
            />
            <p className="text-[.7813rem] text-muted-foreground">
              The NCR is time-stamped with your name. Attach supporting evidence before closing if available.
            </p>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setClosing(false)} disabled={busy}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={closeNcr}
              disabled={busy || closureNotes.trim().length < 3}
              className="bg-emerald-600 text-white hover:bg-emerald-700"
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
              Close NCR
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Evidence removal confirm */}
      <AlertDialog
        open={evidenceToDelete !== null}
        onOpenChange={(open) => {
          if (!open) setEvidenceToDelete(null);
        }}
      >
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this evidence?</AlertDialogTitle>
            <AlertDialogDescription>
              {evidenceToDelete
                ? `"${evidenceToDelete.caption || evidenceToDelete.fileName}" will be removed from ${ncr.ncrNumber} and its file deleted from private storage. This cannot be undone.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep file</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={removeEvidence}>
              <Trash2 className="size-4" /> Remove evidence
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </article>
  );
}
