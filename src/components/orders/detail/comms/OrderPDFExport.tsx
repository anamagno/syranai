"use client";

import { useState } from "react";
import { toast } from "sonner";
import { FileDown, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { FileView, MessageView, OrderView, TaskView } from "../types";
import { titleOf } from "../shared";

/**
 * "Export Order Report PDF" on the closing task (Base44 OrderPDFExport).
 * Same sections; written with jsPDF text (selectable) instead of a screenshot of the page.
 */

const two = (n: number) => String(n).padStart(2, "0");
const fDate = (v: string | null | undefined) => { if (!v) return ""; const d = new Date(v.length === 10 ? `${v}T12:00:00` : v); return `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()}`; };
const fDateTime = (v: string | null | undefined) => { if (!v) return ""; const d = new Date(v); return `${fDate(v)} ${two(d.getHours())}:${two(d.getMinutes())}`; };

export function OrderPDFExport({ order, tasks, files, messages, lang, productName }: {
  order: OrderView; tasks: TaskView[]; files: FileView[]; messages: MessageView[]; lang: "pt" | "en"; productName: string;
}) {
  const [busy, setBusy] = useState(false);

  const generate = async () => {
    setBusy(true);
    try {
      const { jsPDF } = await import("jspdf");
      const doc = new jsPDF({ unit: "pt", format: "a4" });
      const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 40, CW = W - 2 * M;
      let y = M;
      const ensure = (h: number) => { if (y + h > H - M) { doc.addPage(); y = M; } };
      const color = (hex: string) => doc.setTextColor(hex);
      const text = (s: string, o: { size?: number; bold?: boolean; c?: string; indent?: number; gap?: number } = {}) => {
        doc.setFont("helvetica", o.bold ? "bold" : "normal");
        doc.setFontSize(o.size ?? 9);
        color(o.c ?? "#334155");
        const lines = doc.splitTextToSize(s, CW - (o.indent ?? 0)) as string[];
        const lh = (o.size ?? 9) * 1.35;
        for (const l of lines) { ensure(lh); doc.text(l, M + (o.indent ?? 0), y + lh * 0.75); y += lh; }
        y += o.gap ?? 0;
      };
      const section = (t: string) => {
        ensure(40); y += 12;
        text(t, { size: 11, bold: true, c: "#1e293b", gap: 2 });
        doc.setDrawColor("#cbd5e1"); doc.line(M, y, W - M, y); y += 8;
      };
      const row = (label: string, value: unknown) => text(`${label}: ${value === null || value === undefined ? "" : String(value)}`);
      const newPage = () => { doc.addPage(); y = M; };

      const total = tasks.length, done = tasks.filter((t) => t.status === "completed").length;
      const progress = total ? Math.round((done / total) * 100) : 0;
      const doctor = order.doctor;
      const area = order.restoration_area;

      // header
      doc.setFillColor("#417D87"); doc.circle(M + 12, y + 12, 12, "F");
      doc.setFont("helvetica", "bold"); doc.setFontSize(14); color("#1e293b"); doc.text("BoneEasy", M + 30, y + 11);
      doc.setFont("helvetica", "normal"); doc.setFontSize(8); color("#64748b"); doc.text("Tailored Prosthetics", M + 30, y + 22);
      doc.text("Downloaded at:", W - M, y + 10, { align: "right" });
      doc.text(fDateTime(new Date().toISOString()), W - M, y + 21, { align: "right" });
      y += 34; doc.setDrawColor("#cbd5e1"); doc.line(M, y, W - M, y); y += 14;

      // title bar
      doc.setFillColor("#f8fafc"); doc.roundedRect(M, y, CW, 46, 4, 4, "F");
      doc.setFont("helvetica", "bold"); doc.setFontSize(12); color("#1e293b"); doc.text(`Order Lote: ${order.lote}`, W / 2, y + 17, { align: "center" });
      doc.setFont("helvetica", "normal"); doc.setFontSize(9); color("#334155");
      doc.text(`Order Number: # ${order.number}`, M + 12, y + 36);
      doc.text(`Product: ${productName}`, W / 2, y + 36, { align: "center" });
      doc.text(`Progress: ${progress}%`, W - M - 12, y + 36, { align: "right" });
      y += 58;

      section("Patient and Doctor Information");
      row("Patient Name", order.patient_name ?? "");
      row("Doctor Name", doctor?.name || order.unregistered_doctor_name || order.client_doctor_name || "");
      row("Doctor License", doctor?.doctor_code ?? "");
      row("Doctor Contact", doctor?.email ?? "");
      row("Doctor Country", order.distributor?.country || doctor?.country || "");

      section("Product Information");
      row("Product Name", productName);
      row("Product Version", order.product_version ?? "");
      row("Product Accessibility", order.accessibility);

      section("Billing and Shipping Information");
      row("Billing Name", order.billing_name ?? "");
      row("Billing Address", order.billing_address ?? "");
      row("Billing VAT", order.billing_vat ?? "");
      row("Shipping Name", order.shipping_name ?? "");
      row("Shipping Address", order.shipping_address ?? "");
      row("Distributor Name", order.distributor?.name ?? "");
      row("Distributor Contact", order.distributor?.email ?? "");

      section("Timeline Information");
      row("Creation Date", fDate(order.created_at));
      row("Payment Date", fDate(order.paid_at));
      row("Expected Completion Date", fDate(order.expected_completion_date));
      row("Surgery Date", fDate(order.surgery_date));
      row("End Date", fDate(order.end_date));

      // page 2
      newPage();
      section("Order Details");
      row("Restoration Area", area.type ?? "");
      row("Jaw", order.jaw ?? "");
      row("Teeth", (area.teeth ?? []).join(", "));
      row("Bones", (area.bones ?? []).join(", "));
      row("Notes", order.notes ?? "");

      section("Geral Files");
      for (const f of files.filter((x) => x.type === "order")) text(`- Order file: ${f.original_name}`);
      const geralFiles = files.filter((x) => x.type === "geral");
      if (!geralFiles.length) text("No geral files.", { c: "#94a3b8" });
      for (const f of geralFiles) text(`- ${f.name}   (uploaded by: ${f.uploaded_by} at ${fDateTime(f.created_at)})`);

      section("Geral Messages");
      const geral = messages.filter((m) => m.type === "order" && !m.is_deleted);
      if (!geral.length) text("No geral messages.", { c: "#94a3b8" });
      for (const m of geral) {
        text(`${m.subject}   ${fDateTime(m.sent_at)}`, { bold: true });
        text(`From: ${m.from_department || m.from_name} -> To: ${[m.tagged_department, ...m.to_names].filter(Boolean).join(", ") || "All"}`, { size: 8, c: "#64748b" });
        text(m.body, { gap: 6 });
      }

      // page 3+: tasks
      newPage();
      section("Tasks Summary");
      text(`${done} of ${total} tasks completed (${progress}%)`, { gap: 6 });
      for (const t of [...tasks].sort((a, b) => a.sequence_order - b.sequence_order)) {
        ensure(60);
        text(`${titleOf(t, lang)}   [${t.status}]`, { size: 10, bold: true, c: "#1e293b" });
        text([t.department, t.employeeName, t.phase].filter(Boolean).join(" · "), { size: 8, c: "#64748b" });
        const dates = [t.pending_at && `Pending: ${fDateTime(t.pending_at)}.`, t.started_at && `Started: ${fDateTime(t.started_at)}.`,
          t.completed_at && `Completed: ${fDateTime(t.completed_at)}.`].filter(Boolean).join(" ");
        if (dates) text(dates, { size: 8, c: "#64748b" });
        if (t.occurrence?.motive) text(`Repetition motive: ${t.occurrence.motive.replace("_<<NOTES>>_", " - ")}`, { size: 8, c: "#dc2626" });
        if (t.non_conforming) text(`Non-conformity: ${t.non_conforming}`, { size: 8, c: "#dc2626" });
        for (const s of t.subtasks) text(`${s.is_checked ? "[x]" : "[ ]"} ${titleOf(s, lang)}${s.has_input && s.input_value ? ` - ${s.input_value}` : ""}`, { size: 8, indent: 8 });
        for (const f of files.filter((x) => x.task_id === t.id)) text(`- ${f.name} - ${f.uploaded_by}`, { size: 8, indent: 8, c: "#64748b" });
        for (const m of messages.filter((x) => x.task_id === t.id && !x.is_deleted)) text(`${m.subject} - ${m.body}`, { size: 8, indent: 8 });
        y += 6; doc.setDrawColor("#e2e8f0"); doc.line(M, y, W - M, y); y += 8;
      }

      doc.save(`Order_${order.lote}_Report.pdf`);
      toast.success("PDF downloaded");
    } catch (e) {
      console.error(e);
      toast.error("Failed to generate PDF");
    } finally { setBusy(false); }
  };

  return (
    <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={generate} disabled={busy} title="Download full order report as PDF">
      {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileDown className="w-3.5 h-3.5" />}
      {busy ? "Generating..." : "Export Order Report PDF"}
    </Button>
  );
}
