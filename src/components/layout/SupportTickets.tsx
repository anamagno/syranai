"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertCircle, Bug, ChevronDown, ChevronRight, ChevronUp, Lightbulb, MoreHorizontal, Send, Ticket, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  createTicket, listTickets, myTickets, updateTicket, type TicketStatus, type TicketType, type TicketView,
} from "@/lib/actions/support";
import { fmtDay } from "@/components/orders/detail/shared";

/** Support banner above the account footer (Base44 SupportTicketButton). */

export type SupportInfo = { isIT: boolean; active: number; newCount: number };

const STATUS_COLORS: Record<string, string> = {
  open: "bg-blue-100 text-blue-700", in_progress: "bg-amber-100 text-amber-700",
  resolved: "bg-green-100 text-green-700", closed: "bg-gray-100 text-gray-600",
};
const TYPES: { label: string; value: TicketType; icon: typeof Bug }[] = [
  { label: "Bug", value: "bug", icon: Bug }, { label: "Suggestion", value: "suggestion", icon: Lightbulb },
  { label: "Other", value: "other", icon: MoreHorizontal },
];
const TYPE_ICONS: Record<string, typeof Bug> = { bug: Bug, suggestion: Lightbulb, other: MoreHorizontal };
const STATUS_TABS: { label: string; value: TicketStatus | "all" }[] = [
  { label: "Open", value: "open" }, { label: "In Progress", value: "in_progress" }, { label: "Resolved", value: "resolved" }, { label: "All", value: "all" },
];
const NEXT_STATUSES: Record<TicketStatus, { label: string; value: TicketStatus }[]> = {
  open: [{ label: "Start", value: "in_progress" }, { label: "Resolve", value: "resolved" }, { label: "Close", value: "closed" }],
  in_progress: [{ label: "Resolve", value: "resolved" }, { label: "Close", value: "closed" }],
  resolved: [{ label: "Close", value: "closed" }, { label: "Reopen", value: "open" }],
  closed: [{ label: "Reopen", value: "open" }],
};
const statusLabel = (s: string) => s.replace("_", " ");

function ReportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const empty = { title: "", description: "", type: "bug" as TicketType, location: "" };
  const [form, setForm] = useState(empty);
  const [sending, setSending] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.description.trim()) return;
    setSending(true);
    const r = await createTicket(form);
    setSending(false);
    if (!r.ok) { toast.error(r.error || "Failed to submit report"); return; }
    toast.success("Report submitted, thank you!");
    setForm(empty);
    onClose();
    router.refresh();
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle className="text-base">Ticket Support</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            {TYPES.map(({ label, value, icon: Icon }) => (
              <button key={value} type="button" onClick={() => setForm((f) => ({ ...f, type: value }))}
                className={`h-16 rounded-xl border text-xs font-medium transition-all flex flex-col items-center justify-center gap-1 ${form.type === value
                  ? "border-amber-400 bg-amber-100 text-amber-900 shadow-sm" : "border-border bg-background hover:border-amber-200 hover:bg-amber-50"}`}>
                <Icon className="w-4 h-4" />{label}
              </button>
            ))}
          </div>
          <Input placeholder="Title (optional)" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} className="h-8 text-xs" />
          <Input placeholder="Page / section (optional)" value={form.location} onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))} className="h-8 text-xs" />
          <Textarea placeholder="Describe the bug or suggestion..." value={form.description} required
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} className="text-xs min-h-[90px] resize-none" />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
            <Button type="submit" size="sm" disabled={!form.description.trim() || sending}>
              <Send className="w-3 h-3 mr-1" />{sending ? "Sending..." : "Submit"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function HistoryDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [tickets, setTickets] = useState<TicketView[]>([]);
  useEffect(() => {
    if (!open) return;
    myTickets().then((r) => (r.ok ? setTickets(r.data) : toast.error(r.error)));
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md max-h-[80vh] flex flex-col">
        <DialogHeader><DialogTitle className="text-base">My Support Tickets</DialogTitle></DialogHeader>
        <div className="flex-1 overflow-y-auto space-y-2 pr-1">
          {tickets.length === 0 && <p className="text-xs text-muted-foreground text-center py-6">No reports submitted yet.</p>}
          {tickets.map((t) => (
            <div key={t.id} className="bg-white border border-border rounded-lg p-3 space-y-1">
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs font-medium leading-tight">{t.title || t.description.slice(0, 60)}</p>
                <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium flex-shrink-0 ${STATUS_COLORS[t.status] ?? ""}`}>{statusLabel(t.status)}</span>
              </div>
              <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                <span className="capitalize">{t.type}</span>
                {t.location && <><span>·</span><span>{t.location}</span></>}
                <span>·</span><span>{fmtDay(t.created_at)}</span>
              </div>
              {t.title && <p className="text-[11px] text-foreground line-clamp-2">{t.description}</p>}
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function HandleTicketDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [filter, setFilter] = useState<TicketStatus | "all">("open");
  const [tickets, setTickets] = useState<TicketView[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<TicketView | null>(null);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const r = await listTickets(filter);
    setLoading(false);
    if (r.ok) setTickets(r.data); else toast.error(r.error);
  }, [filter]);
  useEffect(() => { if (open) load(); }, [open, load]);

  const save = async (t: TicketView, change: { status?: TicketStatus; notes?: string }, notesOnly = false) => {
    setSaving(true);
    const r = await updateTicket(t.id, change);
    setSaving(false);
    if (!r.ok) { toast.error(r.error || "Failed to update ticket"); return; }
    toast.success("Ticket updated");
    if (notesOnly) setSelected({ ...t, notes: change.notes ?? t.notes });
    else { setSelected(null); setNotes(""); }
    await load();
    router.refresh();
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="text-base flex items-center gap-2"><Ticket className="w-4 h-4 text-amber-500" />Support Tickets</DialogTitle>
        </DialogHeader>
        <div className="flex gap-1 border-b pb-2">
          {STATUS_TABS.map((tab) => (
            <button key={tab.value} type="button" onClick={() => { setFilter(tab.value); setSelected(null); }}
              className={`px-3 py-1 rounded-lg text-xs font-medium transition-all ${filter === tab.value
                ? "bg-amber-100 text-amber-800 border border-amber-300" : "text-muted-foreground hover:bg-muted"}`}>
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-1 gap-3 overflow-hidden min-h-0">
          <div className="flex-1 overflow-y-auto space-y-2 pr-1">
            {loading && <p className="text-xs text-muted-foreground text-center py-6">Loading...</p>}
            {!loading && tickets.length === 0 && <p className="text-xs text-muted-foreground text-center py-6">No tickets found.</p>}
            {!loading && tickets.map((t) => {
              const Icon = TYPE_ICONS[t.type] ?? MoreHorizontal;
              const on = selected?.id === t.id;
              return (
                <button key={t.id} type="button" onClick={() => { setSelected(on ? null : t); setNotes(t.notes ?? ""); }}
                  className={`w-full text-left rounded-lg border p-3 space-y-1.5 transition-all ${on
                    ? "border-amber-400 bg-amber-50" : "border-border bg-white hover:border-amber-200 hover:bg-amber-50/50"}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Icon className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                      <p className="text-xs font-medium truncate">{t.title || t.description.slice(0, 50)}</p>
                    </div>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium flex-shrink-0 ${STATUS_COLORS[t.status] ?? ""}`}>{statusLabel(t.status)}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                    {t.by_name && <span>{t.by_name}</span>}
                    {t.by_role && <><span>·</span><span className="capitalize">{t.by_role}</span></>}
                    {t.location && <><span>·</span><span>{t.location}</span></>}
                    <span>·</span><span>{fmtDay(t.created_at)}</span>
                  </div>
                  {t.title && <p className="text-[11px] text-muted-foreground line-clamp-2">{t.description}</p>}
                </button>
              );
            })}
          </div>

          {selected && (
            <div className="w-64 flex-shrink-0 border rounded-xl bg-white p-3 space-y-3 overflow-y-auto">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-foreground">Ticket Detail</p>
                <button type="button" onClick={() => setSelected(null)}><X className="w-3.5 h-3.5 text-muted-foreground hover:text-foreground" /></button>
              </div>
              <div className="space-y-1">
                <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Type</p>
                <p className="text-xs capitalize">{selected.type}</p>
              </div>
              <div className="space-y-1">
                <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Description</p>
                <p className="text-xs leading-relaxed whitespace-pre-wrap">{selected.description}</p>
              </div>
              {selected.location && (
                <div className="space-y-1">
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Page / Section</p>
                  <p className="text-xs">{selected.location}</p>
                </div>
              )}
              {selected.resolved_at && (
                <div className="space-y-1">
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Resolved At</p>
                  <p className="text-xs">{fmtDay(selected.resolved_at)}</p>
                </div>
              )}
              <div className="space-y-1">
                <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Internal Notes</p>
                <Textarea placeholder="Add notes..." value={notes} onChange={(e) => setNotes(e.target.value)} className="text-xs min-h-[70px] resize-none" />
                <Button size="sm" variant="ghost" className="w-full h-7 text-[11px] border mt-1"
                  disabled={saving || notes === (selected.notes ?? "")} onClick={() => save(selected, { notes }, true)}>
                  Save Notes
                </Button>
              </div>
              <div className="space-y-1.5">
                <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Update Status</p>
                <div className="flex flex-col gap-1.5">
                  {(NEXT_STATUSES[selected.status] ?? []).map((a) => (
                    <Button key={a.value} size="sm" variant="ghost" className="h-7 text-[11px] border justify-start" disabled={saving}
                      onClick={() => save(selected, { status: a.value, ...(notes !== (selected.notes ?? "") ? { notes } : {}) })}>
                      {a.label}
                    </Button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function SupportTickets({ info }: { info: SupportInfo }) {
  const [showSection, setShowSection] = useState(false);
  const [report, setReport] = useState(false);
  const [history, setHistory] = useState(false);
  const [handler, setHandler] = useState(false);

  return (
    <>
      {info.isIT ? (
        <div className="mx-3 mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2 flex-shrink-0">
          <div className="flex items-start gap-2">
            <div className="relative gap-2 flex-shrink-0">
              <Ticket className="w-4 h-4 text-amber-400" />
              {info.active > 0 && (
                <span className="absolute -top-2 -right-2 min-w-[14px] h-3 px-1 rounded-full bg-amber-800 text-white text-[8px] font-semibold flex items-center justify-center">
                  {info.active}
                </span>
              )}
            </div>
            {info.newCount > 0 && (
              <p className="text-[11px] text-amber-800 leading-snug">You have {info.newCount} new ticket{info.newCount !== 1 ? "s" : ""}</p>
            )}
            <button type="button" className="ml-auto" onClick={() => setHandler(true)}>
              <ChevronRight className="w-3.5 h-3.5 text-amber-400 hover:text-amber-800 flex-shrink-0" />
            </button>
          </div>
        </div>
      ) : (
        <div className="mx-3 mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2 flex-shrink-0">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-3.5 h-3.5 text-amber-400 flex-shrink-0 mt-0.5" />
            {showSection && (
              <p className="text-[11px] text-amber-800 leading-snug">
                This app is currently being developed. For any issue or suggestion, please let us know.
              </p>
            )}
            <button type="button" className="ml-auto" onClick={() => setShowSection((v) => !v)}>
              {showSection ? <ChevronDown className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" /> : <ChevronUp className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />}
            </button>
          </div>
          {showSection && (
            <div className="flex gap-1.5">
              <Button size="sm" variant="ghost" onClick={() => setReport(true)}
                className="flex-1 h-7 text-[11px] border border-amber-100 bg-amber-100 text-amber-800 hover:bg-amber-100 hover:text-amber-800 hover:border-amber-800">
                <Send className="w-3 h-3 mr-1" />Report / Suggest
              </Button>
              <Button size="sm" variant="ghost" title="My reports" onClick={() => setHistory(true)}
                className="h-7 w-7 p-0 text-amber-700 bg-amber-100 hover:bg-amber-100 hover:text-amber-800 border border-amber-100 hover:border-amber-800 flex-shrink-0">
                <Ticket className="w-3.5 h-3.5" />
              </Button>
            </div>
          )}
        </div>
      )}
      <ReportDialog open={report} onClose={() => setReport(false)} />
      <HistoryDialog open={history} onClose={() => setHistory(false)} />
      {info.isIT && <HandleTicketDialog open={handler} onClose={() => setHandler(false)} />}
    </>
  );
}
