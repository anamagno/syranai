"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/actions/guard";

/** Phase colours (same as Base44). */
export const PHASE_CONFIG: Record<string, { label: string; bar: string; bg: string; text: string; border: string; dot: string; activeBorder: string }> = {
  ordering: { label: "Ordering", bar: "bg-[#215F9A]", bg: "bg-blue-50", text: "text-[#215F9A]", border: "border-blue-50", dot: "bg-[#215F9A]", activeBorder: "border-blue-300" },
  designing: { label: "Designing", bar: "bg-[#3B7D23]", bg: "bg-[#E7F7E1]", text: "text-[#3B7D23]", border: "border-[#E7F7E1]", dot: "bg-[#3B7D23]", activeBorder: "border-[#9ED08A]" },
  production: { label: "Production", bar: "bg-[#417D87]", bg: "bg-[#E8F2F4]", text: "text-[#417D87]", border: "border-[#E8F2F4]", dot: "bg-[#417D87]", activeBorder: "border-[#8DC0C9]" },
  delivery: { label: "Delivery", bar: "bg-[#7030A0]", bg: "bg-purple-50", text: "text-[#7030A0]", border: "border-purple-50", dot: "bg-[#7030A0]", activeBorder: "border-purple-300" },
  closing: { label: "Closing", bar: "bg-amber-700", bg: "bg-[#FDF3ED]", text: "text-amber-700", border: "border-[#FDF3ED]", dot: "bg-amber-700", activeBorder: "border-[#E19E71]" },
};
export const PHASE_ORDER = ["ordering", "designing", "production", "delivery", "closing"] as const;

export const titleOf = (x: { title_pt: string | null; title_en: string | null }, lang: "pt" | "en") =>
  (lang === "pt" ? x.title_pt || x.title_en : x.title_en || x.title_pt) || "";

const two = (n: number) => String(n).padStart(2, "0");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "12 Mar 2026" */
export function fmtDay(v: string | null | undefined) {
  if (!v) return "—";
  const d = new Date(v.length === 10 ? `${v}T12:00:00` : v);
  return Number.isNaN(d.getTime()) ? "—" : `${two(d.getDate())} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}
/** "Mar 12, 14:05" */
export function fmtShort(v: string | null | undefined) {
  if (!v) return "";
  const d = new Date(v);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}
/** "12/03/2026 at 14:05" */
export function fmtDateTime(v: string | null | undefined) {
  if (!v) return "";
  const d = new Date(v);
  return `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()} at ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/**
 * Runs a server action: shows the error as a toast, refreshes the page on success.
 * `busy` is true while it runs.
 */
export function useAct() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [running, setRunning] = useState(false);
  const act = async <T,>(fn: () => Promise<ActionResult<T>>, success?: string | ((data: T) => string | null)) => {
    setRunning(true);
    try {
      const r = await fn();
      if (!r.ok) { toast.error(r.error); return null; }
      const msg = typeof success === "function" ? success(r.data) : success;
      if (msg) toast.success(msg);
      start(() => router.refresh());
      return r.data;
    } finally {
      setRunning(false);
    }
  };
  return { act, busy: running || pending };
}
