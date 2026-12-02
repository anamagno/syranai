import { requireApprovedProfile } from "@/lib/auth/session";
import { canViewUsersPage } from "@/lib/users";
import { loadUsersPage } from "@/lib/queries/users";
import { NoAccess } from "@/components/layout/NoAccess";
import { SupervisorsView } from "@/components/users/UsersPages";

export const metadata = { title: "Supervisors" };

export default async function SupervisorsPage() {
  const me = await requireApprovedProfile();
  if (!canViewUsersPage.supervisor(me)) return <NoAccess role={me.role} />;
  const data = await loadUsersPage(me, "supervisor");
  return <SupervisorsView meId={me.id} {...data} />;
}
