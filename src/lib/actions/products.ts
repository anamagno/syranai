"use server";

import { revalidatePath } from "next/cache";
import { authorize, run } from "./guard";
import { canEditProduct, DOC_LANGUAGES, DOC_TYPES, PRODUCTS_BUCKET, type Accessibility, type DocType } from "@/lib/products";
import { slugFileName } from "@/lib/storage";
import type { Database, TablesUpdate } from "@/types/database";

/**
 * Product detail page actions.
 * Files (image, label template, IFUs, surgical protocols) go straight from the browser to the
 * "products" bucket with a one-time upload link (prepareProductUpload); the actions below only
 * save the path. Paths look like  <product id>/<kind>/<file>  (or new/<random>/... before a
 * new product has an id).
 */

const KINDS = ["image", "label", "ifu", "surgical-protocol"] as const;
type Kind = (typeof KINDS)[number];

const docPatch = (column: "surgical_protocols" | "ifu_docs", docs: Record<string, string>): TablesUpdate<"products"> =>
  column === "ifu_docs" ? { ifu_docs: docs } : { surgical_protocols: docs };

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|svg)$/i;

export async function prepareProductUpload(input: { productId: string | null; kind: Kind; fileName: string; lang?: string }) {
  return run(async () => {
    const { admin } = await authorize({ check: canEditProduct });
    if (!KINDS.includes(input.kind)) throw new Error("Unknown file type");
    const name = input.fileName ?? "";
    if (input.kind === "image") {
      if (!IMAGE_EXT.test(name)) throw new Error("Please select an image (PNG, JPG, WEBP, GIF or SVG).");
    } else if (!/\.pdf$/i.test(name)) throw new Error("Please select a PDF file.");

    const ext = name.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase() ?? "pdf";
    const folder = input.productId ? input.productId : `new/${crypto.randomUUID()}`;
    const lang = input.lang ? `${slugFileName(input.lang)}-` : "";
    const path = `${folder}/${input.kind}/${lang}${Date.now()}-${slugFileName(name, input.kind)}.${ext}`;

    const { data, error } = await admin.storage.from(PRODUCTS_BUCKET).createSignedUploadUrl(path);
    if (error) throw new Error(error.message);
    return { path: data.path, token: data.token };
  });
}

/** A stored file value is OK if it's unchanged, an old Base44 link, or a path we handed out. */
function checkFileValue(value: string, previous: string | null, productId: string | null) {
  if (!value || value === previous || /^https?:\/\//i.test(value)) return;
  const ok = (productId && value.startsWith(`${productId}/`)) || value.startsWith("new/");
  if (!ok) throw new Error("Invalid file");
}

export type ProductForm = {
  name: string;
  lote_indicator: string;
  accessibility: Accessibility;
  restoration_area: Database["public"]["Enums"]["restoration_area"];
  image_url: string;
  description_pt: string;
  description_en: string;
  udi_di: string;
  production_label_fields: string[];
  sterilization_label_template_url: string;
};

const ACCESSIBILITY: Accessibility[] = ["external", "complementary", "private", "internal"];
const RESTORATION = ["odontogram", "facial", "none"];

/** Create (productId null) or update Basic Info. History is written by the save_product function. */
export async function saveProduct(productId: string | null, form: ProductForm) {
  return run(async () => {
    const { profile, admin } = await authorize({ check: canEditProduct });
    if (!ACCESSIBILITY.includes(form.accessibility)) throw new Error("Please choose the accessibility.");
    if (!RESTORATION.includes(form.restoration_area)) throw new Error("Please choose the restoration area.");
    if (!productId && !form.name?.trim()) throw new Error("Please enter the product name.");

    let previous: { image_url: string | null; sterilization_label_template_url: string | null } | null = null;
    if (productId) {
      const { data, error } = await admin.from("products").select("image_url, sterilization_label_template_url").eq("id", productId).single();
      if (error) throw new Error("Product not found");
      previous = data;
    }
    checkFileValue(form.image_url, previous?.image_url ?? null, productId);
    checkFileValue(form.sterilization_label_template_url, previous?.sterilization_label_template_url ?? null, productId);

    const data = {
      name: form.name?.trim() ?? "",
      lote_indicator: form.lote_indicator ?? "",
      accessibility: form.accessibility,
      restoration_area: form.restoration_area,
      image_url: form.image_url ?? "",
      description_pt: form.description_pt ?? "",
      description_en: form.description_en ?? "",
      udi_di: form.udi_di ?? "",
      production_label_fields: (form.production_label_fields ?? []).map((f) => String(f).trim()).filter(Boolean),
      sterilization_label_template_url: form.sterilization_label_template_url ?? "",
    };

    const { data: id, error } = await admin.rpc("save_product", { p_id: productId, p_data: data, p_actor: profile.id });
    if (error) {
      if (error.code === "23505") throw new Error("A product with this name already exists.");
      throw new Error(error.message);
    }

    // Old files replaced or removed: delete them from the bucket (Base44 links are left alone)
    if (previous) {
      const stale = [previous.image_url, previous.sterilization_label_template_url]
        .filter((v): v is string => !!v && !/^https?:\/\//i.test(v) && v !== data.image_url && v !== data.sterilization_label_template_url);
      if (stale.length) await admin.storage.from(PRODUCTS_BUCKET).remove(stale);
    }

    revalidatePath("/products");
    revalidatePath(`/products/${id}`);
    return { id: id as string };
  });
}

/** Adds or replaces one language of a surgical protocol / IFU. No history entry (same as Base44). */
export async function setProductDoc(productId: string, docType: DocType, lang: string, path: string) {
  return run(async () => {
    const { admin } = await authorize({ check: canEditProduct });
    const cfg = DOC_TYPES[docType];
    if (!cfg) throw new Error("Unknown document type");
    if (!DOC_LANGUAGES.some((l) => l.value === lang)) throw new Error("Unknown language");
    if (!path?.startsWith(`${productId}/${cfg.folder}/`)) throw new Error("Invalid file");

    const { data: p, error } = await admin.from("products").select(cfg.column).eq("id", productId).single();
    if (error) throw new Error("Product not found");
    const docs = { ...((p as Record<string, unknown>)[cfg.column] as Record<string, string> | null ?? {}) };
    const old = docs[lang];
    docs[lang] = path;

    const { error: upErr } = await admin.from("products").update(docPatch(cfg.column, docs)).eq("id", productId);
    if (upErr) throw upErr;
    if (old && old !== path && !/^https?:\/\//i.test(old)) await admin.storage.from(PRODUCTS_BUCKET).remove([old]);
    revalidatePath(`/products/${productId}`);
  });
}

export async function removeProductDoc(productId: string, docType: DocType, lang: string) {
  return run(async () => {
    const { admin } = await authorize({ check: canEditProduct });
    const cfg = DOC_TYPES[docType];
    if (!cfg) throw new Error("Unknown document type");

    const { data: p, error } = await admin.from("products").select(cfg.column).eq("id", productId).single();
    if (error) throw new Error("Product not found");
    const docs = { ...((p as Record<string, unknown>)[cfg.column] as Record<string, string> | null ?? {}) };
    const old = docs[lang];
    delete docs[lang];

    const { error: upErr } = await admin.from("products").update(docPatch(cfg.column, docs)).eq("id", productId);
    if (upErr) throw upErr;
    if (old && !/^https?:\/\//i.test(old)) await admin.storage.from(PRODUCTS_BUCKET).remove([old]);
    revalidatePath(`/products/${productId}`);
  });
}

/** Removes a file uploaded for a form that was then cancelled. */
export async function discardProductUpload(path: string) {
  return run(async () => {
    const { admin } = await authorize({ check: canEditProduct });
    if (!path || !/^[^/]+(\/[^/]+)?\/(image|label)\/[^/]+$/.test(path)) return; // only image/label uploads
    // only files that aren't saved on any product
    const { count } = await admin.from("products").select("id", { count: "exact", head: true })
      .or(`image_url.eq.${path},sterilization_label_template_url.eq.${path}`);
    if (!count) await admin.storage.from(PRODUCTS_BUCKET).remove([path]);
  });
}

/** Supervisors only. Products used in orders can't be deleted (the function refuses). */
export async function deleteProduct(productId: string) {
  return run(async () => {
    const { admin } = await authorize({ roles: ["supervisor"] });
    const { error } = await admin.rpc("delete_product", { p_id: productId });
    if (error) throw new Error(error.message);

    // remove the product's files from the bucket
    for (const kind of KINDS) {
      const { data } = await admin.storage.from(PRODUCTS_BUCKET).list(`${productId}/${kind}`, { limit: 1000 });
      const paths = (data ?? []).map((f) => `${productId}/${kind}/${f.name}`);
      if (paths.length) await admin.storage.from(PRODUCTS_BUCKET).remove(paths);
    }
    revalidatePath("/products");
  });
}

/** "Backfill History" (supervisors): adds the original entry to a product without history. */
export async function backfillProductHistory(productId: string) {
  return run(async () => {
    const { profile, admin } = await authorize({ roles: ["supervisor"] });
    const { error } = await admin.rpc("backfill_product_history", { p_id: productId, p_actor: profile.id });
    if (error) throw new Error(error.message);
    revalidatePath(`/products/${productId}`);
  });
}
