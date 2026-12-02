import { requireApprovedProfile } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { canAccessMachines, MACHINE_DEPARTMENTS } from "@/lib/machines";
import { NoAccess } from "@/components/layout/NoAccess";
import { MachinesView, type HistoryRow, type MachineRow, type Operator } from "@/components/machines/MachinesView";

export const metadata = { title: "Machinery" };

export default async function MachinesPage() {
  const me = await requireApprovedProfile();
  if (!canAccessMachines(me)) return <NoAccess role={me.role} />;

  const db = await createClient();
  const [machines, history, stations] = await Promise.all([
    db.from("machines")
      .select("id, name, model, serial_number, station, operator_id, duration_hours, is_supervised, process_parameters, description, is_active, status")
      .order("created_at", { ascending: false }),
    db.from("machines_history")
      .select("id, record, created_at, event_type, duration_hours, running_orders, parameters, notes, recorded_by_id, machine:machines ( name, model )")
      .order("created_at", { ascending: false }).limit(100),
    db.from("stations").select("name").eq("is_active", true).order("sequence_order"),
  ]);
  if (machines.error) throw machines.error;
  if (history.error) throw history.error;

  // Names of staff (employees + supervisors): for the operator list and the history.
  // Only id, name and department are read, on the server.
  const { data: staff } = await createAdminClient().from("profiles")
    .select("id, name, email, department, status")
    .in("role", ["employee", "supervisor"])
    .order("name");
  const nameOf = new Map((staff ?? []).map((s) => [s.id, s.name || s.email]));

  // Operators: approved staff of Production, Chemical Production and Quality Control
  const operators: Operator[] = (staff ?? [])
    .filter((s) => s.status === "approved" && MACHINE_DEPARTMENTS.includes(s.department ?? ""))
    .map((s) => ({ id: s.id, name: s.name || s.email, department: s.department }));

  const rows: MachineRow[] = machines.data.map((m) => ({
    ...m,
    process_parameters: (m.process_parameters && typeof m.process_parameters === "object" && !Array.isArray(m.process_parameters)
      ? m.process_parameters : {}) as Record<string, string>,
    operator_name: m.operator_id ? (nameOf.get(m.operator_id) ?? null) : null,
  }));

  const historyRows: HistoryRow[] = history.data.map((h) => ({
    id: h.id,
    record: h.record,
    createdAt: h.created_at,
    eventType: h.event_type,
    durationHours: h.duration_hours,
    runningOrders: h.running_orders ?? [],
    parameters: (h.parameters && typeof h.parameters === "object" && !Array.isArray(h.parameters) ? h.parameters : {}) as Record<string, unknown>,
    notes: h.notes,
    machineName: h.machine?.name ?? null,
    machineModel: h.machine?.model ?? null,
    operatorName: h.recorded_by_id ? (nameOf.get(h.recorded_by_id) ?? null) : null,
  }));

  return (
    <MachinesView
      machines={rows}
      history={historyRows}
      stations={(stations.data ?? []).map((s) => s.name)}
      operators={operators}
    />
  );
}
