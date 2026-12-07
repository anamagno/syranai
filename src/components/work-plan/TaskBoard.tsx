"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Building2, Calendar, Clock, Dot, Factory, Filter, Pause, Play, Search, TriangleAlert, User } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { acceptTask, pauseTask, releaseTask, resumeTask, setSubtaskChecked, setSubtaskInput } from "@/lib/actions/order-tasks";
import { TaskNotifyButton } from "@/components/orders/detail/comms/TaskNotifyButton";
import { fmtShort, titleOf, useAct } from "@/components/orders/detail/shared";
import type { WorkPlanData, WPOrder, WPSubtask, WPTask } from "@/lib/queries/work-plan";

/** Task Board tab (Base44 KanbanBoardTab + EmployeeKanbanBoardTab + KanbanColumn + TaskCard). */

type Me = WorkPlanData["me"];
type Status = "pending" | "in_progress" | "paused";
type View = "employee" | "supervisor";

export const FILTER_TRIGGER = "bg-transparent text-slate-500 h-9 text-sm w-44";

const COLUMN_STYLES: Record<Status, { label: string; color: string; badge: string }> = {
  pending: { label: "Pending", color: "bg-slate-100 border-slate-300", badge: "bg-slate-200 text-slate-700 hover:bg-slate-200" },
  in_progress: { label: "In Progress", color: "bg-blue-50 border-blue-200", badge: "bg-blue-200 text-blue-800 hover:bg-blue-200" },
  paused: { label: "Paused", color: "bg-blue-50 border-blue-200", badge: "bg-blue-200 text-blue-800 hover:bg-blue-200" },
};

const PHASES = [
  { key: "ordering", label: "Ordering", activeBg: "bg-blue-50", activeBorder: "border-blue-300", activeText: "text-[#215F9A]", activeDot: "bg-[#215F9A]" },
  { key: "designing", label: "Designing", activeBg: "bg-[#E7F7E1]", activeBorder: "border-[#9ED08A]", activeText: "text-[#3B7D23]", activeDot: "bg-[#3B7D23]" },
  { key: "delivery", label: "Delivery", activeBg: "bg-purple-50", activeBorder: "border-purple-300", activeText: "text-[#7030A0]", activeDot: "bg-[#7030A0]" },
  { key: "production", label: "Production", activeBg: "bg-[#E8F2F4]", activeBorder: "border-[#8DC0C9]", activeText: "text-[#417D87]", activeDot: "bg-[#417D87]" },
  { key: "closing", label: "Closing", activeBg: "bg-[#FDF3ED]", activeBorder: "border-amber-300", activeText: "text-amber-700", activeDot: "bg-amber-700" },
];

const PHASE_BADGE: Record<string, { label: string; className: string }> = {
  ordering: { label: "Ordering", className: "bg-blue-50 text-[#215F9A] border-blue-300" },
  designing: { label: "Designing", className: "bg-[#E7F7E1] text-[#3B7D23] border-[#9ED08A]" },
  delivery: { label: "Delivery", className: "bg-purple-50 text-[#7030A0] border-purple-300" },
  production: { label: "Production", className: "bg-[#E8F2F4] text-[#417D87] border-[#8DC0C9]" },
  closing: { label: "Closing", className: "bg-[#FDF3ED] text-amber-700 border-[#E19E71]" },
};

const SORT_PENDING = [
  { label: "Date (Newest first)", value: "pending_desc" }, { label: "Date (Oldest first)", value: "pending_asc" },
  { label: "Completion date (Newest first)", value: "completion_desc" }, { label: "Completion date (Oldest first)", value: "completion_asc" },
];
const SORT_STARTED = [
  { label: "Date (Newest first)", value: "started_desc" }, { label: "Date (Oldest first)", value: "started_asc" },
  { label: "Completion date (Newest first)", value: "completion_desc" }, { label: "Completion date (Oldest first)", value: "completion_asc" },
];

export const hasSupervisorPermissions = (me: Me) =>
  me.role === "supervisor" || ["Logistics", "Sales and Client Support"].includes(me.department ?? "");

const formatMinutes = (mins: number) => {
  const h = Math.floor(mins / 60), m = mins % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
};

export function pausedMinutesOf(t: WPTask, now: number) {
  let total = 0;
  for (const p of t.pauses) {
    const at = p.paused_at ? new Date(p.paused_at).getTime() : NaN;
    if (Number.isNaN(at)) continue;
    const end = p.resumed_at ? new Date(p.resumed_at).getTime() : now;
    if (Number.isNaN(end)) continue;
    total += Math.max(0, Math.floor((end - at) / 60000));
  }
  return total;
}

/** Search + urgency, same for both views. */
function matches(t: WPTask, o: WPOrder | undefined, search: string, urgency: string) {
  const q = search.toLowerCase();
  const matchSearch = !q || (t.title_pt ?? "").toLowerCase().includes(q) || (t.title_en ?? "").toLowerCase().includes(q)
    || (o?.lote ?? "").toLowerCase().includes(q) || (o?.product_name ?? "").toLowerCase().includes(q);
  const urgent = o?.priority === "urgent";
  const matchUrgency = urgency === "all" || (urgency === "urgent" && urgent) || (urgency === "non-urgent" && !urgent);
  return matchSearch && matchUrgency;
}

const bySeq = (a: WPTask, b: WPTask) => (a.sequence_order || 0) - (b.sequence_order || 0);

export function TaskBoard({ data }: { data: WorkPlanData }) {
  const { me, tasks, orders, subtasks, employees } = data;
  const supPerms = hasSupervisorPermissions(me);
  const [employeeVision, setEmployeeVision] = useState(true);
  const [search, setSearch] = useState("");
  const [filterUrgency, setFilterUrgency] = useState("all");
  const [filterDept, setFilterDept] = useState("all");
  const [filterEmp, setFilterEmp] = useState("all");

  const orderById = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);
  const subsByTask = useMemo(() => {
    const m = new Map<string, WPSubtask[]>();
    for (const s of subtasks) { if (!m.has(s.task_id)) m.set(s.task_id, []); m.get(s.task_id)!.push(s); }
    return m;
  }, [subtasks]);
  const departments = useMemo(() => [...new Set(tasks.map((t) => t.department).filter((d): d is string => !!d))], [tasks]);

  const employeeView = !supPerms || employeeVision;
  const view: View = employeeView ? "employee" : "supervisor";

  // ---- employee view: pending of my department (or assigned to me) + my tasks
  const visible = useMemo(() => {
    if (!employeeView) return tasks.filter((t) => orderById.has(t.order_id));
    return tasks.filter((t) => {
      if (t.status === "pending") return t.employee_id ? t.employee_id === me.id : t.department === me.department;
      return t.employee_id === me.id;
    });
  }, [employeeView, tasks, me, orderById]);

  const filtered = useMemo(() => visible.filter((t) => {
    const o = orderById.get(t.order_id);
    if (!employeeView && !o) return false;
    if (!matches(t, o, search, filterUrgency)) return false;
    if (employeeView) return true;
    const matchDept = filterDept === "all" || t.department === filterDept;
    const matchEmp = filterEmp === "all" || (() => {
      const emp = employees.find((e) => e.id === filterEmp);
      if (!emp) return false;
      if (t.status === "pending") return t.department === emp.department || t.employee_id === emp.id;
      return t.employee_id === emp.id;
    })();
    return matchDept && matchEmp;
  }), [visible, orderById, search, filterUrgency, employeeView, filterDept, filterEmp, employees]);

  const byStatus = (status: Status) => filtered.filter((t) => t.status === status).sort(bySeq);

  const col = (status: Status) => (
    <KanbanColumn status={status} tasks={byStatus(status)} orderById={orderById} subsByTask={subsByTask} me={me} view={view} />
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input placeholder="Search tasks, orders, products..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10" />
        </div>

        {!employeeView && employees.length > 0 && (
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-muted-foreground flex-shrink-0" />
            <Select value={filterEmp} onValueChange={(v) => { setFilterEmp(v); setFilterDept("all"); }}>
              <SelectTrigger className={FILTER_TRIGGER}><SelectValue placeholder="All employees" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Employees</SelectItem>
                {employees.map((e) => <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}
        {!employeeView && departments.length > 0 && (
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-muted-foreground flex-shrink-0" />
            <Select value={filterDept} onValueChange={(v) => { setFilterDept(v); setFilterEmp("all"); }}>
              <SelectTrigger className={FILTER_TRIGGER}><SelectValue placeholder="All departments" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Departments</SelectItem>
                {departments.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}

        <div className="flex items-center gap-2">
          <TriangleAlert className="w-4 h-4 text-muted-foreground flex-shrink-0" />
          <Select value={filterUrgency} onValueChange={setFilterUrgency}>
            <SelectTrigger className={FILTER_TRIGGER}><SelectValue placeholder="All tasks" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All tasks</SelectItem>
              <SelectItem value="urgent">Urgent tasks</SelectItem>
              <SelectItem value="non-urgent">Non-urgent tasks</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {supPerms && (
          <div className="ml-auto">
            <Button className="text-sm" onClick={() => setEmployeeVision(!employeeView)}>
              {employeeView ? "Go to Geral View" : "Go to Employee View"}
            </Button>
          </div>
        )}
      </div>

      {visible.length === 0 ? (
        <Card className="p-12 text-center text-muted-foreground">No tasks available.</Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {col("pending")}
          <div className="flex flex-col gap-5">
            {byStatus("paused").length > 0 && col("paused")}
            {col("in_progress")}
          </div>
        </div>
      )}
    </div>
  );
}

function KanbanColumn({ status, tasks, orderById, subsByTask, me, view }: {
  status: Status; tasks: WPTask[]; orderById: Map<string, WPOrder>; subsByTask: Map<string, WPSubtask[]>; me: Me; view: View;
}) {
  const style = COLUMN_STYLES[status];
  const [phases, setPhases] = useState<string[]>([]);
  const [sortBy, setSortBy] = useState(status === "pending" ? "pending_desc" : "started_desc");
  const toggle = (k: string) => setPhases((p) => (k === "all" ? [] : p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));

  const shown = phases.length ? tasks.filter((t) => phases.includes(t.phase ?? "")) : tasks;
  const ts = (v: string | null | undefined) => (v ? new Date(v).getTime() : 0);
  const sorted = [...shown].sort((a, b) => {
    const oa = orderById.get(a.order_id), ob = orderById.get(b.order_id);
    switch (sortBy) {
      case "pending_asc": return ts(a.pending_at) - ts(b.pending_at);
      case "pending_desc": return ts(b.pending_at) - ts(a.pending_at);
      case "started_asc": return ts(a.started_at) - ts(b.started_at);
      case "started_desc": return ts(b.started_at) - ts(a.started_at);
      case "completion_asc": return ts(oa?.expected_completion_date) - ts(ob?.expected_completion_date);
      case "completion_desc": return ts(ob?.expected_completion_date) - ts(oa?.expected_completion_date);
      default: return 0;
    }
  });

  return (
    <div className={`flex flex-col rounded-xl border ${style.color} min-h-[400px] w-full`}>
      <div className="flex flex-col px-4 py-3 border-b border-inherit">
        <div className="flex items-center justify-between mb-2">
          <h3 className="font-semibold text-sm">{style.label}</h3>
          <Badge className={`${style.badge} text-xs font-semibold border-0`}>{tasks.length}</Badge>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 px-4 py-2 text-xs">
        <button className={`px-2 py-1 rounded-md border ${phases.length === 0 ? "bg-gray-200 border-gray-400 text-gray-800" : "bg-transparent border-gray-300 text-gray-500"}`}
          onClick={() => toggle("all")}>All</button>
        {PHASES.map((p) => {
          const on = phases.includes(p.key);
          return (
            <button key={p.key} onClick={() => toggle(p.key)}
              className={`px-2 py-1 rounded-md border flex items-center gap-1 ${on ? `${p.activeBg} ${p.activeBorder} ${p.activeText}` : "bg-transparent border-gray-300 text-gray-500"}`}>
              <span className={`w-2 h-2 rounded-full ${on ? p.activeDot : "bg-gray-400"}`} />{p.label}
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-2 px-4 py-2 border-b border-inherit text-xs">
        <span className="text-slate-500 font-medium">Order by:</span>
        <Select value={sortBy} onValueChange={setSortBy}>
          <SelectTrigger className="bg-transparent text-slate-500 h-7 text-xs w-60"><SelectValue placeholder="Select order..." /></SelectTrigger>
          <SelectContent>
            {(status === "pending" ? SORT_PENDING : SORT_STARTED).map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <div className="flex-1 p-3 space-y-3">
        {sorted.map((t) => (
          <TaskCard key={t.id} task={t} order={orderById.get(t.order_id)} subtasks={subsByTask.get(t.id) ?? []} me={me} view={view} />
        ))}
        {sorted.length === 0 && <div className="text-xs text-muted-foreground text-center py-8 opacity-60">No tasks</div>}
      </div>
    </div>
  );
}

function TaskCard({ task, order, subtasks, me, view }: { task: WPTask; order: WPOrder | undefined; subtasks: WPSubtask[]; me: Me; view: View }) {
  const { act, busy } = useAct();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(i); }, []);
  const [animating, setAnimating] = useState<string | null>(null);

  const totalMinutes = (task.duration_hours || 0) * 60;
  const pendingMinutes = task.pending_at ? Math.floor((now - new Date(task.pending_at).getTime()) / 60000) : 0;
  const isLongPending = task.status === "pending" && totalMinutes > 0 && pendingMinutes >= totalMinutes * 0.8;
  const pausedMinutes = pausedMinutesOf(task, now);
  const lastPause = task.pauses.at(-1) ?? null;
  const hasExceededPause = task.status === "paused" && pausedMinutes >= 120 * 60;
  const elapsed = task.started_at ? Math.floor((now - new Date(task.started_at).getTime()) / 60000) : 0;
  const workingMinutes = Math.max(0, elapsed - pausedMinutes);
  const isOverdue = task.status === "in_progress" && totalMinutes > 0 && workingMinutes > totalMinutes && !task.employee_completed_at;

  const machineRunning = !!task.machine_model && task.machine_status === "running";
  const machineTotalMs = (task.machine_duration_hours || 0) * 3600 * 1000;
  const machineStart = task.machine_started_at ? new Date(task.machine_started_at).getTime() : null;
  const machineRemaining = Math.ceil((machineStart ? Math.max(machineTotalMs - (now - machineStart), 0) : machineTotalMs) / 60000);

  const sorted = [...subtasks].sort((a, b) => a.sequence_order - b.sequence_order);
  const done = subtasks.filter((s) => s.is_checked).length;
  const next = sorted.find((s) => !s.is_checked);
  const allDone = subtasks.length > 0 && subtasks.every((s) => s.is_checked);
  const supPerms = hasSupervisorPermissions(me);
  const taskUrl = `/orders/${task.order_id}?task=${task.id}`;
  const stop = (e: React.MouseEvent) => { e.stopPropagation(); e.preventDefault(); };

  // the box turns blue for 6 s before saving (same as Base44)
  const check = (e: React.MouseEvent, s: WPSubtask) => {
    stop(e);
    if (s.is_checked || animating) return;
    setAnimating(s.id);
    setTimeout(async () => { await act(() => setSubtaskChecked(s.id, true)); setAnimating(null); }, 6000);
  };

  const phase = task.phase ? PHASE_BADGE[task.phase] : null;

  return (
    <Card className="py-0 gap-0 transition-all select-none cursor-default hover:shadow-md hover:-translate-y-[1px]">
      <CardContent className="p-3 space-y-2">
        {order && (
          <Link href={`/orders/${task.order_id}`} className="text-primary hover:underline font-medium text-sm">
            {order.lote}{order.product_name ? ` - ${order.product_name}` : ""}
            {order.priority === "urgent" && <span className="bg-red-500 mx-2 rounded-full w-2.5 h-2.5 inline-block flex-shrink-0" title="Urgent" />}
          </Link>
        )}
        <div className="border-t border-border my-1" />

        <div className="space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap min-w-0">
              <Link href={taskUrl} className="font-medium text-sm leading-snug hover:underline">{titleOf(task, me.lang)}</Link>
              {phase && <Badge variant="outline" className={`text-[10px] px-1.5 py-0 ${phase.className}`}>{phase.label}</Badge>}
            </div>
            {task.priority === "urgent" && <Dot className="w-5 h-5 text-red-600 flex-shrink-0" fill="currentColor" />}
          </div>

          {subtasks.length > 0 && (
            <div className="text-xs text-muted-foreground flex items-center gap-2">
              {task.status === "pending" ? (
                <span className="italic text-xs text-muted-foreground leading-snug">Start task to view the subtasks</span>
              ) : next ? (
                <div className="text-xs text-muted-foreground flex items-center gap-2">
                  {me.id === task.employee_id && task.status === "in_progress" && (
                    <span onClick={(e) => check(e, next)}
                      className={`group/cb w-3 h-3 border rounded-sm flex items-center justify-center text-[9px] cursor-pointer transition-colors duration-200 hover:bg-primary hover:border-primary hover:text-white ${animating === next.id ? "bg-blue-400 border-blue-400 text-white animate-pulse" : ""}`}>
                      {animating === next.id ? "✓" : <span className="opacity-0 group-hover/cb:opacity-100 text-white">✓</span>}
                    </span>
                  )}
                  <span className="text-xs break-words whitespace-normal leading-snug">
                    {next.sequence_order}. {titleOf(next, me.lang)}
                    {next.is_auto_generated ? <span className="italic opacity-70"> (auto generated)</span> : ` (${done}/${subtasks.length})`}
                  </span>
                  {next.has_input && (
                    <input type="text" key={`${next.id}-${next.input_value ?? ""}`} defaultValue={next.input_value ?? ""}
                      onBlur={(e) => { if (e.target.value !== (next.input_value ?? "")) act(() => setSubtaskInput(next.id, e.target.value)); }}
                      placeholder={next.input_label || (next.input_required ? "Required..." : "Optional...")}
                      className="text-xs px-1.5 py-0.5 border rounded bg-transparent focus:outline-none focus:ring-1 focus:ring-primary w-32" />
                  )}
                  {next.input_required && !next.input_value && <span className="ml-1 text-destructive">*</span>}
                </div>
              ) : allDone && (
                <div className="flex items-center gap-2 text-xs text-green-600 w-full"><span>✔ All subtasks completed</span></div>
              )}
            </div>
          )}

          {machineRunning && (
            <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full border border-black text-gray-700">
              <Factory className="w-2.5 h-2.5" />{task.machine_name || task.machine_model} · {formatMinutes(machineRemaining)} left
            </span>
          )}

          <div className="flex items-center justify-between text-xs">
            {task.status === "pending" && task.pending_at && (
              <span className={`flex items-center gap-2 ${isLongPending ? "text-amber-500 font-medium" : "text-muted-foreground"}`}>
                <span className="flex items-center gap-1"><Calendar className="w-3 h-3" />{fmtShort(task.pending_at)}</span>
                {isLongPending && " ⚠"}
              </span>
            )}
            {task.status === "paused" && lastPause && (
              <span className={`flex items-center gap-2 ${hasExceededPause ? "text-destructive font-medium" : "text-muted-foreground"}`}>
                <span className="flex items-center gap-1"><Calendar className="w-3 h-3" />{fmtShort(lastPause.paused_at)}</span>
                <span>|</span>
                <span className="flex items-center gap-1"><Clock className="w-3 h-3" />{formatMinutes(pausedMinutes)} / 120h</span>
                {hasExceededPause && " ⚠"}
              </span>
            )}
            {task.status === "in_progress" && task.started_at && (
              <span className={`flex items-center gap-2 ${isOverdue ? "text-destructive font-medium" : "text-muted-foreground"}`}>
                <span className="flex items-center gap-1"><Calendar className="w-3 h-3" />{fmtShort(task.started_at)}</span>
                <span>|</span>
                <span className="flex items-center gap-1"><Clock className="w-3 h-3" />{formatMinutes(workingMinutes)} / {task.duration_hours}h</span>
                {isOverdue && " ⚠"}
              </span>
            )}
            {task.department && (
              <Badge variant="outline" className="text-[10px] gap-1 px-1.5"><Building2 className="w-2.5 h-2.5" />{task.department}</Badge>
            )}
          </div>
        </div>

        <div className="pt-1 flex items-center gap-2 border-t border-border">
          {supPerms && !allDone && view === "supervisor" && (
            <div className="flex justify-center w-full"><TaskNotifyButton taskId={task.id} assigned={!!task.employee_id} label="Send Alert" /></div>
          )}
          {view === "employee" && task.status === "pending" && (
            <div className="flex justify-center w-full mt-2">
              <Button size="sm" className="gap-1 h-7 px-2 text-xs" disabled={busy} onClick={(e) => { stop(e); act(() => acceptTask(task.id)); }}>
                <Play className="w-3 h-3" /> Start
              </Button>
            </div>
          )}
          {view === "employee" && task.status === "in_progress" && (
            <div className="flex justify-center w-full mt-2">
              <Button size="sm" className="gap-1 h-7 px-2 text-xs" disabled={busy} onClick={(e) => { stop(e); act(() => pauseTask(task.id, null)); }}>
                <Pause className="w-3 h-3" /> Pause
              </Button>
            </div>
          )}
          {view === "employee" && task.status === "paused" && (
            <div className="flex justify-center w-full mt-2">
              <Button size="sm" className="gap-1 h-7 px-2 text-xs" disabled={busy} onClick={(e) => { stop(e); act(() => resumeTask(task.id)); }}>
                <Play className="w-3 h-3" /> Resume
              </Button>
            </div>
          )}
          {allDone && (
            <div className="flex justify-center w-full mt-2">
              <Button size="sm" variant="outline" disabled={busy} onClick={(e) => { stop(e); act(() => releaseTask(task.id)); }}
                className="border-green-600 text-green-600 gap-1 h-7 px-2 text-xs hover:bg-green-50 hover:text-green-700">
                <ArrowRight className="w-3 h-3 stroke-[3]" />Release next Task
              </Button>
            </div>
          )}
          {task.employeeName && (
            <div className="flex items-center gap-1.5 ml-auto">
              <div className="w-4 h-4 rounded-full bg-primary/20 flex items-center justify-center text-primary flex-shrink-0"><User className="w-3 h-3" /></div>
              <span className="text-xs text-foreground truncate">{task.employeeName}</span>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
