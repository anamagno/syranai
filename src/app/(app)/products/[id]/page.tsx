import { notFound } from "next/navigation";
import { requireApprovedProfile } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { NoAccess } from "@/components/layout/NoAccess";
import {
  canEditProduct, canOrderProduct, canViewProduct, DOC_TYPES, docLinks, productFileUrl, type DocType,
} from "@/lib/products";
import {
  ProductDetailView, type ProductDetail, type TimelineTask, type HistoryEntry,
} from "@/components/products/ProductDetailView";

export const metadata = { title: "Product" };

const isUuid = (v: string) => /^[0-9a-f-]{36}$/i.test(v);
const asList = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
const asDocs = (v: unknown): Record<string, string> =>
  v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, x]) => typeof x === "string" && x)) as Record<string, string>
    : {};

/**
 * /products/new   -> empty Basic Info form (supervisors + Quality)
 * /products/<id>  -> product page. ?docType=ifu_doc&lang=pt opens that document (links from the product cards).
 * Everything is read on the server after the access check, and each role only receives what it can see.
 */
export default async function ProductPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ docType?: string; lang?: string }>;
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const me = await requireApprovedProfile();
  const canEdit = canEditProduct(me);
  const isNew = id === "new";

  if (isNew) {
    if (!canEdit) return <NoAccess role={me.role} />;
    return <ProductDetailView me={{ role: me.role, canEdit, isSupervisor: me.role === "supervisor" }} product={null}
      timeline={[]} history={[]} canOrder={false} docLang="en" lang={me.system_language === "pt" ? "pt" : "en"} />;
  }
  if (!isUuid(id)) notFound();

  const admin = createAdminClient();
  const { data: p } = await admin.from("products")
    .select("id, name, lote_indicator, accessibility, restoration_area, image_url, description_pt, description_en, udi_di, production_label_fields, sterilization_label_template_url, surgical_protocols, ifu_docs, is_active")
    .eq("id", id).maybeSingle();
  if (!p) return <div className="p-8 text-center text-muted-foreground">Product not found.</div>;
  if (!canViewProduct(me, p.accessibility)) return <NoAccess role={me.role} />;

  const isSupervisor = me.role === "supervisor";
  const isClient = me.role === "doctor" || me.role === "distributor";
  // Docs are only shown to editors and doctors (same as Base44)
  const seesDocs = p.accessibility === "external" && (canEdit || me.role === "doctor");

  const [steps, hist] = await Promise.all([
    admin.from("product_workflows")
      .select("id, sequence_order, is_check_point, task:task_templates ( phase, duration_hours, title_pt, title_en, department, station, machine_model, machine_duration_hours, subtasks:subtask_templates ( title_pt, title_en, sequence_order ) )")
      .eq("product_id", id).order("sequence_order"),
    isSupervisor
      ? admin.from("product_histories")
        .select("id, is_current, type, change_count, changed_fields, snapshot, created_at, created_by_id")
        .eq("product_id", id).order("created_at", { ascending: false })
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (steps.error) throw steps.error;
  if (hist.error) throw hist.error;

  const pt = me.system_language === "pt";

  // Doctors/distributors don't receive stations, machines, staff departments or subtasks
  const timeline: TimelineTask[] = steps.data.map((s, i) => {
    const t = s.task;
    const staffHours = Number(t?.duration_hours ?? 0);
    const machineHours = Number(t?.machine_duration_hours ?? 0);
    const title = (pt ? t?.title_pt || t?.title_en : t?.title_en || t?.title_pt) ?? "";
    if (isClient) {
      return {
        id: s.id, order: i + 1, title, phase: t?.phase ?? null,
        hours: me.role === "doctor" ? staffHours + machineHours : staffHours,
        department: me.role === "doctor" && t?.department === "doctor" ? "doctor" : null,
        station: null, machineModel: null, machineHours: 0, isCheckPoint: false, subtasks: [],
      };
    }
    return {
      id: s.id, order: i + 1, title, phase: t?.phase ?? null, hours: staffHours,
      department: t?.department ?? null, station: t?.station ?? null,
      machineModel: t?.machine_model && t.machine_model !== "none" ? t.machine_model : null,
      machineHours, isCheckPoint: !!s.is_check_point,
      subtasks: [...(t?.subtasks ?? [])].sort((a, b) => a.sequence_order - b.sequence_order)
        .map((x) => (pt ? x.title_pt || x.title_en : x.title_en || x.title_pt)),
    };
  });

  let history: HistoryEntry[] = [];
  if (hist.data.length) {
    const ids = [...new Set(hist.data.map((h) => h.created_by_id).filter((v): v is string => !!v))];
    const { data: people } = ids.length
      ? await admin.from("profiles").select("id, name, email").in("id", ids)
      : { data: [] as { id: string; name: string | null; email: string }[] };
    const nameOf = new Map((people ?? []).map((x) => [x.id, x.name || x.email]));
    history = hist.data.map((h) => ({
      id: h.id, isCurrent: h.is_current, type: String(h.type), changeCount: h.change_count ?? 0,
      changedFields: h.changed_fields ?? [], snapshot: (h.snapshot ?? {}) as Record<string, unknown>,
      createdAt: h.created_at, by: h.created_by_id ? (nameOf.get(h.created_by_id) ?? "Unknown") : "Unknown",
    }));
  }

  const product: ProductDetail = {
    id: p.id,
    name: p.name,
    lote_indicator: p.lote_indicator ?? "",
    accessibility: p.accessibility,
    restoration_area: p.restoration_area ?? "none",
    image_url: p.image_url ?? "",
    imageLink: productFileUrl(p.image_url),
    description_pt: p.description_pt ?? "",
    description_en: p.description_en ?? "",
    description: (pt ? p.description_pt || p.description_en : p.description_en || p.description_pt) || "",
    // label info: only shown in the Basic Info edit form (editors)
    udi_di: canEdit ? p.udi_di ?? "" : "",
    production_label_fields: canEdit ? asList(p.production_label_fields) : [],
    sterilization_label_template_url: canEdit ? p.sterilization_label_template_url ?? "" : "",
    templateLink: null,
    docs: {
      surgical_protocol: seesDocs ? docLinks(p.surgical_protocols) : {},
      ifu_doc: seesDocs ? docLinks(p.ifu_docs) : {},
    },
    docFiles: canEdit ? { surgical_protocol: asDocs(p.surgical_protocols), ifu_doc: asDocs(p.ifu_docs) } : { surgical_protocol: {}, ifu_doc: {} },
    is_active: p.is_active,
  };

  const openDoc = sp.docType && sp.docType in DOC_TYPES && sp.lang ? { docType: sp.docType as DocType, lang: sp.lang } : null;

  return (
    <ProductDetailView
      me={{ role: me.role, canEdit, isSupervisor }}
      product={product}
      timeline={timeline}
      history={history}
      canOrder={p.is_active && canOrderProduct(me, p.accessibility)}
      docLang={me.preferred_language || "en"}
      lang={pt ? "pt" : "en"}
      openDoc={openDoc}
    />
  );
}
