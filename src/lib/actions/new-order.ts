"use server";

import { revalidatePath } from "next/cache";
import { authorize, ForbiddenError, run } from "./guard";
import { canCreateOrders, canOrderAccessibility, isStaff } from "@/lib/orders/permissions";
import { slugFileName } from "@/lib/storage";
import { ORDER_FILES_BUCKET } from "@/lib/orders/constants";

/**
 * New Order (Base44 NewOrder.jsx). The browser sends the form; the server checks the rules,
 * turns each product into its orders (jaws / partials / QuickSmile...) and create_orders_batch
 * creates everything in one transaction (number, lotes, association, order file, tasks).
 * Notifications are kept as comments (TODO).
 */


const UPPER = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
const LOWER = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];
const QS_PRODUCTS = ["IMPLANTIZE", "iCMF Ti", "Ti Guides", "AXIS One"];
/** Melat Medical (Saudi Arabia): IMPLANTIZE is sold as IMPLANTIZE COMPACT, lote category 11 (Base44 user id). */
const MELAT_LEGACY_ID = "6a350bcc0fce876fb70772e5";

export type ProductForm = {
  product_id: string;
  restoration_type: string;            // all | upper_all | lower_all | partial
  selected_teeth: number[];
  selected_bones: string[];
  selected_implants: number[];
  partials: number[][];
  material: string[];
  quick_smile: boolean;
  porosity: string;
  breaking_line: boolean;
  reference: string;                   // internal products: typed lote (optional)
};

export type NewOrderForm = {
  patient_name: string;
  doctor_id: string;
  external_doctor_name: string;
  distributor_id: string;
  client_company: string;
  client_doctor_name: string;
  surgery_date: string;
  billing_name: string; billing_vat: string; billing_address: string;
  shipping_name: string; shipping_address: string; same_as_billing: boolean;
  notes: string;
  terms: boolean;
  products: ProductForm[];
  file: { path: string; name: string } | null;
};

/** One-time upload link for the order file (STL / DICOM / ZIP / RAR); the browser uploads it directly. */
export async function prepareOrderFileUpload(fileName: string) {
  return run(async () => {
    const { profile, admin } = await authorize();
    if (!canCreateOrders(profile)) throw new ForbiddenError("Not allowed");
    const ext = (fileName.match(/\.([a-z0-9]+)$/i)?.[1] ?? "").toLowerCase();
    if (!["stl", "obj", "ply", "dcm", "zip", "rar"].includes(ext)) throw new Error("Please select an STL, OBJ, PLY, DICOM, ZIP or RAR file.");
    const path = `uploads/${crypto.randomUUID()}/${slugFileName(fileName, "order-file")}.${ext}`;
    const { data, error } = await admin.storage.from(ORDER_FILES_BUCKET).createSignedUploadUrl(path);
    if (error) throw new Error(error.message);
    return { path: data.path, token: data.token };
  });
}

/** "Save new billing details" (doctor: own; others: the selected doctor). */
export async function saveDoctorBilling(doctorId: string | null, billing: { name: string; vat: string; address: string }) {
  return run(async () => {
    const { profile, admin } = await authorize();
    const target = profile.role === "doctor" ? profile.id : doctorId;
    if (!target) throw new Error("Select a doctor first");
    if (profile.role !== "doctor") {
      if (!canCreateOrders(profile)) throw new ForbiddenError("Not allowed");
      const { data: d } = await admin.from("profiles").select("role, distributor_id").eq("id", target).maybeSingle();
      if (d?.role !== "doctor") throw new Error("Doctor not found");
      if (profile.role === "distributor" && d.distributor_id !== profile.id) throw new ForbiddenError("Not your doctor");
    }
    const { error } = await admin.from("profiles").update({
      billing_name: billing.name.trim() || null, billing_vat: billing.vat.trim() || null, billing_address: billing.address.trim() || null,
    }).eq("id", target);
    if (error) throw new Error(error.message);
  });
}

const t = (v: string | null | undefined) => (v ?? "").trim();

export async function createOrders(form: NewOrderForm) {
  return run(async () => {
    const { profile: me, admin } = await authorize();
    if (!canCreateOrders(me)) throw new ForbiddenError("Not allowed");
    const isDoctor = me.role === "doctor";
    const isDistributor = me.role === "distributor";

    if (!form.products.length || form.products.some((p) => !p.product_id)) throw new Error("Please select all products.");
    const { data: products, error } = await admin.from("products")
      .select("id, name, accessibility, restoration_area, lote_indicator, is_active")
      .in("id", [...new Set(form.products.map((p) => p.product_id))]);
    if (error) throw new Error(error.message);
    const byId = new Map(products.map((p) => [p.id, p]));
    for (const pf of form.products) {
      const p = byId.get(pf.product_id);
      if (!p || !p.is_active || !canOrderAccessibility(me, p.accessibility)) throw new Error("This product can't be ordered");
    }
    const first = byId.get(form.products[0].product_id)!;
    const master = isDoctor || isDistributor ? "external" : first.accessibility;
    if (form.products.some((pf) => byId.get(pf.product_id)!.accessibility !== master)) {
      throw new Error("All products of one order must have the same accessibility type.");
    }
    const isExternal = master === "external";
    const isPrivate = master === "private";
    const isInternal = master === "internal";

    // ---- same checks as the Create Order button
    if ((isDoctor || isDistributor) && !form.terms) throw new Error("You must accept the Terms and Conditions to proceed.");
    if (isExternal && !t(form.patient_name)) throw new Error("Please fill in the patient name.");
    if (isExternal && (!t(form.billing_name) || !t(form.billing_vat) || !t(form.billing_address))) throw new Error("Please fill in the billing details.");
    if ((isExternal || isPrivate) && !form.file) throw new Error("Please upload the order file.");
    if (isExternal && !isDoctor && !form.doctor_id && !t(form.external_doctor_name)) throw new Error("Please select or type the doctor.");
    if (isPrivate && !t(form.client_company)) throw new Error("Please fill in the company.");
    if (form.file && !/^uploads\/[0-9a-f-]{36}\/[^/]+$/.test(form.file.path)) throw new Error("Invalid file");
    for (const pf of form.products) {
      const p = byId.get(pf.product_id)!;
      if (p.restoration_area === "odontogram" && p.name !== "AXIS One"
        && !(pf.selected_teeth.length || pf.partials.some((x) => x.length))) throw new Error(`Please select the teeth for ${p.name}.`);
      if (p.name === "AXIS One" && !pf.selected_implants.length) throw new Error("Please select the implant placement for AXIS One.");
      if (p.restoration_area === "facial" && !pf.selected_bones.length) throw new Error(`Please select the facial area for ${p.name}.`);
    }

    // ---- who ordered / for whom
    let doctorId: string | null = null, distributorId: string | null = null, orderedBy: string | null = null;
    if (isDoctor) {
      doctorId = me.id;
      distributorId = me.distributor_id;
    } else if (isDistributor) {
      distributorId = me.id;
      if (form.doctor_id) {
        const { data: d } = await admin.from("profiles").select("distributor_id").eq("id", form.doctor_id).eq("role", "doctor").maybeSingle();
        if (!d || d.distributor_id !== me.id) throw new Error("This doctor is not one of your doctors");
        doctorId = form.doctor_id;
      }
    } else {
      orderedBy = me.id;
      if (isExternal && form.doctor_id) {
        const { data: d } = await admin.from("profiles").select("id, distributor_id").eq("id", form.doctor_id).eq("role", "doctor").maybeSingle();
        if (!d) throw new Error("Doctor not found");
        doctorId = d.id;
        distributorId = d.distributor_id ?? (form.distributor_id || null);
      } else distributorId = form.distributor_id || null;
    }

    // ---- special products
    const { data: specials } = await admin.from("products").select("id, name");
    const qsProduct = (specials ?? []).find((p) => p.name.toUpperCase().replace(/\s/g, "") === "QUICKSMILE");
    const implantizeUpper = (specials ?? []).find((p) => p.name === "IMPLANTIZE (superior)");
    const { data: melat } = await admin.from("profiles").select("id").eq("legacy_id", MELAT_LEGACY_ID).maybeSingle();
    const isMelat = !!melat && (me.id === melat.id || distributorId === melat.id);

    // ---- each product becomes one or more orders (same rules as Base44)
    type Spec = {
      product_id: string; category: string; lote: string | null; jaw: "upper" | "lower" | null;
      restoration_area: { type: string | null; teeth: number[]; bones: string[]; implants: number[] }; material: string[]; porosity: string; breaking_line: boolean;
      quick_smile_product_id: string | null;
    };
    const specs: Spec[] = [];
    for (const pf of form.products) {
      const p = byId.get(pf.product_id)!;
      const isICMF = p.name.includes("iCMF");
      const both = isICMF && pf.selected_teeth.length > 0;
      const qs = pf.quick_smile && QS_PRODUCTS.includes(p.name);
      if (qs && !qsProduct) throw new Error("The QuickSmile product was not found");
      const porosity = (pf.porosity.match(/\d+([.,]\d+)?/)?.[0] ?? "").replace(",", ".");

      const one = (jaw: "upper" | "lower" | null, type: string | null, teeth: number[], withQs: boolean, bones: string[] = [], material: string[] = [], implants: number[] = []) => {
        const compact = p.name === "IMPLANTIZE" && isMelat;
        specs.push({
          product_id: jaw === "upper" && p.name === "IMPLANTIZE" && implantizeUpper ? implantizeUpper.id : p.id,
          category: compact ? "11" : (p.lote_indicator || "ORD"),
          lote: isInternal ? (t(pf.reference) || null) : null,
          jaw,
          restoration_area: { type, teeth, bones, implants },
          material, porosity, breaking_line: pf.breaking_line,
          quick_smile_product_id: withQs ? qsProduct!.id : null,
        });
      };

      if (p.name === "AXIS One") {
        const implants = pf.selected_implants;
        one(UPPER.includes(implants[0]) ? "upper" : "lower", implants.length > 3 ? "total" : "parcial", pf.selected_teeth, qs, [], [], implants);
      } else if (p.restoration_area === "odontogram" || both) {
        const bones = both ? pf.selected_bones : [];
        const label = (base: string) => (both ? `${base === "partial" ? "partial" : "total"}, facial` : base);
        if (pf.restoration_type === "all") {
          one("upper", label("upper_all"), UPPER, qs, bones);
          one("lower", label("lower_all"), LOWER, qs, bones);
        } else if (pf.restoration_type === "upper_all") one("upper", label("upper_all"), UPPER, qs, bones);
        else if (pf.restoration_type === "lower_all") one("lower", label("lower_all"), LOWER, qs, bones);
        else {
          const partials = (pf.partials?.length ? pf.partials : [pf.selected_teeth]).filter((x) => x.length);
          if (!partials.length) throw new Error("Please select at least one tooth.");
          for (const part of partials) {
            const up = part.filter((x) => UPPER.includes(x)), low = part.filter((x) => LOWER.includes(x));
            if (up.length) one("upper", label("partial"), up, qs, bones);
            if (low.length) one("lower", label("partial"), low, qs, bones);
          }
        }
      } else if (p.restoration_area === "facial") {
        one(null, "facial", [], qs, pf.selected_bones);
      } else if (p.name === "OEM Individualized Printing") {
        one(null, null, [], false, [], pf.material);
      } else {
        one(null, null, [], false);
      }
    }

    const status = !isExternal ? "processing" : (isDoctor || isDistributor) ? "processing" : "awaiting_terms";
    const common = {
      accessibility: master, status,
      patient_name: isInternal ? "" : t(form.patient_name),
      doctor_id: doctorId ?? "", distributor_id: distributorId ?? "", ordered_by_id: orderedBy ?? "",
      unregistered_doctor_name: !isDoctor && isExternal && !doctorId ? t(form.external_doctor_name) : "",
      client_company_name: isPrivate ? (t(form.client_company) || "Zimmer") : "",
      client_doctor_name: isPrivate ? t(form.client_doctor_name) : "",
      billing_name: isExternal ? t(form.billing_name) : "", billing_vat: isExternal ? t(form.billing_vat) : "",
      billing_address: isExternal ? t(form.billing_address) : "",
      shipping_name: t(form.shipping_name),
      shipping_address: form.same_as_billing ? t(form.billing_address) : t(form.shipping_address),
      notes: t(form.notes), surgery_date: t(form.surgery_date),
    };

    const { data, error: rpcErr } = await admin.rpc("create_orders_batch", {
      p_common: common, p_orders: specs, p_file: form.file ? { url: form.file.path, name: form.file.name } : null, p_actor: me.id,
    });
    if (rpcErr) throw new Error(rpcErr.message);
    const created = data as { id: string; lote: string; number: number }[];

    // TODO: notifications, for each created order
    // await sendOrderNotification({ event: "orderCreated", order, currentUser, recipients: [currentUser] });
    // if (isDoctor || isDistributor) await sendOrderNotification({ event: "newOrder", order, currentUser, recipients: usersSales });
    // if (isExternal && !isDoctor && !isDistributor) {
    //   const recipient = order.doctor_id ? users.find(u => u.id === order.doctor_id)
    //     : order.distributor_id ? users.find(u => u.id === order.distributor_id) : null;
    //   if (recipient) await sendOrderNotification({ event: "termsAwaiting", order, currentUser, recipients: [recipient] });
    // }
    // QuickSmile orders: await sendOrderNotification({ event: "orderCreated", order: qsOrder, currentUser, recipients: [currentUser] });

    revalidatePath("/orders");
    return { number: created[0]?.number, orders: created, staff: isStaff(me) };
  });
}
