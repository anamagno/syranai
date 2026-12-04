import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAll } from "./fetch-all";
import type { Profile } from "@/lib/auth/roles";
import { canApproveInvites, canApproveSignups, sendsInvitesDirectly, type UsersPageRole } from "@/lib/users";

/**
 * Data for the Users pages. Runs on the server AFTER the page checked access,
 * with the server key (doctors' and distributors' profiles aren't readable by other users through RLS).
 * Each page only receives the fields it shows.
 */
const PERSON = "id, name, email, phone, role, status, department, doctor_code, clinic_name, company_name, country, request, distributor_id, is_integrated";

export type Person = {
  id: string; name: string | null; email: string; phone: string | null; role: string; status: string;
  department: string | null; doctor_code: string | null; clinic_name: string | null; company_name: string | null;
  country: string | null; request: string | null; distributor_id: string | null; is_integrated: boolean;
};
export type InviteRow = {
  id: string; email: string; role: string; isOldUser: boolean; invitedById: string;
  invitedByName: string | null; invitedByRole: string | null; distributorName: string | null;
};
export type PreRegistered = { id: string; name: string; email: string; country: string | null };

export async function loadUsersPage(me: Profile, role: UsersPageRole) {
  const admin = createAdminClient();

  // People of this role (approved). Distributors only see their own doctors.
  // Blocked accounts (is_active = false) are hidden from the lists
  let peopleQuery = admin.from("profiles").select(PERSON).eq("role", role).eq("is_active", true).order("name");
  if (role !== "supervisor") peopleQuery = peopleQuery.eq("status", "approved");
  if (role === "doctor" && me.role === "distributor") peopleQuery = peopleQuery.eq("distributor_id", me.id);
  const people = await peopleQuery;
  if (people.error) throw people.error;

  // Self sign-ups waiting for approval
  let pendingSignups: Person[] = [];
  if (role !== "supervisor" && canApproveSignups(me, role)) {
    const r = await admin.from("profiles").select(PERSON).eq("role", role).eq("status", "pending").eq("is_active", true).order("created_at");
    if (r.error) throw r.error;
    pendingSignups = r.data;
  }

  // Account deletion requests (status pending + is_active false). Only supervisors decide on them.
  let signoutRequests: Person[] = [];
  if (me.role === "supervisor") {
    const r = await admin.from("profiles").select(PERSON).eq("role", role).eq("status", "pending").eq("is_active", false).order("name");
    if (r.error) throw r.error;
    signoutRequests = r.data;
  }

  // Invitations: sent (not signed up yet) + waiting for an admin's approval
  let invQuery = admin.from("invites")
    .select("id, email, role, status, is_old_user, invited_by_id, distributor_id")
    .eq("role", role).in("status", ["sent", "pending"]).order("created_at");
  if (me.role === "distributor") invQuery = invQuery.eq("invited_by_id", me.id);
  const invites = await invQuery;
  if (invites.error) throw invites.error;

  // Names of the people who invited / the distributors in the invitations
  const ids = [...new Set(invites.data.flatMap((i) => [i.invited_by_id, i.distributor_id]).filter(Boolean) as string[])];
  const names = new Map<string, { name: string | null; role: string }>();
  if (ids.length) {
    const r = await admin.from("profiles").select("id, name, email, role").in("id", ids);
    if (r.error) throw r.error;
    for (const p of r.data) names.set(p.id, { name: p.name || p.email, role: p.role });
  }
  const toInvite = (i: (typeof invites.data)[number]): InviteRow => ({
    id: i.id, email: i.email, role: i.role, isOldUser: i.is_old_user, invitedById: i.invited_by_id,
    invitedByName: names.get(i.invited_by_id)?.name ?? null,
    invitedByRole: names.get(i.invited_by_id)?.role ?? null,
    distributorName: i.distributor_id ? (names.get(i.distributor_id)?.name ?? null) : null,
  });
  const sentInvites = invites.data.filter((i) => i.status === "sent").map(toInvite);
  const pendingInvites = canApproveInvites(me) ? invites.data.filter((i) => i.status === "pending").map(toInvite) : [];

  return {
    people: people.data as Person[],
    pendingSignups,
    signoutRequests,
    sentInvites,
    pendingInvites,
    invitesDirectly: sendsInvitesDirectly(me, role),
  };
}

/** "Invite Existing ..." list: people from the old DentLabSoft. */
export async function loadPreRegistered(role: "doctor" | "distributor"): Promise<PreRegistered[]> {
  const admin = createAdminClient();
  const rows = await fetchAll((from, to) =>
    admin.from("preregistered_users").select("id, name, email, country").eq("role", role).order("name").order("id").range(from, to),
  );
  return rows;
}

/** Distributors (id + name), for the doctors page and the distributor cards. */
export async function loadDistributors() {
  const r = await createAdminClient().from("profiles").select("id, name, email, company_name")
    .eq("role", "distributor").eq("is_active", true).order("name");
  if (r.error) throw r.error;
  return r.data.map((d) => ({ id: d.id, name: d.name || d.email }));
}

/** Doctors per distributor, for the distributor cards. */
export async function loadDoctorsByDistributor() {
  const rows = await fetchAll((from, to) =>
    createAdminClient().from("profiles").select("name, email, distributor_id")
      .eq("role", "doctor").not("distributor_id", "is", null).order("name").order("id").range(from, to),
  );
  const map = new Map<string, string[]>();
  for (const d of rows) map.set(d.distributor_id!, [...(map.get(d.distributor_id!) ?? []), d.name || d.email]);
  return Object.fromEntries(map);
}

/**
 * Employees page badges, from their completed tasks:
 * total, overdue (took longer than planned) with the extra time, and non-conforming.
 */
export async function loadEmployeeTaskStats(employeeIds: string[]) {
  if (!employeeIds.length) return {};
  const rows = await fetchAll((from, to) =>
    createAdminClient().from("order_tasks")
      .select("employee_id, started_at, completed_at, duration_hours, non_conforming")
      .eq("status", "completed").in("employee_id", employeeIds).order("id").range(from, to),
  );
  const stats: Record<string, { total: number; overdueCount: number; overdueHours: number; nonConforming: number }> = {};
  for (const t of rows) {
    const s = (stats[t.employee_id!] ??= { total: 0, overdueCount: 0, overdueHours: 0, nonConforming: 0 });
    s.total++;
    if (t.non_conforming) s.nonConforming++;
    if (t.started_at && t.completed_at && t.duration_hours) {
      const actual = (new Date(t.completed_at).getTime() - new Date(t.started_at).getTime()) / 3_600_000;
      const over = actual - t.duration_hours;
      if (over > 0) { s.overdueCount++; s.overdueHours += over; }
    }
  }
  return stats;
}
