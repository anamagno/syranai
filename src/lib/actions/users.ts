"use server";

import { revalidatePath } from "next/cache";
import { authorize, run } from "./guard";
import {
  canApproveInvites, canApproveSignups, canAssignDistributor, canViewUsersPage, sendsInvitesDirectly, type UsersPageRole,
} from "@/lib/users";
import type { TablesInsert, TablesUpdate } from "@/types/database";
import type { Profile } from "@/lib/auth/roles";
import { createAdminClient } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof createAdminClient>;

const PAGE_PATH: Record<UsersPageRole, string> = {
  supervisor: "/users/supervisors",
  employee: "/users/employees",
  distributor: "/users/distributors",
  doctor: "/users/doctors",
};
const ROLES = Object.keys(PAGE_PATH) as UsersPageRole[];
const siteUrl = () => (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, "");

function cleanEmail(email: string) {
  const e = (email ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new Error("Please enter a valid email address");
  return e;
}
function checkRole(role: string): UsersPageRole {
  if (!ROLES.includes(role as UsersPageRole)) throw new Error("Unknown role");
  return role as UsersPageRole;
}

/** Finds a login by email (Supabase has no "get by email", so it pages through the list). */
async function findAuthUser(admin: Admin, email: string) {
  for (let page = 1; page < 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(error.message);
    const hit = data.users.find((u) => u.email?.toLowerCase() === email);
    if (hit) return hit;
    if (data.users.length < 1000) return null;
  }
  return null;
}

/**
 * Sends the invitation email (Supabase creates the login, unconfirmed).
 * The link opens /auth/confirm -> set a password -> onboarding with the invited role.
 */
async function sendInviteEmail(admin: Admin, email: string) {
  const { error } = await admin.auth.admin.inviteUserByEmail(email, {
    redirectTo: `${siteUrl()}/auth/confirm`,
  });
  if (error) {
    if (/already been registered|already registered|exists/i.test(error.message)) {
      throw new Error("This email already has a login. Delete it in Supabase (Authentication) or ask the person to reset their password.");
    }
    throw new Error(`The invitation email could not be sent: ${error.message}`);
  }
}

type ExtraFields = Pick<TablesInsert<"invites">,
  "name" | "phone" | "country" | "doctor_code" | "clinic_name" | "company_name" | "special_request" | "is_old_user">;

/**
 * One invitation, same rules as the old pages:
 * - not if the email was already invited (and not used) or already has a profile
 * - supervisors and Sales and Client Support send it now: status "sent"
 * - everyone else: status "pending", waiting for supervisors / Sales to approve it
 * - a distributor inviting a doctor links the doctor to themselves
 */
async function createInvite(
  admin: Admin,
  me: Profile,
  email: string,
  role: UsersPageRole,
  extra: ExtraFields = {},
): Promise<"sent" | "pending" | "exists"> {
  const { data: existingInvite, error: e1 } = await admin.from("invites")
    .select("id, status").ilike("email", email).neq("status", "used").maybeSingle();
  if (e1) throw e1;
  if (existingInvite) return "exists";
  const { data: existingUser, error: e2 } = await admin.from("profiles").select("id").ilike("email", email).maybeSingle();
  if (e2) throw e2;
  if (existingUser) return "exists";

  const direct = sendsInvitesDirectly(me, role);
  if (direct) await sendInviteEmail(admin, email);

  const { error } = await admin.from("invites").insert({
    email,
    role,
    status: direct ? "sent" : "pending",
    invited_by_id: me.id,
    distributor_id: role === "doctor" && me.role === "distributor" ? me.id : null,
    ...extra,
  } as TablesInsert<"invites">);
  if (error) throw new Error(error.message.includes("invites_email_key") ? "This email was already invited" : error.message);

  if (!direct) {
    // TODO: send notification "inviteWaitingAproval" to supervisors and Sales and Client Support
  }
  return direct ? "sent" : "pending";
}

/** "Invite New ..." dialog. */
export async function inviteUser(input: { email: string; role: string }) {
  return run(async () => {
    const role = checkRole(input.role);
    const { profile, admin } = await authorize({ check: (p) => canViewUsersPage[role](p) });
    const email = cleanEmail(input.email);
    const result = await createInvite(admin, profile, email, role);
    if (result === "exists") throw new Error("User already invited or already registered");
    revalidatePath(PAGE_PATH[role]);
    return { result };
  });
}

/** "Invite Existing ..." dialog: people from the old DentLabSoft (preregistered_users). */
export async function inviteExistingUsers(input: { role: string; ids: string[] }) {
  return run(async () => {
    const role = checkRole(input.role);
    if (role !== "doctor" && role !== "distributor") throw new Error("Only doctors and distributors can be invited this way");
    const { profile, admin } = await authorize({ check: (p) => canViewUsersPage[role](p) && p.role !== "distributor" });
    const ids = [...new Set(input.ids ?? [])];
    if (!ids.length) throw new Error("Select at least one person");

    const { data: people, error } = await admin.from("preregistered_users").select("*").in("id", ids).eq("role", role);
    if (error) throw new Error(error.message);

    let sent = 0, pending = 0, skipped = 0;
    const failed: string[] = [];
    for (const p of people) {
      try {
        const result = await createInvite(admin, profile, cleanEmail(p.email), role, {
          is_old_user: true,
          name: p.name || null,
          phone: p.phone || null,
          country: p.country || null,
          doctor_code: role === "doctor" ? p.doctor_code || null : null,
          clinic_name: role === "doctor" ? p.clinic_name || null : null,
          company_name: role === "distributor" ? p.company_name || null : null,
          special_request: p.special_request || null,
        });
        if (result === "exists") { skipped++; continue; }
        if (result === "sent") sent++; else pending++;
        await admin.from("preregistered_users").update({ is_invited: true }).eq("id", p.id);
      } catch (e) {
        failed.push(`${p.email}: ${(e as Error).message}`);
      }
    }
    revalidatePath(PAGE_PATH[role]);
    return { sent, pending, skipped, failed };
  });
}

/** Invitations waiting for approval: supervisors / Sales approve = send now, deny = delete. */
export async function approveInvite(inviteId: string) {
  return run(async () => {
    const { admin } = await authorize({ check: canApproveInvites });
    const { data: inv, error } = await admin.from("invites").select("id, email, role, status").eq("id", inviteId).single();
    if (error) throw new Error(error.message);
    if (inv.status !== "pending") throw new Error("This invitation is no longer waiting for approval");
    await sendInviteEmail(admin, inv.email.toLowerCase());
    const { error: e2 } = await admin.from("invites").update({ status: "sent" }).eq("id", inviteId);
    if (e2) throw e2;
    revalidatePath(PAGE_PATH[inv.role as UsersPageRole] ?? "/users/doctors");
  });
}

export async function denyInvite(inviteId: string) {
  return run(async () => {
    const { admin } = await authorize({ check: canApproveInvites });
    const { data: inv, error } = await admin.from("invites").delete().eq("id", inviteId).eq("status", "pending").select("role").maybeSingle();
    if (error) throw new Error(error.message);
    revalidatePath(PAGE_PATH[(inv?.role as UsersPageRole) ?? "doctor"]);
  });
}

/**
 * X on "Pending Invitations" (sent, not signed up yet): deletes the invitation and,
 * like the old app, the login that was created for it, but never a login that already has a profile.
 * Distributors can only delete their own invitations.
 */
export async function deleteSentInvite(inviteId: string) {
  return run(async () => {
    const { data: inv0, error: e0 } = await createAdminClient()
      .from("invites").select("id, email, role, status, invited_by_id").eq("id", inviteId).single();
    if (e0) throw e0;
    const role = checkRole(inv0.role);
    const { profile, admin } = await authorize({ check: (p) => canViewUsersPage[role](p) });
    if (inv0.status !== "sent") throw new Error("Only sent invitations can be deleted here");
    if (profile.role === "distributor" && inv0.invited_by_id !== profile.id) throw new Error("You can only delete your own invitations");

    const email = inv0.email.toLowerCase();
    const { error } = await admin.from("invites").delete().eq("id", inviteId);
    if (error) throw new Error(error.message);

    const { data: hasProfile } = await admin.from("profiles").select("id").ilike("email", email).maybeSingle();
    if (!hasProfile) {
      const login = await findAuthUser(admin, email);
      if (login) await admin.auth.admin.deleteUser(login.id);
    }
    revalidatePath(PAGE_PATH[role]);
  });
}

/** People who signed up on their own (profile status pending): approve or deny. */
export async function setSignupStatus(userId: string, status: "approved" | "denied") {
  return run(async () => {
    const { data: user, error: e0 } = await createAdminClient().from("profiles").select("id, role, status").eq("id", userId).single();
    if (e0) throw e0;
    const role = checkRole(user.role);
    const { admin } = await authorize({ check: (p) => canApproveSignups(p, role) });
    if (user.status !== "pending") throw new Error("This user is no longer waiting for approval");
    const { error } = await admin.from("profiles").update({ status }).eq("id", userId);
    if (error) throw new Error(error.message);
    revalidatePath(PAGE_PATH[role]);
  });
}

/** Doctors page: assign or clear a doctor's distributor (supervisors and Sales). */
export async function assignDistributor(doctorId: string, distributorId: string | null) {
  return run(async () => {
    const { admin } = await authorize({ check: canAssignDistributor });
    const { data: doctor, error: e1 } = await admin.from("profiles").select("id, role").eq("id", doctorId).single();
    if (e1) throw e1;
    if (doctor.role !== "doctor") throw new Error("This user is not a doctor");
    if (distributorId) {
      const { data: dist, error: e2 } = await admin.from("profiles").select("id, role").eq("id", distributorId).single();
      if (e2) throw e2;
      if (dist.role !== "distributor") throw new Error("This user is not a distributor");
    }
    const { error } = await admin.from("profiles").update({ distributor_id: distributorId }).eq("id", doctorId);
    if (error) throw new Error(error.message);
    revalidatePath("/users/doctors");
    revalidatePath("/users/distributors");
  });
}

/** 💬 Message dialog. */
export async function sendUserMessage(input: { toUserId: string; subject: string; body: string }) {
  return run(async () => {
    await authorize({ roles: ["supervisor", "employee", "distributor"] });
    if (!input.subject?.trim() || !input.body?.trim()) throw new Error("Subject and message are required");
    // TODO: send notification "personal" (notifications table + email), as the old sendNotification did
    throw new Error("Messages are not connected yet.");
  });
}

/* ------------------------------------------------------------------ */
/* User profile page (old UserProfile.jsx)                             */
/* ------------------------------------------------------------------ */

const SALES_EDITABLE = ["doctor_code", "clinic_name", "request", "company_name", "country"] as const;
const EDITABLE_BY_TARGET: Record<string, readonly string[]> = {
  doctor: ["name", "phone", "doctor_code", "clinic_name", "request"],
  distributor: ["name", "phone", "company_name", "country", "request"],
  employee: ["name", "phone", "department"],
  supervisor: ["name", "phone"],
};

export type ProfileForm = Partial<Record<
  "name" | "phone" | "doctor_code" | "clinic_name" | "request" | "company_name" | "country" | "department", string
>>;

/**
 * Supervisors edit anyone; Sales and Client Support edit doctors and distributors
 * (not their name or phone). Only the fields of the target's role are saved.
 */
export async function updateUserProfile(targetId: string, form: ProfileForm) {
  return run(async () => {
    const { data: target, error: e0 } = await createAdminClient().from("profiles").select("id, role").eq("id", targetId).single();
    if (e0) throw new Error("User not found");
    const { profile, admin } = await authorize({
      check: (p) => p.role === "supervisor" || (p.department === "Sales and Client Support" && (target.role === "doctor" || target.role === "distributor")),
    });

    const byTarget = EDITABLE_BY_TARGET[target.role] ?? [];
    const allowed = profile.role === "supervisor" ? byTarget : byTarget.filter((k) => (SALES_EDITABLE as readonly string[]).includes(k));

    const patch: Record<string, string | null> = {};
    for (const key of allowed) {
      if (!(key in form)) continue;
      const v = (form[key as keyof ProfileForm] ?? "").trim();
      patch[key] = v === "" ? null : v;
    }
    if ("name" in patch && !patch.name) throw new Error("Name is required");
    if (patch.department) {
      const { data: dept } = await admin.from("departments").select("name").eq("name", patch.department).eq("is_active", true).maybeSingle();
      if (!dept) throw new Error("That department doesn't exist or is inactive");
    }
    if (!Object.keys(patch).length) throw new Error("Nothing to save");

    const { error } = await admin.from("profiles").update(patch as TablesUpdate<"profiles">).eq("id", targetId);
    if (error) throw new Error(error.message);
    revalidatePath(`/users/${targetId}`);
    revalidatePath(PAGE_PATH[target.role as UsersPageRole] ?? "/users/doctors");
  });
}

/**
 * "Delete Account" (supervisors only) = block:
 * - a distributor's doctors are unlinked first (as before)
 * - the login is deleted, so they can never sign in again
 * - the profile stays (is_active = false, status = approved) so old orders, tasks and history keep their name
 */
export async function blockUserAccount(targetId: string) {
  return run(async () => {
    const { profile, admin } = await authorize({ roles: ["supervisor"] });
    if (targetId === profile.id) throw new Error("You can't delete your own account here");
    const { data: target, error: e0 } = await admin.from("profiles").select("id, role").eq("id", targetId).single();
    if (e0) throw new Error("User not found");

    if (target.role === "distributor") {
      const { error } = await admin.from("profiles").update({ distributor_id: null }).eq("distributor_id", targetId);
      if (error) throw new Error(`Couldn't unlink the distributor's doctors: ${error.message}`);
    }

    const { error: authErr } = await admin.auth.admin.deleteUser(targetId);
    if (authErr && !/not found/i.test(authErr.message)) throw new Error(`Couldn't delete the login: ${authErr.message}`);

    const { error } = await admin.from("profiles").update({ is_active: false, status: "approved" }).eq("id", targetId);
    if (error) throw new Error(`The login was deleted, but the profile wasn't updated: ${error.message}`);

    revalidatePath(PAGE_PATH[target.role as UsersPageRole] ?? "/users/doctors");
    return { backTo: PAGE_PATH[target.role as UsersPageRole] ?? "/" };
  });
}

/** Cancels a deletion request ("Signout Requests" -> Restore): the account works again. Supervisors only. */
export async function restoreUserAccount(targetId: string) {
  return run(async () => {
    const { admin } = await authorize({ roles: ["supervisor"] });
    const { data: target, error: e0 } = await admin.from("profiles").select("id, role, status, is_active").eq("id", targetId).single();
    if (e0) throw new Error("User not found");
    if (target.is_active || target.status !== "pending") throw new Error("This user has no pending deletion request");

    const { error } = await admin.from("profiles").update({ status: "approved", is_active: true })
      .eq("id", targetId).eq("status", "pending").eq("is_active", false);
    if (error) throw new Error(error.message);

    // TODO: send notification to the user (deletion request cancelled)
    revalidatePath(PAGE_PATH[target.role as UsersPageRole] ?? "/users/doctors");
  });
}
