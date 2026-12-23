"use client";

import { useState } from "react";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { Download, FileText, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export type ExportColumn = { header: string; key: string };

export type ExportPayload = {
  filename: string; // without extension
  title: string;
  subtitle?: string;
  columns: ExportColumn[];
  rows: Record<string, string | number | null | undefined>[];
  orientation?: "portrait" | "landscape";
};

function toCsvCell(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function ExportButtons({ payload, size = "sm" }: { payload: ExportPayload; size?: "sm" | "default" }) {
  const [pdfBusy, setPdfBusy] = useState(false);
  const disabled = payload.rows.length === 0;

  function downloadCsv() {
    const header = payload.columns.map((c) => toCsvCell(c.header)).join(",");
    const body = payload.rows
      .map((row) => payload.columns.map((c) => toCsvCell(row[c.key])).join(","))
      .join("\r\n");
    const csv = "\uFEFF" + header + "\r\n" + body + "\r\n";
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${payload.filename}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${payload.rows.length} row(s) to CSV.`);
  }

  function downloadPdf() {
    setPdfBusy(true);
    try {
      const doc = new jsPDF({
        orientation: payload.orientation ?? "landscape",
        unit: "pt",
        format: "a4",
      });
      const pageWidth = doc.internal.pageSize.getWidth();

      doc.setFont("helvetica", "bold");
      doc.setFontSize(14);
      doc.setTextColor(15, 35, 64);
      doc.text(payload.title, 36, 38);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      const generated = new Date().toLocaleString("en-PH", {
        timeZone: "Asia/Manila",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      });
      doc.text(payload.subtitle ? `${payload.subtitle}  ·  Generated ${generated}` : `Generated ${generated}`, 36, 52);

      autoTable(doc, {
        startY: 64,
        head: [payload.columns.map((c) => c.header)],
        body: payload.rows.map((row) =>
          payload.columns.map((c) => (row[c.key] === null || row[c.key] === undefined ? "—" : String(row[c.key]))),
        ),
        styles: { fontSize: 7.5, cellPadding: 5, overflow: "linebreak", textColor: [30, 41, 59] },
        headStyles: { fillColor: [15, 35, 64], textColor: [255, 255, 255], fontStyle: "bold", fontSize: 7.5 },
        alternateRowStyles: { fillColor: [244, 247, 251] },
        margin: { left: 36, right: 36, bottom: 40 },
      });

      const pageCount = doc.getNumberOfPages();
      for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setFontSize(7.5);
        doc.setTextColor(148, 163, 184);
        doc.text(`Vessel Portal · ${payload.filename} · Page ${i} of ${pageCount}`, 36, doc.internal.pageSize.getHeight() - 20);
        doc.text("Private & confidential", pageWidth - 36, doc.internal.pageSize.getHeight() - 20, { align: "right" });
      }
      doc.save(`${payload.filename}.pdf`);
      toast.success("PDF exported.");
    } catch (error) {
      console.error(error);
      toast.error("Could not generate the PDF.");
    } finally {
      setPdfBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-1.5">
      <Button type="button" variant="outline" size={size} onClick={downloadCsv} disabled={disabled} title="Download CSV">
        <Download className="size-3.5" />
        CSV
      </Button>
      <Button
        type="button"
        variant="outline"
        size={size}
        onClick={downloadPdf}
        disabled={disabled || pdfBusy}
        title="Download PDF"
      >
        {pdfBusy ? <Loader2 className="size-3.5 animate-spin" /> : <FileText className="size-3.5" />}
        PDF
      </Button>
    </div>
  );
}
