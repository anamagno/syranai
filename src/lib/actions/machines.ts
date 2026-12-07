"use server";

import { revalidatePath } from "next/cache";
import { authorize, run } from "./guard";
import { canAccessMachines, MACHINE_STATUS } from "@/lib/machines";
import type { Json, TablesInsert, TablesUpdate } from "@/types/database";

/**
 * Machines page writes. Same people who can open the page can edit it (as before).
 * Delete = deactivate (is_active = false): machines are linked from history and tasks.
 */
export type MachineForm = {
  name: string;
  model: string;
  serial_number: string;
  station: string;
  operator_id: string;
  is_supervised: boolean;
  is_active: boolean;
  duration_hours: string;
  status: string;
  process_parameters: Record<string, string>;
  description: string;
};

const FIELD_LABELS: Record<string, string> = {
  name: "name", model: "model", serial_number: "serial number", station: "station", operator_id: "operator",
  is_supervised: "supervised", is_active: "active", duration_hours: "duration", status: "status",
  process_parameters: "process parameters", description: "notes",
};

const guard = () => authorize({ check: canAccessMachines });

function clean(form: MachineForm) {
  const name = (form.name ?? "").trim();
  const model = (form.model ?? "").trim();
  if (!name) throw new Error("Name is required");
  if (!model) throw new Error("Model is required");
  if (!MACHINE_STATUS[form.status]) throw new Error("Please select a status");

  let duration: number | null = null;
  if (String(form.duration_hours ?? "").trim() !== "") {
    duration = Number(form.duration_hours);
    if (!Number.isFinite(duration) || duration < 0) throw new Error("Duration must be a positive number");
  }

  // parameter names: lowercase_with_underscores, values as text
  const params: Record<string, string> = {};
  for (const [k, v] of Object.entries(form.process_parameters ?? {})) {
    const key = k.trim().replace(/\s+/g, "_").toLowerCase();
    if (key) params[key] = String(v ?? "");
  }

  return {
    name,
    model,
    serial_number: form.serial_number?.trim() || null,
    station: form.station || null,
    operator_id: form.operator_id || null,
    is_supervised: !!form.is_supervised,
    is_active: !!form.is_active,
    duration_hours: duration,
    status: form.status as TablesInsert<"machines">["status"],
    process_parameters: params as Json,
    description: form.description?.trim() || null,
  };
}

export async function createMachine(form: MachineForm) {
  return run(async () => {
    const { profile, admin } = await guard();
    const { error } = await admin.from("machines").insert({ ...clean(form), created_by_id: profile.id });
    if (error) throw new Error(error.message.includes("serial_number") ? "A machine with this serial number already exists" : error.message);
    revalidatePath("/machines");
  });
}

/** Saves the machine and adds an "updated" history entry listing what changed (as before). */
export async function updateMachine(id: string, form: MachineForm) {
  return run(async () => {
    const { profile, admin } = await guard();
    const data = clean(form);

    const { data: before, error: e1 } = await admin.from("machines").select("*").eq("id", id).single();
    if (e1) throw e1;

    const changed = (Object.keys(data) as (keyof typeof data)[])
      .filter((k) => JSON.stringify(data[k] ?? null) !== JSON.stringify((before as Record<string, unknown>)[k] ?? null))
      .map((k) => FIELD_LABELS[k] ?? k);

    const { error } = await admin.from("machines")
      .update({ ...data, updated_at: new Date().toISOString() } as TablesUpdate<"machines">).eq("id", id);
    if (error) throw new Error(error.message.includes("serial_number") ? "A machine with this serial number already exists" : error.message);

    const { error: hErr } = await admin.from("machines_history").insert({
      machine_id: id,
      event_type: "updated" as TablesInsert<"machines_history">["event_type"],
      parameters: data.process_parameters,
      recorded_by_id: profile.id,
      notes: `The following fields were updated: ${changed.length ? changed.join(", ") : "machine"}`,
    } as TablesInsert<"machines_history">);
    if (hErr) throw new Error(`The machine was saved, but its history entry failed: ${hErr.message}`);

    revalidatePath("/machines");
  });
}

/** 🗑️ = deactivate. The machine stays in history and tasks; tick "Active" in Edit to bring it back. */
export async function deactivateMachine(id: string) {
  return run(async () => {
    const { admin } = await guard();
    const { error } = await admin.from("machines")
      .update({ is_active: false, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) throw new Error(error.message);
    revalidatePath("/machines");
  });
}

/** Stop a running machine (database function stop_machine: all or nothing). */
export async function stopMachine(id: string) {
  return run(async () => {
    const { profile, admin } = await guard();
    const { data, error } = await admin.rpc("stop_machine", { p_machine_id: id, p_user_id: profile.id });
    if (error) throw new Error(error.message);
    revalidatePath("/machines");
    return { orders: data ?? [] };
  });
}
