"use client";

import { useState, type FormEvent } from "react";
import {
  Archive,
  Eye,
  FileClock,
  History,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
} from "lucide-react";
import {
  archiveCertificateAction,
  createCertificateAction,
  renewCertificateAction,
  updateCertificateAction,
} from "@/actions/certificates";
import { Pill } from "@/components/shared/badges";
import { Field } from "@/components/shared/field";
import {
  PriorityOverrideFields,
  UserSelectField,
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CERT_DOC_TYPES } from "@/lib/constants";
import { addDaysIso, formatDate, todayIso } from "@/lib/dates";

export type VesselOption = { id: string; name: string };

export type CertHistoryVersion = {
  id: string;
  version: number;
  lifecycle: "ACTIVE" | "ARCHIVED";
  certNumber: string;
  issueDate: string;
  expiryDate: string;
  notes: string;
  fileId: string | null;
  archivedLabel: string | null;
};

export type CertRow = {
  id: string;
  vesselId: string;
  vesselName: string;
  docType: string;
  certNumber: string;
  issueDate: string;
  expiryDate: string;
  notes: string;
  lifecycle: "ACTIVE" | "ARCHIVED";
  version: number;
  fileId: string | null;
  responsibleUserId: string;
  responsibleName: string | null;
  urgencyOverride: string;
  importanceOverride: string;
  suggested: { urgency: "LOW" | "MEDIUM" | "HIGH"; importance: "LOW" | "MEDIUM" | "HIGH" };
};

const FILE_INPUT_CLASS =
  "h-auto py-1.5 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-200";

/* -------------------------------------------------------------------------- */
/* Add certificate                                                            */
/* -------------------------------------------------------------------------- */

export function AddCertificateButton({
  vessels,
  users,
  defaultVesselId,
}: {
  vessels: VesselOption[];
  users: UserOptionLike[];
  defaultVesselId?: string;
}) {
  const [open, setOpen] = useState(false);
  const { busy, run } = useAction();
  const today = todayIso();
  const defaultExpiry = addDaysIso(today, 365);
  const initialVessel =
    defaultVesselId && vessels.some((v) => v.id === defaultVesselId)
      ? defaultVesselId
      : (vessels[0]?.id ?? "");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    await run(() => createCertificateAction(fd), { onSuccess: () => setOpen(false) });
  }

  return (
    <>
      <Button type="button" onClick={() => setOpen(true)} disabled={vessels.length === 0}>
        <Plus className="size-4" /> Add certificate
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Add a certificate</DialogTitle>
            <DialogDescription>
              Attach the signed PDF. If a certificate of the same type already exists for the vessel, use{" "}
              <strong>Renew / replace</strong> instead so the previous version is archived.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="grid gap-3.5 sm:grid-cols-2">
              <Field label="Vessel" htmlFor="add-cert-vessel" required>
                <SelectNative id="add-cert-vessel" name="vesselId" defaultValue={initialVessel} required>
                  {vessels.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </SelectNative>
              </Field>
              <Field label="Document type" htmlFor="add-cert-type" required>
                <SelectNative id="add-cert-type" name="docType" defaultValue={CERT_DOC_TYPES[0]} required>
                  {CERT_DOC_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </SelectNative>
              </Field>
              <Field label="Certificate number" htmlFor="add-cert-number" required className="sm:col-span-2">
                <Input id="add-cert-number" name="certNumber" placeholder="e.g. PSS-2026-0087" required maxLength={80} />
              </Field>
              <Field label="Issue date" htmlFor="add-cert-issue" required>
                <Input id="add-cert-issue" name="issueDate" type="date" defaultValue={today} required />
              </Field>
              <Field label="Expiry date" htmlFor="add-cert-expiry" required>
                <Input id="add-cert-expiry" name="expiryDate" type="date" defaultValue={defaultExpiry} required />
              </Field>
              <Field
                label="Certificate PDF"
                htmlFor="add-cert-file"
                required
                hint="PDF only, up to 15 MB. Stored privately; never publicly accessible."
                className="sm:col-span-2"
              >
                <Input id="add-cert-file" name="file" type="file" accept="application/pdf,.pdf" required className={FILE_INPUT_CLASS} />
              </Field>
              <UserSelectField
                label="Responsible owner (optional)"
                name="responsibleUserId"
                id="add-cert-owner"
                users={users}
                hint="Gets in-app notifications and a digest summary when assigned."
                unassignedLabel="Unassigned"
              />
              <Field label="Notes" htmlFor="add-cert-notes" className="sm:col-span-2">
                <Textarea id="add-cert-notes" name="notes" rows={2} placeholder="Survey window, conditions, remarks…" />
              </Field>
              <div className="sm:col-span-2">
                <PriorityOverrideFields idPrefix="add-cert-priority" hint="Leave Auto to classify from expiry urgency and certificate importance (default High)." />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                Save certificate
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* Row actions: history, edit, renew, archive                                 */
/* -------------------------------------------------------------------------- */

export function CertificateRowActions({
  cert,
  history,
  canManage,
  users,
}: {
  cert: CertRow;
  history: CertHistoryVersion[];
  canManage: boolean;
  users: UserOptionLike[];
}) {
  const [showHistory, setShowHistory] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [showRenew, setShowRenew] = useState(false);
  const [showArchive, setShowArchive] = useState(false);
  const { busy, run } = useAction();

  const today = todayIso();
  const defaultRenewExpiry = addDaysIso(today, 365);
  const isActive = cert.lifecycle === "ACTIVE";

  async function onEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    fd.set("id", cert.id);
    await run(() => updateCertificateAction(fd), { onSuccess: () => setShowEdit(false) });
  }

  async function onRenew(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    fd.set("certId", cert.id);
    await run(() => renewCertificateAction(fd), { onSuccess: () => setShowRenew(false) });
  }

  async function onArchive() {
    await run(() => archiveCertificateAction(cert.id));
  }

  return (
    <div className="flex items-center justify-end gap-1.5">
      {isActive && canManage ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setShowRenew(true)}
          className="h-7 border-teal-200 bg-teal-50 px-2.5 text-xs text-teal-800 hover:border-teal-300 hover:bg-teal-100"
        >
          <RefreshCw className="size-3.5" /> Renew
        </Button>
      ) : null}

      {canManage ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Actions for ${cert.docType}`}>
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem onSelect={() => setShowHistory(true)}>
              <History className="size-4" /> Version history ({history.length})
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setShowEdit(true)}>
              <Pencil className="size-4" /> Edit details
            </DropdownMenuItem>
            {isActive ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setShowRenew(true)}>
                  <RefreshCw className="size-4" /> Renew / replace…
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onSelect={() => setShowArchive(true)}>
                  <Archive className="size-4" /> Archive certificate
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <Button type="button" variant="ghost" size="sm" onClick={() => setShowHistory(true)} className="h-7 px-2 text-xs">
          <History className="size-3.5" /> History
        </Button>
      )}

      {/* Version history */}
      <Dialog open={showHistory} onOpenChange={setShowHistory}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Version history</DialogTitle>
            <DialogDescription>
              {cert.docType} · {cert.vesselName}. Versions are archived, never deleted.
            </DialogDescription>
          </DialogHeader>
          <ol className="space-y-2.5">
            {history.map((v) => (
              <li
                key={v.id}
                className={`rounded-lg border p-3 ${
                  v.lifecycle === "ACTIVE" ? "border-emerald-200 bg-emerald-50/40" : "border-slate-200 bg-slate-50/50"
                }`}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <Pill tone={v.lifecycle === "ACTIVE" ? "green" : "slate"}>v{v.version}</Pill>
                  <span className="text-[.875rem] font-semibold text-slate-800">{v.lifecycle === "ACTIVE" ? "Active" : "Archived"}</span>
                  <span className="font-mono text-[.7813rem] text-slate-500">{v.certNumber}</span>
                  <span className="ml-auto text-[.7813rem] text-slate-500 tabular-nums">
                    {formatDate(v.issueDate)} → {formatDate(v.expiryDate)}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[.7813rem] text-slate-500">
                  {v.archivedLabel ? <span>Archived {v.archivedLabel}</span> : <span>Currently tracked for expiry alerts</span>}
                  {v.fileId ? (
                    <a
                      href={`/api/files/open/${v.fileId}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-teal-700 hover:underline"
                    >
                      <Eye className="size-3.5" /> View PDF
                    </a>
                  ) : (
                    <span className="text-slate-400">No file attached</span>
                  )}
                </div>
                {v.notes ? <p className="mt-1 text-[.7813rem] leading-relaxed text-slate-500">{v.notes}</p> : null}
              </li>
            ))}
          </ol>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setShowHistory(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit details */}
      <Dialog open={showEdit} onOpenChange={setShowEdit}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit certificate details</DialogTitle>
            <DialogDescription>
              {cert.docType} · {cert.vesselName} (v{cert.version}). To replace the PDF, use Renew / replace.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={onEdit} className="space-y-4">
            <div className="grid gap-3.5 sm:grid-cols-2">
              <Field label="Certificate number" htmlFor={`edit-cert-number-${cert.id}`} required className="sm:col-span-2">
                <Input id={`edit-cert-number-${cert.id}`} name="certNumber" defaultValue={cert.certNumber} required maxLength={80} />
              </Field>
              <Field label="Issue date" htmlFor={`edit-cert-issue-${cert.id}`} required>
                <Input id={`edit-cert-issue-${cert.id}`} name="issueDate" type="date" defaultValue={cert.issueDate} required />
              </Field>
              <Field label="Expiry date" htmlFor={`edit-cert-expiry-${cert.id}`} required>
                <Input id={`edit-cert-expiry-${cert.id}`} name="expiryDate" type="date" defaultValue={cert.expiryDate} required />
              </Field>
              <UserSelectField
                label="Responsible owner"
                name="responsibleUserId"
                id={`edit-cert-owner-${cert.id}`}
                users={users}
                defaultValue={cert.responsibleUserId}
                hint="Changing the owner sends the new owner an in-app notification."
              />
              <Field label="Notes" htmlFor={`edit-cert-notes-${cert.id}`} className="sm:col-span-2">
                <Textarea id={`edit-cert-notes-${cert.id}`} name="notes" rows={3} defaultValue={cert.notes} />
              </Field>
              <div className="sm:col-span-2">
                <PriorityOverrideFields
                  urgencyOverride={cert.urgencyOverride}
                  importanceOverride={cert.importanceOverride}
                  suggested={cert.suggested}
                  idPrefix={`edit-cert-priority-${cert.id}`}
                  hint="Auto uses expiry date for urgency and defaults importance to High."
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setShowEdit(false)} disabled={busy}>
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

      {/* Renew / replace */}
      <Dialog open={showRenew} onOpenChange={setShowRenew}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Renew / replace certificate</DialogTitle>
            <DialogDescription>
              {cert.docType} · {cert.vesselName}. Saving archives v{cert.version} (expires {formatDate(cert.expiryDate)}) and
              registers v{cert.version + 1} as the active certificate.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
            <FileClock className="mt-0.5 size-4 shrink-0 text-slate-400" />
            <span>
              Current: <strong className="font-medium text-slate-800">v{cert.version}</strong>, cert no.{" "}
              <span className="font-mono">{cert.certNumber}</span>, expiring {formatDate(cert.expiryDate)}. The previous PDF
              stays available in version history.
            </span>
          </div>
          <form onSubmit={onRenew} className="space-y-4">
            <div className="grid gap-3.5 sm:grid-cols-2">
              <Field label="New certificate number" htmlFor={`renew-cert-number-${cert.id}`} required className="sm:col-span-2">
                <Input id={`renew-cert-number-${cert.id}`} name="certNumber" defaultValue={cert.certNumber} required maxLength={80} />
              </Field>
              <Field label="Issue date" htmlFor={`renew-cert-issue-${cert.id}`} required>
                <Input id={`renew-cert-issue-${cert.id}`} name="issueDate" type="date" defaultValue={today} required />
              </Field>
              <Field label="Expiry date" htmlFor={`renew-cert-expiry-${cert.id}`} required>
                <Input
                  id={`renew-cert-expiry-${cert.id}`}
                  name="expiryDate"
                  type="date"
                  defaultValue={defaultRenewExpiry > cert.expiryDate.slice(0, 10) ? defaultRenewExpiry : addDaysIso(cert.expiryDate, 365)}
                  required
                />
              </Field>
              <Field
                label="Signed certificate PDF"
                htmlFor={`renew-cert-file-${cert.id}`}
                required
                hint="PDF only, up to 15 MB."
                className="sm:col-span-2"
              >
                <Input
                  id={`renew-cert-file-${cert.id}`}
                  name="file"
                  type="file"
                  accept="application/pdf,.pdf"
                  required
                  className={FILE_INPUT_CLASS}
                />
              </Field>
              <UserSelectField
                label="Responsible owner"
                name="responsibleUserId"
                id={`renew-cert-owner-${cert.id}`}
                users={users}
                defaultValue={cert.responsibleUserId}
                hint="Kept from the previous version unless changed; a new owner is notified."
              />
              <Field label="Notes" htmlFor={`renew-cert-notes-${cert.id}`} className="sm:col-span-2">
                <Textarea id={`renew-cert-notes-${cert.id}`} name="notes" rows={2} placeholder="Renewal remarks…" />
              </Field>
              <div className="sm:col-span-2">
                <PriorityOverrideFields
                  urgencyOverride={cert.urgencyOverride}
                  importanceOverride={cert.importanceOverride}
                  suggested={cert.suggested}
                  idPrefix={`renew-cert-priority-${cert.id}`}
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setShowRenew(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
                Archive v{cert.version} & activate v{cert.version + 1}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Archive confirm */}
      <AlertDialog open={showArchive} onOpenChange={setShowArchive}>
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Archive this certificate?</AlertDialogTitle>
            <AlertDialogDescription>
              {cert.docType} · {cert.vesselName} (v{cert.version}, expires {formatDate(cert.expiryDate)}). It will no longer
              be tracked for expiry alerts, but the PDF and version history are kept permanently.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep active</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={onArchive}>
              <Archive className="size-4" /> Archive certificate
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
