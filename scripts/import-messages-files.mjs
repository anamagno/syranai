/**
 * Imports Base44 messages and files into Supabase (notifications only with --with-notifications),
 * only for orders that already exist in Supabase (matched by orders.legacy_id).
 *
 *   node --env-file=.env.local scripts/import-messages-files.mjs --dir "C:\path\to\exports" --dry-run
 *   node --env-file=.env.local scripts/import-messages-files.mjs --dir "C:\path\to\exports"
 *
 * --dir must contain the Base44 exports (names may have a prefix / suffix, e.g. Message_export_1.csv):
 *   Message_export*.csv      -> messages (type order) + notifications (type order)
 *   TaskMessage_export*.csv  -> messages (type task)  + notifications (type task)
 *   OrderFile_export*.csv    -> files (type geral)
 *   TaskFile_export*.csv     -> files (type task)
 *   Order_export*.csv        -> (optional) the order's own file, stl_file_url -> files (type order)
 *
 * Rules
 *  - rows whose order isn't in Supabase are skipped (see the report)
 *  - task rows whose task isn't in Supabase: messages/notifications keep the order (task_id empty),
 *    files become "geral" files of the order
 *  - people are matched by profiles.legacy_id, then by name
 *  - notifications need a recipient that exists; events are mapped to the notification_event values:
 *      "reminderStart Task" -> reminderStart, "machineDone" -> machineDoneTaskInProgress,
 *      empty event with subject "Start Task ..." -> startTask; anything else not in the list is skipped
 *  - is_active = false -> is_deleted = true; event "pinnedMessage" -> is_pinned
 *  - replies are linked after the insert
 *  - safe to run again: rows already imported (same legacy_id) are skipped
 *  - file urls stay as they are (Base44 links); copying them to storage is a separate step
 *
 * Writes import-messages-files-report.csv next to the exports.
 * Needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local.
 */
import { createClient } from "@supabase/supabase-js";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const withNotifications = args.includes("--with-notifications"); // off by default
const dir = args[args.indexOf("--dir") + 1];
if (!args.includes("--dir") || !dir) throw new Error('Use --dir "folder with the Base44 exports"');

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set (use --env-file=.env.local)");
const db = createClient(url, key, { auth: { persistSession: false } });

// ---------------------------------------------------------------- csv

function parseCsv(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  const [head, ...body] = rows;
  const h = head.map((x) => x.replace(/^\uFEFF/, ""));
  return body.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ""])));
}

function load(prefix, required = true) {
  const files = readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".csv") && f.toLowerCase().includes(prefix.toLowerCase()));
  // "Message_export" must not pick up "TaskMessage_export"
  const pick = files.filter((f) => !(prefix === "Message_export" && f.toLowerCase().includes("taskmessage"))
    && !(prefix === "Order_export" && f.toLowerCase().includes("orderfile")));
  if (!pick.length) { if (required) throw new Error(`No ${prefix}*.csv in ${dir}`); return []; }
  const out = pick.flatMap((f) => parseCsv(readFileSync(join(dir, f), "utf8")));
  console.log(`${prefix}: ${out.length} rows (${pick.join(", ")})`);
  return out;
}

const s = (v) => (v == null ? "" : String(v).trim());
const bool = (v) => s(v).toLowerCase() === "true";
const ts = (v) => { const x = s(v); if (!x) return null; return /[zZ]|[+-]\d\d:?\d\d$/.test(x) ? x : `${x}Z`; };
const list = (v) => { try { const x = JSON.parse(s(v) || "[]"); return Array.isArray(x) ? x.map(String) : []; } catch { return []; } };

// ---------------------------------------------------------------- Supabase data

async function fetchAll(table, columns, filter = (q) => q) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await filter(db.from(table).select(columns)).order("id").range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...data);
    if (data.length < 1000) return out;
  }
}

const EVENTS = new Set(["newOrder", "orderCreated", "cancelRequest", "paid", "acceptedTerms", "termsAwaiting", "setUrgent",
  "updatedCompletion", "fillForm", "termsUpdated", "productTemplateUpdated", "giveReview", "startTask", "reminderStart",
  "reminderFinish", "newDoctor", "inviteWaitingAproval", "personal", "supportTicket", "taskAssigned", "pendingTaskAssigned",
  "taskReassigned", "machineDoneTaskInProgress", "machineDoneTaskCompleted", "priorityUpdated", "setCompletion"]);

function mapEvent(r) {
  const e = s(r.event);
  if (EVENTS.has(e)) return e;
  if (e === "reminderStart Task") return "reminderStart";
  if (e === "machineDone") return "machineDoneTaskInProgress";
  if (!e && /^start task/i.test(s(r.subject))) return "startTask";
  return null;
}

// ---------------------------------------------------------------- main

const messagesB44 = load("Message_export");
const taskMessagesB44 = load("TaskMessage_export");
const orderFilesB44 = load("OrderFile_export");
const taskFilesB44 = load("TaskFile_export");
const ordersB44 = load("Order_export", false);

console.log("Reading Supabase...");
const [orders, tasks, profiles, oldMsgs, oldNotifs, oldFiles] = await Promise.all([
  fetchAll("orders", "id, legacy_id, lote, doctor_id, ordered_by_id", (q) => q.not("legacy_id", "is", null)),
  fetchAll("order_tasks", "id, legacy_id, order_id", (q) => q.not("legacy_id", "is", null)),
  fetchAll("profiles", "id, legacy_id, name, department, role"),
  fetchAll("messages", "id, legacy_id", (q) => q.not("legacy_id", "is", null)),
  fetchAll("notifications", "id, legacy_id", (q) => q.not("legacy_id", "is", null)),
  fetchAll("files", "id, legacy_id", (q) => q.not("legacy_id", "is", null)),
]);
const orderBy = new Map(orders.map((o) => [o.legacy_id, o]));
const taskBy = new Map(tasks.map((t) => [t.legacy_id, t]));
const profileBy = new Map(profiles.filter((p) => p.legacy_id).map((p) => [p.legacy_id, p]));
const nameCount = new Map();
for (const p of profiles) { const k = s(p.name).toLowerCase(); if (k) nameCount.set(k, (nameCount.get(k) ?? 0) + 1); }
const profileByName = new Map(profiles.filter((p) => nameCount.get(s(p.name).toLowerCase()) === 1).map((p) => [s(p.name).toLowerCase(), p]));
const person = (legacyId, name) => profileBy.get(s(legacyId)) ?? profileByName.get(s(name).toLowerCase()) ?? null;
const doneMsgs = new Map(oldMsgs.map((m) => [m.legacy_id, m.id]));
const doneNotifs = new Set(oldNotifs.map((m) => m.legacy_id));
const doneFiles = new Set(oldFiles.map((f) => f.legacy_id));

const report = [];
const skip = (source, r, reason) => report.push({ source, id: s(r.id), order: s(r.order_reference || r.order_id), reason });

const messages = [], notifications = [], files = [], replies = [];
const msgIdByLegacy = new Map(doneMsgs);

function addMessageOrNotification(r, source, isTask) {
  if (s(r.type) === "notification" && !withNotifications) return; // notifications are not imported for now
  const order = orderBy.get(s(r.order_id));
  if (!order) return skip(source, r, s(r.order_id) ? "order not in Supabase" : "no order");
  let task = null;
  if (isTask) {
    task = taskBy.get(s(r.task_id)) ?? null;
    if (task && task.order_id !== order.id) task = null;
    if (!task) report.push({ source, id: s(r.id), order: s(r.order_reference), reason: "task not in Supabase: kept on the order" });
  }
  const from = person(r.from_user_id, r.from_user_name);
  const sentAt = ts(r.sent_at) ?? ts(r.created_date);

  if (s(r.type) === "notification") {
    if (doneNotifs.has(s(r.id))) return;
    const event = mapEvent(r);
    if (!event) return skip(source, r, `notification event "${s(r.event)}" is not in notification_event`);
    const to = person(r.to_user_id, r.to_user_name) ?? (list(r.to_user_ids).length === 1 ? person(list(r.to_user_ids)[0], "") : null);
    if (!to) return skip(source, r, "notification recipient not found");
    notifications.push({
      id: randomUUID(), legacy_id: s(r.id), type: task ? "task" : "order", event,
      order_id: order.id, task_id: task?.id ?? null, from_user_id: from?.id ?? null, to_user_id: to.id,
      subject: s(r.subject) || null, body: s(r.body), is_read: bool(r.is_read), is_deleted: s(r.is_active) === "false",
      ...(sentAt ? { sent_at: sentAt } : {}),
    });
    return;
  }

  if (doneMsgs.has(s(r.id))) return;
  const ids = list(r.to_user_ids);
  const to = person(r.to_user_id, r.to_user_name) ?? (ids.length === 1 ? person(ids[0], "") : null);
  const readBy = list(r.read_by);
  const id = randomUUID();
  msgIdByLegacy.set(s(r.id), id);
  messages.push({
    id, legacy_id: s(r.id), type: task ? "task" : "order",
    order_id: order.id, task_id: task?.id ?? null, from_user_id: from?.id ?? null,
    from_department: s(r.from_department) || from?.department || from?.role || "unknown",
    tagged_department: s(r.tagged_department) || null, to_user_id: to?.id ?? null,
    subject: s(r.subject) || null, body: s(r.body), is_deleted: s(r.is_active) === "false",
    is_pinned: s(r.event) === "pinnedMessage",
    is_read: to ? readBy.includes(s(r.to_user_id)) || readBy.includes(ids[0] ?? "") : readBy.length > 0,
    ...(sentAt ? { sent_at: sentAt } : {}),
  });
  if (s(r.reply_to_id)) replies.push({ legacy: s(r.id), parent: s(r.reply_to_id) });
}

for (const r of messagesB44) addMessageOrNotification(r, "Message", false);
for (const r of taskMessagesB44) addMessageOrNotification(r, "TaskMessage", true);

function fileName(u) {
  return decodeURIComponent(s(u).split("?")[0].split("/").pop() || "file").replace(/^[a-f0-9]{9,32}_/, "");
}

function addFile(r, source, isTask) {
  if (doneFiles.has(s(r.id))) return;
  const order = orderBy.get(s(r.order_id));
  if (!order) return skip(source, r, "order not in Supabase");
  if (!s(r.file_url)) return skip(source, r, "no file url");
  let task = null;
  if (isTask) {
    task = taskBy.get(s(r.task_id)) ?? null;
    if (task && task.order_id !== order.id) task = null;
    if (!task) report.push({ source, id: s(r.id), order: s(r.order_id), reason: "task not in Supabase: imported as a geral file" });
  }
  const by = person(r.uploaded_by_id || r.created_by_id, r.uploaded_by_name);
  files.push({
    id: randomUUID(), legacy_id: s(r.id), type: task ? "task" : "geral", order_id: order.id, task_id: task?.id ?? null,
    url: s(r.file_url), original_name: s(r.file_name) || fileName(r.file_url), display_name: s(r.display_name) || null,
    is_visible_to_doctor: bool(r.is_visible_to_doctor), uploaded_by_id: by?.id ?? null,
    ...(ts(r.created_date) ? { created_at: ts(r.created_date) } : {}),
  });
}
for (const r of orderFilesB44) addFile(r, "OrderFile", false);
for (const r of taskFilesB44) addFile(r, "TaskFile", true);

// the file submitted with the order (Base44 Order.stl_file_url)
for (const r of ordersB44) {
  if (!s(r.stl_file_url)) continue;
  const legacy = `order-file:${s(r.id)}`;
  if (doneFiles.has(legacy)) continue;
  const order = orderBy.get(s(r.id));
  if (!order) { skip("Order", r, "order not in Supabase"); continue; }
  files.push({
    id: randomUUID(), legacy_id: legacy, type: "order", order_id: order.id, task_id: null,
    url: s(r.stl_file_url), original_name: fileName(r.stl_file_url), display_name: null, is_visible_to_doctor: true,
    uploaded_by_id: order.doctor_id ?? order.ordered_by_id ?? null,
    ...(ts(r.created_date) ? { created_at: ts(r.created_date) } : {}),
  });
}

const newLegacy = new Set(messages.map((m) => m.legacy_id));
const replyLinks = replies
  .filter((x) => newLegacy.has(x.legacy))
  .map((x) => ({ id: msgIdByLegacy.get(x.legacy), parent: msgIdByLegacy.get(x.parent) }))
  .filter((x) => x.id && x.parent);

console.log(`\nTo import: ${messages.length} messages, ${notifications.length} notifications, ${files.length} files, ${replyLinks.length} reply links`);
const reasons = report.reduce((m, r) => m.set(r.reason, (m.get(r.reason) ?? 0) + 1), new Map());
for (const [reason, n] of reasons) console.log(`  ${String(n).padStart(6)}  ${reason}`);

const reportPath = join(dir, "import-messages-files-report.csv");
writeFileSync(reportPath, ["source,id,order,reason", ...report.map((r) => [r.source, r.id, r.order, r.reason].map((x) => `"${String(x).replace(/"/g, '""')}"`).join(","))].join("\n"));
console.log(`Report: ${reportPath}`);

if (dryRun) { console.log("\n[dry run] nothing was written"); process.exit(0); }

async function insert(table, rows) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db.from(table).insert(rows.slice(i, i + 500));
    if (error) throw new Error(`${table} (rows ${i + 1}-${Math.min(i + 500, rows.length)}): ${error.message}`);
    process.stdout.write(`\r${table}: ${Math.min(i + 500, rows.length)}/${rows.length}`);
  }
  if (rows.length) process.stdout.write("\n");
}

await insert("messages", messages);
await insert("notifications", notifications);
await insert("files", files);
let linked = 0;
for (const x of replyLinks) {
  const { error } = await db.from("messages").update({ reply_to_message_id: x.parent }).eq("id", x.id);
  if (error) console.error(`reply link failed for ${x.id}: ${error.message}`); else linked++;
}
console.log(`reply links: ${linked}/${replyLinks.length}\nDone.`);
