"use server";

import { revalidatePath } from "next/cache";
import { authorize, ForbiddenError, run } from "./guard";
import { createClient } from "@/lib/supabase/server";
import {
  acceptsTerms, canCancelOrders, canEditArea, canEditDates, canEditDelivery, canEditDistributor, canEditPayment,
  hasSupervisorPermissions, isIT, isStaff, isSupervisor,
} from "@/lib/orders/permissions";
import type { Database, Json, TablesUpdate } from "@/types/database";

/**
 * Order detail page: order-level actions (header, cards, footer buttons).
 * Same rules as Base44's OrderDetail. Notifications are kept as comments (TODO).
 */

type OrderRow = Database["public"]["Tables"]["orders"]["Row"];

/** The user must be able to see the order (RLS, same as the orders list). Returns the full row. */
async function loadOrder(orderId: string) {
  const ctx = await authorize();
  const db = await createClient();
  const { data: visible } = await db.from("orders").select("id").eq("id", orderId).maybeSingle();
  if (!visible) throw new ForbiddenError("Order not found");
  const { data: order, error } = await ctx.admin.from("orders").select("*").eq("id", orderId).single();
  if (error) throw new Error(error.message);
  return { ...ctx, order };
}

const refresh = (orderId: string) => { revalidatePath(`/orders/${orderId}`); revalidatePath("/orders"); };

async function patchOrder(ctx: Awaited<ReturnType<typeof loadOrder>>, patch: TablesUpdate<"orders">) {
  const { error } = await ctx.admin.from("orders").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", ctx.order.id);
  if (error) throw new Error(error.message);
  refresh(ctx.order.id);
}

const blocked = (o: OrderRow) => o.status === "cancelled";

// ---------------------------------------------------------------- header

export async function setOrderUrgency(orderId: string, urgent: boolean) {
  return run(async () => {
    const ctx = await loadOrder(orderId);
    if (!hasSupervisorPermissions(ctx.profile)) throw new ForbiddenError("Not allowed");
    if (ctx.order.is_old_order || ctx.order.status === "finished" || blocked(ctx.order)) throw new Error("This order can't be changed");
    const wasUrgent = ctx.order.priority === "urgent";
    await patchOrder(ctx, { priority: urgent ? "urgent" : "low" });
    if (!wasUrgent && urgent) {
      // TODO: notification
      // await sendOrderNotification({ event: "setUrgent", order: { ...order, priority: "urgent" }, currentUser, recipients: salesUsers });
    }
  });
}

export async function setOrderPayment(orderId: string, payment: "to_pay" | "paid") {
  return run(async () => {
    const ctx = await loadOrder(orderId);
    if (!canEditPayment(ctx.profile)) throw new ForbiddenError("Not allowed");
    const paid_at = payment === "paid" ? (ctx.order.paid_at ?? new Date().toISOString()) : null;
    await patchOrder(ctx, { payment, paid_at });
  });
}

export async function setOrderDelivery(orderId: string, delivery: "waiting" | "sent" | "received") {
  return run(async () => {
    const ctx = await loadOrder(orderId);
    if (!canEditDelivery(ctx.profile)) throw new ForbiddenError("Not allowed");
    const delivered_at = delivery === "received" ? (ctx.order.delivered_at ?? new Date().toISOString()) : null;
    await patchOrder(ctx, { delivery, delivered_at });
  });
}

export async function addOrderRequest(orderId: string, description: string) {
  return run(async () => {
    const ctx = await loadOrder(orderId);
    if (!isStaff(ctx.profile)) throw new ForbiddenError("Not allowed");
    const text = (description ?? "").trim().slice(0, 500);
    if (!text) throw new Error("Type the request");
    const { error } = await ctx.admin.from("order_requests").insert({ order_id: orderId, description: text, created_by_id: ctx.profile.id });
    if (error) throw new Error(error.message);
    refresh(orderId);
  });
}

export async function deleteOrderRequest(orderId: string, requestId: string) {
  return run(async () => {
    const ctx = await loadOrder(orderId);
    const { data: r } = await ctx.admin.from("order_requests").select("created_by_id").eq("id", requestId).eq("order_id", orderId).maybeSingle();
    if (!r) throw new Error("Request not found");
    if (r.created_by_id !== ctx.profile.id) throw new ForbiddenError("Only who added the request can remove it");
    const { error } = await ctx.admin.from("order_requests").delete().eq("id", requestId);
    if (error) throw new Error(error.message);
    refresh(orderId);
  });
}

/** Doctor (or distributor without doctor) accepts the Terms: the order starts. */
export async function acceptOrderTerms(orderId: string) {
  return run(async () => {
    const ctx = await loadOrder(orderId);
    if (!acceptsTerms(ctx.profile, ctx.order)) throw new ForbiddenError("Not allowed");
    if (ctx.order.status !== "awaiting_terms") return;
    await patchOrder(ctx, { status: "processing" });
    // TODO: notification
    // await sendOrderNotification({ event: "acceptedTerms", order, currentUser, recipients: salesUsers });
  });
}

// ---------------------------------------------------------------- cards

export async function setUnregisteredDoctor(orderId: string, name: string) {
  return run(async () => {
    const ctx = await loadOrder(orderId);
    await patchOrder(ctx, { unregistered_doctor_name: (name ?? "").trim() || null });
  });
}

export async function setShippingAddress(orderId: string, address: string) {
  return run(async () => {
    const ctx = await loadOrder(orderId);
    const p = ctx.profile;
    if (ctx.order.is_old_order) throw new Error("This order can't be changed");
    if (p.role === "doctor") {
      const { data: started } = await ctx.admin.from("order_tasks").select("id").eq("order_id", orderId)
        .eq("phase", "delivery").neq("status", "none").limit(1);
      if (ctx.order.doctor_id !== p.id || started?.length || blocked(ctx.order)) throw new ForbiddenError("The address can't be changed anymore");
    } else if (!(isSupervisor(p) || p.department === "Logistics")) throw new ForbiddenError("Not allowed");
    await patchOrder(ctx, { shipping_address: (address ?? "").trim() || null });
  });
}

export async function setOrderDistributor(orderId: string, distributorId: string) {
  return run(async () => {
    const ctx = await loadOrder(orderId);
    if (!canEditDistributor(ctx.profile)) throw new ForbiddenError("Not allowed");
    const { data: d } = await ctx.admin.from("profiles").select("id").eq("id", distributorId).eq("role", "distributor").maybeSingle();
    if (!d) throw new Error("Distributor not found");
    await patchOrder(ctx, { distributor_id: distributorId });
  });
}

/** Lote (reference). Everything else links by order id, so only the order changes. */
export async function renameOrderLote(orderId: string, lote: string) {
  return run(async () => {
    const ctx = await loadOrder(orderId);
    if (!hasSupervisorPermissions(ctx.profile) || ctx.order.is_old_order) throw new ForbiddenError("Not allowed");
    const value = (lote ?? "").trim();
    if (!value) throw new Error("Type the lote");
    if (value === ctx.order.lote) return;
    const { error } = await ctx.admin.from("orders").update({ lote: value, updated_at: new Date().toISOString() }).eq("id", orderId);
    if (error) throw new Error(error.code === "23505" ? `Lote "${value}" is already used by another order` : error.message);
    refresh(orderId);
  });
}

// ---------------------------------------------------------------- timeline

const dateOnly = (v: string | null) => (v ? v.slice(0, 10) : null);

export async function setExpectedCompletion(orderId: string, date: string) {
  return run(async () => {
    const ctx = await loadOrder(orderId);
    if (!canEditDates(ctx.profile)) throw new ForbiddenError("Not allowed");
    if (!date) throw new Error("Choose a date");
    await patchOrder(ctx, { expected_completion_date: dateOnly(date) });
  });
}

/** After "Send to doctor" in the completion message (first time = the date is now confirmed). */
export async function sendCompletionMessage(orderId: string, input: { first: boolean; lang: "en" | "pt"; motive: string }) {
  return run(async () => {
    const ctx = await loadOrder(orderId);
    if (!canEditDates(ctx.profile)) throw new ForbiddenError("Not allowed");
    if (!input.first && !input.motive.trim()) throw new Error("Type the motive");
    // TODO: notification
    // await sendOrderNotification({
    //   event: isFirst ? "setCompletion" : "updatedCompletion",
    //   order, currentUser, recipients: [doctor], delay_motive: isFirst ? "" : motive, lang
    // });
    if (input.first) await patchOrder(ctx, { expected_completion_confirmed: true });
  });
}

export async function setSurgeryDate(orderId: string, date: string | null) {
  return run(async () => {
    const ctx = await loadOrder(orderId);
    if (!canEditDates(ctx.profile)) throw new ForbiddenError("Not allowed");
    await patchOrder(ctx, { surgery_date: dateOnly(date) });
  });
}

/** Setting the paid date also marks the order as paid. */
export async function setPaidDate(orderId: string, date: string) {
  return run(async () => {
    const ctx = await loadOrder(orderId);
    if (!canEditPayment(ctx.profile)) throw new ForbiddenError("Not allowed");
    if (!date) throw new Error("Choose a date");
    await patchOrder(ctx, { paid_at: new Date(`${date}T12:00:00Z`).toISOString(), payment: "paid" });
  });
}

// ---------------------------------------------------------------- restoration area / associations

export async function setRestorationArea(orderId: string, area: { teeth: number[]; bones: string[] }) {
  return run(async () => {
    const ctx = await loadOrder(orderId);
    if (!canEditArea(ctx.profile) || ctx.order.is_old_order) throw new ForbiddenError("Not allowed");
    const { data: started } = await ctx.admin.from("order_tasks").select("id").eq("order_id", orderId)
      .neq("status", "none").neq("phase", "ordering").limit(1);
    if (started?.length) throw new Error("Production has started: the restoration area can't be changed");
    const UPPER = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
    const teeth = (area.teeth ?? []).map(Number).filter(Number.isFinite);
    const prev = (ctx.order.restoration_area ?? {}) as Record<string, Json>;
    await patchOrder(ctx, {
      restoration_area: { ...prev, teeth, bones: (area.bones ?? []).map(String) } as Json,
      jaw: teeth.length ? (teeth.some((t) => UPPER.includes(t)) ? "upper" : "lower") : ctx.order.jaw,
    });
  });
}

export async function associateOrder(orderId: string, lote: string) {
  return run(async () => {
    const ctx = await loadOrder(orderId);
    if (!isStaff(ctx.profile) || ctx.order.is_old_order) throw new ForbiddenError("Not allowed");
    if (!(lote ?? "").trim()) throw new Error("Enter an order reference.");
    const { data, error } = await ctx.admin.rpc("associate_orders", { p_order: orderId, p_other_lote: lote });
    if (error) throw new Error(error.message);
    revalidatePath(`/orders/${data}`);
    refresh(orderId);
  });
}

// ---------------------------------------------------------------- footer

/** "Create missing order tasks". */
export async function createMissingTasks(orderId: string) {
  return run(async () => {
    const ctx = await loadOrder(orderId);
    if (!hasSupervisorPermissions(ctx.profile)) throw new ForbiddenError("Not allowed");
    if (ctx.order.is_old_order && ctx.order.status === "finished") throw new Error("This order can't be changed");
    const { data, error } = await ctx.admin.rpc("create_order_tasks", { p_order: orderId });
    if (error) throw new Error(error.message);
    refresh(orderId);
    return data as number;
  });
}

/** Doctor's "Send request to cancel order" (only before their design task is completed). */
export async function requestOrderCancel(orderId: string) {
  return run(async () => {
    const ctx = await loadOrder(orderId);
    const p = ctx.profile;
    if (p.role !== "doctor" || ctx.order.doctor_id !== p.id) throw new ForbiddenError("Not allowed");
    if (blocked(ctx.order)) return;
    const { data: doctorTask } = await ctx.admin.from("order_tasks").select("status").eq("order_id", orderId)
      .eq("department", "doctor").order("sequence_order").limit(1).maybeSingle();
    if (doctorTask?.status === "completed") throw new Error("The design was already approved: the order can't be cancelled from here");
    await patchOrder(ctx, { request_cancel: true, cancelled_by_id: p.id, cancelled_at: new Date().toISOString() });
    // TODO: notification
    // await sendOrderNotification({ event: "cancelRequest", order, currentUser, recipients: salesUsers });
  });
}

export async function denyOrderCancel(orderId: string) {
  return run(async () => {
    const ctx = await loadOrder(orderId);
    if (!canCancelOrders(ctx.profile)) throw new ForbiddenError("Not allowed");
    await patchOrder(ctx, { request_cancel: false, cancelled_by_id: null, cancelled_at: null });
  });
}

export async function cancelOrder(orderId: string) {
  return run(async () => {
    const ctx = await loadOrder(orderId);
    if (!canCancelOrders(ctx.profile)) throw new ForbiddenError("Not allowed");
    const { error } = await ctx.admin.rpc("cancel_order", { p_order: orderId, p_actor: ctx.profile.id });
    if (error) throw new Error(error.message);
    refresh(orderId);
  });
}

/** IT only: deletes the order and everything that belongs to it. */
export async function deleteOrder(orderId: string) {
  return run(async () => {
    const ctx = await loadOrder(orderId);
    if (!isIT(ctx.profile)) throw new ForbiddenError("Not allowed");
    const { error } = await ctx.admin.rpc("delete_order", { p_order: orderId });
    if (error) throw new Error(error.message);
    revalidatePath("/orders");
  });
}
