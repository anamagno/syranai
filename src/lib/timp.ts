import type { Profile } from "@/lib/auth/roles";

/** Tailored Implant™ (TIMP) desktop app */
export const TIMP_BUCKET = "timp";

/** Department that publishes new versions (together with supervisors). */
export const IT_DEPARTMENT = "IT (Information Technology)";
/** Department listed as the commercial contact. */
export const SALES_DEPARTMENT = "Sales and Client Support";

export const canPublishTimp = (p: Pick<Profile, "role" | "department">) =>
  p.role === "supervisor" || (p.role === "employee" && p.department === IT_DEPARTMENT);

/** "windows_x64" -> "Windows X64", "macos_arm64" -> "MacOS Arm64" */
export function osLabel(os: string | null) {
  if (!os) return "—";
  return os
    .replace(/[_-]+/g, " ")
    .split(" ")
    .map((w) => (w.toLowerCase() === "macos" ? "MacOS" : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

export const isMacOs = (os: string | null) => (os ?? "").toLowerCase().includes("mac");
