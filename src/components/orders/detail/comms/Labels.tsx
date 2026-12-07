"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Download, Printer } from "lucide-react";
import QRCode from "qrcode";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { OrderView } from "../types";

/** Production label and sterilization label (Base44 LabelDialog / SterilizationLabelDialog). */

const Footer = ({ children }: { children: React.ReactNode }) => <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">{children}</div>;

export const doctorNameOf = (o: OrderView) => o.doctor?.name || o.client_doctor_name || o.unregistered_doctor_name || "";

/** IMPLANTIZE sold to Melat Medical is IMPLANTIZE COMPACT (lote category 11). */
export const productNameOf = (o: OrderView, isMelat: boolean) =>
  o.product.name === "IMPLANTIZE" && isMelat && o.lote.startsWith("11.") ? "IMPLANTIZE COMPACT" : o.product.name;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const day = (v: string | null) => v?.slice(0, 10) || "-";

type RowKey = "timeline" | "product" | "porosity" | "patient" | "doctor" | "client" | "orderedBy" | "distributor" | "jaw"
  | "startDate" | "expectedDate" | "surgeryDate" | "endDate";

export function LabelDialog({ open, onOpenChange, order, isMelat }: { open: boolean; onOpenChange: (v: boolean) => void; order: OrderView; isMelat: boolean }) {
  const [hidden, setHidden] = useState<Set<RowKey>>(new Set());
  const [qr, setQr] = useState("");
  useEffect(() => { QRCode.toDataURL(order.lote || " ", { margin: 0, width: 240 }).then(setQr).catch(() => setQr("")); }, [order.lote]);

  const doctorName = doctorNameOf(order);
  const productName = productNameOf(order, isMelat);
  const timelineText = `#${order.number || "-"} - ${order.lote}`;
  const porosityText = order.porosity ? `POROSITY ${order.porosity}mm ${order.breaking_line ? "BKL" : ""}` : "";
  const fields = order.product.label_fields;

  const rows: { key: RowKey; show: boolean; label: string; value: string; bold?: boolean }[] = [
    { key: "timeline", show: true, label: "Lote", value: timelineText },
    { key: "product", show: true, label: "Product", value: productName || "-" },
    { key: "porosity", show: !!porosityText, label: "", value: porosityText, bold: true },
    { key: "patient", show: true, label: "Patient", value: order.patient_name || "BoneEasy" },
    { key: "doctor", show: !!doctorName, label: "Doctor", value: doctorName },
    { key: "client", show: !!order.client_company_name, label: "Client", value: order.client_company_name ?? "" },
    { key: "orderedBy", show: !!order.orderedBy, label: "Ordered by", value: order.orderedBy?.name ?? "" },
    { key: "distributor", show: !!order.distributor && !order.doctor, label: "Distributor", value: order.distributor?.name ?? "" },
    { key: "jaw", show: !!order.jaw, label: "Maxilar", value: order.jaw ?? "" },
    { key: "startDate", show: true, label: "Start Date", value: day(order.created_at) },
    { key: "expectedDate", show: true, label: "Expected Delivery Date", value: day(order.expected_completion_date) },
    { key: "surgeryDate", show: order.accessibility !== "internal", label: "Surgery Date", value: day(order.surgery_date) },
    { key: "endDate", show: true, label: "End Date", value: day(order.end_date) },
  ];
  const shown = rows.filter((r) => r.show);
  const on = (k: RowKey) => !hidden.has(k);
  const line = (r: (typeof rows)[number]) => (r.label ? `<b>${esc(r.label)}:</b> ${esc(r.value)}` : `<b>${esc(r.value)}</b>`);
  const pick = (keys: RowKey[]) => shown.filter((r) => keys.includes(r.key) && on(r.key));

  const html = () => `<html><head><title>Label - ${esc(order.lote)}</title><meta charset="UTF-8" />
<style>
  @page { size: 70mm 62mm landscape; margin: 0; }
  html, body { width: 70mm; height: 62mm; margin: 0 !important; padding: 0 !important; overflow: hidden; font-family: Arial, sans-serif; }
  .label { width: 70mm; height: 62mm; padding: 3mm 2mm; box-sizing: border-box; display: flex; flex-direction: row; align-items: flex-start; gap: 4px; font-size: 10px; }
  .content { flex: 1; min-width: 0; } .section { margin-bottom: 3px; } .row { margin-bottom: 2px; }
  .row-timeline { font-size: 13px; font-weight: bold; margin-bottom: 3px; }
  .qr { flex-shrink: 0; align-self: flex-start; margin-top: 1mm; } .qr img { width: 60px; height: 60px; }
  .fields-section { margin-top: 3px; border-top: 1px solid #ccc; padding-top: 2px; display: flex; flex-wrap: wrap; gap: 4px 10px; }
  .field-item { white-space: nowrap; }
</style></head><body><div class="label"><div class="content">
  <div class="section">${pick(["timeline"]).map((r) => `<div class="row-timeline">${line(r)}</div>`).join("")}${pick(["product", "porosity"]).map((r) => `<div class="row">${line(r)}</div>`).join("")}</div>
  <div class="section">${pick(["patient", "doctor", "client", "orderedBy", "distributor", "jaw"]).map((r) => `<div class="row">${line(r)}</div>`).join("")}</div>
  <div class="section">${pick(["startDate", "expectedDate", "surgeryDate", "endDate"]).map((r) => `<div class="row">${line(r)}</div>`).join("")}</div>
  ${fields.length ? `<div class="fields-section">${fields.map((f) => `<span class="field-item">${esc(f)} <u>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</u></span>`).join("")}</div>` : ""}
</div><div class="qr">${qr ? `<img src="${qr}" />` : ""}</div></div>
<script>window.onload = () => window.print();</script></body></html>`;

  const openWindow = () => {
    const url = URL.createObjectURL(new Blob([html()], { type: "text/html" }));
    const win = window.open(url, "_blank");
    if (!win) { toast.error("Popup blocked. Please allow popups for this site."); URL.revokeObjectURL(url); return; }
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Label Preview</DialogTitle></DialogHeader>
        <div className="flex justify-center py-4">
          <div className="bg-white border shadow relative" style={{ width: 300, padding: 10, fontSize: 10 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {qr && <img src={qr} alt="" className="absolute top-2 right-2 w-10 h-10" />}
            <div className="space-y-1">
              {shown.map((r) => (
                <div key={r.key} className="flex items-center gap-2">
                  <input type="checkbox" checked={on(r.key)}
                    onChange={() => setHidden((h) => { const n = new Set(h); if (n.has(r.key)) n.delete(r.key); else n.add(r.key); return n; })} />
                  <div>{r.label ? <><b>{r.key === "timeline" ? "Timeline" : r.label}:</b> {r.value}</> : <b>{r.value}</b>}</div>
                </div>
              ))}
            </div>
            {fields.length > 0 && (
              <div className="mt-2 pt-1 border-t border-gray-300 flex flex-wrap gap-x-3 gap-y-0.5">
                {fields.map((f, i) => <span key={i} className="whitespace-nowrap text-[10px]">{f} <u>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</u></span>)}
              </div>
            )}
          </div>
        </div>
        <Footer>
          <Button variant="outline" onClick={openWindow} className="gap-2"><Download className="w-4 h-4" />Save</Button>
          <Button onClick={openWindow} className="gap-2"><Printer className="w-4 h-4" />Print</Button>
        </Footer>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- sterilization label

const addMonths = (d: Date, m: number) => { const x = new Date(d); x.setMonth(x.getMonth() + m); return x; };
const two = (n: number) => String(n).padStart(2, "0");
const yearMonth = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}`;
const inputDate = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const qrDate = (d: Date) => `${String(d.getFullYear()).slice(-2)}${two(d.getMonth() + 1)}${two(d.getDate())}`;

/** ZimVie reference for private (Zimmer) orders. */
function zimmerRef(o: OrderView) {
  const n = o.restoration_area.teeth?.length ?? 0;
  if (o.product.name === "Ti AccuraMesh") return n > 6 ? "TiCML" : "TiCMS";
  if (o.product.name === "PEEK AccuraMesh") return n > 6 ? "PCML" : "PCMS";
  if (o.product.name === "PEEK AccuraPlate") return n > 4 ? "PCPL" : "PCPS";
  return "";
}

export function SterilizationLabelDialog({ open, onOpenChange, order, isMelat }: { open: boolean; onOpenChange: (v: boolean) => void; order: OrderView; isMelat: boolean }) {
  const [date, setDate] = useState(() => new Date());
  const [patient, setPatient] = useState(order.patient_name ?? "");
  const [doctor, setDoctor] = useState(doctorNameOf(order));
  const [working, setWorking] = useState(false);
  const template = order.product.label_template;
  const expiration = addMonths(date, 6);
  const zref = zimmerRef(order);
  const productName = productNameOf(order, isMelat);

  const fill = async () => {
    const qrData = [`(01) ${order.product.udi_di ?? ""}`, `(11) ${qrDate(date)}`, `(17) ${qrDate(expiration)}`, `(10) ${order.lote}`, patient, `DR. ${doctor}`].join("\n");
    const qrUrl = await QRCode.toDataURL(qrData, { errorCorrectionLevel: "M", margin: 0, width: 500 });
    const bytes = await fetch(template!).then((r) => { if (!r.ok) throw new Error("Could not load the label template"); return r.arrayBuffer(); });
    const pdf = await PDFDocument.load(bytes);
    const form = pdf.getForm();
    const pages = pdf.getPages();
    const field = (name: string) => { try { return form.getTextField(name); } catch { return null; } };

    // product name and address only for IMPLANTIZE COMPACT (Melat)
    if (order.product.name.toUpperCase().includes("IMPLANTIZE")) {
      const nameField = field("product_name"), addressField = field("address");
      if (productName === "IMPLANTIZE COMPACT") {
        nameField?.setText("Implantize Compact");
        addressField?.enableMultiline();
        addressField?.setText("Travessa do Navega 436C\n3885-183 Arada\nPortugal");
      } else {
        if (nameField) form.removeField(nameField);
        if (addressField) form.removeField(addressField);
      }
    }
    field("date")?.setText(yearMonth(date));
    field("expiracy_date")?.setText(yearMonth(expiration));

    // order lote in bold
    const loteField = field("order_lote");
    if (loteField) {
      const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
      const size = 16, h = bold.heightAtSize(size);
      for (const w of loteField.acroField.getWidgets()) {
        const r = w.getRectangle();
        const page = pages.find((p) => p.ref === w.P());
        if (!page) continue;
        page.drawRectangle({ x: r.x, y: r.y, width: r.width, height: r.height, color: rgb(1, 1, 1) });
        page.drawText(order.lote, { x: r.x, y: r.y + (r.height - h) / 2, size, font: bold });
      }
      form.removeField(loteField);
    }

    const pf = field("patient_dr_name");
    if (pf) {
      const multiline = (pf.acroField.getFlags() & 4096) !== 0;
      pf.setText(multiline ? `${patient}\n(${doctor})` : `${patient} (${doctor})`);
    }
    if (order.accessibility === "private") field("zimvie_ref")?.setText(zref);

    const qrField = field("qr_code");
    if (qrField) {
      const img = await pdf.embedPng(qrUrl);
      for (const w of qrField.acroField.getWidgets()) {
        const r = w.getRectangle();
        pages.find((p) => p.ref === w.P())?.drawImage(img, { x: r.x, y: r.y, width: r.width, height: r.height });
      }
      form.removeField(qrField);
    }
    form.flatten();
    const out = await pdf.save();
    return new Blob([out as BlobPart], { type: "application/pdf" });
  };

  const run = async (mode: "print" | "save") => {
    setWorking(true);
    try {
      const url = URL.createObjectURL(await fill());
      if (mode === "print") { window.open(url, "_blank"); setTimeout(() => URL.revokeObjectURL(url), 10_000); }
      else {
        const a = document.createElement("a");
        a.href = url; a.download = `SterilizationLabel-${order.lote}.pdf`; a.click();
        URL.revokeObjectURL(url);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not create the label");
    } finally { setWorking(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Sterilization Label Preview</DialogTitle></DialogHeader>
        {!template ? (
          <div className="py-8 text-center text-sm text-muted-foreground">No sterilization label template configured for this product.</div>
        ) : (
          <div className="space-y-4 py-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1">
                <Label>Sterilization date</Label>
                <Input type="date" value={inputDate(date)} onChange={(e) => e.target.value && setDate(new Date(`${e.target.value}T12:00:00`))} />
              </div>
              <div className="space-y-1">
                <Label>Expiration date</Label>
                <Input type="date" value={inputDate(expiration)} disabled />
              </div>
            </div>
            <div className="space-y-1"><Label>Order batch</Label><Input value={order.lote} disabled /></div>
            <div className="space-y-1"><Label>Patient name</Label><Input value={patient} onChange={(e) => setPatient(e.target.value)} /></div>
            <div className="space-y-1"><Label>Doctor name</Label><Input value={doctor} onChange={(e) => setDoctor(e.target.value)} /></div>
            {order.accessibility === "private" && <div className="space-y-1"><Label>ZimVie Ref</Label><Input value={zref} disabled /></div>}
          </div>
        )}
        <Footer>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="outline" size="sm" onClick={() => run("save")} disabled={!template || working} className="gap-1"><Download className="w-3.5 h-3.5" />Save</Button>
          <Button size="sm" onClick={() => run("print")} disabled={!template || working} className="gap-1"><Printer className="w-3.5 h-3.5" />Print</Button>
        </Footer>
      </DialogContent>
    </Dialog>
  );
}
