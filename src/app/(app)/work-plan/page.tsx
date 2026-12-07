import { requireApprovedProfile } from "@/lib/auth/session";
import { NoAccess } from "@/components/layout/NoAccess";
import { loadWorkPlan } from "@/lib/queries/work-plan";
import { WorkPlanView } from "@/components/work-plan/WorkPlanView";

export const metadata = { title: "Work Plan" };

/** Work Plan (Base44 WorkTimelines): supervisors and employees only. */
export default async function WorkPlanPage() {
  const me = await requireApprovedProfile();
  if (me.role !== "supervisor" && me.role !== "employee") return <NoAccess role={me.role} />;
  const data = await loadWorkPlan(me);
  return <WorkPlanView data={data} />;
}
