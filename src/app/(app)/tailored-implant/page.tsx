import { requireApprovedProfile } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { publicFileUrl } from "@/lib/storage";
import { canPublishTimp, IT_DEPARTMENT, SALES_DEPARTMENT, TIMP_BUCKET } from "@/lib/timp";
import { TimpView, type TimpContact, type TimpVersion } from "@/components/timp/TimpView";

export const metadata = { title: "Tailored Implant™" };

/** Every approved user can open this page; supervisors and IT can publish versions. */
export default async function TailoredImplantPage() {
  const me = await requireApprovedProfile();
  const db = await createClient();
  const canPublish = canPublishTimp(me);

  const [versions, osValues, stateValues] = await Promise.all([
    db.from("timp_app_versions")
      .select("id, name, version, state, released_date, installer_url, operative_system")
      .order("released_date", { ascending: false }).order("created_at", { ascending: false }),
    canPublish ? db.rpc("column_enum_values", { p_table: "timp_app_versions", p_column: "operative_system" }) : null,
    canPublish ? db.rpc("column_enum_values", { p_table: "timp_app_versions", p_column: "state" }) : null,
  ]);
  if (versions.error) throw versions.error;

  // "contact" list: names and emails of IT and Sales employees.
  // Doctors can't read other profiles, so only these two fields are read on the server.
  const { data: staff } = await createAdminClient().from("profiles")
    .select("name, email, department")
    .in("role", ["employee", "supervisor"]).eq("status", "approved")
    .in("department", [IT_DEPARTMENT, SALES_DEPARTMENT])
    .order("name");
  const contacts: TimpContact[] = (staff ?? []).map((s) => ({
    name: s.name ?? s.email, email: s.email, area: s.department === IT_DEPARTMENT ? "it" : "sales",
  }));

  const rows: TimpVersion[] = versions.data.map((v) => ({
    id: v.id, name: v.name, version: v.version, state: v.state, releasedDate: v.released_date,
    operativeSystem: v.operative_system, url: publicFileUrl(TIMP_BUCKET, v.installer_url),
  }));

  return (
    <TimpView
      versions={rows}
      contacts={contacts}
      canPublish={canPublish}
      osOptions={osValues?.data ?? []}
      stateOptions={stateValues?.data ?? []}
    />
  );
}
