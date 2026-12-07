"use server";

import { revalidatePath } from "next/cache";
import { authorize, ForbiddenError, run } from "./guard";
import { createClient } from "@/lib/supabase/server";
import { slugFileName } from "@/lib/storage";
import { ORDER_FILES_BUCKET } from "@/lib/orders/constants";
import { hasManagingPermissions, isOrderClientOnDoctorTask, isStaff, isSupervisor } from "@/lib/orders/permissions";

/**
 * Order page, parts 3 and 5: files, messages and the task "notify" bell.
 * Same rules as Base44 (OrderFiles, TaskFileSection, OrderMessages, TaskMessageSection, TaskNotifyButton).
 * Emails / notifications are kept as comments (TODO).
 */

const isStoragePath = (url: string) => !/^https?:\/\//i.test(url);
const refresh = (orderId: string) => revalidatePath(`/orders/${orderId}`);

/** The user must see the order (RLS). On a task, doctors/distributors only on their doctor task. */
async function access(orderId: string, taskId: string | null) {
  const ctx = await authorize();
  const db = await createClient();
  const { data: visible } = await db.from("orders").select("id").eq("id", orderId).maybeSingle();
  if (!visible) throw new ForbiddenError("Order not found");
  const { data: order, error } = await ctx.admin.from("orders")
    .select("id, lote, accessibility, doctor_id, distributor_id").eq("id", orderId).single();
  if (error) throw new Error(error.message);
  let task: { id: string; title_pt: string | null; title_en: string | null; department: string | null; employee_id: string | null; phase: string | null; status: string; order_id: string } | null = null;
  if (taskId) {
    const { data: t } = await ctx.admin.from("order_tasks")
      .select("id, title_pt, title_en, department, employee_id, phase, status, order_id").eq("id", taskId).maybeSingle();
    if (!t || t.order_id !== orderId) throw new Error("Task not found");
    task = t;
    if (!isStaff(ctx.profile) && !isOrderClientOnDoctorTask(ctx.profile, t, order)) throw new ForbiddenError("Not allowed");
  }
  return { ...ctx, order, task };
}

// ---------------------------------------------------------------- files

/** One-time upload link; the browser sends the file straight to the private bucket. */
export async function prepareOrderUpload(orderId: string, taskId: string | null, fileName: string) {
  return run(async () => {
    const { admin } = await access(orderId, taskId);
    const ext = (fileName.match(/\.([a-z0-9]{1,8})$/i)?.[1] ?? "").toLowerCase();
    const path = `${orderId}/${crypto.randomUUID()}/${slugFileName(fileName, "file")}${ext ? `.${ext}` : ""}`;
    const { data, error } = await admin.storage.from(ORDER_FILES_BUCKET).createSignedUploadUrl(path);
    if (error) throw new Error(error.message);
    return { path: data.path, token: data.token };
  });
}

/** Saves the uploaded file. Doctors' uploads are visible to the doctor. */
export async function addOrderFile(orderId: string, taskId: string | null, path: string, name: string) {
  return run(async () => {
    const { admin, profile } = await access(orderId, taskId);
    if (!path.startsWith(`${orderId}/`) || path.includes("..")) throw new Error("Invalid file");
    const { error } = await admin.from("files").insert({
      order_id: orderId, task_id: taskId, type: taskId ? "task" : "geral", url: path, original_name: name.slice(0, 250),
      uploaded_by_id: profile.id, is_visible_to_doctor: profile.role === "doctor",
    });
    if (error) throw new Error(error.message);
    // TODO: notification (Base44: a .glb file tells the BoneEasy app the design is ready)
    // if (isGlbFile(file.name)) notifyDesignReady({ orderId, uploader: currentUser });
    refresh(orderId);
  });
}

async function fileCtx(fileId: string) {
  const ctx = await authorize();
  const { data: f } = await ctx.admin.from("files").select("id, order_id, task_id, type, url, uploaded_by_id, is_visible_to_doctor").eq("id", fileId).maybeSingle();
  if (!f) throw new Error("File not found");
  const db = await createClient();
  const { data: visible } = await db.from("orders").select("id").eq("id", f.order_id).maybeSingle();
  if (!visible) throw new ForbiddenError("Order not found");
  return { ...ctx, f };
}

/** Rename / delete: supervisors or who uploaded it. */
export async function renameOrderFile(fileId: string, name: string) {
  return run(async () => {
    const { admin, profile, f } = await fileCtx(fileId);
    if (f.type === "order" || !(isSupervisor(profile) || f.uploaded_by_id === profile.id)) throw new ForbiddenError("Not allowed");
    const { error } = await admin.from("files").update({ display_name: name.trim() || null }).eq("id", fileId);
    if (error) throw new Error(error.message);
    refresh(f.order_id);
  });
}

export async function deleteOrderFile(fileId: string) {
  return run(async () => {
    const { admin, profile, f } = await fileCtx(fileId);
    if (f.type === "order" || !(isSupervisor(profile) || f.uploaded_by_id === profile.id)) throw new ForbiddenError("Not allowed");
    const { error } = await admin.from("files").delete().eq("id", fileId);
    if (error) throw new Error(error.message);
    if (isStoragePath(f.url)) await admin.storage.from(ORDER_FILES_BUCKET).remove([f.url]);
    refresh(f.order_id);
  });
}

/** Doctor visibility: staff, external orders, only who uploaded it. */
export async function toggleFileDoctorVisibility(fileId: string) {
  return run(async () => {
    const { admin, profile, f } = await fileCtx(fileId);
    const { data: o } = await admin.from("orders").select("accessibility").eq("id", f.order_id).single();
    if (profile.role === "doctor" || o?.accessibility !== "external" || f.uploaded_by_id !== profile.id) throw new ForbiddenError("Not allowed");
    const { error } = await admin.from("files").update({ is_visible_to_doctor: !f.is_visible_to_doctor }).eq("id", fileId);
    if (error) throw new Error(error.message);
    refresh(f.order_id);
  });
}

// ---------------------------------------------------------------- messages

export type NewMessage = {
  orderId: string; taskId: string | null; subject: string; body: string;
  taggedDepartment: string; userIds: string[]; pinTaskIds: string[];
};

/**
 * New message (order "Geral" or a task). Tagged people get one row each (same sent_at), shown as one message.
 * Pinned tasks (order messages only) get a pinned copy in each task.
 */
export async function sendMessage(input: NewMessage) {
  return run(async () => {
    const { admin, profile: me, order } = await access(input.orderId, input.taskId);
    const subject = input.subject.trim(), body = input.body.trim();
    if (!subject || !body) throw new Error("Subject and message are required");
    const client = me.role === "doctor" || me.role === "distributor";

    let dept = client ? "" : input.taggedDepartment.trim();
    let users: { id: string; name: string | null; email: string; department: string | null }[] = [];
    let pins: string[] = [];
    if (!client) {
      const { data: deps } = await admin.from("departments").select("name").eq("is_active", true);
      const external = order.accessibility === "external";
      const options = ["all", "supervisor", ...(deps ?? []).map((d) => d.name),
        ...(external && order.doctor_id ? ["doctor"] : []), ...(external && order.distributor_id ? ["distributor"] : [])];
      if (dept && !options.includes(dept)) throw new Error("Invalid tag");
      if (input.userIds.length) {
        const { data } = await admin.from("profiles").select("id, name, email, department, role")
          .in("id", [...new Set(input.userIds)]).in("role", ["employee", "supervisor"]);
        users = data ?? [];
      }
      if (!input.taskId && input.pinTaskIds.length) {
        const { data } = await admin.from("order_tasks").select("id").eq("order_id", order.id).in("id", input.pinTaskIds);
        pins = (data ?? []).map((t) => t.id);
      }
    }
    if (!dept && users.length === 0) dept = "all";

    const sent_at = new Date().toISOString();
    const base = {
      order_id: order.id, from_user_id: me.id, from_department: me.department || me.role,
      tagged_department: dept || null, subject, body, sent_at,
    };
    const recipients = users.length ? users.map((u) => u.id) : [null];
    const rows = [
      ...recipients.map((to) => ({ ...base, type: input.taskId ? "task" : "order", task_id: input.taskId, is_pinned: false, to_user_id: to })),
      ...pins.flatMap((tid) => recipients.map((to) => ({ ...base, type: "task", task_id: tid, is_pinned: true, to_user_id: to }))),
    ];
    const { error } = await admin.from("messages").insert(rows as never);
    if (error) throw new Error(error.message);

    // TODO: emails (Base44 sendEmails)
    // if (selectedUsers.length > 0 || form.tagged_department) {
    //   recipients = selectedUsers + (tagged "doctor" -> order doctor | "distributor" -> order distributor | department -> its users)
    //   await sendEmails({ currentUser, recipients: uniqueRecipients, subject: form.subject, body: form.body, orderId, orderReference });
    // }
    // if (isDoctor || isDistributor) {
    //   const doctorRecipients = users.filter((u) => ["Sales and Client Support", "Logistics"].includes(u.department));
    //   await sendEmails({ currentUser, recipients: doctorRecipients, subject: form.subject, body: form.body, orderId, orderReference });
    // }
    refresh(order.id);
  });
}

/** Reply: goes to who wrote the message. */
export async function replyToMessage(messageId: string, body: string) {
  return run(async () => {
    const ctx = await authorize();
    const { data: parent } = await ctx.admin.from("messages")
      .select("id, type, order_id, task_id, from_user_id, from_department, tagged_department, subject, is_deleted").eq("id", messageId).maybeSingle();
    if (!parent?.order_id || parent.is_deleted) throw new Error("Message not found");
    const { admin, profile: me } = await access(parent.order_id, parent.type === "task" ? parent.task_id : null);
    const text = body.trim();
    if (!text) throw new Error("Write your reply");
    const { error } = await admin.from("messages").insert({
      type: parent.type, order_id: parent.order_id, task_id: parent.type === "task" ? parent.task_id : null,
      from_user_id: me.id, from_department: me.department || me.role,
      // Base44: order replies keep the tag, task replies are tagged with the author's department
      tagged_department: (parent.type === "task" ? parent.from_department : parent.tagged_department) || null,
      to_user_id: parent.from_user_id, reply_to_message_id: parent.id,
      subject: `Re: ${(parent.subject ?? "").replace(/^Re:\s*/i, "")}`, body: text,
    });
    if (error) throw new Error(error.message);
    // TODO: email to the author of the message
    // await sendEmails({ currentUser, recipients: users.filter(u => u.id === parentMsg.from_user_id), subject: replySubject, body: replyForm.body, orderId, orderReference });
    refresh(parent.order_id);
  });
}

/** Delete (hidden; supervisors and the author still see it): supervisors or the author. */
export async function deleteMessage(messageId: string) {
  return run(async () => {
    const ctx = await authorize();
    const { data: m } = await ctx.admin.from("messages")
      .select("id, type, order_id, task_id, from_user_id, subject, body, sent_at, is_pinned, reply_to_message_id").eq("id", messageId).maybeSingle();
    if (!m?.order_id) throw new Error("Message not found");
    const { admin, profile } = await access(m.order_id, null);
    if (!(isSupervisor(profile) || m.from_user_id === profile.id)) throw new ForbiddenError("Not allowed");
    // all the rows sent together (one per tagged person)
    let q = admin.from("messages").update({ is_deleted: true }).eq("order_id", m.order_id).eq("type", m.type)
      .eq("sent_at", m.sent_at).eq("body", m.body).eq("is_pinned", m.is_pinned);
    q = m.from_user_id ? q.eq("from_user_id", m.from_user_id) : q.is("from_user_id", null);
    q = m.task_id ? q.eq("task_id", m.task_id) : q.is("task_id", null);
    q = m.subject !== null ? q.eq("subject", m.subject) : q.is("subject", null);
    q = m.reply_to_message_id ? q.eq("reply_to_message_id", m.reply_to_message_id) : q.is("reply_to_message_id", null);
    const { error } = await q;
    if (error) throw new Error(error.message);
    refresh(m.order_id);
  });
}

// ---------------------------------------------------------------- notify bell (TaskNotifyButton)

/**
 * Reminder for a task: the assigned employee (or the order's doctor/distributor on a doctor task),
 * or everyone in the task's department when nobody is assigned.
 * Notifications aren't connected yet: this only works out who would receive it.
 */
export async function notifyTask(taskId: string) {
  return run(async () => {
    const ctx = await authorize();
    const { data: t } = await ctx.admin.from("order_tasks").select("order_id").eq("id", taskId).maybeSingle();
    if (!t) throw new Error("Task not found");
    const { admin, profile, order, task } = await access(t.order_id, taskId);
    if (!hasManagingPermissions(profile)) throw new ForbiddenError("Not allowed");
    if (!task || task.status === "completed") return { sent: false, message: "Task is already completed." };

    const people = [order.doctor_id, order.distributor_id].filter((x): x is string => !!x);
    const { data: clients } = people.length
      ? await admin.from("profiles").select("id, name, email").in("id", people) : { data: [] };
    const doctor = clients?.find((c) => c.id === order.doctor_id) ?? null;
    const distributor = clients?.find((c) => c.id === order.distributor_id) ?? null;

    let recipients: { id: string; name: string | null; email: string }[] = [];
    if (task.employee_id || task.department === "doctor") {
      if (task.employee_id) {
        const { data: e } = await admin.from("profiles").select("id, name, email").eq("id", task.employee_id).maybeSingle();
        if (e) recipients = [e];
      }
      if (!recipients.length && task.department === "doctor") recipients = [doctor ?? distributor].filter((x) => !!x) as typeof recipients;
    } else {
      const { data } = await admin.from("profiles").select("id, name, email")
        .in("role", ["employee", "supervisor"]).eq("department", task.department ?? "").eq("is_active", true);
      recipients = data ?? [];
      if (!recipients.length) throw new Error("No employees found in this department.");
    }
    if (!recipients.length) throw new Error("Nobody to notify for this task.");

    // TODO: notifications (Base44 TaskNotifyButton), for each recipient:
    // const eventType = task.status === "pending" ? "reminderStart" : task.status === "in_progress" ? "reminderFinish" : "reminderResume";
    // const subject = task.status === "pending" ? `Reminder: Start Task "${taskTitle}" - ${task.order_reference}`
    //   : task.status === "in_progress" ? `Reminder: Finish Task "${taskTitle}" - ${task.order_reference}`
    //   : `Reminder: Resume Paused Task "${taskTitle}" - ${task.order_reference}`;
    // const notBody = task.status === "pending" ? `The task "${taskTitle}" for order ${task.order_reference} is available in your department (${task.department}). Please accept it if you are available.`
    //   : task.status === "in_progress" ? `This is a reminder to work on the task "${taskTitle}" for order ${task.order_reference}. Please make sure to complete it as soon as possible.`
    //   : `The task "${taskTitle}" for order ${task.order_reference} has been paused for too long. Please make sure to resume and complete it as soon as possible.`;
    // await base44.entities.TaskMessage.create({ task_id, order_id, type: "notification", event: eventType, from_user_id: currentUser.id,
    //   from_department: fromDepartment, to_user_id: recipient.id, tagged_department: task.department, sent_at: now, subject, body: notBody });
    // await sendEmail({ to: recipient.email, subject, body: emailBody }, { orderId: task.order_id, taskId: task.id });

    const who = recipients.length === 1 ? (recipients[0].name || recipients[0].email) : `${recipients.length} people in ${task.department}`;
    return { sent: false, message: `Notifications aren't connected yet. This would notify ${who}.` };
  });
}
