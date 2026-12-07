"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, Minus, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  acceptOrderTerms, addOrderRequest, cancelOrder, deleteOrderRequest, denyOrderCancel, setOrderDelivery, setOrderPayment, setOrderUrgency,
} from "@/lib/actions/order-detail";
import type { OrderView, RequestView } from "./types";
import { useAct } from "./shared";

// ---------------------------------------------------------------- fixed requests (header notes)

const MIN_W = 80, MAX_W = 240, MAX_LINES = 3, PAD = 16, BORDER = 2;
const DISPLAY_FONT = "12px Arial, sans-serif", INPUT_FONT = "10px Arial, sans-serif";
let canvas: HTMLCanvasElement | null = null;

function lineCount(text: string, font: string, boxWidth: number) {
  if (!text || typeof document === "undefined") return 1;
  canvas ??= document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return 1;
  ctx.font = font;
  const max = boxWidth - PAD - BORDER;
  let lines = 0;
  for (const para of text.split("\n")) {
    if (!para) { lines++; continue; }
    let cur = "";
    for (const word of para.split(/\s+/)) {
      let rest = word;
      while (rest.length) {
        const cand = cur ? `${cur} ${rest}` : rest;
        if (ctx.measureText(cand).width <= max) { cur = cand; rest = ""; }
        else if (cur) { lines++; cur = ""; }
        else {
          let chunk = "";
          for (const ch of rest) { if (ctx.measureText(chunk + ch).width > max && chunk) break; chunk += ch; }
          if (!chunk) chunk = rest[0];
          rest = rest.slice(chunk.length);
          lines++;
          if (!rest.length) cur = "";
        }
      }
    }
    if (cur) lines++;
  }
  return lines;
}
function boxWidth(text: string, font = DISPLAY_FONT) {
  if (!text) return MIN_W;
  let lo = MIN_W, hi = MAX_W;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (lineCount(text, font, mid) <= MAX_LINES) hi = mid; else lo = mid + 1;
  }
  return lo;
}

/** Notes pinned to the order header (supervisors and employees). */
export function OrderRequests({ orderId, requests, meId }: { orderId: string; requests: RequestView[]; meId: string }) {
  const { act, busy } = useAct();
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const [menu, setMenu] = useState<{ id: string; top: number; left: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(null); };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [menu]);

  const save = async () => {
    const t = text.trim();
    if (!t || busy) return;
    if (await act(() => addOrderRequest(orderId, t), "Request added.") !== null) { setText(""); setAdding(false); }
  };
  const onType = (v: string) => {
    if (v.length < text.length) return setText(v);
    const full = boxWidth(text, INPUT_FONT) >= MAX_W && lineCount(text, INPUT_FONT, MAX_W) >= MAX_LINES;
    if (!full) setText(v);
  };
  const mine = menu ? requests.find((r) => r.id === menu.id)?.created_by_id === meId : false;

  return (
    <div className="flex items-start gap-1 shrink-0 ml-auto min-w-0">
      {requests.length > 0 && (
        <span className="text-[10px] font-medium tracking-wide uppercase [writing-mode:vertical-rl] rotate-180 self-center mr-1 shrink-0">Request</span>
      )}
      <div className="flex items-start gap-1 flex-nowrap max-w-[420px] min-w-0 overflow-x-auto overflow-y-hidden p-2 pr-4">
        {requests.map((r) => (
          <div key={r.id} className="relative shrink-0">
            <div title={`${r.description}${r.by ? `\n— ${r.by}` : ""}`}
              className="h-[60px] border border-gray-200 bg-white px-2 py-1.5 flex items-center justify-center text-center text-xs leading-[15px] [overflow-wrap:anywhere] overflow-hidden"
              style={{ width: boxWidth(r.description), fontFamily: "Arial, sans-serif" }}>
              <span className="line-clamp-3">{r.description}</span>
            </div>
            <button type="button" title="Request options" className="absolute -bottom-[13px] right-0 z-10 p-0.5 text-gray-400 hover:text-gray-700"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setMenu((m) => (m?.id === r.id ? null : { id: r.id, top: rect.bottom + 4, left: rect.right - 120 }));
              }}>
              <MoreHorizontal className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
        {adding && (
          <div className="flex flex-col items-center gap-1 shrink-0">
            <Textarea autoFocus value={text} maxLength={500} rows={3} disabled={busy}
              onChange={(e) => onType(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void save(); } }}
              placeholder="Type note and press enter to save"
              className="!h-[60px] !min-h-[60px] !resize-none !overflow-hidden !text-[10px] !leading-[15px] rounded-none border-dashed bg-white px-2 py-1 text-center placeholder:!text-[10px]"
              style={{ width: boxWidth(text, INPUT_FONT), fontFamily: "Arial, sans-serif" }} />
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" />}
          </div>
        )}
      </div>
      <Button type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0" title={adding ? "Cancel adding request" : "Add request"}
        onClick={() => { setMenu(null); setAdding((a) => !a); setText(""); }}>
        {adding ? <Minus className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
      </Button>
      {menu && (
        <div ref={menuRef} className="fixed z-50 min-w-[120px] rounded-md border bg-white p-1 shadow-lg" style={{ top: menu.top, left: menu.left }}>
          {mine ? (
            <button type="button" disabled={busy} className="flex w-full items-center gap-1 text-[10px] text-gray-500 hover:text-foreground disabled:opacity-50"
              onClick={async () => { await act(() => deleteOrderRequest(orderId, menu.id), "Request removed."); setMenu(null); }}>
              <Trash2 className="w-3.5 h-3.5" />Remove request
            </button>
          ) : <p className="text-[10px] text-muted-foreground px-1">Only who added it can remove it.</p>}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- urgency / payment / delivery

const URGENCY = [
  { value: false, label: "Not Urgent", color: "bg-green-100 text-green-700 border-green-300 hover:bg-green-200", active: "bg-green-500 text-white border-green-500" },
  { value: true, label: "Urgent", color: "bg-red-100 text-red-700 border-red-300 hover:bg-red-200", active: "bg-red-500 text-white border-red-500" },
];

export function OrderControls({ order, showUrgency, showPayment, showDelivery }: {
  order: OrderView; showUrgency: boolean; showPayment: boolean; showDelivery: boolean;
}) {
  const { act, busy } = useAct();
  const urgent = order.priority === "urgent";
  if (!showUrgency && !showPayment && !showDelivery) return null;
  return (
    <div className="flex flex-col gap-2 items-end ml-auto">
      {showUrgency && (
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">Urgency:</span>
          <div className="flex gap-1">
            {URGENCY.map((u) => (
              <button key={u.label} type="button" disabled={busy}
                onClick={() => u.value !== urgent && act(() => setOrderUrgency(order.id, u.value))}
                className={`px-3 py-1 rounded-full text-xs font-medium border transition-all ${u.value === urgent ? u.active : u.color}`}>
                {u.label}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-4">
        {showPayment && (
          <div className="flex items-center gap-3">
            <span className="text-sm text-muted-foreground">Payment:</span>
            <Select value={order.payment ?? undefined} onValueChange={(v) => act(() => setOrderPayment(order.id, v as "to_pay" | "paid"))}>
              <SelectTrigger className="w-fit"><SelectValue placeholder="—" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="to_pay">To Pay</SelectItem>
                <SelectItem value="paid">Paid</SelectItem>
              </SelectContent>
            </Select>
          </div>
        )}
        {showDelivery && (
          <div className="flex items-center gap-3">
            <span className="text-sm text-muted-foreground">Delivery:</span>
            <Select value={order.delivery && order.delivery !== "none" ? order.delivery : undefined}
              onValueChange={(v) => act(() => setOrderDelivery(order.id, v as "waiting" | "sent" | "received"))}>
              <SelectTrigger className="w-fit"><SelectValue placeholder="—" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="waiting">Waiting</SelectItem>
                <SelectItem value="sent">Sent</SelectItem>
                <SelectItem value="received">Received</SelectItem>
              </SelectContent>
            </Select>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- blocking overlays

function Overlay({ icon, iconClass, title, children }: { icon: React.ReactNode; iconClass: string; title: string; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 lg:left-64 z-40 flex items-center justify-center bg-black/45 p-4">
      <div className="bg-background rounded-xl border p-6 max-w-sm w-full text-center">
        <div className={`w-11 h-11 rounded-full flex items-center justify-center mx-auto mb-4 ${iconClass}`}>{icon}</div>
        <p className="text-base font-medium mb-2">{title}</p>
        {children}
        <Link href="/orders" className="flex items-center justify-center gap-2 text-xs text-muted-foreground hover:text-foreground mt-4">
          <ArrowLeft className="w-4 h-4" /> Back to Orders
        </Link>
      </div>
    </div>
  );
}

export function AwaitingTermsOverlay() {
  return (
    <Overlay icon={<span className="text-xl">⏳</span>} iconClass="bg-amber-100" title="Awaiting doctor approval">
      <p className="text-sm text-muted-foreground leading-relaxed">Order is awaiting the doctor to accept Terms and Conditions. All actions are blocked.</p>
    </Overlay>
  );
}

export function CancelRequestOverlay({ order, canDecide }: { order: OrderView; canDecide: boolean }) {
  const { act, busy } = useAct();
  const who = order.cancelledByName ?? "Someone";
  return (
    <Overlay icon={<span className="text-xl">x</span>} iconClass="text-destructive bg-destructive/10" title="Awaiting confirmation of cancellation">
      <p className="text-sm text-muted-foreground mb-4 leading-relaxed">
        {who} sent request to cancel order. All actions are blocked until cancellation is confirmed or denied.
        {canDecide && <> If you confirm, all the progress and task details will be deleted.<br /><br /><strong>Confirmation cannot be undone.</strong></>}
      </p>
      {canDecide && (
        <div className="flex justify-center gap-4">
          <Button variant="destructive" disabled={busy}
            onClick={() => window.confirm("Are you sure you want to cancel this order? This will delete the order and all associated tasks.")
              && act(() => cancelOrder(order.id), "Order cancelled")}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : "Confirm and Cancel"}
          </Button>
          <Button variant="secondary" className="text-muted-foreground" disabled={busy} onClick={() => act(() => denyOrderCancel(order.id))}>Deny</Button>
        </div>
      )}
    </Overlay>
  );
}

// ---------------------------------------------------------------- terms

/** Shown to the doctor (or distributor) until they accept; can't be closed. */
export function TermsDialog({ orderId, pdfs }: { orderId: string; pdfs: Record<string, string> }) {
  const { act, busy } = useAct();
  const [lang, setLang] = useState<"EN" | "PT">("EN");
  const [accepted, setAccepted] = useState(false);
  const [loading, setLoading] = useState(true);
  const url = useMemo(() => pdfs[lang] ?? pdfs.EN ?? Object.values(pdfs)[0] ?? null, [pdfs, lang]);
  const t = lang === "EN"
    ? { title: "Terms and Conditions", intro: "By placing an order with BoneEasy, you agree to the following terms and conditions. Please read them carefully before submitting your order.",
        check: "I have read and agree to the Terms and Conditions above, and accept responsibility for the data provided and for the use of the medical device ordered.", button: "Confirm & Accept Terms" }
    : { title: "Termos Legais e Condições", intro: "Ao efetuar uma encomenda na BoneEasy, concorda com os seguintes termos e condições. Por favor, leia-os atentamente antes de submeter a sua encomenda.",
        check: "Li e concordo com os Termos e Condições acima, e aceito a responsabilidade pelos dados fornecidos e pela utilização do dispositivo médico encomendado.", button: "Confirmar e Aceitar Termos" };

  return (
    <Dialog open>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] flex flex-col [&>button]:hidden"
        onInteractOutside={(e) => e.preventDefault()} onEscapeKeyDown={(e) => e.preventDefault()}>
        <DialogTitle>{t.title}</DialogTitle>
        <p className="text-sm">{t.intro}</p>
        <div className="relative w-full h-[50vh] border rounded-md overflow-hidden">
          {url ? (
            <>
              {loading && <div className="absolute inset-0 flex items-center justify-center bg-background/70"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>}
              <iframe key={url} src={`${url}#toolbar=0&navpanes=0&scrollbar=1`} className="w-full h-full" title="Terms and Conditions" onLoad={() => setLoading(false)} />
            </>
          ) : <p className="p-6 text-sm text-muted-foreground text-center">The Terms and Conditions document is not available.</p>}
        </div>
        <div className="flex justify-center">
          <div className="inline-flex rounded-md border overflow-hidden text-xs font-medium">
            {(["PT", "EN"] as const).map((l, i) => (
              <button key={l} onClick={() => { setLang(l); setLoading(true); }}
                className={`px-5 py-2 ${i ? "border-l" : ""} ${lang === l ? "bg-foreground text-background" : "bg-background text-muted-foreground hover:bg-muted"}`}>
                {l === "PT" ? "Portuguese" : "English"}
              </button>
            ))}
          </div>
        </div>
        <label className="flex items-start gap-3 cursor-pointer rounded-md border bg-muted/40 px-3 py-2.5">
          <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-0.5 accent-foreground" />
          <span className="text-sm text-muted-foreground leading-relaxed">{t.check}</span>
        </label>
        <div className="flex justify-center">
          <Button disabled={!accepted || busy} onClick={() => act(() => acceptOrderTerms(orderId))}>
            {busy && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}{t.button}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
