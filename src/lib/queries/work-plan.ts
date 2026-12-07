import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { isIT } from "@/lib/orders/permissions";
import type { Profile } from "@/lib/auth/roles";

/**
 * Work Plan (Base44 WorkTimelines): the released tasks (pending / in progress / paused) of every order,
 * with their subtasks and orders. Test orders only for IT.
 */

export type WPSubtask = {
  id: string; task_id: string; title_pt: string; title_en: string; sequence_order: number;
  is_checked: boolean; has_input: boolean; input_label: string | null; input_value: string | null;
  input_required: boolean; is_auto_generated: boolean;
};
export type WPPause = { paused_at: string; resumed_at?: string | null };
export type WPTask = {
  id: string; order_id: string; title_pt: string | null; title_en: string | null;
  phase: string | null; department: string | null; station: string | null;
  status: "pending" | "in_progress" | "paused"; sequence_order: number; duration_hours: number;
  pending_at: string | null; started_at: string | null; employee_id: string | null; employeeName: string | null;
  employee_completed_at: string | null; pauses: WPPause[]; priority: string | null;
  machine_model: string | null; machine_name: string | null; machine_status: string | null;
  machine_started_at: string | null; machine_duration_hours: number | null;
};
export type WPOrder = {
  id: string; lote: string; number: number | null; product_name: string; patient_name: string | null;
  priority: string | null; expected_completion_date: string | null;
};
export type WPEmployee = { id: string; name: string; department: string | null };
export type WorkPlanData = {
  me: { id: string; role: string; department: string | null; lang: "pt" | "en" };
  orders: WPOrder[];
  tasks: WPTask[];
  subtasks: WPSubtask[];
  employees: WPEmployee[];
};

export async function loadWorkPlan(me: Profile): Promise<WorkPlanData> {
  const admin = createAdminClient();
  const { data: rows, error } = await admin.from("order_tasks")
    .select(`id, order_id, title_pt, title_en, phase, department, station, status, sequence_order, duration_hours,
      pending_at, started_at, employee_id, employee_completed_at, pauses, priority,
      machine_model, machine_status, machine_started_at, machine_duration_hours,
      machine:machines ( name ),
      order:orders!inner ( id, lote, number, patient_name, priority, expected_completion_date, is_test, product:products ( name ) )`)
    .eq("workflow_started", true).in("status", ["pending", "in_progress", "paused"])
    .limit(5000);
  if (error) throw new Error(`Work Plan (tasks): ${error.message}`);

  const seeTests = isIT(me);
  const orders = new Map<string, WPOrder>();
  const tasks: WPTask[] = [];
  for (const r of rows ?? []) {
    const o = r.order as unknown as { id: string; lote: string; number: number | null; patient_name: string | null; priority: string | null;
      expected_completion_date: string | null; is_test: boolean; product: { name: string } | null };
    if (!o || (o.is_test && !seeTests)) continue;
    if (!orders.has(o.id)) orders.set(o.id, {
      id: o.id, lote: o.lote, number: o.number, product_name: o.product?.name ?? "", patient_name: o.patient_name,
      priority: o.priority, expected_completion_date: o.expected_completion_date,
    });
    const machine = r.machine as unknown as { name: string } | null;
    tasks.push({
      id: r.id, order_id: r.order_id, title_pt: r.title_pt, title_en: r.title_en, phase: r.phase, department: r.department,
      station: r.station, status: r.status as WPTask["status"], sequence_order: r.sequence_order, duration_hours: r.duration_hours ?? 0,
      pending_at: r.pending_at, started_at: r.started_at, employee_id: r.employee_id, employeeName: null,
      employee_completed_at: r.employee_completed_at, pauses: Array.isArray(r.pauses) ? (r.pauses as WPPause[]) : [],
      priority: r.priority, machine_model: r.machine_model, machine_name: machine?.name ?? null, machine_status: r.machine_status,
      machine_started_at: r.machine_started_at, machine_duration_hours: r.machine_duration_hours,
    });
  }

  const ids = tasks.map((t) => t.id);
  const subtasks: WPSubtask[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error: e } = await admin.from("order_task_subtasks")
      .select("id, task_id, title_pt, title_en, sequence_order, is_checked, has_input, input_label, input_value, input_required, is_auto_generated")
      .in("task_id", ids.slice(i, i + 150));
    if (e) throw new Error(`Work Plan (subtasks): ${e.message}`);
    for (const s of data ?? []) subtasks.push({
      ...s, sequence_order: s.sequence_order ?? 0, input_required: !!s.input_required, is_auto_generated: !!s.is_auto_generated,
    });
  }

  const empIds = [...new Set(tasks.map((t) => t.employee_id).filter((x): x is string => !!x))];
  if (empIds.length) {
    const { data, error: empErr } = await admin.from("profiles").select("id, name, email").in("id", empIds);
    if (empErr) throw new Error(`Work Plan (names): ${empErr.message}`);
    const names = new Map((data ?? []).map((p) => [p.id, p.name || p.email]));
    for (const t of tasks) t.employeeName = t.employee_id ? (names.get(t.employee_id) ?? null) : null;
  }

  // staff with a department (Workload, employee filter, alerts)
  const { data: staff, error: staffErr } = await admin.from("profiles").select("id, name, email, department")
    .in("role", ["employee", "supervisor"]).eq("is_active", true).not("department", "is", null).order("name");
  if (staffErr) throw new Error(`Work Plan (employees): ${staffErr.message}`);

  return {
    me: { id: me.id, role: me.role, department: me.department, lang: me.system_language === "pt" ? "pt" : "en" },
    orders: [...orders.values()],
    tasks,
    subtasks,
    employees: (staff ?? []).map((p) => ({ id: p.id, name: p.name || p.email, department: p.department })),
  };
}
