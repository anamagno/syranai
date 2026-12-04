import { requireApprovedProfile } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAll } from "@/lib/queries/fetch-all";
import { canCreateProduct, catalogOrder, docLinks, isClientRole, productFileUrl } from "@/lib/products";
import { ProductsView, type ProductCardData } from "@/components/products/ProductsView";

export const metadata = { title: "Products" };

/**
 * Everyone logged in sees this page.
 * Doctors and distributors only receive active external products: the filter runs here,
 * on the server, so internal/private/complementary products never reach their browser.
 */
export default async function ProductsPage() {
  const me = await requireApprovedProfile();
  const client = isClientRole(me);
  const admin = createAdminClient();

  let query = admin.from("products")
    .select("id, name, lote_indicator, accessibility, image_url, description_pt, description_en, surgical_protocols, ifu_docs, is_active")
    .order("name");
  if (client) query = query.eq("accessibility", "external").eq("is_active", true);

  const [products, steps] = await Promise.all([
    query,
    // Task count per product (production workflow steps). Not shown to doctors/distributors.
    client ? Promise.resolve([]) : fetchAll((from, to) =>
      admin.from("product_workflows").select("product_id").order("id").range(from, to)),
  ]);
  if (products.error) throw products.error;

  const taskCount = new Map<string, number>();
  for (const s of steps) taskCount.set(s.product_id, (taskCount.get(s.product_id) ?? 0) + 1);

  const descLang = me.system_language === "pt" ? "pt" : "en";
  const rows: ProductCardData[] = products.data
    .map((p) => ({
      id: p.id,
      name: p.name,
      badge: p.lote_indicator,
      accessibility: p.accessibility,
      imageUrl: productFileUrl(p.image_url),
      description: (descLang === "pt" ? p.description_pt || p.description_en : p.description_en || p.description_pt) || null,
      surgicalProtocols: docLinks(p.surgical_protocols),
      ifuDocs: docLinks(p.ifu_docs),
      isActive: p.is_active,
      taskCount: client ? 0 : (taskCount.get(p.id) ?? 0),
      order: catalogOrder(p.lote_indicator),
    }))
    .sort((a, b) => a.order - b.order);

  return (
    <ProductsView
      products={rows}
      grouped={!client}
      canCreate={canCreateProduct(me)}
      docLang={me.preferred_language || "en"}
    />
  );
}
