"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, CheckCircle2, Loader2, X } from "lucide-react";
import { decideWorkOrderAction } from "@/actions/work-orders";
import { SeverityBadge, Pill } from "@/components/shared/badges";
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
import { Textarea } from "@/components/ui/textarea";
import { formatHours, formatPeso } from "@/lib/format";

export type PendingApprovalItem = {
  id: string;
  woNumber: string;
  vesselName: string;
  equipmentName: string | null;
  severity: string;
  description: string;
  costEstimate: number;
  downtimeHours: number;
  highValue: boolean;
  submittedLabel: string | null;
};

export function PendingApprovals({
  items,
  canApprove,
}: {
  items: PendingApprovalItem[];
  canApprove: boolean;
}) {
  const { busy, run } = useAction();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<PendingApprovalItem | null>(null);
  const [comment, setComment] = useState("");

  const total = items.reduce((sum, item) => sum + item.costEstimate, 0);

  async function approve(item: PendingApprovalItem) {
    setBusyId(item.id);
    const fd = new FormData();
    fd.set("id", item.id);
    fd.set("decision", "APPROVE");
    fd.set("comment", "");
    await run(() => decideWorkOrderAction(fd));
    setBusyId(null);
  }

  async function reject() {
    if (!rejecting) return;
    const fd = new FormData();
    fd.set("id", rejecting.id);
    fd.set("decision", "REJECT");
    fd.set("comment", comment.trim());
    const result = await run(() => decideWorkOrderAction(fd));
    if (result?.ok) {
      setRejecting(null);
      setComment("");
    }
  }

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center rounded-lg border border-dashed border-slate-200 bg-slate-50/60 px-4 py-7 text-center">
        <CheckCircle2 className="mb-2 size-6 text-emerald-500" />
        <div className="text-[.875rem] font-medium text-slate-700">No work orders awaiting approval</div>
        <div className="mt-0.5 text-xs text-muted-foreground">Requests submitted by the technical team appear here.</div>
      </div>
    );
  }

  return (
    <>
      <div className="space-y-2.5">
        {items.map((item) => {
          const itemBusy = busyId === item.id;
          return (
            <div
              key={item.id}
              className="rounded-lg border border-slate-200 bg-white p-3 transition-colors hover:border-slate-300"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-[.8125rem] font-semibold text-slate-800">{item.woNumber}</span>
                <SeverityBadge severity={item.severity} />
                {item.highValue ? <Pill tone="violet">High-value</Pill> : null}
                <span className="ml-auto text-[.875rem] font-semibold text-slate-900 tabular-nums">
                  {formatPeso(item.costEstimate)}
                </span>
              </div>
              <div className="mt-1 text-[.7813rem] font-medium text-slate-500">
                {item.vesselName}
                {item.equipmentName ? ` · ${item.equipmentName}` : ""}
                {item.downtimeHours > 0 ? ` · ${formatHours(item.downtimeHours)} downtime` : ""}
              </div>
              <p className="mt-1.5 line-clamp-2 text-[.8438rem] leading-relaxed text-slate-700">{item.description}</p>

              {canApprove ? (
                <div className="mt-2.5 flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => approve(item)}
                    disabled={busy && itemBusy}
                    className="h-7 bg-emerald-600 px-2.5 text-xs text-white hover:bg-emerald-700"
                  >
                    {itemBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
                    Approve
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setComment("");
                      setRejecting(item);
                    }}
                    disabled={busy && itemBusy}
                    className="h-7 px-2.5 text-xs text-slate-700 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                  >
                    <X className="size-3.5" />
                    Reject
                  </Button>
                  {item.submittedLabel ? (
                    <span className="ml-auto text-[.75rem] text-slate-400">Submitted {item.submittedLabel}</span>
                  ) : null}
                </div>
              ) : (
                <div className="mt-2 text-[.75rem] text-slate-400">
                  Awaiting approval{item.submittedLabel ? ` · submitted ${item.submittedLabel}` : ""} ·{" "}
                  <Link href="/maintenance?status=PENDING_APPROVAL" className="font-medium text-teal-700 hover:underline">
                    view in Maintenance
                  </Link>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {items.length > 1 ? (
        <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
          <span className="text-slate-500">{items.length} requests pending</span>
          <span className="font-semibold text-slate-800 tabular-nums">Total {formatPeso(total)}</span>
        </div>
      ) : null}

      <Dialog
        open={rejecting !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRejecting(null);
            setComment("");
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reject {rejecting?.woNumber}?</DialogTitle>
            <DialogDescription>
              {rejecting
                ? `${rejecting.vesselName} · estimate ${formatPeso(rejecting.costEstimate)}. The technical team will see your comment and can revise and resubmit.`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <label htmlFor="reject-comment" className="block text-[.8438rem] font-medium text-slate-700">
              Reason for rejection <span className="text-red-500">*</span>
            </label>
            <Textarea
              id="reject-comment"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="e.g. Obtain a second quotation before we approve this amount."
              rows={3}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRejecting(null)} disabled={busy}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={reject}
              disabled={busy || comment.trim().length < 3}
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : <X className="size-4" />}
              Reject work order
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
