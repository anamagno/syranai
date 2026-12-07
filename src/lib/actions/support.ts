"use server";

import { revalidatePath } from "next/cache";
import { authorize, ForbiddenError, run } from "./guard";
import { isIT } from "@/lib/orders/permissions";

/**
 * Support tickets (Base44 SupportTicketButton): everyone reports bugs / suggestions,
 * IT (Information Technology) handles them. Notifications are kept as comments (TODO).
 */

export type TicketType = "bug" | "suggestion" | "other";
export type TicketStatus = "open" | "in_progress" | "resolved" | "closed";
export type TicketView = {
  id: string; title: string | null; description: string; type: TicketType; status: TicketStatus;
  location: string | null; notes: string | null; created_at: string; resolved_at: string | null;
  by_name: string | null; by_role: string | null;
};

const TYPES: TicketType[] = ["bug", "suggestion", "other"];
const STATUSES: TicketStatus[] = ["open", "in_progress", "resolved", "closed"];
const COLS = "id, title, description, type, status, location, notes, created_at, resolved_at, by:profiles!support_tickets_created_by_id_fkey ( name, email, role )";

type Row = {
  id: string; title: string | null; description: string; type: string; status: string; location: string | null;
  notes: string | null; created_at: string; resolved_at: string | null;
  by: { name: string | null; email: string; role: string } | null;
};
const view = (r: Row): TicketView => ({
  id: r.id, title: r.title, description: r.description, type: r.type as TicketType, status: r.status as TicketStatus,
  location: r.location, notes: r.notes, created_at: r.created_at, resolved_at: r.resolved_at,
  by_name: r.by ? (r.by.name || r.by.email) : null, by_role: r.by?.role ?? null,
});

/** "Report / Suggest" */
export async function createTicket(input: { type: TicketType; title: string; location: string; description: string }) {
  return run(async () => {
    const { profile, admin } = await authorize();
    const description = input.description.trim();
    if (!description) throw new Error("Describe the bug or suggestion");
    if (!TYPES.includes(input.type)) throw new Error("Invalid type");
    const { error } = await admin.from("support_tickets").insert({
      type: input.type, status: "open", description,
      title: input.title.trim() || null, location: input.location.trim() || null, created_by_id: profile.id,
    });
    if (error) throw new Error(error.message);
    // TODO: notification to the IT supervisors
    // await sendNotification({
    //   event: "supportTicket", currentUser,
    //   recipients: supervisors.filter(s => s.department === "IT (Information Technology)"),
    //   support_ticket: ticket?.data || ticket,
    // });
    revalidatePath("/", "layout");
  });
}

/** "My reports": the last 30 of the user. */
export async function myTickets() {
  return run(async () => {
    const { profile, admin } = await authorize();
    const { data, error } = await admin.from("support_tickets").select(COLS)
      .eq("created_by_id", profile.id).order("created_at", { ascending: false }).limit(30);
    if (error) throw new Error(error.message);
    return (data as unknown as Row[]).map(view);
  });
}

async function itOnly() {
  const ctx = await authorize();
  if (!isIT(ctx.profile)) throw new ForbiddenError("Only IT handles support tickets");
  return ctx;
}

/** IT: tickets by status (last 50). */
export async function listTickets(status: TicketStatus | "all") {
  return run(async () => {
    const { admin } = await itOnly();
    let q = admin.from("support_tickets").select(COLS).order("created_at", { ascending: false }).limit(50);
    if (status !== "all") q = q.eq("status", status);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return (data as unknown as Row[]).map(view);
  });
}

/** IT: change the status and/or the internal notes. */
export async function updateTicket(id: string, change: { status?: TicketStatus; notes?: string }) {
  return run(async () => {
    const { admin } = await itOnly();
    const patch: { status?: TicketStatus; notes?: string | null; resolved_at?: string } = {};
    if (change.status) {
      if (!STATUSES.includes(change.status)) throw new Error("Invalid status");
      patch.status = change.status;
      if (change.status === "resolved") patch.resolved_at = new Date().toISOString();
    }
    if (change.notes !== undefined) patch.notes = change.notes.trim() || null;
    const { error } = await admin.from("support_tickets").update(patch).eq("id", id);
    if (error) throw new Error(error.message);
    revalidatePath("/", "layout");
  });
}
