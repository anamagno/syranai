import { notFound } from "next/navigation";
import { requireApprovedProfile } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { NoAccess } from "@/components/layout/NoAccess";
import { UserProfileView } from "@/components/users/UserProfileView";

export const metadata = { title: "User Profile" };

const BACK: Record<string, string> = {
  doctor: "/users/doctors", distributor: "/users/distributors", employee: "/users/employees", supervisor: "/users/supervisors",
};

/** Supervisors open any profile; Sales and Client Support only doctors and distributors. */
export default async function UserProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await requireApprovedProfile();
  if (me.role !== "supervisor" && !(me.role === "employee" && me.department === "Sales and Client Support")) {
    return <NoAccess role={me.role} />;
  }
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  // Other people's profiles aren't readable through RLS: read on the server after the access check
  const admin = createAdminClient();
  const { data: user } = await admin.from("profiles")
    .select("id, name, email, role, phone, department, doctor_code, clinic_name, request, company_name, country, distributor_id, is_active")
    .eq("id", id).maybeSingle();
  if (!user) return <div className="p-8 text-center text-muted-foreground">User not found.</div>;

  const isSupervisor = me.role === "supervisor";
  const canEdit = isSupervisor || user.role === "doctor" || user.role === "distributor";
  if (!canEdit) return <NoAccess role={me.role} />;

  const [departments, distributor] = await Promise.all([
    isSupervisor && user.role === "employee"
      ? admin.from("departments").select("name").eq("is_active", true).order("sort_order").order("name")
      : Promise.resolve({ data: [] as { name: string }[] }),
    user.role === "doctor" && user.distributor_id
      ? admin.from("profiles").select("name, email").eq("id", user.distributor_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  return (
    <UserProfileView
      user={user}
      isSupervisor={isSupervisor}
      isSelf={user.id === me.id}
      departments={(departments.data ?? []).map((d) => d.name)}
      distributorName={distributor.data ? distributor.data.name || distributor.data.email : null}
      backHref={BACK[user.role] ?? "/"}
    />
  );
}
