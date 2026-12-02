import type { Profile } from "@/lib/auth/roles";

/** Rules of the old Users pages (UsersSupervisors / Employees / Distributors / Doctors). */
export const SALES_DEPARTMENT = "Sales and Client Support";

type Who = Pick<Profile, "role" | "department" | "is_admin">;

export const isSales = (p: Who) => p.role === "employee" && p.department === SALES_DEPARTMENT;

/** Who can open each list page. */
export const canViewUsersPage = {
  supervisor: (p: Who) => p.role === "supervisor",
  employee: (p: Who) => p.role === "supervisor",
  distributor: (p: Who) => p.role === "supervisor" || isSales(p),
  doctor: (p: Who) => p.role === "supervisor" || isSales(p) || p.role === "distributor",
};
export type UsersPageRole = keyof typeof canViewUsersPage;

/**
 * Supervisors and Sales and Client Support send invitations directly.
 * Everyone else's invitations (e.g. distributors inviting doctors) wait for their approval.
 */
export const sendsInvitesDirectly = (p: Who, _invitedRole?: UsersPageRole) => p.role === "supervisor" || isSales(p);

/** Who approves / denies the invitations waiting for approval: the same people. */
export const canApproveInvites = (p: Who) => sendsInvitesDirectly(p);

/** Approve / deny people who signed up on their own (status pending). */
export const canApproveSignups = (p: Who, role: UsersPageRole) =>
  role === "doctor" ? p.role === "supervisor" : canViewUsersPage[role](p);

/** Assign a distributor to a doctor. */
export const canAssignDistributor = (p: Who) => p.role === "supervisor" || isSales(p);

/** "View profile" link on the cards. */
export const canOpenProfile = (p: Who) => p.role === "supervisor" || isSales(p);
