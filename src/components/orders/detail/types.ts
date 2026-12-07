import type { Database, Json } from "@/types/database";

type E = Database["public"]["Enums"];

/** Everything the order page receives (built in lib/queries/order-detail.ts). */
export type Me = {
  id: string; name: string; role: E["user_role"]; department: string | null; lang: "pt" | "en";
};

export type Person = {
  id: string; name: string; email: string | null; phone: string | null; role: string; department: string | null;
  doctor_code?: string | null; request?: string | null; country?: string | null;
};

export type RestorationArea = { teeth?: number[]; bones?: string[]; implants?: number[] };

export type OrderView = {
  id: string; number: number; lote: string;
  status: E["order_status"]; priority: E["priority"]; payment: E["payment"] | null; delivery: E["delivery"] | null;
  accessibility: E["accessibility"];
  patient_name: string | null;
  unregistered_doctor_name: string | null; unregistered_doctor_code: string | null;
  client_company_name: string | null; client_doctor_name: string | null;
  billing_name: string | null; billing_vat: string | null; billing_address: string | null;
  shipping_name: string | null; shipping_address: string | null;
  notes: string | null; material: string[];
  restoration_area: RestorationArea & { type?: string | null }; jaw: E["jaw"] | null;
  porosity: number | null; breaking_line: boolean;
  surgery_date: string | null; expected_completion_date: string | null; expected_completion_confirmed: boolean;
  paid_at: string | null; delivered_at: string | null; created_at: string; cancelled_at: string | null; end_date: string | null;
  request_cancel: boolean; is_old_order: boolean; product_version: string | null;
  total: number | null;
  product: { id: string; name: string; label_fields: string[]; label_template: string | null; udi_di: string | null; lote_indicator: string | null };
  doctor: Person | null; distributor: Person | null; orderedBy: Person | null; cancelledByName: string | null;
  associated: { id: string; lote: string; product: string }[];
};

export type SubtaskView = {
  id: string; title_pt: string; title_en: string; sequence_order: number;
  is_checked: boolean; has_input: boolean; input_label: string | null; input_value: string | null;
  input_required: boolean; is_auto_generated: boolean; completed_at: string | null;
};

export type Pause = { paused_at: string; motive: string | null; employee_id?: string; employee_name?: string; resumed_at?: string };

export type TaskView = {
  id: string; title_pt: string | null; title_en: string | null; phase: E["order_phase"] | null;
  department: string | null; station: string | null; status: E["task_status"]; sequence_order: number;
  duration_hours: number; employee_id: string | null; employeeName: string | null;
  pending_at: string | null; started_at: string | null; completed_at: string | null; updated_at: string;
  workflow_started: boolean; depends_on: string[]; depends_on_completed: string[]; releases: string[];
  pauses: Pause[]; is_check_point: boolean; repetition_count: number; non_conforming: string | null;
  machine_model: string | null; machine_id: string | null; machine_name: string | null;
  machine_duration_hours: number | null; machine_started_at: string | null; machine_status: E["task_machine_status"] | null;
  machine_running_orders: string[]; machine_parameters: Record<string, string>;
  occurrence: { type: E["order_occurrences_type"]; motive: string | null; created_at: string; by: string | null } | null;
  subtasks: SubtaskView[];
};

export type MachineOption = {
  id: string; name: string; model: string; station: string | null; status: string | null; operatorName: string | null;
  process_parameters: Record<string, string>;
  /** running machines: the batch in progress */
  current: { duration_hours: number | null; parameters: Record<string, string> } | null;
};

export type RequestView = { id: string; description: string; created_by_id: string | null; by: string | null };

export type OrderDetailData = {
  me: Me;
  order: OrderView;
  tasks: TaskView[];
  staff: Person[];            // employees + supervisors (assign task)
  distributors: Person[];     // only for who can change it
  requests: RequestView[];
  occurrenceOptions: string[];
  satisfactionFormUrl: string;
  googleReviewUrl: string;
  termsPdfs: Record<string, string>; // "EN" / "PT" -> url (only for who accepts the terms)
  machines: MachineOption[];
  comms: CommsData;
};

export const asObject = (v: Json | null | undefined): Record<string, string> =>
  v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x == null ? "" : String(x)]))
    : {};

/** A file of the order (type order = the file sent with the order, geral = order files, task = task files). */
export type FileView = {
  id: string; type: "order" | "geral" | "task"; task_id: string | null;
  name: string; original_name: string; url: string; // url: signed link (storage) or the old Base44 link
  uploaded_by_id: string | null; uploaded_by: string; is_visible_to_doctor: boolean; created_at: string;
};

/**
 * A message. Base44 kept one message with a list of recipients; here each recipient is one row,
 * so the rows sent together are shown as one message (id = the first row).
 */
export type MessageView = {
  id: string; type: "order" | "task"; task_id: string | null; reply_to: string | null; is_pinned: boolean;
  from_user_id: string | null; from_name: string; from_department: string;
  tagged_department: string | null; to_user_ids: string[]; to_names: string[];
  subject: string; body: string; sent_at: string; is_deleted: boolean;
};

export type CommsData = {
  files: FileView[];
  messages: MessageView[];
  departments: string[];
  isMelat: boolean; // Melat Medical distributor (IMPLANTIZE COMPACT label)
};
