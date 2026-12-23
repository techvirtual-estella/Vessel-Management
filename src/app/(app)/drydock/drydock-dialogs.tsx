"use client";

import { useState, type FormEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Ship,
  Trash2,
} from "lucide-react";
import {
  deleteDrydockAction,
  deleteJobOrderAction,
  moveJobOrderAction,
  releaseDrydockJobAction,
  reviewDrydockPlanAction,
  saveDrydockAction,
  saveJobOrderAction,
  submitDrydockPlanAction,
} from "@/actions/drydock";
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
  DRYDOCK_STATUSES,
  DRYDOCK_STATUS_LABELS,
  JOB_ORDER_STATUSES,
  JOB_ORDER_STATUS_LABELS,
} from "@/lib/constants";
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
  planStatus: string;
  plannedStartDate: string;
  plannedEndDate: string;
  actualStartDate: string;
  actualEndDate: string;
  notes: string;
  postedToOpex: boolean;
  estimatedTotal: number;
  actualTotal: number | null;
  openOrders: string[];
  releasedAt: string;
};

export type JobOrderRow = {
  id: string;
  sequence: number;
  name: string;
  description: string;
  status: string;
  estimatedCost: number;
  actualCost: number | null;
  notes: string;
  revised: boolean;
};

export type JobOrderMode = "plan" | "actual";

/** The pre-drydock plan is locked while under review or once released. */
function jobLocked(job: DrydockJobRow): boolean {
  return job.planStatus === "SUBMITTED" || Boolean(job.releasedAt);
}

function DrydockFormFields({
  vessels,
  defaults,
  canStartDrydock,
}: {
  vessels: DrydockVesselOption[];
  defaults?: Partial<DrydockJobRow>;
  canStartDrydock: boolean;
}) {
  const [status, setStatus] = useState(defaults?.status ?? "PLANNED");
  const needsActualStart = status === "IN_PROGRESS" || status === "COMPLETED";
  const needsActualEnd = status === "COMPLETED";
  const wasInProgress = defaults?.status === "IN_PROGRESS";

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
      <Field
        label="Status"
        htmlFor="dd-status"
        required
        hint={
          canStartDrydock
            ? "In Progress moves the vessel to Drydock status; completing or cancelling returns it to In Service when no other job is active."
            : "Only a Fleet Manager or System Admin can set a job to In Progress (moving the vessel to Drydock)."
        }
      >
        <SelectNative id="dd-status" name="status" value={status} onChange={(e) => setStatus(e.target.value)} required>
          {DRYDOCK_STATUSES.map((s) => (
            <option key={s} value={s} disabled={s === "IN_PROGRESS" && !canStartDrydock && !wasInProgress}>
              {DRYDOCK_STATUS_LABELS[s]}
              {s === "IN_PROGRESS" && !canStartDrydock && !wasInProgress ? " — Fleet Manager only" : ""}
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
      <Field
        label={needsActualStart ? "Actual start" : "Actual start — optional"}
        htmlFor="dd-actual-start"
        required={needsActualStart}
      >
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
      <p className="text-[11.5px] leading-relaxed text-slate-500 sm:col-span-2">
        Estimated and actual costs are entered per job order below the chart; job totals are summed automatically and a
        positive actual total posts to OPEX as a Drydock entry.
      </p>
    </div>
  );
}

export function DrydockDialogButton({
  vessels,
  job,
  canStartDrydock,
  variant = "default",
  size = "default",
  label,
}: {
  vessels: DrydockVesselOption[];
  job?: DrydockJobRow;
  canStartDrydock: boolean;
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
                ? `${job?.vesselName} · ${job?.yard}. The job number stays fixed; changes are written to the audit log.${
                    job?.planStatus === "REVISION_REQUIRED" || job?.planStatus === "REVISED"
                      ? " This plan is under revision: changes are flagged with a revision footprint."
                      : ""
                  }`
                : `A new job starts as a Draft pre-drydock plan — add job orders, then submit it for Drydock Superintendent review. The job number (DD-${todayIso().slice(0, 4)}-…) is assigned on save.`}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={onSubmit} className="space-y-4">
            <DrydockFormFields vessels={vessels} defaults={job} canStartDrydock={canStartDrydock} />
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

export function ReleaseVesselButton({
  jobId,
  jobNumber,
  vesselName,
  openOrders,
  size = "sm",
  variant = "outline",
  label = "Release Vessel",
}: {
  jobId: string;
  jobNumber: string;
  vesselName: string;
  openOrders: string[];
  size?: "default" | "sm";
  variant?: "default" | "outline" | "secondary";
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const { busy, run } = useAction();

  async function onRelease() {
    const result = await run(() => releaseDrydockJobAction(jobId, openOrders.length > 0));
    if (result?.ok) setOpen(false);
  }

  return (
    <>
      <Button type="button" variant={variant} size={size} onClick={() => setOpen(true)}>
        <Ship className="size-3.5" />
        {label}
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Release Vessel — {jobNumber}?</AlertDialogTitle>
            <AlertDialogDescription>
              Release {vesselName} from drydock job {jobNumber}. The job leaves the active Drydock view and is archived in
              Drydock History as a read-only record {openOrders.length > 0 ? "" : "with all job orders closed"}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {openOrders.length > 0 ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
              <span className="font-semibold">Warning:</span> {openOrders.length} job order
              {openOrders.length === 1 ? " is" : "s are"} still open —{" "}
              {openOrders.slice(0, 4).join(", ")}
              {openOrders.length > 4 ? ` and ${openOrders.length - 4} more` : ""}. You can still release the vessel; the
              open items stay visible in Drydock History.
            </div>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={onRelease} disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Ship className="size-4" />}
              {openOrders.length > 0 ? "Release anyway" : "Release Vessel"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function DrydockRowActions({
  job,
  vessels,
  canManage,
  canStartDrydock,
}: {
  job: DrydockJobRow;
  vessels: DrydockVesselOption[];
  canManage: boolean;
  canStartDrydock: boolean;
}) {
  const [deleting, setDeleting] = useState(false);
  const { busy, run } = useAction();

  if (!canManage) return <span className="text-xs text-slate-400">—</span>;

  async function onDelete() {
    const result = await run(() => deleteDrydockAction(job.id));
    if (result?.ok) setDeleting(false);
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      {!jobLocked(job) ? (
        <DrydockDialogButton
          vessels={vessels}
          job={job}
          canStartDrydock={canStartDrydock}
          variant="outline"
          size="sm"
          label="Edit"
        />
      ) : null}
      {job.status === "COMPLETED" && !job.releasedAt ? (
        <ReleaseVesselButton
          jobId={job.id}
          jobNumber={job.jobNumber}
          vesselName={job.vesselName}
          openOrders={job.openOrders}
        />
      ) : null}
      {!jobLocked(job) ? (
        <>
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
                  {job.actualTotal !== null && job.actualTotal > 0
                    ? ` · The linked OPEX Drydock entry (${formatPeso(job.actualTotal)}) will also be removed.`
                    : ""}{" "}
                  All job orders under this job are deleted too. This cannot be undone.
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
        </>
      ) : null}
    </div>
  );
}

/** Submit the pre-drydock plan or review it (Drydock Superintendent / System Admin). */
export function PlanWorkflowActions({
  jobId,
  jobNumber,
  planStatus,
  orderCount,
  canManage,
  canReview,
}: {
  jobId: string;
  jobNumber: string;
  planStatus: string;
  orderCount: number;
  canManage: boolean;
  canReview: boolean;
}) {
  const [reviewOpen, setReviewOpen] = useState(false);
  const [comments, setComments] = useState("");
  const { busy, run } = useAction();

  const canSubmitNow =
    canManage && (planStatus === "DRAFT" || planStatus === "REVISION_REQUIRED" || planStatus === "REVISED");
  const canReviewNow = canReview && planStatus === "SUBMITTED";

  async function onSubmitPlan() {
    await run(() => submitDrydockPlanAction(jobId));
  }

  async function onReview(decision: "approve" | "revise") {
    const fd = new FormData();
    fd.set("id", jobId);
    fd.set("decision", decision);
    fd.set("comments", comments);
    await run(() => reviewDrydockPlanAction(fd), {
      onSuccess: () => {
        setReviewOpen(false);
        setComments("");
      },
    });
  }

  if (!canSubmitNow && !canReviewNow) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {canSubmitNow ? (
        <Button
          type="button"
          size="sm"
          onClick={onSubmitPlan}
          disabled={busy || orderCount === 0}
          title={orderCount === 0 ? "Add at least one job order before submitting" : undefined}
        >
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
          {planStatus === "DRAFT" ? "Submit pre-drydock plan" : "Resubmit plan for review"}
        </Button>
      ) : null}
      {canReviewNow ? (
        <>
          <Button type="button" size="sm" onClick={() => setReviewOpen(true)} disabled={busy}>
            <CheckCircle2 className="size-3.5" /> Review plan
          </Button>
          <Dialog open={reviewOpen} onOpenChange={setReviewOpen}>
            <DialogContent className="sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>Review pre-drydock plan — {jobNumber}</DialogTitle>
                <DialogDescription>
                  Approve the plan or request a revision with comments. When the planner resubmits, changed job orders are
                  flagged with a subtle amber highlight and a &ldquo;rev&rdquo; tag.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3.5">
                <Field
                  label="Review comments"
                  htmlFor="dd-review-comments"
                  hint="Required when requesting a revision; optional on approval."
                >
                  <Textarea
                    id="dd-review-comments"
                    rows={3}
                    value={comments}
                    onChange={(e) => setComments(e.target.value)}
                    placeholder="e.g. Add the tail shaft survey and revise the hull painting estimate."
                    maxLength={1000}
                  />
                </Field>
              </div>
              <DialogFooter className="gap-2 sm:justify-between">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onReview("revise")}
                  disabled={busy}
                  className="border-amber-300 text-amber-800 hover:bg-amber-50"
                >
                  <RotateCcw className="size-4" /> Request revision
                </Button>
                <Button type="button" onClick={() => onReview("approve")} disabled={busy}>
                  {busy ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
                  Approve plan
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      ) : null}
    </div>
  );
}

/** Add or edit a job order: plan mode edits repair order + estimated cost; actual mode edits status + actual cost. */
export function JobOrderDialogButton({
  jobId,
  jobNumber,
  mode,
  order,
  defaultSequence = 1,
  variant = "outline",
  size = "sm",
  label,
}: {
  jobId: string;
  jobNumber: string;
  mode: JobOrderMode;
  order?: JobOrderRow;
  defaultSequence?: number;
  variant?: "default" | "outline" | "secondary";
  size?: "default" | "sm";
  label?: string;
}) {
  const editing = Boolean(order);
  const [open, setOpen] = useState(false);
  const { busy, run } = useAction();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    await run(() => saveJobOrderAction(fd), { onSuccess: () => setOpen(false) });
  }

  const title =
    mode === "plan"
      ? editing
        ? `Edit job order #${order?.sequence} — ${jobNumber}`
        : `Add job order — ${jobNumber}`
      : `Actual cost — job order #${order?.sequence} (${jobNumber})`;

  return (
    <>
      <Button type="button" variant={variant} size={size} onClick={() => setOpen(true)}>
        {mode === "plan" && !editing ? <Plus className="size-4" /> : <Pencil className="size-3.5" />}
        {label ?? (mode === "plan" ? (editing ? "Edit" : "Add job order") : "Edit actuals")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              {mode === "plan"
                ? "Job orders are the planned repair work items, sequenced by repair order. Enter the estimated cost for each item; job totals are summed automatically."
                : "Record the job order status and actual cost. The summed actual cost across all job orders is auto-posted to OPEX under the Drydock category."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={onSubmit} className="space-y-4">
            <input type="hidden" name="jobId" value={jobId} />
            <input type="hidden" name="mode" value={mode} />
            {order ? <input type="hidden" name="id" value={order.id} /> : null}
            {mode === "plan" ? (
              <div className="grid gap-3.5 sm:grid-cols-2">
                <Field label="Repair order #" htmlFor="jo-sequence" required hint="1 = first item in the repair sequence.">
                  <Input
                    id="jo-sequence"
                    name="sequence"
                    type="number"
                    min="1"
                    max="999"
                    step="1"
                    defaultValue={order?.sequence ?? defaultSequence}
                    required
                  />
                </Field>
                <Field label="Estimated cost (₱)" htmlFor="jo-estimated" required>
                  <Input
                    id="jo-estimated"
                    name="estimatedCost"
                    type="number"
                    step="0.01"
                    min="0"
                    defaultValue={order ? order.estimatedCost : ""}
                    placeholder="e.g. 850000.00"
                    required
                  />
                </Field>
                <Field label="Job order" htmlFor="jo-name" required className="sm:col-span-2">
                  <Input
                    id="jo-name"
                    name="name"
                    defaultValue={order?.name ?? ""}
                    placeholder="e.g. Hull blasting and painting"
                    maxLength={200}
                    required
                  />
                </Field>
                <Field label="Description" htmlFor="jo-description" className="sm:col-span-2">
                  <Textarea
                    id="jo-description"
                    name="description"
                    rows={3}
                    defaultValue={order?.description ?? ""}
                    placeholder="Work details, class requirements, measurement basis…"
                    maxLength={2000}
                  />
                </Field>
                <Field label="Notes" htmlFor="jo-notes" className="sm:col-span-2">
                  <Textarea
                    id="jo-notes"
                    name="notes"
                    rows={2}
                    defaultValue={order?.notes ?? ""}
                    placeholder="Yard remarks, warranty notes…"
                    maxLength={1000}
                  />
                </Field>
              </div>
            ) : (
              <div className="space-y-3.5">
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-xs text-slate-600">
                  <div className="font-medium text-slate-800">{order?.name}</div>
                  <div className="mt-1">
                    Estimated cost: <span className="font-medium text-slate-700 tabular-nums">{formatPeso(order?.estimatedCost ?? 0)}</span>
                  </div>
                </div>
                <div className="grid gap-3.5 sm:grid-cols-2">
                  <Field label="Status" htmlFor="jo-status" required>
                    <SelectNative id="jo-status" name="status" defaultValue={order?.status ?? "PLANNED"} required>
                      {JOB_ORDER_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {JOB_ORDER_STATUS_LABELS[s]}
                        </option>
                      ))}
                    </SelectNative>
                  </Field>
                  <Field label="Actual cost (₱) — optional" htmlFor="jo-actual" hint="Leave blank while not yet known.">
                    <Input
                      id="jo-actual"
                      name="actualCost"
                      type="number"
                      step="0.01"
                      min="0"
                      defaultValue={order?.actualCost ?? ""}
                      placeholder="e.g. 915000.00"
                    />
                  </Field>
                </div>
                <Field label="Notes" htmlFor="jo-actual-notes">
                  <Textarea
                    id="jo-actual-notes"
                    name="notes"
                    rows={2}
                    defaultValue={order?.notes ?? ""}
                    placeholder="Actual scope changes, yard remarks…"
                    maxLength={1000}
                  />
                </Field>
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                {mode === "plan" ? (editing ? "Save job order" : "Add job order") : "Save actuals"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function JobOrderRowActions({
  order,
  jobId,
  jobNumber,
  mode,
  isFirst,
  isLast,
}: {
  order: JobOrderRow;
  jobId: string;
  jobNumber: string;
  mode: JobOrderMode;
  isFirst: boolean;
  isLast: boolean;
}) {
  const [deleting, setDeleting] = useState(false);
  const { busy, run } = useAction();

  async function onDelete() {
    const result = await run(() => deleteJobOrderAction(order.id));
    if (result?.ok) setDeleting(false);
  }

  async function onMove(direction: "up" | "down") {
    await run(() => moveJobOrderAction(order.id, direction));
  }

  return (
    <div className="flex items-center justify-end gap-1">
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        disabled={busy || isFirst}
        onClick={() => onMove("up")}
        title="Move earlier in repair order"
        aria-label={`Move job order #${order.sequence} ${order.name} up`}
        className="text-slate-500 hover:bg-slate-100 hover:text-slate-800"
      >
        <ArrowUp className="size-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        disabled={busy || isLast}
        onClick={() => onMove("down")}
        title="Move later in repair order"
        aria-label={`Move job order #${order.sequence} ${order.name} down`}
        className="text-slate-500 hover:bg-slate-100 hover:text-slate-800"
      >
        <ArrowDown className="size-3.5" />
      </Button>
      <JobOrderDialogButton
        jobId={jobId}
        jobNumber={jobNumber}
        mode={mode}
        order={order}
        variant="outline"
        size="sm"
        label={mode === "plan" ? "Edit" : "Actuals"}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        disabled={busy}
        onClick={() => setDeleting(true)}
        aria-label={`Delete job order #${order.sequence} ${order.name}`}
        title="Delete job order"
        className="text-slate-500 hover:bg-red-50 hover:text-red-600"
      >
        <Trash2 className="size-3.5" />
      </Button>
      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete job order #{order.sequence}?</AlertDialogTitle>
            <AlertDialogDescription>
              {order.name} — {formatPeso(order.estimatedCost)} estimated
              {order.actualCost !== null ? ` · ${formatPeso(order.actualCost)} actual` : ""}. The job totals and any
              linked OPEX Drydock entry are recalculated. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep job order</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={onDelete}>
              <Trash2 className="size-4" /> Delete job order
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
