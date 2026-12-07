"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ChevronDown, ChevronUp, Cpu, Loader2, Plus, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { findMachineTasks, redoTasks, setNonConformity, startMachine } from "@/lib/actions/order-tasks";
import type { MachineOption, TaskView } from "./types";
import { titleOf, useAct } from "./shared";

// ---------------------------------------------------------------- redo

/** Tasks to repeat: the clicked task + every completed / in-progress task it released (same as Base44). */
export function redoChain(task: TaskView, all: TaskView[]) {
  const byId = new Map(all.map((t) => [t.id, t]));
  const seen = new Set<string>();
  const queue = [task];
  const out: TaskView[] = [];
  while (queue.length) {
    const cur = queue.shift()!;
    if (seen.has(cur.id)) continue;
    seen.add(cur.id);
    out.push(cur);
    for (const id of cur.releases) {
      const next = byId.get(id);
      if (next && !seen.has(next.id) && (next.status === "completed" || next.status === "in_progress")) queue.push(next);
    }
  }
  return out.sort((a, b) => a.sequence_order - b.sequence_order);
}

export function RedoDialog({ tasks, options, lang, onClose }: { tasks: TaskView[]; options: string[]; lang: "pt" | "en"; onClose: () => void }) {
  const { act, busy } = useAct();
  const [selected, setSelected] = useState(tasks.map(() => true));
  const [occurrence, setOccurrence] = useState("");
  const [motive, setMotive] = useState("");
  const [notes, setNotes] = useState("");
  const confirm = async () => {
    let m = motive.trim() || occurrence;
    if (notes.trim()) m = `${m}_<<NOTES>>_${notes.trim()}`;
    const ids = tasks.filter((_, i) => selected[i]).map((t) => t.id);
    if (!ids.length) return toast.error("Select at least one task");
    if (await act(() => redoTasks(ids, m), "Tasks repeated successfully.") !== null) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-md max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><RotateCcw className="w-4 h-4 text-amber-500" />Confirm Repetition</DialogTitle>
          <DialogDescription>This action will repeat the selected tasks.</DialogDescription>
        </DialogHeader>
        <div className="flex-1 overflow-y-auto pr-1 space-y-3">
          <div className="space-y-2">
            {tasks.map((t, i) => (
              <label key={t.id} className="flex items-center gap-3 p-2.5 rounded-lg bg-muted/40 border cursor-pointer">
                <input type="checkbox" className="accent-primary" checked={selected[i]}
                  onChange={() => setSelected((s) => s.map((x, j) => (j === i ? !x : x)))} />
                <div>
                  <p className="text-sm font-medium">{titleOf(t, lang)}</p>
                  {t.phase && <p className="text-xs text-muted-foreground capitalize">{t.phase}</p>}
                </div>
              </label>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">Register the non-conformity <span className="text-destructive">*</span></p>
          <div className="relative">
            <Select value={occurrence} onValueChange={(v) => { setOccurrence(v); setMotive(""); }} disabled={!!motive}>
              <SelectTrigger className="h-8 text-sm bg-white w-full"><SelectValue placeholder="Select from occurrences list" /></SelectTrigger>
              <SelectContent className="max-h-48">
                {options.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}
                <SelectItem value="Duplicate">Duplicate task</SelectItem>
              </SelectContent>
            </Select>
            {occurrence && <button type="button" onClick={() => setOccurrence("")} className="absolute right-8 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">✕</button>}
          </div>
          <Input value={motive} disabled={!!occurrence} placeholder="Or type the occurence" className="bg-white"
            onChange={(e) => { setMotive(e.target.value); if (e.target.value) setOccurrence(""); }} />
          <div>
            <p className="text-xs text-muted-foreground mb-1">Add notes</p>
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Add specific information" className="text-xs" />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-4 border-t">
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={confirm} disabled={busy || (!motive.trim() && !occurrence)} className="bg-amber-500 hover:bg-amber-600 text-white">
            {busy ? "Creating..." : "Confirm Repetition"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- non-conformity

export function NonConformityDialog({ taskId, onClose }: { taskId: string; onClose: () => void }) {
  const { act, busy } = useAct();
  const [motive, setMotive] = useState("");
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader><DialogTitle className="text-sm">Mark Non-Conformity</DialogTitle></DialogHeader>
        <textarea className="w-full border rounded p-2 text-sm" rows={3} placeholder="Describe the issue..." value={motive} onChange={(e) => setMotive(e.target.value)} />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button disabled={busy || !motive.trim()}
            onClick={async () => { if (await act(() => setNonConformity(taskId, motive), "Task marked as non-conform") !== null) onClose(); }}>Save</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- machine picker

const STATUS_COLORS: Record<string, { dot: string; pill: string }> = {
  idle: { dot: "bg-green-400", pill: "bg-[#E1F5EE] text-[#0F6E56]" },
  running: { dot: "bg-amber-400", pill: "bg-[#FAEEDA] text-[#854F0B]" },
  setup: { dot: "bg-blue-400", pill: "bg-blue-50 text-blue-700" },
  paused: { dot: "bg-amber-300", pill: "bg-amber-50 text-amber-700" },
  blocked: { dot: "bg-red-400", pill: "bg-red-50 text-red-700" },
  cleaning: { dot: "bg-sky-400", pill: "bg-sky-50 text-sky-700" },
  maintenance: { dot: "bg-orange-400", pill: "bg-orange-50 text-orange-700" },
  error: { dot: "bg-red-600", pill: "bg-red-100 text-red-800" },
};

type ExtraOrder = { key: string; value: string; status: "idle" | "loading" | "ok" | "ambiguous" | "error"; candidates: { id: string; title: string; status: string }[]; taskId: string | null; error: string | null };

export function MachinePickerDialog({ task, machines, onClose }: { task: TaskView; machines: MachineOption[]; onClose: () => void }) {
  const { act, busy } = useAct();
  const sameModel = machines.filter((m) => m.model === task.machine_model);
  const [machineId, setMachineId] = useState<string | null>(sameModel[0]?.id ?? null);
  const [showAll, setShowAll] = useState(false);
  const machine = machines.find((m) => m.id === machineId) ?? null;
  const free = machine?.status === "idle";
  const [duration, setDuration] = useState(String(task.machine_duration_hours ?? ""));
  const [params, setParams] = useState<Record<string, string>>({});
  const [extra, setExtra] = useState<ExtraOrder[]>([]);
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  useEffect(() => {
    if (!machine) return setParams({});
    setParams(free ? { ...machine.process_parameters } : { ...(machine.current?.parameters ?? machine.process_parameters) });
  }, [machine, free]);

  const lookup = (key: string, raw: string) => {
    clearTimeout(timers.current[key]);
    const value = raw.trim();
    const set = (p: Partial<ExtraOrder>) => setExtra((xs) => xs.map((x) => (x.key === key ? { ...x, ...p } : x)));
    if (!value) return set({ status: "idle", candidates: [], taskId: null, error: null });
    set({ status: "loading", error: null });
    timers.current[key] = setTimeout(async () => {
      const exclude = [task.id, ...extra.filter((x) => x.key !== key).map((x) => x.taskId).filter((x): x is string => !!x)];
      const r = await findMachineTasks(value, task.machine_model ?? "", exclude);
      if (!r.ok) return set({ status: "error", error: "Lookup failed", candidates: [], taskId: null });
      if (!r.data.found) return set({ status: "error", error: "Order not found", candidates: [], taskId: null });
      if (!r.data.tasks.length) return set({ status: "error", error: "No matching machine task for this order", candidates: [], taskId: null });
      if (r.data.tasks.length === 1) return set({ status: "ok", candidates: r.data.tasks, taskId: r.data.tasks[0].id });
      set({ status: "ambiguous", candidates: r.data.tasks, taskId: null });
    }, 400);
  };

  const hours = free ? Number(String(duration).replace(",", ".")) : (machine?.current?.duration_hours ?? 0);
  const rowsOk = extra.every((x) => !x.value.trim() || !!x.taskId);
  const canSubmit = !!machine && rowsOk && (free ? hours > 0 : (machine.current?.duration_hours ?? 0) !== 0);

  const confirm = async () => {
    const r = await act(() => startMachine(task.id, {
      machineId: machine!.id, durationHours: hours, parameters: params,
      batch: extra.filter((x) => x.value.trim() && x.taskId).map((x) => ({ lote: x.value.trim(), task_id: x.taskId! })),
    }), `Machine ${machine!.name} started`);
    if (r === null) return;
    const skipped = r.filter((x) => x.skipped);
    if (skipped.length) toast.warning(skipped.map((s) => `${s.lote}: ${s.reason}`).join("\n"), { duration: Infinity, dismissible: true });
    onClose();
  };

  const MachineButton = ({ m, disabled }: { m: MachineOption; disabled?: boolean }) => {
    const c = STATUS_COLORS[m.status ?? ""] ?? STATUS_COLORS.idle;
    return (
      <button type="button" disabled={disabled} onClick={() => { setMachineId(m.id); setShowAll(false); }}
        className={`w-full flex items-center gap-3 px-3 py-2 rounded-md border text-left ${
          m.id === machineId ? "border-[#417D87] bg-[#E8F2F4]" : disabled ? "bg-muted/30 opacity-50 cursor-not-allowed" : "border-transparent hover:bg-muted/40"}`}>
        <span className={`w-2 h-2 rounded-full shrink-0 ${c.dot}`} />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium truncate">{m.name}{m.station ? ` · ${m.station}` : ""}</p>
          {m.operatorName && <p className="text-xs text-muted-foreground truncate">{m.operatorName}</p>}
        </div>
        <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${c.pill}`}>{m.status ?? "unknown"}</span>
      </button>
    );
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-sm max-h-[85vh] overflow-y-auto">
        <DialogHeader><DialogTitle className="text-sm flex items-center gap-2"><Cpu className="w-4 h-4 text-[#417D87]" />Select machine — {task.machine_model}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          {sameModel.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-6">No active machines found for model <strong>{task.machine_model}</strong>.</p>
          ) : (
            <>
              <div className="space-y-1.5">{sameModel.map((m) => <MachineButton key={m.id} m={m} />)}</div>
              <button type="button" onClick={() => setShowAll((v) => !v)} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                {showAll ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}Select another machine
              </button>
              {showAll && (
                <div className="space-y-1.5 border rounded-lg p-2 bg-muted/20">
                  {machines.map((m) => <MachineButton key={m.id} m={m} disabled={!["running", "idle"].includes(m.status ?? "")} />)}
                </div>
              )}
            </>
          )}
          <div className="border-t pt-3 space-y-2">
            <div className="flex items-center gap-2">
              <Label className="text-xs text-muted-foreground">Duration</Label>
              <Input type="number" min="0.25" step="0.25" className="h-8 text-sm" placeholder="hours" disabled={!free}
                value={free ? duration : String(machine?.current?.duration_hours ?? "")} onChange={(e) => setDuration(e.target.value)} />
              <span className="text-xs text-muted-foreground">hours</span>
            </div>
            <p className="text-[10px] text-muted-foreground">
              {task.machine_duration_hours ? `Template default: ${task.machine_duration_hours}h. Override if the time differs.` : "No default set — enter the expected machine duration."}
            </p>
          </div>
          {machine && Object.keys(machine.process_parameters).length > 0 && (
            <div className="border-t pt-3 space-y-3">
              <Label className="text-xs text-muted-foreground">Machine parameters</Label>
              {Object.entries(params).map(([k, v]) => (
                <div key={k} className="flex items-center gap-2">
                  <Label className="w-32 text-xs capitalize">{k.replaceAll("_", " ")}</Label>
                  <Input className="h-8 text-sm" value={v} disabled={!free} placeholder="Insert value"
                    onChange={(e) => setParams((p) => ({ ...p, [k]: e.target.value }))} />
                </div>
              ))}
            </div>
          )}
          <div className="border-t pt-3 space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs text-muted-foreground">Add order</Label>
              <button type="button" className="w-6 h-6 rounded-md border hover:bg-muted/40 flex items-center justify-center"
                onClick={() => setExtra((xs) => [...xs, { key: crypto.randomUUID(), value: "", status: "idle", candidates: [], taskId: null, error: null }])}>
                <Plus className="w-3.5 h-3.5 text-muted-foreground" />
              </button>
            </div>
            {extra.map((x) => (
              <div key={x.key} className="space-y-1">
                <div className="flex items-center gap-2">
                  <Input autoFocus className="h-8 text-sm flex-1" placeholder="Order lot / reference" value={x.value}
                    onChange={(e) => { const v = e.target.value; setExtra((xs) => xs.map((y) => (y.key === x.key ? { ...y, value: v } : y))); lookup(x.key, v); }} />
                  <button type="button" className="w-6 h-6 rounded-md border hover:bg-red-50 flex items-center justify-center"
                    onClick={() => { clearTimeout(timers.current[x.key]); setExtra((xs) => xs.filter((y) => y.key !== x.key)); }}>
                    <X className="w-3 h-3 text-muted-foreground" />
                  </button>
                </div>
                {x.status === "loading" && <p className="text-[10px] text-muted-foreground flex items-center gap-1"><Loader2 className="w-2.5 h-2.5 animate-spin" />Checking order…</p>}
                {x.status === "error" && <p className="text-[10px] text-red-500">{x.error}</p>}
                {x.status === "ambiguous" && (
                  <Select onValueChange={(v) => setExtra((xs) => xs.map((y) => (y.key === x.key ? { ...y, taskId: v, status: "ok" } : y)))}>
                    <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Multiple matching tasks — pick one" /></SelectTrigger>
                    <SelectContent>{x.candidates.map((c) => <SelectItem key={c.id} value={c.id} className="text-xs">{c.title}</SelectItem>)}</SelectContent>
                  </Select>
                )}
                {x.status === "ok" && x.taskId && (
                  <>
                    <p className="text-[10px] text-[#0F6E56]">Matched task: {x.candidates.find((c) => c.id === x.taskId)?.title}</p>
                    {x.candidates.find((c) => c.id === x.taskId)?.status === "none" && (
                      <p className="text-[10px] text-amber-500">WARNING: The task has not been initiated. If you confirm the machine, it will initiate automatically.</p>
                    )}
                  </>
                )}
              </div>
            ))}
            {extra.length > 0 && <p className="text-[10px] text-muted-foreground">*Make sure to type the correct order lot/reference</p>}
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button size="sm" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button size="sm" disabled={!canSubmit || busy} onClick={confirm} className="bg-[#417D87] hover:bg-[#417D87]/90 text-white">
              {busy && <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />}{free ? "Start machine" : "Join machine"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- machine countdown

function dur(ms: number) {
  if (ms <= 0) return "0m";
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s % 60}s`;
  return `${s % 60}s`;
}

export function MachineCountdown({ task, onDone }: { task: TaskView; onDone: () => void }) {
  const total = (task.machine_duration_hours ?? 0) * 3600 * 1000;
  const start = task.machine_started_at ? new Date(task.machine_started_at).getTime() : null;
  const [now, setNow] = useState(() => Date.now());
  const fired = useRef(task.machine_status === "done");

  useEffect(() => {
    if (task.machine_status !== "running" || !start) return;
    const i = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(i);
  }, [task.machine_status, start]);

  useEffect(() => {
    if (fired.current || task.machine_status !== "running" || !start) return;
    if (now - start >= total) { fired.current = true; onDone(); }
  }, [now, start, total, task.machine_status, onDone]);

  if (!task.machine_started_at && task.machine_status !== "done") return null;
  const elapsed = start ? Math.min(now - start, total) : total;
  const remaining = Math.max(total - elapsed, 0);
  const done = task.machine_status === "done";
  return (
    <div className="rounded-lg px-3 py-2.5 space-y-2 bg-[#E8F2F4]">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-[#417D87]">{task.machine_name ?? "Machine"}</span>
        <span className={`text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full text-[#E8F2F4] ${done ? "bg-[#417D87]" : "bg-[#8DC0C9]"}`}>{done ? "Done" : "Running"}</span>
      </div>
      <div className="space-y-1">
        <div className="flex justify-between items-center">
          <span className="text-[11px] text-muted-foreground">{dur(elapsed)} of {dur(total)} elapsed</span>
          {!done && <span className={`text-[11px] font-medium ${remaining < 600000 ? "text-[#C7B51B]" : "text-[#417D87]"}`}>{dur(remaining)} remaining</span>}
        </div>
        <div className="h-1.5 rounded-full overflow-hidden bg-black/10">
          <div className="h-full rounded-full transition-all duration-1000 bg-[#417D87]" style={{ width: `${total > 0 ? (elapsed / total) * 100 : 100}%` }} />
        </div>
      </div>
      {task.machine_running_orders.length > 0 && (
        <div className="flex flex-col gap-1 pt-1">
          <span className="text-[10px] text-muted-foreground uppercase tracking-wide">Running orders</span>
          <div className="flex flex-wrap gap-1">
            {task.machine_running_orders.map((o) => <span key={o} className="text-[11px] px-2 py-0.5 rounded-full border border-[#417D87]/20 text-[#417D87]">{o}</span>)}
          </div>
        </div>
      )}
      {Object.keys(task.machine_parameters).length > 0 && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] pt-2 border-t border-[#417D87]/10">
          {Object.entries(task.machine_parameters).map(([k, v], i) => (
            <span key={k}>{i > 0 && <span className="text-muted-foreground mr-2">|</span>}<span className="text-muted-foreground font-medium">{k.replace(/_/g, " ")}:</span> <span className="text-[#417D87]">{v || "—"}</span></span>
          ))}
        </div>
      )}
    </div>
  );
}
