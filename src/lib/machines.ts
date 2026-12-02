import type { Profile } from "@/lib/auth/roles";

/** Departments that work with the machines (page access + operator list). */
export const MACHINE_DEPARTMENTS = ["Production", "Chemical Production", "Quality Control"];

/** Same access as the old page: supervisors, the machine departments, and Logistics employees. */
export const canAccessMachines = (p: Pick<Profile, "role" | "department">) =>
  p.role === "supervisor" ||
  MACHINE_DEPARTMENTS.includes(p.department ?? "") ||
  (p.role === "employee" && p.department === "Logistics");

export const MACHINE_STATUS: Record<string, { label: string; className: string }> = {
  setup: { label: "Setup", className: "border-blue-500 text-blue-500" },
  running: { label: "Running", className: "border-green-600 text-green-600" },
  idle: { label: "Idle", className: "border-gray-400 text-gray-500" },
  paused: { label: "Paused", className: "border-yellow-500 text-yellow-600" },
  blocked: { label: "Blocked", className: "border-orange-500 text-orange-500" },
  cleaning: { label: "Cleaning", className: "border-cyan-500 text-cyan-600" },
  maintenance: { label: "Maintenance", className: "border-purple-500 text-purple-600" },
  error: { label: "Error", className: "border-red-500 text-red-500" },
};

/** There's no is_available column: a machine is available only when it's idle. */
export const isMachineAvailable = (status: string | null) => status === "idle";
