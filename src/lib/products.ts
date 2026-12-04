/**
 * Products (products table + "products" storage bucket).
 *
 * image_url, sterilization_label_template_url and the links inside surgical_protocols / ifu_docs
 * ({ "en": ..., "pt": ... }) hold either
 *  - a full link (old Base44 files: https://base44.app/...), or
 *  - a path inside the "products" bucket (<product id>/ifu/en-....pdf).
 * publicFileUrl() turns paths into links when the page loads.
 */
import type { Profile } from "@/lib/auth/roles";
import type { Database } from "@/types/database";
import { publicFileUrl } from "@/lib/storage";

export const PRODUCTS_BUCKET = "products";
export type Accessibility = Database["public"]["Enums"]["accessibility"];

/** Doctors and distributors only see active external products (same as Base44). */
export const isClientRole = (p: Pick<Profile, "role">) => p.role === "doctor" || p.role === "distributor";
export const canCreateProduct = (p: Pick<Profile, "role">) => p.role === "supervisor";

/** Catalog order: by the number in the lote indicator (old Base44 "category"), the rest at the end. */
export const catalogOrder = (lote: string | null) => {
  const n = (lote ?? "").match(/\d+/)?.[0];
  return n ? parseInt(n, 10) : 9999;
};

export type DocLinks = Record<string, string>;

/** jsonb { lang: stored } -> { lang: full link }, empty values dropped. */
export function docLinks(value: unknown): DocLinks {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: DocLinks = {};
  for (const [lang, stored] of Object.entries(value as Record<string, unknown>)) {
    if (typeof stored === "string" && stored.trim()) out[lang] = publicFileUrl(PRODUCTS_BUCKET, stored.trim());
  }
  return out;
}

export const productFileUrl = (stored: string | null) => (stored ? publicFileUrl(PRODUCTS_BUCKET, stored) : null);

// ---------- Product detail page (same rules as Base44) ----------

type Who = Pick<Profile, "role" | "department">;
const isStaffRole = (p: Pick<Profile, "role">) => p.role === "supervisor" || p.role === "employee";

/** Staff open any product; doctors and distributors only external ones. */
export const canViewProduct = (p: Who, accessibility: Accessibility | null) =>
  isStaffRole(p) || ((p.role === "doctor" || p.role === "distributor") && accessibility === "external");

/** Edit Basic Info, surgical protocols and IFUs: supervisors and the Quality department. */
export const canEditProduct = (p: Who) => p.role === "supervisor" || p.department === "Quality";

/** "Order Product" button (only for active products). */
export function canOrderProduct(p: Who, accessibility: Accessibility) {
  if (p.role === "supervisor" || p.role === "doctor" || p.role === "distributor") return true;
  const d = p.department ?? "";
  return ["Sales and Client Support", "Logistics"].includes(d)
    || (["Production", "Chemical Production", "Quality Control"].includes(d) && accessibility === "internal");
}

export const DOC_TYPES = {
  surgical_protocol: { column: "surgical_protocols", folder: "surgical-protocol", title: "Surgical Protocols" },
  ifu_doc: { column: "ifu_docs", folder: "ifu", title: "IFU Documents" },
} as const;
export type DocType = keyof typeof DOC_TYPES;

export const DOC_LANGUAGES = [
  { value: "en", label: "English", surg: "Surgical Protocol", ifu: "Instructions for Use" },
  { value: "pt", label: "Portuguese", surg: "Protocolo Cirúrgico", ifu: "Instruções de Utilização" },
  { value: "es", label: "Spanish", surg: "Protocolo Quirúrgico", ifu: "Instrucciones de Uso" },
  { value: "fr", label: "French", surg: "Protocole Chirurgical", ifu: "Instructions d’Utilisation" },
  { value: "ar", label: "Arabic", surg: "بروتوكول جراحي", ifu: "تعليمات الاستخدام" },
] as const;

/** Phase colours of the task timeline (same as Base44). */
export const PHASE_STYLE: Record<string, { label: string; bg: string; text: string }> = {
  ordering: { label: "Ordering", bg: "bg-blue-50", text: "text-[#215F9A]" },
  designing: { label: "Designing", bg: "bg-[#E7F7E1]", text: "text-[#3B7D23]" },
  production: { label: "Production", bg: "bg-[#E8F2F4]", text: "text-[#417D87]" },
  delivery: { label: "Delivery", bg: "bg-purple-50", text: "text-[#7030A0]" },
  closing: { label: "Closing", bg: "bg-[#FDF3ED]", text: "text-amber-700" },
};

/** Names shown in the Product History ("Jose updated label fields"). */
export const HISTORY_FIELD_LABELS: Record<string, string> = {
  name: "name",
  lote_indicator: "category",
  accessibility: "accessibility",
  restoration_area: "restoration area",
  udi_di: "UDI-DI",
  production_label_fields: "label fields",
  sterilization_label_template_url: "label template",
  // old Base44 names
  category: "category",
  label_fields: "label fields",
  task_templates: "task timeline",
  acessibility: "accessibility",
  surgical_protocol: "surgical protocols",
  ifu_doc: "IFUs",
};
