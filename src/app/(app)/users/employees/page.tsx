import { requireApprovedProfile } from "@/lib/auth/session";
import { canViewUsersPage } from "@/lib/users";
import { loadEmployeeTaskStats, loadUsersPage } from "@/lib/queries/users";
import { NoAccess } from "@/components/layout/NoAccess";
import { EmployeesView } from "@/components/users/UsersPages";

export const metadata = { title: "Employees" };

export default async function EmployeesPage() {
  const me = await requireApprovedProfile();
  if (!canViewUsersPage.employee(me)) return <NoAccess role={me.role} />;
  const data = await loadUsersPage(me, "employee");
  const stats = await loadEmployeeTaskStats(data.people.map((p) => p.id));
  return <EmployeesView meId={me.id} {...data} stats={stats} />;
}
