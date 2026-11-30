import { requirePageRole } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAll } from "@/lib/queries/fetch-all";
import { CalendarView, type CalendarEvent, type StaffMember } from "@/components/calendar/CalendarView";

export const metadata = { title: "Calendar" };

/** Same access as before: supervisors and employees. */
export default async function CalendarPage() {
  const me = await requirePageRole(["supervisor", "employee"]);
  const db = await createClient();

  const events = await fetchAll((from, to) =>
    db.from("calendar_events").select("id, date, type, description, user_id").order("date").order("id").range(from, to),
  );

  // Names for the vacation days and the "search by employee" list.
  // Staff = employees + supervisors. Only id and name are read, on the server.
  const { data: staff } = await createAdminClient().from("profiles")
    .select("id, name, email")
    .in("role", ["employee", "supervisor"])
    .order("name");
  const people: StaffMember[] = (staff ?? []).map((s) => ({ id: s.id, name: s.name || s.email }));

  const nameOf = new Map(people.map((p) => [p.id, p.name]));
  const rows: CalendarEvent[] = events.map((e) => ({
    id: e.id, date: e.date, type: e.type, description: e.description,
    userId: e.user_id, userName: e.user_id ? (nameOf.get(e.user_id) ?? "Unknown") : null,
  }));

  return <CalendarView me={{ id: me.id, name: me.name ?? me.email }} events={rows} staff={people} />;
}
