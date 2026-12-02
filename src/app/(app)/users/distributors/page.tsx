import { requireApprovedProfile } from "@/lib/auth/session";
import { canOpenProfile, canViewUsersPage } from "@/lib/users";
import { loadDoctorsByDistributor, loadPreRegistered, loadUsersPage } from "@/lib/queries/users";
import { NoAccess } from "@/components/layout/NoAccess";
import { DistributorsView } from "@/components/users/UsersPages";

export const metadata = { title: "Distributors" };

export default async function DistributorsPage() {
  const me = await requireApprovedProfile();
  if (!canViewUsersPage.distributor(me)) return <NoAccess role={me.role} />;
  const [data, doctorsByDistributor, preRegistered] = await Promise.all([
    loadUsersPage(me, "distributor"),
    loadDoctorsByDistributor(),
    loadPreRegistered("distributor"),
  ]);
  return (
    <DistributorsView meId={me.id} {...data} doctorsByDistributor={doctorsByDistributor}
      preRegistered={preRegistered} canOpenProfile={canOpenProfile(me)} />
  );
}
