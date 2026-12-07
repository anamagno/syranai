"use server";

import { revalidatePath } from "next/cache";
import { authorize, ForbiddenError, run } from "./guard";
import { createClient } from "@/lib/supabase/server";
import {
  canInteractWithTask, canPauseTask, canSetNonConform, canStartTask, hasManagingPermissions, isStaff,
} from "@/lib/orders/permissions";

/**
 * Order detail page: the task engine. Every action is one Postgres function
 * (supabase/migrations/20261204150000_order_detail.sql), so a task can't end up half-updated.
 * Notifications are kept as comments (TODO).
 */

async function loadTask(taskId: string) {
  const ctx = await authorize();
  const { data: task, error } = await ctx.admin.from("order_tasks")
    .select("id, order_id, department, employee_id, phase, status, workflow_started, title_pt, title_en, machine_model, machine_status")
    .eq("id", taskId).single();
  if (error) throw new Error("Task not found");
  const db = await createClient();
  const { data: visible } = await db.from("orders").select("id").eq("id", task.order_id).maybeSingle();
  if (!visible) throw new ForbiddenError("Order not found");
  const { data: order } = await ctx.admin.from("orders")
    .select("id, lote, status, request_cancel, is_old_order, doctor_id, distributor_id").eq("id", task.order_id).single();
  if (!order) throw new Error("Order not found");
  if (order.status === "awaiting_terms") throw new Error("The order is waiting for the Terms to be accepted");
  if (order.request_cancel && order.status !== "cancelled") throw new Error("The order has a cancellation request");
  return { ...ctx, task, order };
}

const refresh = (orderId: string) => { revalidatePath(`/orders/${orderId}`); revalidatePath("/orders"); };

async function rpc(ctx: { admin: Awaited<ReturnType<typeof authorize>>["admin"] }, fn: string, args: Record<string, unknown>) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- function names are checked by the database
  const { data, error } = await (ctx.admin.rpc as any)(fn, args);
  if (error) throw new Error(error.message);
  return data;
}

export async function startTask(taskId: string) {
  return run(async () => {
    const ctx = await loadTask(taskId);
    if (!canStartTask(ctx.profile, ctx.task) || ctx.order.is_old_order) throw new ForbiddenError("Not allowed");
    await rpc(ctx, "start_order_task", { p_task: taskId });
    // TODO: notification
    // await sendTaskNotification({
    //   event: "startTask", task,
    //   recipients: task.department === "doctor" ? (doctorUser ? [doctorUser] : [distributorUser])
    //     : task.employee_id ? employees.filter((u) => u.id === task.employee_id)
    //     : employees.filter((e) => e.department === task.department),
    //   currentUser
    // });
    refresh(ctx.order.id);
  });
}

export async function pauseTask(taskId: string, motive: string | null) {
  return run(async () => {
    const ctx = await loadTask(taskId);
    if (!canPauseTask(ctx.profile, ctx.task)) throw new ForbiddenError("Not allowed");
    await rpc(ctx, "pause_order_task", { p_task: taskId, p_motive: motive ?? "", p_actor: ctx.profile.id });
    refresh(ctx.order.id);
  });
}

export async function resumeTask(taskId: string) {
  return run(async () => {
    const ctx = await loadTask(taskId);
    if (!canPauseTask(ctx.profile, ctx.task)) throw new ForbiddenError("Not allowed");
    await rpc(ctx, "resume_order_task", { p_task: taskId });
    refresh(ctx.order.id);
  });
}

async function loadSubtask(subtaskId: string) {
  const ctx = await authorize();
  const { data: s } = await ctx.admin.from("order_task_subtasks").select("task_id").eq("id", subtaskId).maybeSingle();
  if (!s) throw new Error("Subtask not found");
  const t = await loadTask(s.task_id);
  if (!canInteractWithTask(t.profile, t.task, t.order)) throw new ForbiddenError("Not allowed");
  return t;
}

export async function setSubtaskChecked(subtaskId: string, checked: boolean) {
  return run(async () => {
    const ctx = await loadSubtask(subtaskId);
    await rpc(ctx, "set_order_subtask", { p_subtask: subtaskId, p_checked: checked, p_actor: ctx.profile.id });
    refresh(ctx.order.id);
  });
}

export async function setSubtaskInput(subtaskId: string, value: string) {
  return run(async () => {
    const ctx = await loadSubtask(subtaskId);
    await rpc(ctx, "set_order_subtask_input", { p_subtask: subtaskId, p_value: value ?? "", p_actor: ctx.profile.id });
    refresh(ctx.order.id);
  });
}

/** "Release next task": completes this task and releases the next ones. */
export async function releaseTask(taskId: string) {
  return run(async () => {
    const ctx = await loadTask(taskId);
    if (!canInteractWithTask(ctx.profile, ctx.task, ctx.order)) throw new ForbiddenError("Not allowed");
    const result = (await rpc(ctx, "release_order_task", { p_task: taskId, p_actor: ctx.profile.id, p_from_machine: false })) as
      { released: string[]; finished: boolean };
    // TODO: notification, for each released task without an assigned employee
    // await sendTaskNotification({
    //   event: "startTask", task: releasedTask,
    //   recipients: releasedTask.department === "doctor" ? (doctorUser ? [doctorUser] : [distributorUser])
    //     : releasedTask.employee_id ? employees.filter((u) => u.id === releasedTask.employee_id)
    //     : employees.filter((e) => e.department === releasedTask.department),
    //   currentUser
    // });
    refresh(ctx.order.id);
    return result;
  });
}

/** "Redo": repeats the selected tasks (they must belong to the order of taskId). */
export async function redoTasks(taskIds: string[], motive: string) {
  return run(async () => {
    if (!taskIds.length) throw new Error("Select at least one task");
    const ctx = await loadTask(taskIds[0]);
    if (!isStaff(ctx.profile)) throw new ForbiddenError("Not allowed");
    if (ctx.order.status === "finished") throw new Error("The order is finished");
    await rpc(ctx, "redo_order_tasks", { p_tasks: taskIds, p_motive: motive, p_actor: ctx.profile.id });
    // TODO: notification for the first repeated task (it is released)
    // await sendTaskNotification({ event: "startTask", task: newTask, recipients: ..., currentUser });
    refresh(ctx.order.id);
  });
}

/** Assign / reassign: staff, or the order's doctor / distributor on a doctor task. */
export async function assignTask(taskId: string, userId: string) {
  return run(async () => {
    const ctx = await loadTask(taskId);
    if (!hasManagingPermissions(ctx.profile)) throw new ForbiddenError("Not allowed");
    if (ctx.task.status === "completed") throw new Error("This task is already completed");
    const { data: u } = await ctx.admin.from("profiles").select("id, role").eq("id", userId).maybeSingle();
    const ok = !!u && (u.role === "employee" || u.role === "supervisor" ||
      (ctx.task.department === "doctor" && (userId === ctx.order.doctor_id || userId === ctx.order.distributor_id)));
    if (!ok) throw new Error("This person can't be assigned to this task");
    await rpc(ctx, "assign_order_task", { p_task: taskId, p_user: userId });
    // TODO: notification
    // await sendTaskNotification({
    //   event: task.status === "in_progress" ? "taskReassigned" : task.status === "pending" ? "pendingTaskAssigned" : "taskAssigned",
    //   task, currentUser, recipients: [user]
    // });
    refresh(ctx.order.id);
  });
}

export async function setNonConformity(taskId: string, motive: string | null) {
  return run(async () => {
    const ctx = await loadTask(taskId);
    if (!canSetNonConform(ctx.profile)) throw new ForbiddenError("Not allowed");
    if (ctx.task.status !== "completed") throw new Error("Only completed tasks can be marked");
    if (motive !== null && !motive.trim()) throw new Error("Motive is required.");
    await rpc(ctx, "set_task_non_conforming", { p_task: taskId, p_motive: motive ?? "" });
    refresh(ctx.order.id);
  });
}

// ---------------------------------------------------------------- machines

/** Machine picker: tasks of another order (by lote) that can join this machine. */
export async function findMachineTasks(lote: string, machineModel: string, exclude: string[]) {
  return run(async () => {
    const ctx = await authorize();
    if (!isStaff(ctx.profile)) throw new ForbiddenError("Not allowed");
    const { data: o } = await ctx.admin.from("orders").select("id").eq("lote", (lote ?? "").trim()).maybeSingle();
    if (!o) return { found: false as const, tasks: [] };
    const { data: tasks } = await ctx.admin.from("order_tasks").select("id, title_pt, title_en, status, machine_status")
      .eq("order_id", o.id).eq("machine_model", machineModel).neq("status", "completed");
    return {
      found: true as const,
      tasks: (tasks ?? []).filter((t) => t.machine_status !== "done" && !exclude.includes(t.id))
        .map((t) => ({ id: t.id, title: t.title_pt || t.title_en || t.id, status: t.status })),
    };
  });
}

export async function startMachine(taskId: string, input: {
  machineId: string; durationHours: number; parameters: Record<string, string>; batch: { lote: string; task_id: string }[];
}) {
  return run(async () => {
    const ctx = await loadTask(taskId);
    if (!canInteractWithTask(ctx.profile, ctx.task, ctx.order) || !isStaff(ctx.profile)) throw new ForbiddenError("Not allowed");
    const batch = [{ lote: ctx.order.lote, task_id: taskId }, ...input.batch.filter((b) => b.lote.trim() && b.lote.trim() !== ctx.order.lote)];
    const result = (await rpc(ctx, "start_order_machine", {
      p_machine: input.machineId, p_batch: batch, p_duration: input.durationHours, p_parameters: input.parameters ?? {},
      p_trigger_lote: ctx.order.lote, p_actor: ctx.profile.id,
    })) as { lote: string; skipped?: boolean; reason?: string; input?: string }[];
    revalidatePath("/machines");
    refresh(ctx.order.id);
    return result;
  });
}

/** Called by the countdown when it reaches 0. Only the first call does something. */
export async function finishMachine(taskId: string) {
  return run(async () => {
    const ctx = await loadTask(taskId);
    const result = (await rpc(ctx, "finish_order_machine", { p_task: taskId, p_actor: ctx.profile.id })) as
      { done: boolean; completed?: boolean };
    // TODO: notification to the task's employee
    // await sendTaskNotification({
    //   event: allSubtasksChecked ? "machineDoneTaskCompleted" : "machineDoneTaskInProgress",
    //   task, currentUser, recipients: [assignedUser]
    // });
    revalidatePath("/machines");
    refresh(ctx.order.id);
    return result;
  });
}

// ---------------------------------------------------------------- Work Plan (Task Board / Task Tracking)

/** "Start" on the Task Board: the employee takes a released task of their department (or assigned to them). */
export async function acceptTask(taskId: string) {
  return run(async () => {
    const ctx = await loadTask(taskId);
    const me = ctx.profile;
    if (!isStaff(me)) throw new ForbiddenError("Not allowed");
    const t = ctx.task;
    if (!(me.role === "supervisor" || t.employee_id === me.id || (!t.employee_id && !!t.department && t.department === me.department))) {
      throw new ForbiddenError("This task is not for your department");
    }
    await rpc(ctx, "accept_order_task", { p_task: taskId, p_actor: me.id });
    refresh(ctx.order.id);
    revalidatePath("/work-plan");
  });
}

const PRIORITIES = ["low", "medium", "high", "urgent", "critical"] as const;

/** Priority dot on Task Tracking: supervisors, Sales and Client Support, Logistics, or the task's department. */
export async function setTaskPriority(taskId: string, priority: (typeof PRIORITIES)[number]) {
  return run(async () => {
    if (!PRIORITIES.includes(priority)) throw new Error("Invalid priority");
    const ctx = await loadTask(taskId);
    const me = ctx.profile;
    const ok = me.role === "supervisor" || ["Sales and Client Support", "Logistics"].includes(me.department ?? "")
      || (isStaff(me) && !!ctx.task.department && ctx.task.department === me.department);
    if (!ok) throw new ForbiddenError("Not allowed");
    await rpc(ctx, "set_order_task_priority", { p_task: taskId, p_priority: priority });
    // TODO: notification (doctor tasks only)
    // if (task.department === "doctor") {
    //   const recipient = (order?.distributor_id && distributors.find((u) => u.id === order.distributor_id)) || (order?.doctor_id && doctors.find((u) => u.id === order.doctor_id));
    //   if (recipient) {
    //     const lang = (recipient.preferred_language === "pt" || recipient.system_language === "pt") ? "pt" : "en";
    //     await sendTaskNotification({ event: "priorityUpdated", task, currentUser, recipients: [recipient], lang });
    //     toast.success("Message sent to doctor/distributor.")
    //   } else toast.error("Message failed. No doctor/distributor found.")
    // }
    refresh(ctx.order.id);
    revalidatePath("/work-plan");
  });
}
