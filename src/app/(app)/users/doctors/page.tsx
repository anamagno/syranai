import { requireApprovedProfile } from "@/lib/auth/session";
import { canAssignDistributor, canOpenProfile, canViewUsersPage } from "@/lib/users";
import { loadDistributors, loadPreRegistered, loadUsersPage } from "@/lib/queries/users";
import { NoAccess } from "@/components/layout/NoAccess";
import { DoctorsView } from "@/components/users/UsersPages";

export const metadata = { title: "Doctors" };

/** Supervisors, Sales and distributors (distributors only see and invite their own doctors). */
export default async function DoctorsPage() {
  const me = await requireApprovedProfile();
  if (!canViewUsersPage.doctor(me)) return <NoAccess role={me.role} />;
  const isDistributor = me.role === "distributor";
  const canAssign = canAssignDistributor(me);
  const [data, distributors, preRegistered] = await Promise.all([
    loadUsersPage(me, "doctor"),
    canAssign ? loadDistributors() : Promise.resolve([]),
    isDistributor ? Promise.resolve([]) : loadPreRegistered("doctor"),
  ]);
  return (
    <DoctorsView meId={me.id} {...data} isDistributor={isDistributor} isSupervisor={me.role === "supervisor"}
      canAssign={canAssign} canOpenProfile={canOpenProfile(me)} distributors={distributors} preRegistered={preRegistered} />
  );
}
