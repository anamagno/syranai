"use client";

import { useState, useTransition } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ChevronDown, ChevronUp, CircleStop, Factory, History, Loader2, Pencil, Plus, Save, Search, SlidersHorizontal, Trash2, X,
} from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { createMachine, deactivateMachine, stopMachine, updateMachine, type MachineForm as Form } from "@/lib/actions/machines";
import { isMachineAvailable, MACHINE_STATUS } from "@/lib/machines";

export type MachineRow = {
  id: string; name: string; model: string; serial_number: string | null; station: string | null;
  operator_id: string | null; operator_name: string | null; duration_hours: number | null; is_supervised: boolean;
  process_parameters: Record<string, string>; description: string | null; is_active: boolean; status: string | null;
};
export type HistoryRow = {
  id: string; record: string | null; createdAt: string; eventType: string; durationHours: number | null;
  runningOrders: string[]; parameters: Record<string, unknown>; notes: string | null;
  machineName: string | null; machineModel: string | null; operatorName: string | null;
};
export type Operator = { id: string; name: string; department: string | null };

const EMPTY_FORM: Form = {
  name: "", model: "", serial_number: "", station: "", operator_id: "", is_supervised: true, is_active: true,
  duration_hours: "", status: "", process_parameters: {}, description: "",
};

const toForm = (m: MachineRow): Form => ({
  name: m.name, model: m.model, serial_number: m.serial_number ?? "", station: m.station ?? "",
  operator_id: m.operator_id ?? "", is_supervised: m.is_supervised, is_active: m.is_active,
  duration_hours: m.duration_hours == null ? "" : String(m.duration_hours), status: m.status ?? "",
  process_parameters: Object.fromEntries(Object.entries(m.process_parameters).map(([k, v]) => [k, String(v ?? "")])),
  description: m.description ?? "",
});

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export function MachinesView({ machines, history, stations, operators }: {
  machines: MachineRow[]; history: HistoryRow[]; stations: string[]; operators: Operator[];
}) {
  const [showCreate, setShowCreate] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [modelFilter, setModelFilter] = useState("all");
  const [showHistory, setShowHistory] = useState(false);
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState<{ kind: "deactivate" | "stop"; machine: MachineRow } | null>(null);

  const modelOptions = [...new Set(machines.map((m) => m.model).filter(Boolean))];
  const s = search.toLowerCase();

  const filtered = machines.filter((m) =>
    (!s || m.name?.toLowerCase().includes(s) || m.station?.toLowerCase().includes(s) || m.model?.toLowerCase().includes(s)) &&
    (modelFilter === "all" || m.model === modelFilter));

  const filteredHistory = history.filter((h) =>
    (!s || h.machineName?.toLowerCase().includes(s) || h.operatorName?.toLowerCase().includes(s)) &&
    (modelFilter === "all" || h.machineModel === modelFilter));

  const save = (fn: () => ReturnType<typeof createMachine>, done: () => void, msg: string) =>
    start(async () => {
      const r = await fn();
      if (r.ok) { toast.success(msg); done(); } else toast.error(r.error);
    });

  const runConfirm = () => {
    if (!confirm) return;
    const { kind, machine } = confirm;
    setConfirm(null);
    start(async () => {
      if (kind === "deactivate") {
        const r = await deactivateMachine(machine.id);
        if (r.ok) toast.success("Machine deactivated."); else toast.error(r.error);
      } else {
        const r = await stopMachine(machine.id);
        if (r.ok) {
          const orders = r.data.orders.join(", ");
          toast.success(orders ? `Machine stopped for orders ${orders}. Please go finish each task!` : "Machine stopped.");
        } else toast.error(r.error);
      }
    });
  };

  return (
    <div className="p-6 md:p-8 max-w-7xl mx-auto space-y-6">
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
        className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold flex items-center gap-3">
            <Factory className="w-8 h-8 text-primary" /> Machinery
          </h1>
          <p className="text-muted-foreground mt-1">{filtered.length} machines</p>
        </div>
        {!showCreate && !showHistory && (
          <Button onClick={() => setShowCreate(true)}><Plus className="w-4 h-4 mr-1" /> Add Machine</Button>
        )}
      </motion.div>

      {/* Search + model filter */}
      <div className="flex gap-3 items-center">
        <div className="relative flex-1 max-w-xs">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search for name, function, …" className="pl-8 h-9 text-sm" />
        </div>
        <Select value={modelFilter} onValueChange={setModelFilter}>
          <SelectTrigger className="w-44 h-9 text-sm text-muted-foreground gap-1.5">
            <SlidersHorizontal className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
            <SelectValue placeholder="Choose model" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All models</SelectItem>
            {modelOptions.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
          </SelectContent>
        </Select>
        <div className="ml-auto shrink-0">
          {showHistory && !showCreate ? (
            <Button variant="ghost" size="sm" onClick={() => setShowHistory(false)} className="h-9 text-sm text-muted-foreground hover:text-foreground gap-1.5">
              <Factory className="w-3.5 h-3.5" /> View machines
            </Button>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => setShowHistory(true)} className="h-9 text-sm text-muted-foreground hover:text-foreground gap-1.5">
              <History className="w-3.5 h-3.5" /> View history
            </Button>
          )}
        </div>
      </div>

      {showCreate && (
        <Card>
          <CardHeader><CardTitle className="text-base">New Machine</CardTitle></CardHeader>
          <CardContent>
            <MachineForm stations={stations} operators={operators} saving={pending} onCancel={() => setShowCreate(false)}
              onSave={(f) => save(() => createMachine(f), () => setShowCreate(false), "Machine created.")} />
          </CardContent>
        </Card>
      )}

      {showHistory ? (
        filteredHistory.length === 0 ? (
          <p className="text-muted-foreground text-center py-12">No history records found.</p>
        ) : (
          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  {["Record", "Date", "Machine", "Event", "Duration", "Orders", "Operator", "Parameters", "Notes"].map((h) => <TableHead key={h}>{h}</TableHead>)}
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredHistory.map((h) => {
                  const params = Object.entries(h.parameters).map(([k, v]) => `${k}: ${String(v)}`).join(", ");
                  return (
                    <TableRow key={h.id}>
                      <TableCell className="text-xs">{h.record ?? "—"}</TableCell>
                      <TableCell className="text-xs whitespace-nowrap">{new Date(h.createdAt).toLocaleString()}</TableCell>
                      <TableCell className="text-xs">
                        <span className="font-medium">{h.machineName || "—"}</span>
                        {h.machineModel && <span className="text-muted-foreground"> ({h.machineModel})</span>}
                      </TableCell>
                      <TableCell className="text-xs capitalize">{h.eventType || "—"}</TableCell>
                      <TableCell className="text-xs">{h.durationHours != null ? `${h.durationHours}h` : "—"}</TableCell>
                      <TableCell className="text-xs"><span className="font-medium">{h.runningOrders.length ? h.runningOrders.join(", ") : "—"}</span></TableCell>
                      <TableCell className="text-xs">{h.operatorName || "—"}</TableCell>
                      <TableCell className="text-xs">
                        {params ? <span className="max-w-40 inline-block truncate" title={params}>{params}</span> : "—"}
                      </TableCell>
                      <TableCell className="text-xs max-w-48 truncate" title={h.notes ?? undefined}>{h.notes || "—"}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Card>
        )
      ) : filtered.length === 0 ? (
        <p className="text-muted-foreground text-center py-12">
          {machines.length === 0 ? "No machines registered yet." : "No machines match your search."}
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((m) =>
            editingId === m.id ? (
              <motion.div key={m.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
                <Card>
                  <CardHeader><CardTitle className="text-base">Edit Machine</CardTitle></CardHeader>
                  <CardContent>
                    <MachineForm initial={toForm(m)} stations={stations} operators={operators} saving={pending}
                      onCancel={() => setEditingId(null)}
                      onSave={(f) => save(() => updateMachine(m.id, f), () => setEditingId(null), "Machine updated.")} />
                  </CardContent>
                </Card>
              </motion.div>
            ) : (
              <motion.div key={m.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
                <MachineCard machine={m} busy={pending}
                  onEdit={() => setEditingId(m.id)}
                  onDelete={() => setConfirm({ kind: "deactivate", machine: m })}
                  onStop={() => setConfirm({ kind: "stop", machine: m })} />
              </motion.div>
            ),
          )}
        </div>
      )}

      <AlertDialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.kind === "stop" ? "Stop this machine?" : "Deactivate this machine?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.kind === "stop"
                ? `${confirm.machine.name} goes back to idle and its running tasks are marked as machine done. You then need to finish each task.`
                : `${confirm?.machine.name} stays in the history and in past tasks, but is marked inactive. Tick "Active" in Edit to bring it back.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={runConfirm} className="bg-destructive text-white hover:bg-destructive/90">
              {confirm?.kind === "stop" ? "Stop machine" : "Deactivate"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Card                                                                */
/* ------------------------------------------------------------------ */

function MachineCard({ machine, busy, onEdit, onDelete, onStop }: {
  machine: MachineRow; busy: boolean; onEdit: () => void; onDelete: () => void; onStop: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const statusCfg = machine.status ? MACHINE_STATUS[machine.status] : undefined;
  const available = isMachineAvailable(machine.status);
  const params = Object.entries(machine.process_parameters).filter(([, v]) => v !== null && v !== undefined && v !== "");

  return (
    <Card className={`overflow-hidden ${machine.is_active ? "" : "opacity-60"}`}>
      <div className="flex items-center justify-between px-4 py-2 border-b bg-background">
        <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">{machine.model || "—"}</span>
        <div className="flex items-center gap-0.5">
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onEdit} disabled={busy}><Pencil className="w-3 h-3" /></Button>
          {machine.is_active && (
            <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={onDelete} disabled={busy} title="Deactivate">
              <Trash2 className="w-3 h-3" />
            </Button>
          )}
        </div>
      </div>

      <CardContent className="p-4 pb-0 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <p className="font-bold text-sm truncate">{machine.name}</p>
            <span className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${available ? "bg-green-500" : "bg-red-500"}`} title={available ? "Available" : "Unavailable"} />
          </div>
          {statusCfg && (
            <div className="flex items-center gap-1.5 flex-shrink-0">
              {machine.status === "running" && (
                <Button variant="ghost" size="icon" className="h-7 w-7 hover:text-destructive" title="Stop machine" onClick={onStop} disabled={busy}>
                  <CircleStop className="w-3.5 h-3.5" />
                </Button>
              )}
              <span className={`text-xs font-semibold border rounded-full px-2.5 py-0.5 whitespace-nowrap ${statusCfg.className}`}>{statusCfg.label}</span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {machine.duration_hours != null && <span><span className="font-semibold text-foreground">Duration:</span> {machine.duration_hours}h</span>}
          {machine.operator_name && <span><span className="font-semibold text-foreground">Operator:</span> {machine.operator_name}</span>}
          {machine.station && <span><span className="font-semibold text-foreground">Station:</span> {machine.station}</span>}
        </div>

        <AnimatePresence initial={false}>
          {expanded && (
            <motion.div key="details" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
              <div className="border-t pt-3 space-y-2 pb-1">
                <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span><span className="font-semibold text-foreground">Mode:</span> {machine.is_supervised ? " Supervised (by operator)" : " Autonomous"}</span>
                  {machine.serial_number && <span><span className="font-semibold text-foreground">S/N:</span> {machine.serial_number}</span>}
                  {params.map(([k, v]) => (
                    <span key={k}><span className="font-semibold text-foreground capitalize">{k.replace(/_/g, " ")}:</span> {String(v)}</span>
                  ))}
                </div>
                {machine.description && <p className="text-xs text-muted-foreground italic">{machine.description}</p>}
                {!machine.is_active && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <span className="text-xs border rounded-full px-2.5 py-0.5 border-gray-300 text-gray-500">Inactive</span>
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </CardContent>

      <button onClick={() => setExpanded((e) => !e)}
        className="w-full flex items-center justify-center gap-1 py-2 mt-3 border-t text-xs text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors">
        {expanded ? "hide details" : "show details"}
        {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
      </button>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Form                                                                */
/* ------------------------------------------------------------------ */

function ProcessParamEditor({ value, onChange }: { value: Record<string, string>; onChange: (v: Record<string, string>) => void }) {
  const [newKey, setNewKey] = useState("");
  const addKey = () => {
    const key = newKey.trim().replace(/\s+/g, "_").toLowerCase();
    if (!key || value[key] !== undefined) return;
    onChange({ ...value, [key]: "" });
    setNewKey("");
  };
  return (
    <div className="space-y-3">
      <div>
        <p className="text-sm font-semibold text-foreground">Process Parameters</p>
        <p className="text-xs text-muted-foreground">Add machine-specific parameters (e.g. titanium_lote, temperature, etc).</p>
      </div>
      {Object.keys(value).length === 0 && <p className="text-xs text-muted-foreground">No parameters configured.</p>}
      <div className="space-y-2">
        {Object.entries(value).map(([key, val]) => (
          <div key={key} className="grid grid-cols-[1fr_2fr_auto] gap-2 items-center">
            <Input value={key} disabled className="h-8 text-xs" />
            <Input value={val} onChange={(e) => onChange({ ...value, [key]: e.target.value })} placeholder="Value" className="h-8 text-xs" />
            <Button type="button" variant="ghost" size="icon" className="h-8 w-8"
              onClick={() => { const next = { ...value }; delete next[key]; onChange(next); }}>
              <Trash2 className="w-3.5 h-3.5 text-destructive" />
            </Button>
          </div>
        ))}
      </div>
      <div className="flex gap-2">
        <Input value={newKey} onChange={(e) => setNewKey(e.target.value)} placeholder="New parameter name" className="h-8 text-xs"
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addKey(); } }} />
        <Button type="button" onClick={addKey} disabled={!newKey.trim()} size="sm" className="h-8"><Plus className="w-3.5 h-3.5 mr-1" /> Add</Button>
      </div>
    </div>
  );
}

function MachineForm({ initial, onSave, onCancel, saving, stations, operators }: {
  initial?: Form; onSave: (f: Form) => void; onCancel: () => void; saving: boolean; stations: string[]; operators: Operator[];
}) {
  const [form, setForm] = useState<Form>(initial ?? EMPTY_FORM);
  const set = <K extends keyof Form>(field: K, val: Form[K]) => setForm((f) => ({ ...f, [field]: val }));
  // a station that was deactivated stays selectable for the machine that already uses it
  const stationOptions = form.station && !stations.includes(form.station) ? [form.station, ...stations] : stations;
  const label = "text-xs text-muted-foreground";

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className={label}>Name <span className="text-destructive">*</span></label>
          <Input value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Machine name" className="h-9 text-sm" />
        </div>
        <div className="space-y-1">
          <label className={label}>Model <span className="text-destructive">*</span></label>
          <Input value={form.model} onChange={(e) => set("model", e.target.value)} placeholder="Model" className="h-9 text-sm" />
        </div>
        <div className="space-y-1">
          <label className={label}>Serial Number</label>
          <Input value={form.serial_number} onChange={(e) => set("serial_number", e.target.value)} placeholder="Serial number" className="h-9 text-sm" />
        </div>
        <div className="space-y-1">
          <label className={label}>Station</label>
          <Select value={form.station || undefined} onValueChange={(v) => set("station", v)}>
            <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="Select production station" /></SelectTrigger>
            <SelectContent>{stationOptions.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-1 sm:col-span-2">
          <label className={label}>Operator</label>
          <Select value={form.operator_id || undefined} onValueChange={(v) => set("operator_id", v)}>
            <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="Select operator" /></SelectTrigger>
            <SelectContent>
              {operators.map((o) => <SelectItem key={o.id} value={o.id}>{o.name}{o.department ? ` (${o.department})` : ""}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="flex flex-wrap gap-5 text-sm">
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={form.is_supervised} onChange={(e) => set("is_supervised", e.target.checked)} /> Supervised
        </label>
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={form.is_active} onChange={(e) => set("is_active", e.target.checked)} /> Active
        </label>
      </div>

      <div className="border rounded-lg p-4 space-y-3">
        <div>
          <p className="text-sm font-semibold text-foreground">Machine Configurations</p>
          <p className="text-xs text-muted-foreground">Informations regarding the functioning and usage of the machine.</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className={label}>Duration (hours)</label>
            <Input type="number" step="any" min="0" value={form.duration_hours} onChange={(e) => set("duration_hours", e.target.value)} placeholder="e.g. 2.5" className="h-9 text-sm" />
          </div>
          <div className="space-y-1">
            <label className={label}>Status <span className="text-destructive">*</span></label>
            <Select value={form.status || undefined} onValueChange={(v) => set("status", v)}>
              <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="Select status" /></SelectTrigger>
              <SelectContent>
                {Object.entries(MACHINE_STATUS).map(([key, cfg]) => <SelectItem key={key} value={key}>{cfg.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {/* TODO: no columns yet for maintenance dates: kept in the form, not saved */}
          <div className="space-y-1">
            <label className={label}>Last Maintenance</label>
            <Input type="date" disabled className="h-9 text-sm" title="Not available yet" />
          </div>
          <div className="space-y-1">
            <label className={label}>Next Maintenance</label>
            <Input type="date" disabled className="h-9 text-sm" title="Not available yet" />
          </div>
        </div>
      </div>

      <div className="border rounded-lg p-4">
        <ProcessParamEditor value={form.process_parameters} onChange={(pp) => set("process_parameters", pp)} />
      </div>

      <div className="space-y-1">
        <label className={label}>Notes</label>
        <textarea className="w-full border rounded-md p-2 text-sm resize-none h-20 bg-transparent focus:outline-none focus:ring-1 focus:ring-ring"
          value={form.description} onChange={(e) => set("description", e.target.value)} placeholder="Additional notes..." />
      </div>

      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel} disabled={saving}><X className="w-4 h-4 mr-1" /> Cancel</Button>
        <Button onClick={() => onSave(form)} disabled={saving || !form.name.trim() || !form.model.trim() || !form.status}>
          {saving ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Save className="w-4 h-4 mr-1" />} Save
        </Button>
      </div>
    </div>
  );
}
