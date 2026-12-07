"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Filter, Search } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { setTaskPriority } from "@/lib/actions/order-tasks";
import { useAct } from "@/components/orders/detail/shared";
import type { WorkPlanData, WPTask } from "@/lib/queries/work-plan";
import { FILTER_TRIGGER } from "./TaskBoard";

/** Task Tracking tab (Base44 TaskTrackingBoard): every active task in its phase / station column. */

const COLUMNS = [
  { key: "ordering", label: "Ordering", colClass: "bg-blue-50 border-blue-300" },
  { key: "designing", label: "Designing", colClass: "bg-[#E7F7E1] border-[#9ED08A]" },
  { key: "doctor", label: "Doctor", colClass: "bg-[#E7F7E1] border-[#9ED08A]" },
  { key: "printing", label: "Printing", colClass: "bg-[#E8F2F4] border-[#8DC0C9]" },
  { key: "milling", label: "Milling", colClass: "bg-[#E8F2F4] border-[#8DC0C9]" },
  { key: "lab", label: "Lab", colClass: "bg-[#E8F2F4] border-[#8DC0C9]" },
  { key: "clean_room", label: "Clean Room", colClass: "bg-[#E8F2F4] border-[#8DC0C9]" },
  { key: "production_unassigned", label: "Unassigned", colClass: "bg-[#E8F2F4] border-[#8DC0C9]" },
  { key: "delivery", label: "Delivery", colClass: "bg-purple-50 border-purple-300" },
  { key: "closing", label: "Closing", colClass: "bg-[#FDF3ED] border-amber-300" },
];
const KNOWN_STATIONS = ["printing", "milling", "lab", "clean_room"];
const STATUS_LABELS: Record<string, string> = { pending: "Pending", in_progress: "In Progress", paused: "Paused" };
const PRIORITY_OPTIONS = ["low", "medium", "high", "urgent", "critical"] as const;
const PRIORITY_CONFIG: Record<string, { label: string; className: string }> = {
  low: { label: "Very low", className: "bg-blue-300" },
  medium: { label: "Low", className: "bg-green-500" },
  high: { label: "Medium", className: "bg-[#FFFF66]" },
  urgent: { label: "High", className: "bg-orange-300" },
  critical: { label: "Urgent", className: "bg-red-500" },
  none: { label: "None", className: "bg-gray-500" },
};

function columnOf(t: WPTask) {
  const phase = (t.phase ?? "").toLowerCase();
  if (phase === "production") {
    const station = t.station?.trim().toLowerCase().replace(/\s+/g, "_") ?? null;
    return station && KNOWN_STATIONS.includes(station) ? station : "production_unassigned";
  }
  if (phase === "designing" && t.department === "doctor") return "doctor";
  return phase;
}

export function TaskTracking({ data }: { data: WorkPlanData }) {
  const { me, tasks, orders } = data;
  const { act } = useAct();
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterColumn, setFilterColumn] = useState("all");
  const [priorityMenu, setPriorityMenu] = useState<string | null>(null);
  const orderById = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);

  const filtered = useMemo(() => tasks.filter((t) => {
    const o = orderById.get(t.order_id);
    if (!o) return false;
    const q = search.toLowerCase();
    const matchSearch = !q || (t.title_pt ?? "").toLowerCase().includes(q) || o.lote.toLowerCase().includes(q)
      || String(o.number ?? "").includes(q) || o.product_name.toLowerCase().includes(q) || (o.patient_name ?? "").toLowerCase().includes(q);
    return matchSearch && (filterStatus === "all" || t.status === filterStatus) && (filterColumn === "all" || columnOf(t) === filterColumn);
  }), [tasks, orderById, search, filterStatus, filterColumn]);

  const gridTemplate = { gridTemplateColumns: `repeat(${COLUMNS.length}, minmax(160px, 1fr))` };
  const canEdit = (t: WPTask) => me.role === "supervisor" || ["Sales and Client Support", "Logistics"].includes(me.department ?? "")
    || (!!t.department && t.department === me.department);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input placeholder="Search tasks, orders, patients..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10" />
        </div>
        <div className="flex items-center gap-2">
          <Filter className="w-4 h-4 text-muted-foreground flex-shrink-0" />
          <Select value={filterColumn} onValueChange={setFilterColumn}>
            <SelectTrigger className={FILTER_TRIGGER}><SelectValue placeholder="All" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Phases</SelectItem>
              {COLUMNS.map((c) => <SelectItem key={c.key} value={c.key}>{c.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center gap-2">
          <Filter className="w-4 h-4 text-muted-foreground flex-shrink-0" />
          <Select value={filterStatus} onValueChange={setFilterStatus}>
            <SelectTrigger className={FILTER_TRIGGER}><SelectValue placeholder="All statuses" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="in_progress">In Progress</SelectItem>
              <SelectItem value="paused">Paused</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <Card className="p-12 text-center text-muted-foreground">No active tasks.</Card>
      ) : (
        <div className="rounded-xl border border-slate-200 overflow-x-auto">
          <div className="grid gap-4 px-4 pt-4" style={gridTemplate}>
            {COLUMNS.map((c) => (
              <div key={c.key} className={`flex items-center justify-center gap-2 rounded-lg border ${c.colClass} py-2`}>
                <h3 className="font-semibold text-xs">{c.label}</h3>
              </div>
            ))}
          </div>
          <div className="px-4 pb-4">
            <div className="grid gap-4 pt-3" style={gridTemplate}>
              {COLUMNS.map((c) => (
                <div key={c.key} className="space-y-2">
                  {filtered.filter((t) => columnOf(t) === c.key).map((t) => {
                    const o = orderById.get(t.order_id)!;
                    const working = t.status === "in_progress" || t.status === "paused";
                    const pc = PRIORITY_CONFIG[t.priority ?? "none"] ?? PRIORITY_CONFIG.none;
                    const editable = canEdit(t);
                    return (
                      <Link key={t.id} href={`/orders/${t.order_id}?task=${t.id}`} className="block">
                        <div className="bg-white rounded-lg border p-3 shadow-sm hover:shadow-md transition-shadow text-center space-y-0.5 border-slate-200">
                          <p className="relative text-xs font-bold text-foreground">
                            {o.lote}
                            <button type="button" className="inline-flex items-center justify-center mt-1" disabled={!editable}
                              title={`${pc.label}${editable ? " - Click to change priority" : ""}`}
                              onClick={(e) => { e.preventDefault(); e.stopPropagation(); setPriorityMenu(priorityMenu === t.id ? null : t.id); }}>
                              <span className={`w-2 h-2 rounded-full ${pc.className} inline-block flex-shrink-0 ml-2`} />
                            </button>
                            {priorityMenu === t.id && (
                              <span className="absolute top-full right-0 mt-1 z-50 flex items-center gap-1 rounded-md border bg-white p-1 shadow-md"
                                onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}>
                                {PRIORITY_OPTIONS.map((p) => (
                                  <button key={p} type="button" title={PRIORITY_CONFIG[p].label} className="flex items-center justify-center p-1 rounded hover:bg-slate-100"
                                    onClick={async (e) => {
                                      e.preventDefault(); e.stopPropagation();
                                      setPriorityMenu(null);
                                      await act(() => setTaskPriority(t.id, p));
                                    }}>
                                    <span className={`w-2.5 h-2.5 rounded-full ${PRIORITY_CONFIG[p].className}`} />
                                  </button>
                                ))}
                              </span>
                            )}
                          </p>
                          <span className={`inline-block mt-1 text-[9px] px-1.5 py-0.5 rounded-full font-medium ${working ? "text-amber-700 bg-amber-100" : "bg-gray-100 text-gray-500"}`}>
                            {STATUS_LABELS[t.status]}
                          </span>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
