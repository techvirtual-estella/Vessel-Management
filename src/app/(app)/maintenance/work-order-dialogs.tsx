"use client";

import { useState, type FormEvent } from "react";
import {
  Check,
  CheckCheck,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Send,
  Undo2,
  X,
} from "lucide-react";
import {
  closeWorkOrderAction,
  createWorkOrderAction,
  decideWorkOrderAction,
  reopenWorkOrderAction,
  submitWorkOrderAction,
  updateWorkOrderAction,
  withdrawWorkOrderAction,
} from "@/actions/work-orders";
import { Field } from "@/components/shared/field";
import {
  PriorityOverrideFields,
  UserSelectField,
  type UserOptionLike,
} from "@/components/shared/priority";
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
import { SEVERITIES, SEVERITY_LABELS, type PriorityLevelKey } from "@/lib/constants";
import { formatPeso } from "@/lib/format";

export type VesselOption = { id: string; name: string };
export type EquipmentOption = { id: string; name: string; vesselId: string };

export type WorkOrderRow = {
  id: string;
  woNumber: string;
  vesselId: string;
  vesselName: string;
  equipmentId: string | null;
  equipmentName: string | null;
  severity: string;
  description: string;
  status: string;
  costEstimate: number;
  actualCost: number | null;
  downtimeHours: number;
  closureNotes: string;
  approvalComment: string;
  assignedToId: string;
  assignedToName: string | null;
  urgencyOverride: string;
  importanceOverride: string;
  suggested: { urgency: PriorityLevelKey; importance: PriorityLevelKey };
};

function WorkOrderFormFields({
  vessels,
  equipment,
  users,
  defaults,
  approvalThreshold,
}: {
  vessels: VesselOption[];
  equipment: EquipmentOption[];
  users: UserOptionLike[];
  defaults?: Partial<WorkOrderRow>;
  approvalThreshold: number;
}) {
  const [vesselId, setVesselId] = useState(defaults?.vesselId ?? vessels[0]?.id ?? "");
  const [equipmentId, setEquipmentId] = useState(defaults?.equipmentId ?? "");
  const filteredEquipment = equipment.filter((item) => item.vesselId === vesselId);

  return (
    <div className="grid gap-3.5 sm:grid-cols-2">
      <Field label="Vessel" htmlFor="wo-vessel" required>
        <SelectNative
          id="wo-vessel"
          name="vesselId"
          value={vesselId}
          onChange={(e) => {
            setVesselId(e.target.value);
            setEquipmentId("");
          }}
          required
        >
          {vessels.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </SelectNative>
      </Field>
      <Field label="Equipment / asset" htmlFor="wo-equipment">
        <SelectNative
          id="wo-equipment"
          name="equipmentId"
          value={equipmentId}
          onChange={(e) => setEquipmentId(e.target.value)}
        >
          <option value="">General — vessel-level (no specific asset)</option>
          {filteredEquipment.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </SelectNative>
      </Field>
      <Field label="Severity" htmlFor="wo-severity" required>
        <SelectNative id="wo-severity" name="severity" defaultValue={defaults?.severity ?? "MEDIUM"} required>
          {SEVERITIES.map((sev) => (
            <option key={sev} value={sev}>
              {SEVERITY_LABELS[sev]}
            </option>
          ))}
        </SelectNative>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Cost estimate (₱)" htmlFor="wo-cost" required>
          <Input
            id="wo-cost"
            name="costEstimate"
            type="number"
            step="0.01"
            min="0"
            defaultValue={defaults?.costEstimate ?? 0}
            required
          />
        </Field>
        <Field label="Downtime (hours)" htmlFor="wo-downtime">
          <Input
            id="wo-downtime"
            name="downtimeHours"
            type="number"
            step="0.5"
            min="0"
            defaultValue={defaults?.downtimeHours ?? 0}
          />
        </Field>
      </div>
      <Field
        label="Defect / repair description"
        htmlFor="wo-description"
        required
        hint={`Estimates of ${formatPeso(approvalThreshold)} or more are flagged as High-value for approvers.`}
        className="sm:col-span-2"
      >
        <Textarea
          id="wo-description"
          name="description"
          rows={3}
          defaultValue={defaults?.description ?? ""}
          placeholder="What is defective, what needs to be done, and any operational impact…"
          required
          minLength={5}
          maxLength={2000}
        />
      </Field>
      <UserSelectField
        label="Assigned owner (optional)"
        name="assignedToId"
        id="wo-assignee"
        users={users}
        defaultValue={defaults?.assignedToId ?? ""}
        hint="The assignee gets an in-app notification and a daily digest summary for their work orders."
      />
      <div className="hidden sm:block" />
      <div className="sm:col-span-2">
        <PriorityOverrideFields
          urgencyOverride={defaults?.urgencyOverride ?? ""}
          importanceOverride={defaults?.importanceOverride ?? ""}
          suggested={defaults?.suggested}
          idPrefix="wo-priority"
          hint="Leave Auto to classify from the work order severity and cost estimate. Choosing a level stores a manual override."
        />
      </div>
    </div>
  );
}

export function NewWorkOrderButton({
  vessels,
  equipment,
  users,
  approvalThreshold,
}: {
  vessels: VesselOption[];
  equipment: EquipmentOption[];
  users: UserOptionLike[];
  approvalThreshold: number;
}) {
  const [open, setOpen] = useState(false);
  const { busy, run } = useAction();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    await run(() => createWorkOrderAction(fd), { onSuccess: () => setOpen(false) });
  }

  return (
    <>
      <Button type="button" onClick={() => setOpen(true)} disabled={vessels.length === 0}>
        <Plus className="size-4" /> New work order
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Report a defect / new work order</DialogTitle>
            <DialogDescription>
              New work orders start as <strong>Reported</strong>. Add a cost estimate, then submit for approval.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={onSubmit} className="space-y-4">
            <WorkOrderFormFields vessels={vessels} equipment={equipment} users={users} approvalThreshold={approvalThreshold} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                Log work order
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function WorkOrderActions({
  wo,
  vessels,
  equipment,
  users,
  canManage,
  canApprove,
  approvalThreshold,
}: {
  wo: WorkOrderRow;
  vessels: VesselOption[];
  equipment: EquipmentOption[];
  users: UserOptionLike[];
  canManage: boolean;
  canApprove: boolean;
  approvalThreshold: number;
}) {
  const [editing, setEditing] = useState(false);
  const [closing, setClosing] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [comment, setComment] = useState("");
  const { busy, run } = useAction();

  async function onEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    fd.set("id", wo.id);
    await run(() => updateWorkOrderAction(fd), { onSuccess: () => setEditing(false) });
  }

  async function onClose(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    fd.set("id", wo.id);
    await run(() => closeWorkOrderAction(fd), { onSuccess: () => setClosing(false) });
  }

  async function approve() {
    const fd = new FormData();
    fd.set("id", wo.id);
    fd.set("decision", "APPROVE");
    fd.set("comment", "");
    await run(() => decideWorkOrderAction(fd));
  }

  async function reject() {
    const fd = new FormData();
    fd.set("id", wo.id);
    fd.set("decision", "REJECT");
    fd.set("comment", comment.trim());
    const result = await run(() => decideWorkOrderAction(fd));
    if (result?.ok) {
      setRejecting(false);
      setComment("");
    }
  }

  const buttons: React.ReactNode[] = [];

  if (wo.status === "REPORTED" && canManage) {
    const canSubmit = wo.costEstimate > 0;
    buttons.push(
      <Button
        key="submit"
        type="button"
        size="sm"
        disabled={busy || !canSubmit}
        title={canSubmit ? "Submit for approval" : "Enter a cost estimate first (Edit) before submitting"}
        onClick={() => run(() => submitWorkOrderAction(wo.id))}
        className="h-7 px-2 text-xs"
      >
        <Send className="size-3.5" /> Submit
      </Button>,
      <Button
        key="edit"
        type="button"
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={() => setEditing(true)}
        className="h-7 px-2 text-xs"
      >
        <Pencil className="size-3.5" /> Edit
      </Button>,
    );
  }

  if (wo.status === "PENDING_APPROVAL") {
    if (canApprove) {
      buttons.push(
        <Button
          key="approve"
          type="button"
          size="sm"
          disabled={busy}
          onClick={approve}
          className="h-7 bg-emerald-600 px-2 text-xs text-white hover:bg-emerald-700"
        >
          <Check className="size-3.5" /> Approve
        </Button>,
        <Button
          key="reject"
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => {
            setComment("");
            setRejecting(true);
          }}
          className="h-7 px-2 text-xs text-slate-700 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
        >
          <X className="size-3.5" /> Reject
        </Button>,
      );
    }
    if (canManage) {
      buttons.push(
        <Button
          key="withdraw"
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          title="Withdraw to edit the estimate before approval"
          onClick={() => run(() => withdrawWorkOrderAction(wo.id))}
          className="h-7 px-2 text-xs text-slate-500"
        >
          <Undo2 className="size-3.5" /> Withdraw
        </Button>,
      );
    }
  }

  if (wo.status === "IN_PROGRESS" && canManage) {
    buttons.push(
      <Button
        key="close"
        type="button"
        size="sm"
        disabled={busy}
        onClick={() => setClosing(true)}
        className="h-7 px-2 text-xs"
      >
        <CheckCheck className="size-3.5" /> Close
      </Button>,
    );
  }

  if (wo.status === "REJECTED" && canManage) {
    buttons.push(
      <Button
        key="edit-rejected"
        type="button"
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={() => setEditing(true)}
        className="h-7 px-2 text-xs"
      >
        <Pencil className="size-3.5" /> Edit
      </Button>,
      <Button
        key="reopen"
        type="button"
        size="sm"
        variant="ghost"
        disabled={busy}
        onClick={() => run(() => reopenWorkOrderAction(wo.id))}
        className="h-7 px-2 text-xs text-slate-600"
      >
        <RotateCcw className="size-3.5" /> Reopen
      </Button>,
    );
  }

  return (
    <div className="flex max-w-[230px] flex-wrap items-center justify-end gap-1.5">
      {buttons.length === 0 ? <span className="text-xs text-slate-400">—</span> : buttons}

      {/* Edit dialog */}
      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Edit {wo.woNumber}</DialogTitle>
            <DialogDescription>
              {wo.status === "REJECTED"
                ? "Revise the details or estimate, then reopen and resubmit for approval."
                : "Update the defect details and cost estimate, then submit for approval."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={onEdit} className="space-y-4">
            <WorkOrderFormFields
              vessels={vessels}
              equipment={equipment}
              users={users}
              defaults={{ ...wo, equipmentId: wo.equipmentId ?? "" }}
              approvalThreshold={approvalThreshold}
            />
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

      {/* Reject dialog */}
      <Dialog
        open={rejecting}
        onOpenChange={(open) => {
          setRejecting(open);
          if (!open) setComment("");
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reject {wo.woNumber}?</DialogTitle>
            <DialogDescription>
              {wo.vesselName}
              {wo.equipmentName ? ` · ${wo.equipmentName}` : ""} · estimate {formatPeso(wo.costEstimate)}. The technical
              team will see your comment and can revise and resubmit.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <label htmlFor={`reject-comment-${wo.id}`} className="block text-[.8438rem] font-medium text-slate-700">
              Reason for rejection <span className="text-red-500">*</span>
            </label>
            <Textarea
              id={`reject-comment-${wo.id}`}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              rows={3}
              placeholder="e.g. Attach a second quotation or reduce the scope first."
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRejecting(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={reject} disabled={busy || comment.trim().length < 3}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <X className="size-4" />}
              Reject work order
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Close dialog */}
      <Dialog open={closing} onOpenChange={setClosing}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Close {wo.woNumber}</DialogTitle>
            <DialogDescription>
              {wo.vesselName}
              {wo.equipmentName ? ` · ${wo.equipmentName}` : ""} · approved estimate {formatPeso(wo.costEstimate)}.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={onClose} className="space-y-4">
            <div className="grid grid-cols-2 gap-3.5">
              <Field label="Actual cost (₱)" htmlFor={`close-actual-${wo.id}`} required>
                <Input
                  id={`close-actual-${wo.id}`}
                  name="actualCost"
                  type="number"
                  step="0.01"
                  min="0"
                  defaultValue={wo.costEstimate}
                  required
                />
              </Field>
              <Field label="Downtime (hours)" htmlFor={`close-downtime-${wo.id}`}>
                <Input
                  id={`close-downtime-${wo.id}`}
                  name="downtimeHours"
                  type="number"
                  step="0.5"
                  min="0"
                  defaultValue={wo.downtimeHours}
                />
              </Field>
            </div>
            <Field
              label="Closure notes"
              htmlFor={`close-notes-${wo.id}`}
              required
              hint="Describe the work completed and how it was verified."
            >
              <Textarea
                id={`close-notes-${wo.id}`}
                name="closureNotes"
                rows={3}
                placeholder="Parts replaced, tests / sea trial completed, remarks…"
                required
                minLength={3}
              />
            </Field>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setClosing(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : <CheckCheck className="size-4" />}
                Close work order
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
