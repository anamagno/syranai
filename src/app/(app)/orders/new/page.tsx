import { requireApprovedProfile } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { NoAccess } from "@/components/layout/NoAccess";
import { canCreateOrders, canOrderAccessibility } from "@/lib/orders/permissions";
import { legalFileUrl, TERMS_TYPE, versionNumber } from "@/lib/legal";
import { NewOrderView, type NewOrderPerson, type NewOrderProduct } from "@/components/orders/new/NewOrderView";

export const metadata = { title: "New Order" };

/**
 * New Order (Base44 NewOrder.jsx).
 * Who: supervisors, doctors, distributors, Production/Chemical Production/Quality Control employees,
 * Sales and Client Support, Logistics. Each role only receives the products/people it can pick.
 * ?product_id=<id> or ?product_name=<name> preselects the first product (links from the products page).
 */
export default async function NewOrderPage({ searchParams }: {
  searchParams: Promise<{ product_id?: string; product_name?: string }>;
}) {
  const [sp, me] = await Promise.all([searchParams, requireApprovedProfile()]);
  if (!canCreateOrders(me)) return <NoAccess role={me.role} />;
  const admin = createAdminClient();
  const isDoctor = me.role === "doctor";
  const isDistributor = me.role === "distributor";

  const PERSON = "id, name, email, distributor_id, billing_name, billing_vat, billing_address";
  let doctorsQ = admin.from("profiles").select(PERSON).eq("role", "doctor").eq("is_active", true).eq("status", "approved").order("name");
  if (isDistributor) doctorsQ = doctorsQ.eq("distributor_id", me.id);

  const [{ data: products }, { data: doctors }, { data: distributors }, { data: mine }, { data: docs }] = await Promise.all([
    admin.from("products").select("id, name, accessibility, restoration_area, lote_indicator").eq("is_active", true),
    isDoctor ? Promise.resolve({ data: [] as never[] }) : doctorsQ,
    isDoctor || isDistributor ? Promise.resolve({ data: [] as never[] })
      : admin.from("profiles").select("id, name, email").eq("role", "distributor").eq("is_active", true).eq("status", "approved").order("name"),
    admin.from("profiles").select("billing_name, billing_vat, billing_address").eq("id", me.id).maybeSingle(),
    isDoctor || isDistributor
      ? admin.from("legal_documents").select("lang, version, url").eq("document_type", TERMS_TYPE).eq("is_active", true)
      : Promise.resolve({ data: [] as { lang: string; version: string; url: string }[] }),
  ]);

  const selectable: NewOrderProduct[] = (products ?? [])
    .filter((p) => canOrderAccessibility(me, p.accessibility))
    .map((p) => ({ id: p.id, name: p.name, accessibility: p.accessibility, restoration_area: p.restoration_area ?? "none", category: p.lote_indicator || "ORD" }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));

  const person = (p: { id: string; name: string | null; email: string; distributor_id?: string | null;
    billing_name?: string | null; billing_vat?: string | null; billing_address?: string | null }): NewOrderPerson => ({
    id: p.id, name: p.name || p.email, distributor_id: p.distributor_id ?? null,
    billing: p.billing_name || p.billing_vat || p.billing_address
      ? { name: p.billing_name ?? "", vat: p.billing_vat ?? "", address: p.billing_address ?? "" } : null,
  });

  // Terms PDFs (latest version per language), view only
  const best = new Map<string, { v: number; url: string }>();
  for (const d of docs ?? []) {
    const k = d.lang.toUpperCase();
    const v = versionNumber(d.version);
    if (!best.has(k) || best.get(k)!.v < v) best.set(k, { v, url: d.url });
  }
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const termsPdfs = Object.fromEntries([...best].map(([k, x]) => [k, legalFileUrl(x.url, base)]));

  const pre = selectable.find((p) => p.id === sp.product_id) ?? selectable.find((p) => p.name === sp.product_name) ?? null;
  const myBilling = (isDoctor || isDistributor) && mine && (mine.billing_name || mine.billing_vat || mine.billing_address)
    ? { name: mine.billing_name ?? "", vat: mine.billing_vat ?? "", address: mine.billing_address ?? "" } : null;

  return (
    <NewOrderView
      me={{ id: me.id, role: me.role }}
      products={selectable}
      doctors={(doctors ?? []).map(person)}
      distributors={(distributors ?? []).map(person)}
      myBilling={myBilling}
      termsPdfs={termsPdfs}
      preselectedProductId={pre?.id ?? ""}
    />
  );
}
