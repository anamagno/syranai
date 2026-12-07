"use server";

import { revalidatePath } from "next/cache";
import { authorize, run } from "./guard";
import type { TablesInsert } from "@/types/database";

/**
 * Calendar "Add Event" (old Calendar.jsx), same rules as before:
 * - supervisors and employees can add days
 * - vacation days ("personal") are always for yourself
 * - holidays and closed days are for the whole company
 * Days that already have that event are skipped (no duplicates).
 */
const TYPES = ["personal", "national_holiday", "closed"] as const;
type EventType = (typeof TYPES)[number];

export async function addCalendarEvents(input: { type: string; dates: string[] }) {
  return run(async () => {
    const { profile, admin } = await authorize({ roles: ["supervisor", "employee"] });

    if (!TYPES.includes(input.type as EventType)) throw new Error("Unknown event type");
    const type = input.type as EventType;
    const dates = [...new Set(input.dates ?? [])];
    if (!dates.length) throw new Error("Select at least one day");
    if (dates.length > 366) throw new Error("Too many days at once");
    for (const d of dates) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(new Date(`${d}T00:00:00Z`).getTime())) throw new Error(`Invalid date: ${d}`);
    }
    const userId = type === "personal" ? profile.id : null;

    // skip days that already have this event
    let q = admin.from("calendar_events").select("date").eq("type", type).in("date", dates);
    q = userId ? q.eq("user_id", userId) : q.is("user_id", null);
    const { data: existing, error: e1 } = await q;
    if (e1) throw e1;
    const taken = new Set(existing.map((e) => e.date));

    const rows: TablesInsert<"calendar_events">[] = dates
      .filter((d) => !taken.has(d))
      .map((date) => ({ date, type: type as TablesInsert<"calendar_events">["type"], user_id: userId, created_by_id: profile.id }));
    if (rows.length) {
      const { error } = await admin.from("calendar_events").insert(rows);
      if (error) throw new Error(error.message);
    }
    revalidatePath("/calendar");
    return { added: rows.length, skipped: dates.length - rows.length };
  });
}
