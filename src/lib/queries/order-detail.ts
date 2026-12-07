import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Profile } from "@/lib/auth/roles";
import { legalFileUrl, TERMS_TYPE, versionNumber } from "@/lib/legal";
import { productFileUrl } from "@/lib/products";
import { acceptsTerms, canEditDistributor } from "@/lib/orders/permissions";
import { loadOrderComms } from "./order-comms";
import {
  asObject, type MachineOption, type OrderDetailData, type Pause, type Person, type RestorationArea, type TaskView,
} from "@/components/orders/detail/types";

/** order_receipts is one per order (order_id is unique); PostgREST may return it as an object or a list. */
function receiptTotal(r: unknown): number | null {
  const x = (Array.isArray(r) ? r[0] : r) as { total?: number | null } | null | undefined;
  return x?.total != null ? Number(x.total) : null;
}

/**
 * Order page data. Access = the user can see the order through RLS (same rule as the orders list).
 * After that check everything is read on the server with the service key.
 */
export async function loadOrderDetail(me: Profile, orderId: string): Promise<OrderDetailData | null> {
  const db = await createClient();
  const { data: visible } = await db.from("orders").select("id").eq("id", orderId).maybeSingle();
  if (!visible) return null;

  const admin = createAdminClient();
  const { data: o, error } = await admin.from("orders").select(`
      *,
      product:products ( id, name, production_label_fields, sterilization_label_template_url, udi_di, lote_indicator ),
      receipt:order_receipts ( total )
    `).eq("id", orderId).single();
  if (error) throw new Error(error.message);

  const peopleIds = [o.doctor_id, o.distributor_id, o.ordered_by_id, o.cancelled_by_id].filter((x): x is string => !!x);

  const [tasksRes, staffRes, peopleRes, assocRes, requestsRes, settingsRes, distRes] = await Promise.all([
    admin.from("order_tasks").select(`
        *,
        subtasks:order_task_subtasks ( id, title_pt, title_en, sequence_order, is_checked, has_input, input_label, input_value,
                                       input_required, is_auto_generated, completed_at ),
        occurrence:order_occurrences ( type, repetition_motive, created_at, created_by_id ),
        machine:machines ( name ),
        history:machines_history!order_tasks_machine_history_record_fkey ( running_orders, parameters )
      `).eq("order_id", orderId).order("sequence_order"),
    admin.from("profiles").select("id, name, email, phone, role, department").in("role", ["employee", "supervisor"])
      .eq("is_active", true).order("name"),
    peopleIds.length
      ? admin.from("profiles").select("id, name, email, phone, role, department, doctor_code, request, country").in("id", peopleIds)
      : Promise.resolve({ data: [], error: null }),
    o.association_id
      ? admin.from("orders").select("id, lote, product:products ( name )").eq("association_id", o.association_id).neq("id", orderId).order("lote")
      : Promise.resolve({ data: [], error: null }),
    admin.from("order_requests").select("id, description, created_by_id, created_at").eq("order_id", orderId).order("created_at"),
    admin.from("app_settings").select("occurrences, satisfaction_form_url, google_review_url").limit(1).maybeSingle(),
    canEditDistributor(me)
      ? admin.from("profiles").select("id, name, email, phone, role, department").eq("role", "distributor").eq("is_active", true).order("name")
      : Promise.resolve({ data: [], error: null }),
  ]);
  for (const r of [tasksRes, staffRes, peopleRes, assocRes, requestsRes, distRes]) if (r.error) throw r.error;

  const toPerson = (p: { id: string; name: string | null; email: string | null; phone?: string | null; role: string; department: string | null } & Record<string, unknown>): Person => ({
    id: p.id, name: p.name || p.email || "—", email: p.email ?? null, phone: (p.phone as string | null) ?? null,
    role: p.role, department: p.department ?? null,
    doctor_code: (p.doctor_code as string | null) ?? null, request: (p.request as string | null) ?? null, country: (p.country as string | null) ?? null,
  });
  const staff = staffRes.data!.map(toPerson);
  const people = new Map((peopleRes.data ?? []).map((p) => [p.id, toPerson(p)]));

  // names for task employees, occurrence and request authors (anyone: staff, doctor, distributor)
  const nameIds = new Set<string>();
  for (const t of tasksRes.data!) {
    if (t.employee_id) nameIds.add(t.employee_id);
    if (t.occurrence?.created_by_id) nameIds.add(t.occurrence.created_by_id);
  }
  for (const r of requestsRes.data!) if (r.created_by_id) nameIds.add(r.created_by_id);
  const known = new Map<string, string>([...staff, ...people.values()].map((p) => [p.id, p.name]));
  const missing = [...nameIds].filter((id) => !known.has(id));
  if (missing.length) {
    const { data } = await admin.from("profiles").select("id, name, email").in("id", missing);
    for (const p of data ?? []) known.set(p.id, p.name || p.email);
  }

  const tasks: TaskView[] = tasksRes.data!.map((t) => ({
    id: t.id, title_pt: t.title_pt, title_en: t.title_en, phase: t.phase, department: t.department, station: t.station,
    status: t.status, sequence_order: t.sequence_order, duration_hours: Number(t.duration_hours ?? 0),
    employee_id: t.employee_id, employeeName: t.employee_id ? (known.get(t.employee_id) ?? null) : null,
    pending_at: t.pending_at, started_at: t.started_at, completed_at: t.completed_at, updated_at: t.updated_at,
    workflow_started: t.workflow_started, depends_on: t.depends_on ?? [], depends_on_completed: t.depends_on_completed ?? [],
    releases: t.releases ?? [], pauses: (Array.isArray(t.pauses) ? t.pauses : []) as unknown as Pause[],
    is_check_point: t.is_check_point, repetition_count: t.repetition_count ?? 0, non_conforming: t.non_conforming,
    machine_model: t.machine_model, machine_id: t.machine_id, machine_name: t.machine?.name ?? null,
    machine_duration_hours: t.machine_duration_hours, machine_started_at: t.machine_started_at, machine_status: t.machine_status,
    machine_running_orders: t.history?.running_orders ?? [], machine_parameters: asObject(t.history?.parameters),
    occurrence: t.occurrence ? {
      type: t.occurrence.type, motive: t.occurrence.repetition_motive, created_at: t.occurrence.created_at,
      by: t.occurrence.created_by_id ? (known.get(t.occurrence.created_by_id) ?? null) : null,
    } : null,
    subtasks: [...(t.subtasks ?? [])].sort((a, b) => (a.sequence_order ?? 0) - (b.sequence_order ?? 0)).map((s) => ({
      id: s.id, title_pt: s.title_pt, title_en: s.title_en, sequence_order: s.sequence_order ?? 0, is_checked: s.is_checked,
      has_input: s.has_input, input_label: s.input_label, input_value: s.input_value, input_required: !!s.input_required,
      is_auto_generated: !!s.is_auto_generated, completed_at: s.completed_at,
    })),
  }));

  // Terms (only for whoever has to accept them)
  let termsPdfs: Record<string, string> = {};
  if (o.status === "awaiting_terms" && acceptsTerms(me, o)) {
    const { data: docs } = await admin.from("legal_documents").select("lang, version, url")
      .eq("document_type", TERMS_TYPE).eq("is_active", true);
    const best = new Map<string, { v: number; url: string }>();
    for (const d of docs ?? []) {
      const k = d.lang.toUpperCase();
      const v = versionNumber(d.version);
      if (!best.has(k) || best.get(k)!.v < v) best.set(k, { v, url: d.url });
    }
    const base = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    termsPdfs = Object.fromEntries([...best].map(([k, x]) => [k, legalFileUrl(x.url, base)]));
  }

  // Machines for the "Start machine" picker (only models used by this order's tasks)
  const models = [...new Set(tasks.map((t) => t.machine_model).filter((m): m is string => !!m))];
  let machines: MachineOption[] = [];
  if (models.length && (me.role === "supervisor" || me.role === "employee")) {
    const { data: ms } = await admin.from("machines")
      .select("id, name, model, station, status, operator_id, process_parameters").eq("is_active", true).order("name");
    const running = (ms ?? []).filter((m) => m.status === "running").map((m) => m.id);
    const last = new Map<string, { duration_hours: number | null; parameters: Record<string, string> }>();
    if (running.length) {
      const { data: hist } = await admin.from("machines_history").select("machine_id, duration_hours, parameters, created_at, event_type")
        .in("machine_id", running).in("event_type", ["started", "joined"]).order("created_at", { ascending: false });
      for (const h of hist ?? []) if (!last.has(h.machine_id)) last.set(h.machine_id, { duration_hours: h.duration_hours, parameters: asObject(h.parameters) });
    }
    machines = (ms ?? []).map((m) => ({
      id: m.id, name: m.name, model: m.model, station: m.station, status: m.status,
      operatorName: m.operator_id ? (known.get(m.operator_id) ?? staff.find((s) => s.id === m.operator_id)?.name ?? null) : null,
      process_parameters: asObject(m.process_parameters), current: last.get(m.id) ?? null,
    }));
  }

  const comms = await loadOrderComms(admin, me, { id: o.id, doctor_id: o.doctor_id, distributor_id: o.distributor_id }, tasks);

  return {
    me: { id: me.id, name: me.name || me.email, role: me.role, department: me.department, lang: me.system_language === "pt" ? "pt" : "en" },
    order: {
      id: o.id, number: o.number, lote: o.lote, status: o.status, priority: o.priority, payment: o.payment, delivery: o.delivery,
      accessibility: o.accessibility, patient_name: o.patient_name,
      unregistered_doctor_name: o.unregistered_doctor_name, unregistered_doctor_code: o.unregistered_doctor_code,
      client_company_name: o.client_company_name, client_doctor_name: o.client_doctor_name,
      billing_name: o.billing_name, billing_vat: o.billing_vat, billing_address: o.billing_address,
      shipping_name: o.shipping_name, shipping_address: o.shipping_address, notes: o.notes, material: o.material ?? [],
      restoration_area: (o.restoration_area && typeof o.restoration_area === "object" && !Array.isArray(o.restoration_area)
        ? o.restoration_area : {}) as RestorationArea,
      jaw: o.jaw, porosity: o.porosity, breaking_line: !!o.breaking_line, surgery_date: o.surgery_date, expected_completion_date: o.expected_completion_date,
      expected_completion_confirmed: o.expected_completion_confirmed, paid_at: o.paid_at, delivered_at: o.delivered_at,
      created_at: o.created_at, cancelled_at: o.cancelled_at, end_date: o.end_date, request_cancel: o.request_cancel,
      is_old_order: o.is_old_order, product_version: o.product_version,
      total: receiptTotal(o.receipt),
      product: {
        id: o.product?.id ?? o.product_id, name: o.product?.name ?? "—",
        label_fields: o.product?.production_label_fields ?? [],
        label_template: productFileUrl(o.product?.sterilization_label_template_url ?? null),
        udi_di: o.product?.udi_di ?? null, lote_indicator: o.product?.lote_indicator ?? null,
      },
      doctor: o.doctor_id ? people.get(o.doctor_id) ?? null : null,
      distributor: o.distributor_id ? people.get(o.distributor_id) ?? null : null,
      orderedBy: o.ordered_by_id ? people.get(o.ordered_by_id) ?? null : null,
      cancelledByName: o.cancelled_by_id ? people.get(o.cancelled_by_id)?.name ?? null : null,
      associated: (assocRes.data ?? []).map((a) => ({ id: a.id, lote: a.lote, product: a.product?.name ?? "" })),
    },
    tasks,
    staff,
    distributors: (distRes.data ?? []).map(toPerson),
    requests: requestsRes.data!.map((r) => ({
      id: r.id, description: r.description, created_by_id: r.created_by_id, by: r.created_by_id ? (known.get(r.created_by_id) ?? null) : null,
    })),
    occurrenceOptions: settingsRes.data?.occurrences ?? [],
    satisfactionFormUrl: settingsRes.data?.satisfaction_form_url ?? "",
    googleReviewUrl: settingsRes.data?.google_review_url ?? "",
    termsPdfs,
    machines,
    comms,
  };
}
