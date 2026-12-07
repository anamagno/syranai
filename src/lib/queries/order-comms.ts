import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { ORDER_FILES_BUCKET } from "@/lib/orders/constants";
import { isOrderClientOnDoctorTask, isStaff } from "@/lib/orders/permissions";
import type { CommsData, FileView, MessageView } from "@/components/orders/detail/types";

type Admin = ReturnType<typeof createAdminClient>;
type Who = { id: string; role: string; department: string | null };
type OrderPeople = { doctor_id: string | null; distributor_id: string | null };
type TaskLike = { id: string; department: string | null; employee_id: string | null; phase: string | null };

/** Melat Medical (Base44 user id): IMPLANTIZE sold as IMPLANTIZE COMPACT. */
export const MELAT_LEGACY_ID = "6a350bcc0fce876fb70772e5";

/** Files saved by this app live in the private order-files bucket; imported ones are Base44 links. */
export const isStoragePath = (url: string) => !/^https?:\/\//i.test(url);

/** Rows sent together (one per tagged person) are one message. */
const groupKey = (m: { from_user_id: string | null; sent_at: string; subject: string | null; body: string; type: string; task_id: string | null; is_pinned: boolean; reply_to_message_id: string | null }) =>
  [m.from_user_id, m.sent_at, m.subject, m.body, m.type, m.task_id, m.is_pinned, m.reply_to_message_id].join("\u0001");

/**
 * Files and messages of an order, already filtered for the person (same rules as Base44's
 * OrderFiles / TaskFileSection / OrderMessages / TaskMessageSection).
 */
export async function loadOrderComms(admin: Admin, me: Who, order: OrderPeople & { id: string }, tasks: TaskLike[]): Promise<CommsData> {
  const isClient = me.role === "doctor" || me.role === "distributor";
  const [filesRes, msgRes, deptRes, melatRes] = await Promise.all([
    admin.from("files").select("id, type, task_id, original_name, display_name, url, uploaded_by_id, is_visible_to_doctor, created_at")
      .eq("order_id", order.id).order("created_at"),
    admin.from("messages").select("id, type, task_id, reply_to_message_id, is_pinned, from_user_id, from_department, tagged_department, to_user_id, subject, body, sent_at, is_deleted")
      .eq("order_id", order.id).in("type", ["order", "task"]).order("sent_at"),
    admin.from("departments").select("name").eq("is_active", true).order("sort_order"),
    admin.from("profiles").select("id").eq("legacy_id", MELAT_LEGACY_ID).maybeSingle(),
  ]);
  if (filesRes.error) throw filesRes.error;
  if (msgRes.error) throw msgRes.error;

  // ---- names
  const ids = new Set<string>();
  for (const f of filesRes.data) if (f.uploaded_by_id) ids.add(f.uploaded_by_id);
  for (const m of msgRes.data) { if (m.from_user_id) ids.add(m.from_user_id); if (m.to_user_id) ids.add(m.to_user_id); }
  const names = new Map<string, string>();
  if (ids.size) {
    const { data } = await admin.from("profiles").select("id, name, email").in("id", [...ids]);
    for (const p of data ?? []) names.set(p.id, p.name || p.email);
  }

  // ---- files: doctors only see the files marked visible to the doctor (task files: only on their doctor task)
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const rawFiles = filesRes.data.filter((f) => {
    if (me.role !== "doctor") return true;
    if (f.type === "order") return true;
    if (f.type === "geral") return f.is_visible_to_doctor;
    return f.is_visible_to_doctor || clientOnTask(me, f.task_id, taskById, order);
  });
  const paths = rawFiles.map((f) => f.url).filter(isStoragePath);
  const signed = new Map<string, string>();
  if (paths.length) {
    const { data } = await admin.storage.from(ORDER_FILES_BUCKET).createSignedUrls(paths, 60 * 60 * 6);
    for (const s of data ?? []) if (s.path && s.signedUrl) signed.set(s.path, s.signedUrl);
  }
  const files: FileView[] = rawFiles.map((f) => ({
    id: f.id, type: f.type as FileView["type"], task_id: f.task_id,
    name: f.display_name || f.original_name, original_name: f.original_name,
    url: isStoragePath(f.url) ? (signed.get(f.url) ?? "") : f.url,
    uploaded_by_id: f.uploaded_by_id, uploaded_by: f.uploaded_by_id ? (names.get(f.uploaded_by_id) ?? "Unknown") : "Unknown",
    is_visible_to_doctor: f.is_visible_to_doctor, created_at: f.created_at,
  }));

  // ---- messages: rows sent together become one message
  const groups = new Map<string, MessageView>();
  const groupOf = new Map<string, string>(); // row id -> message id
  for (const m of msgRes.data) {
    const k = groupKey(m);
    let g = groups.get(k);
    if (!g) {
      g = {
        id: m.id, type: m.type as MessageView["type"], task_id: m.task_id, reply_to: m.reply_to_message_id, is_pinned: m.is_pinned,
        from_user_id: m.from_user_id, from_name: m.from_user_id ? (names.get(m.from_user_id) ?? "Unknown") : "Unknown",
        from_department: m.from_department, tagged_department: m.tagged_department, to_user_ids: [], to_names: [],
        subject: m.subject ?? "", body: m.body, sent_at: m.sent_at, is_deleted: m.is_deleted,
      };
      groups.set(k, g);
    }
    groupOf.set(m.id, g.id);
    if (m.to_user_id && !g.to_user_ids.includes(m.to_user_id)) {
      g.to_user_ids.push(m.to_user_id);
      g.to_names.push(names.get(m.to_user_id) ?? "Unknown");
    }
    if (m.is_deleted) g.is_deleted = true;
  }
  const all = [...groups.values()].map((g) => ({ ...g, reply_to: g.reply_to ? (groupOf.get(g.reply_to) ?? g.reply_to) : null }));

  const isSup = me.role === "supervisor";
  const messages = all.filter((m) => {
    const author = m.from_user_id === me.id;
    if (m.is_deleted && !(isSup || author)) return false;
    if (isStaff(me)) return true;
    if (!isClient) return false;
    return author || m.to_user_ids.includes(me.id) || m.tagged_department === me.role;
  });

  return {
    files,
    messages,
    departments: (deptRes.data ?? []).map((d) => d.name),
    isMelat: !!melatRes.data && (order.distributor_id === melatRes.data.id),
  };
}

function clientOnTask(me: Who, taskId: string | null, taskById: Map<string, TaskLike>, o: OrderPeople) {
  const t = taskId ? taskById.get(taskId) : null;
  return !!t && isOrderClientOnDoctorTask(me, t, o);
}
