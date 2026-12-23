"use client";

import { useState } from "react";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { FileText, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/format";

export type HistoryPdfOrder = {
  sequence: number;
  name: string;
  contractor: string;
  start: string;
  end: string;
  workingDays: number | null;
  daysSpent: number | null;
  percentDone: number;
  statusLabel: string;
  estimatedCost: number;
  actualCost: number | null;
  notes: string;
};

export type HistoryPdfJob = {
  jobNumber: string;
  yard: string;
  scope: string;
  statusLabel: string;
  planStatusLabel: string;
  plannedStart: string;
  plannedEnd: string;
  actualStart: string;
  actualEnd: string;
  durationDays: number | null;
  releasedAt: string;
  releasedBy: string;
  notes: string;
  estimatedTotal: number;
  actualTotal: number | null;
  orders: HistoryPdfOrder[];
};

export type HistoryPdfPayload = {
  filename: string;
  companyName: string;
  vesselName: string;
  jobs: HistoryPdfJob[];
};

function money(value: number | null | undefined): string {
  return value === null || value === undefined ? "—" : formatNumber(value, 2);
}

function varianceOf(estimated: number, actual: number | null): number | null {
  return actual === null ? null : actual - estimated;
}

function signedMoney(value: number | null): string {
  if (value === null) return "—";
  return `${value > 0 ? "+" : ""}${money(value)}`;
}

/**
 * Per-vessel Drydock History PDF: page 1 is the executive report (summary +
 * released-job table); the detailed job-order breakdown follows.
 */
export function HistoryPdfButton({
  payload,
  size = "sm",
  variant = "outline",
  label = "Export PDF",
}: {
  payload: HistoryPdfPayload;
  size?: "sm" | "default";
  variant?: "outline" | "default" | "secondary";
  label?: string;
}) {
  const [busy, setBusy] = useState(false);
  const disabled = payload.jobs.length === 0;

  function buildPdf() {
    setBusy(true);
    try {
      const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const margin = 40;
      const usable = pageWidth - margin * 2;
      const lastY = (fallback: number) =>
        (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? fallback;

      const generated = new Date().toLocaleString("en-PH", {
        timeZone: "Asia/Manila",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      });

      const totals = payload.jobs.reduce(
        (acc, job) => {
          acc.estimated += job.estimatedTotal;
          acc.actual += job.actualTotal ?? 0;
          acc.days += job.durationDays ?? 0;
          if (job.actualTotal !== null) acc.hasActual = true;
          return acc;
        },
        { estimated: 0, actual: 0, days: 0, hasActual: false },
      );
      const totalVariance = totals.hasActual ? totals.actual - totals.estimated : null;

      // ---- Executive report (first page) ------------------------------------
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(15, 35, 64);
      doc.text(payload.companyName.toUpperCase(), margin, 42);

      doc.setFontSize(18);
      doc.text(`Drydock History — ${payload.vesselName}`, margin, 66);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text(`Executive report · Generated ${generated} (Asia/Manila)`, margin, 82);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.setTextColor(15, 35, 64);
      doc.text("Executive summary", margin, 108);

      autoTable(doc, {
        startY: 116,
        head: [["Measure", "Value"]],
        body: [
          ["Released drydock jobs", String(payload.jobs.length)],
          ["Total estimated cost (PHP)", money(totals.estimated)],
          ["Total actual cost (PHP)", totals.hasActual ? money(totals.actual) : "—"],
          ["Variance — actual vs. estimated (PHP)", signedMoney(totalVariance)],
          ["Total days in drydock", String(totals.days)],
        ],
        styles: { fontSize: 8.5, cellPadding: 5, textColor: [30, 41, 59] },
        headStyles: { fillColor: [15, 35, 64], textColor: [255, 255, 255], fontStyle: "bold", fontSize: 8.5 },
        alternateRowStyles: { fillColor: [244, 247, 251] },
        margin: { left: margin, right: margin },
        tableWidth: usable * 0.62,
      });

      let y = lastY(240) + 24;

      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.setTextColor(15, 35, 64);
      doc.text("Released drydock jobs — summary", margin, y);
      y += 8;

      autoTable(doc, {
        startY: y,
        head: [
          [
            "Job #",
            "Shipyard",
            "Actual start",
            "Actual end",
            "Days",
            "Estimated (PHP)",
            "Actual (PHP)",
            "Variance (PHP)",
          ],
        ],
        body: payload.jobs.map((job) => {
          const variance = varianceOf(job.estimatedTotal, job.actualTotal);
          return [
            job.jobNumber,
            job.yard,
            job.actualStart || "—",
            job.actualEnd || "—",
            job.durationDays !== null ? String(job.durationDays) : "—",
            money(job.estimatedTotal),
            money(job.actualTotal),
            signedMoney(variance),
          ];
        }),
        foot: [
          [
            "Total",
            `${payload.jobs.length} job${payload.jobs.length === 1 ? "" : "s"}`,
            "",
            "",
            String(totals.days),
            money(totals.estimated),
            totals.hasActual ? money(totals.actual) : "—",
            signedMoney(totalVariance),
          ],
        ],
        styles: { fontSize: 7.5, cellPadding: 4.5, overflow: "linebreak", textColor: [30, 41, 59] },
        headStyles: { fillColor: [15, 35, 64], textColor: [255, 255, 255], fontStyle: "bold", fontSize: 7.5 },
        footStyles: { fillColor: [226, 232, 240], textColor: [15, 23, 42], fontStyle: "bold", fontSize: 7.5 },
        alternateRowStyles: { fillColor: [244, 247, 251] },
        columnStyles: {
          4: { halign: "right" },
          5: { halign: "right" },
          6: { halign: "right" },
          7: { halign: "right" },
        },
        margin: { left: margin, right: margin, bottom: 46 },
      });

      // ---- Detailed job order breakdown -------------------------------------
      let cursorY = lastY(520) + 28;
      const ensureSpace = (needed: number) => {
        if (cursorY + needed > pageHeight - 54) {
          doc.addPage();
          cursorY = 52;
        }
      };

      ensureSpace(40);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(12);
      doc.setTextColor(15, 35, 64);
      doc.text("Detailed job order breakdown", margin, cursorY);
      cursorY += 18;

      for (const job of payload.jobs) {
        ensureSpace(118);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(10.5);
        doc.setTextColor(15, 35, 64);
        doc.text(`${job.jobNumber} · ${job.yard}`, margin, cursorY);
        cursorY += 13;

        doc.setFont("helvetica", "normal");
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        const metaLines = [
          `Status: ${job.statusLabel} · Plan: ${job.planStatusLabel}`,
          `Planned: ${job.plannedStart} → ${job.plannedEnd}${
            job.actualStart ? ` · Actual: ${job.actualStart} → ${job.actualEnd || "open"}` : ""
          }${job.durationDays !== null ? ` (${job.durationDays} days)` : ""}`,
          `Released: ${job.releasedAt || "—"}${job.releasedBy ? ` by ${job.releasedBy}` : ""}`,
        ];
        for (const line of metaLines) {
          const wrapped = doc.splitTextToSize(line, usable) as string[];
          for (const part of wrapped) {
            ensureSpace(12);
            doc.text(part, margin, cursorY);
            cursorY += 10.5;
          }
        }
        cursorY += 3;

        const scopeLines = doc.splitTextToSize(`Scope: ${job.scope}`, usable) as string[];
        doc.setTextColor(51, 65, 85);
        for (const part of scopeLines) {
          ensureSpace(12);
          doc.text(part, margin, cursorY);
          cursorY += 10;
        }
        cursorY += 6;

        // WBS breakdown: one row per job order with contractor, planned window,
        // auto Mon–Fri working days and progress tracking.
        const orderDaysSum = job.orders.reduce((sum, o) => sum + (o.daysSpent ?? 0), 0);
        const hasOrderDays = job.orders.some((o) => o.daysSpent !== null);

        autoTable(doc, {
          startY: cursorY,
          head: [
            [
              "#",
              "Job order",
              "Contractor",
              "Start",
              "End",
              "WD",
              "Days",
              "%",
              "Status",
              "Estimated (PHP)",
              "Actual (PHP)",
            ],
          ],
          body:
            job.orders.length > 0
              ? job.orders.map((o) => [
                  String(o.sequence),
                  o.notes ? `${o.name}\n${o.notes}` : o.name,
                  o.contractor || "—",
                  o.start || "—",
                  o.end || "—",
                  o.workingDays !== null ? String(o.workingDays) : "—",
                  o.daysSpent !== null ? String(o.daysSpent) : "—",
                  `${o.percentDone}%`,
                  o.statusLabel,
                  money(o.estimatedCost),
                  money(o.actualCost),
                ])
              : [["—", "No job orders on record", "", "", "", "", "", "", "", "", ""]],
          foot: [
            [
              "",
              "Job total",
              "",
              "",
              "",
              "",
              hasOrderDays ? String(orderDaysSum) : "—",
              "",
              "",
              money(job.estimatedTotal),
              money(job.actualTotal),
            ],
          ],
          styles: { fontSize: 6.5, cellPadding: 3, overflow: "linebreak", textColor: [30, 41, 59] },
          headStyles: { fillColor: [30, 58, 95], textColor: [255, 255, 255], fontStyle: "bold", fontSize: 6.5 },
          footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: "bold", fontSize: 6.5 },
          alternateRowStyles: { fillColor: [248, 250, 252] },
          columnStyles: {
            0: { cellWidth: 14 },
            2: { cellWidth: 70 },
            3: { cellWidth: 46 },
            4: { cellWidth: 46 },
            5: { cellWidth: 20, halign: "right" },
            6: { cellWidth: 24, halign: "right" },
            7: { cellWidth: 24, halign: "right" },
            8: { cellWidth: 46 },
            9: { halign: "right", cellWidth: 56 },
            10: { halign: "right", cellWidth: 56 },
          },
          margin: { left: margin, right: margin, bottom: 46 },
        });
        cursorY = lastY(cursorY) + 8;

        if (job.notes) {
          doc.setFont("helvetica", "normal");
          doc.setFontSize(8);
          doc.setTextColor(100, 116, 139);
          const noteLines = doc.splitTextToSize(`Notes: ${job.notes}`, usable) as string[];
          for (const part of noteLines) {
            ensureSpace(12);
            doc.text(part, margin, cursorY);
            cursorY += 10;
          }
        }
        cursorY += 18;
      }

      // ---- Footer on every page ---------------------------------------------
      const pageCount = doc.getNumberOfPages();
      for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.5);
        doc.setTextColor(148, 163, 184);
        doc.text(
          `Vessel Portal · ${payload.filename} · Page ${i} of ${pageCount}`,
          margin,
          pageHeight - 22,
        );
        doc.text("Private & confidential", pageWidth - margin, pageHeight - 22, { align: "right" });
      }

      doc.save(`${payload.filename}.pdf`);
      toast.success(`Drydock History PDF exported for ${payload.vesselName}.`);
    } catch (error) {
      console.error(error);
      toast.error("Could not generate the PDF.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      onClick={buildPdf}
      disabled={disabled || busy}
      title="Export this vessel's Drydock History PDF (executive report first, then detailed breakdown)"
    >
      {busy ? <Loader2 className="size-3.5 animate-spin" /> : <FileText className="size-3.5" />}
      {label}
    </Button>
  );
}
