"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { WorkPlanData, WPTask } from "@/lib/queries/work-plan";

/** Workload tab (Base44 Workload): hours waiting / in progress / overdue per employee. */

function formatHours(hours: number) {
  if (!hours || hours <= 0) return "0h";
  const h = Math.floor(hours), m = Math.round((hours - h) * 60);
  if (h === 0) return `${m}min`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}min`;
}

const pausedHours = (t: WPTask, now: number) => {
  let ms = 0;
  for (const p of t.pauses) {
    const at = p.paused_at ? new Date(p.paused_at).getTime() : NaN;
    if (Number.isNaN(at)) continue;
    const end = p.resumed_at ? new Date(p.resumed_at).getTime() : now;
    if (!Number.isNaN(end)) ms += Math.max(0, end - at);
  }
  return ms / 3600000;
};

type Field = "department" | "totalWorkload" | "pendingWorkload" | "progressWorkload" | "progressOverdue";

export function Workload({ data }: { data: WorkPlanData }) {
  const { tasks, employees } = data;
  const [sortBy, setSortBy] = useState<Field | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  const rows = useMemo(() => {
    const now = Date.now();
    const worked = (t: WPTask) => (t.started_at ? Math.max(0, (now - new Date(t.started_at).getTime()) / 3600000 - pausedHours(t, now)) : 0);
    return employees.map((emp) => {
      const pending = tasks.filter((t) => t.status === "pending" && t.department === emp.department);
      const pendingWorkload = pending.reduce((s, t) => s + (t.duration_hours || 0), 0);
      const progress = tasks.filter((t) => t.status === "in_progress" && t.employee_id === emp.id && !t.employee_completed_at);
      const progressWorkload = progress.reduce((s, t) => s + (t.duration_hours || 0), 0);
      const progressWorkingHours = progress.reduce((s, t) => s + worked(t), 0);
      const overdue = progress.filter((t) => t.started_at && worked(t) > t.duration_hours);
      return {
        emp,
        totalWorkload: pendingWorkload + Math.max(progressWorkload - progressWorkingHours, 0),
        pendingWorkload, pendingCount: pending.length,
        progressWorkload, progressCount: progress.length, progressWorkingHours,
        overdueCount: overdue.length,
        progressOverdue: progressWorkingHours > progressWorkload ? progressWorkingHours - progressWorkload : 0,
      };
    });
  }, [employees, tasks]);

  const sorted = useMemo(() => {
    if (!sortBy) return rows;
    return [...rows].sort((a, b) => {
      if (sortBy === "department") {
        const x = a.emp.department ?? "", y = b.emp.department ?? "";
        return sortDir === "asc" ? x.localeCompare(y) : y.localeCompare(x);
      }
      return sortDir === "asc" ? a[sortBy] - b[sortBy] : b[sortBy] - a[sortBy];
    });
  }, [rows, sortBy, sortDir]);

  const top3 = useMemo(() => new Set([...rows].sort((a, b) => b.totalWorkload - a.totalWorkload).slice(0, 3).map((r) => r.emp.id)), [rows]);
  const plural = (n: number) => `${n} task${n !== 1 ? "s" : ""}`;

  const Sort = ({ field }: { field: Field }) => (
    <div className="flex flex-col ml-2">
      <button onClick={() => { setSortBy(field); setSortDir("asc"); }} className="hover:text-primary"><ChevronUp className="w-3 h-3" /></button>
      <button onClick={() => { setSortBy(field); setSortDir("desc"); }} className="hover:text-primary"><ChevronDown className="w-3 h-3" /></button>
    </div>
  );
  const Th = ({ label, field, w, left }: { label: string; field: Field; w: string; left?: boolean }) => (
    <th className={`${left ? "text-left" : "text-center"} text-sm font-semibold text-foreground py-3 px-4 ${w}`}>
      <div className={`flex items-center ${left ? "" : "justify-center"}`}>{label}<Sort field={field} /></div>
    </th>
  );

  return (
    <div className="p-4">
      <table className="w-full">
        <thead>
          <tr className="border-b border-border">
            <Th label="Employees" field="department" w="w-[30%]" left />
            <Th label="Total workload" field="totalWorkload" w="w-[17%]" />
            <Th label="Pending Tasks" field="pendingWorkload" w="w-[17%]" />
            <Th label="In progress Tasks" field="progressWorkload" w="w-[18%]" />
            <Th label="Overdue Tasks" field="progressOverdue" w="w-[18%]" />
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.emp.id} className={`border-b border-border last:border-0 ${top3.has(r.emp.id) ? "bg-primary/10" : "bg-white"}`}>
              <td className="py-4 px-4">
                <div className="flex items-center gap-2">
                  <span className="text-sm text-foreground">{r.emp.name}</span>
                  {r.emp.department && <Badge variant="outline" className="text-xs bg-primary/10 font-normal">{r.emp.department}</Badge>}
                </div>
              </td>
              <td className="py-4 px-4 text-center"><span className="text-sm font-bold text-foreground">{formatHours(r.totalWorkload)}</span></td>
              <td className="py-4 px-4 text-center">
                <span className="text-sm text-foreground">{r.pendingCount === 0 ? "0" : `${formatHours(r.pendingWorkload)} (${plural(r.pendingCount)})`}</span>
              </td>
              <td className="py-4 px-4 text-center">
                <span className="text-sm text-foreground">
                  {r.progressCount === 0 ? "0" : `${formatHours(r.progressWorkingHours)}/${formatHours(r.progressWorkload)} (${plural(r.progressCount)})`}
                </span>
              </td>
              <td className="py-4 px-4 text-center">
                <span className={`text-sm ${r.overdueCount > 0 ? "text-destructive" : "text-foreground"}`}>
                  {r.overdueCount === 0 ? "0" : `${formatHours(r.progressOverdue)} (${plural(r.overdueCount)})`}
                </span>
              </td>
            </tr>
          ))}
          {sorted.length === 0 && <tr><td colSpan={5} className="py-8 text-center text-sm text-muted-foreground">No employees found.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
