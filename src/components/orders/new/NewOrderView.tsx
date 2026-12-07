"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { toast } from "sonner";
import { Info, Loader2, PlusCircle, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Odontogram } from "@/components/dental/Odontogram";
import { createClient } from "@/lib/supabase/client";
import { ORDER_FILES_BUCKET } from "@/lib/orders/constants";
import {
  createOrders, prepareOrderFileUpload, saveDoctorBilling, type NewOrderForm, type ProductForm,
} from "@/lib/actions/new-order";

export type NewOrderProduct = { id: string; name: string; accessibility: string; restoration_area: string; category: string };
type Billing = { name: string; vat: string; address: string };
export type NewOrderPerson = { id: string; name: string; distributor_id: string | null; billing: Billing | null };

const MATERIALS_OEM = ["Titanium", "PEEK", "Zirconia"];
const QS_PRODUCTS = ["IMPLANTIZE", "iCMF Ti", "Ti Guides", "AXIS One"];

const SECTION = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <Card>
    <CardHeader><CardTitle className="text-base">{title}</CardTitle></CardHeader>
    <CardContent>{children}</CardContent>
  </Card>
);

const emptyProduct = (product_id = ""): ProductForm & { selected_implants: number[] } => ({
  product_id, restoration_type: "partial", selected_teeth: [], selected_bones: [], selected_implants: [],
  partials: [[]], material: [], quick_smile: false, porosity: "", breaking_line: false, reference: "",
});

type Form = Omit<NewOrderForm, "products" | "file"> & {
  products: ProductForm[]; stored_billing_details: boolean;
};

/** New Order form (Base44 NewOrder.jsx). Rules are checked again on the server (createOrders). */
export function NewOrderView({ me, products, doctors, distributors, myBilling, termsPdfs, preselectedProductId }: {
  me: { id: string; role: string };
  products: NewOrderProduct[];
  doctors: NewOrderPerson[];
  distributors: NewOrderPerson[];
  myBilling: Billing | null;
  termsPdfs: Record<string, string>;
  preselectedProductId: string;
}) {
  const router = useRouter();
  const isDoctor = me.role === "doctor";
  const isDistributor = me.role === "distributor";
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const pre = byId.get(preselectedProductId);

  const [form, setForm] = useState<Form>({
    patient_name: "", doctor_id: "", external_doctor_name: "", distributor_id: "",
    client_company: pre?.accessibility === "private" ? "Zimmer" : "", client_doctor_name: "", surgery_date: "",
    billing_name: "", billing_vat: "", billing_address: "", shipping_name: "", shipping_address: "", same_as_billing: false,
    stored_billing_details: false, notes: "", terms: false,
    products: [emptyProduct(preselectedProductId)],
  });
  const [billingDetails, setBillingDetails] = useState<Billing | null>(myBilling);
  const [distributorLocked, setDistributorLocked] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [savingBilling, setSavingBilling] = useState(false);

  const set = <K extends keyof Form>(field: K, value: Form[K]) => setForm((f) => ({ ...f, [field]: value }));
  const setProductField = <K extends keyof ProductForm>(index: number, field: K, value: ProductForm[K]) =>
    setForm((prev) => {
      const updated = [...prev.products];
      updated[index] = { ...updated[index], [field]: value };
      return { ...prev, products: updated };
    });

  const first = byId.get(form.products[0]?.product_id);
  const masterAccessibility = isDoctor || isDistributor ? "external" : first?.accessibility ?? null;
  const isExternal = masterAccessibility === "external";
  const isPrivate = masterAccessibility === "private";
  const isLoading = uploading || submitting;

  const addProduct = () => {
    if (!form.products[0]?.product_id) { toast.error("Please select a product before adding another one."); return; }
    setForm((prev) => ({ ...prev, products: [...prev.products, emptyProduct()] }));
  };
  const removeProduct = (index: number) => setForm((prev) => ({ ...prev, products: prev.products.filter((_, i) => i !== index) }));

  const isSubmitDisabled = useMemo(() => {
    if (isLoading) return true;
    if ((isDoctor || isDistributor) && !form.terms) return true;
    if (isExternal && !form.patient_name) return true;
    if (isExternal && (!form.billing_name || !form.billing_vat || !form.billing_address)) return true;
    if ((isExternal || isPrivate) && !file) return true;
    if (isExternal && !form.doctor_id && !form.external_doctor_name && !isDoctor) return true;
    for (const p of form.products) {
      if (!p.product_id) return true;
      const product = byId.get(p.product_id);
      if (product?.restoration_area === "odontogram") {
        if (product.name === "AXIS One") { if (!p.selected_implants.length) return true; }
        else if (!(p.selected_teeth.length || p.partials.some((x) => x.length))) return true;
      }
      if (product?.restoration_area === "facial" && !p.selected_bones.length) return true;
    }
    return false;
  }, [form, isLoading, isDoctor, isDistributor, isExternal, isPrivate, file, byId]);

  const billingChanged = billingDetails && (form.billing_name !== billingDetails.name
    || form.billing_vat !== billingDetails.vat || form.billing_address !== billingDetails.address);
  const showSaveBilling = (!form.stored_billing_details && (isDoctor || form.doctor_id)
    && (form.billing_name !== "" || form.billing_vat !== "" || form.billing_address !== ""))
    || (form.stored_billing_details && billingChanged);

  const saveBilling = async () => {
    setSavingBilling(true);
    const billing = { name: form.billing_name, vat: form.billing_vat, address: form.billing_address };
    const r = await saveDoctorBilling(isDoctor ? null : form.doctor_id, billing);
    setSavingBilling(false);
    if (!r.ok) { toast.error(r.error); return; }
    setBillingDetails(billing);
    set("stored_billing_details", true);
    toast.success("Billing details saved");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((isDoctor || isDistributor) && !form.terms) { toast.error("You must accept the Terms and Conditions to proceed."); return; }
    if (form.products.some((p) => !p.product_id)) { toast.error("Please select all products."); return; }

    let stored: { path: string; name: string } | null = null;
    if (file) {
      setUploading(true);
      try {
        const prep = await prepareOrderFileUpload(file.name);
        if (!prep.ok) { toast.error(prep.error); return; }
        const { error } = await createClient().storage.from(ORDER_FILES_BUCKET)
          .uploadToSignedUrl(prep.data.path, prep.data.token, file, { contentType: file.type || "application/octet-stream" });
        if (error) { toast.error(`Upload failed: ${error.message}`); return; }
        stored = { path: prep.data.path, name: file.name };
      } finally { setUploading(false); }
    }

    setSubmitting(true);
    const { stored_billing_details: _s, ...rest } = form;
    const r = await createOrders({ ...rest, file: stored });
    if (!r.ok) {
      setSubmitting(false);
      toast.error(r.error.includes("already exists") || r.error.startsWith("Please") ? r.error
        : r.error.toLowerCase().includes("rate limit")
          ? "Something went wrong while submitting your order. Please contact us at ruicoelho@boneeasy.com"
          : r.error || "Failed to create order(s).");
      return;
    }
    toast.success("Order(s) submitted successfully!");
    router.push("/orders");
  };

  const year = new Date().getFullYear().toString().slice(-2);

  return (
    <div className="p-6 md:p-8 max-w-3xl mx-auto space-y-6">
      {isLoading && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-4 rounded-2xl border bg-card p-8 shadow-lg text-center max-w-sm mx-4">
            <Loader2 className="w-10 h-10 animate-spin text-primary" />
            <div className="space-y-1">
              <p className="font-semibold text-base">{uploading ? "Uploading file…" : "Submitting order…"}</p>
              <p className="text-sm text-muted-foreground">
                {uploading ? "This might take a while depending on file size. Please don't leave the page." : "Almost there, please wait."}
              </p>
            </div>
          </div>
        </div>
      )}

      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
        <h1 className="text-3xl font-bold flex items-center gap-3">
          <PlusCircle className="w-8 h-8 text-primary" /> New Order
        </h1>
        <p className="text-muted-foreground mt-1">Fill in patient and order details below</p>
      </motion.div>

      <form onSubmit={handleSubmit} className="space-y-5">
        {(isDoctor || isExternal || isPrivate) && (
          <SECTION title="Medical Information">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2 space-y-2">
                <Label>Patient Name <span className="text-destructive">*</span></Label>
                <Input required value={form.patient_name} onChange={(e) => set("patient_name", e.target.value)} placeholder="Full patient name" />
              </div>
              {isPrivate && (
                <>
                  <div className="space-y-2">
                    <Label>Company <span className="text-destructive">*</span></Label>
                    <Input required value={form.client_company} onChange={(e) => set("client_company", e.target.value)} placeholder="Zimmer" />
                  </div>
                  <div className="space-y-2">
                    <Label>Doctor Name</Label>
                    <Input value={form.client_doctor_name} onChange={(e) => set("client_doctor_name", e.target.value)} placeholder="Full doctor name" />
                  </div>
                </>
              )}
              {!isDoctor && isExternal && (
                <>
                  <div className="sm:col-span-2 space-y-2">
                    <Label>Doctor Name <span className="text-destructive">*</span></Label>
                  </div>
                  <div className="space-y-2 -mt-2">
                    <Select value={form.doctor_id} onValueChange={(value) => {
                      const selected = doctors.find((d) => d.id === value);
                      setForm((f) => ({
                        ...f, doctor_id: selected?.id ?? "", distributor_id: selected?.distributor_id ?? "", external_doctor_name: "",
                        billing_name: "", billing_vat: "", billing_address: "", stored_billing_details: false,
                      }));
                      setDistributorLocked(!!selected?.distributor_id);
                      setBillingDetails(selected?.billing ?? null);
                    }}>
                      <SelectTrigger><SelectValue placeholder="Select a doctor from the app..." /></SelectTrigger>
                      <SelectContent>
                        {doctors.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2 sm:-mt-2">
                    <Input value={form.external_doctor_name} placeholder="Insert doctor name" onChange={(e) => {
                      const v = e.target.value;
                      setForm((f) => ({
                        ...f, external_doctor_name: v, doctor_id: "", distributor_id: isDistributor ? f.distributor_id : "",
                        billing_name: "", billing_vat: "", billing_address: "", stored_billing_details: false,
                      }));
                      setDistributorLocked(false);
                      setBillingDetails(null);
                    }} />
                  </div>
                </>
              )}
              {!isDoctor && !isDistributor && (
                <div className="sm:col-span-2 space-y-2">
                  <Label>Distributor Name</Label>
                  <Select value={form.distributor_id} onValueChange={(v) => set("distributor_id", v)} disabled={distributorLocked}>
                    <SelectTrigger><SelectValue placeholder="Select a distributor..." /></SelectTrigger>
                    <SelectContent>
                      {distributors.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="sm:col-span-2 space-y-2">
                <Label>Is the patient scheduled for surgery? If yes, select a date.</Label>
                <Input type="date" value={form.surgery_date} onChange={(e) => set("surgery_date", e.target.value)}
                  className={`text-sm ${!form.surgery_date ? "text-muted-foreground" : "text-foreground"}`} />
              </div>
              {form.surgery_date && new Date(form.surgery_date) < new Date() && (
                <p className="text-xs text-destructive">Surgery date must be in the future</p>
              )}
            </div>
          </SECTION>
        )}

        {(isDoctor || isExternal) && (
          <SECTION title="Billing Details">
            {billingDetails && (
              <label className="flex items-center gap-2 ml-1 mb-4 cursor-pointer">
                <input type="checkbox" className="w-4 h-4" checked={form.stored_billing_details} onChange={(e) => {
                  const checked = e.target.checked;
                  setForm((f) => ({
                    ...f, stored_billing_details: checked,
                    billing_name: checked ? billingDetails.name : "", billing_vat: checked ? billingDetails.vat : "",
                    billing_address: checked ? billingDetails.address : "",
                  }));
                }} />
                <span className="text-sm">Use saved billing details</span>
              </label>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Name <span className="text-destructive">*</span></Label>
                <Input required value={form.billing_name} onChange={(e) => set("billing_name", e.target.value)} placeholder="Billing name" />
              </div>
              <div className="space-y-2">
                <Label>VAT Number <span className="text-destructive">*</span></Label>
                <Input required value={form.billing_vat} onChange={(e) => set("billing_vat", e.target.value)} placeholder="VAT-001234" />
              </div>
              <div className="sm:col-span-2 space-y-2">
                <Label>Address <span className="text-destructive">*</span></Label>
                <Textarea required value={form.billing_address} onChange={(e) => set("billing_address", e.target.value)} placeholder="Full billing address" rows={2} />
              </div>
            </div>
            {showSaveBilling && (
              <label className="flex items-center gap-2 ml-1 mt-4 cursor-pointer">
                <input type="checkbox" className="w-4 h-4" checked={false} disabled={savingBilling} onChange={(e) => { if (e.target.checked) saveBilling(); }} />
                <span className="text-sm">Save new billing details</span>
                {savingBilling && <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" />}
              </label>
            )}
          </SECTION>
        )}

        <SECTION title="Shipping Details">
          <div className="grid grid-cols-1 gap-4">
            <div className="space-y-2">
              <Label>Name</Label>
              <Input value={form.shipping_name} onChange={(e) => set("shipping_name", e.target.value)} placeholder="Shipping recipient" />
            </div>
            <div className="space-y-2">
              <Label>Address</Label>
              {form.billing_address && (
                <label className="flex items-center gap-2 ml-1 cursor-pointer">
                  <input type="checkbox" className="w-4 h-4" checked={form.same_as_billing} onChange={(e) => set("same_as_billing", e.target.checked)} />
                  <span className="text-sm">Use same address as billing</span>
                </label>
              )}
              <Textarea disabled={form.same_as_billing} rows={2} placeholder="Full shipping address"
                value={form.same_as_billing ? form.billing_address : form.shipping_address}
                onChange={(e) => set("shipping_address", e.target.value)} />
            </div>
          </div>
        </SECTION>

        <SECTION title="Order File (STL/DICOM/ZIP/RAR)">
          <label className="flex flex-col items-center gap-3 border-2 border-dashed border-border rounded-xl p-6 cursor-pointer hover:border-primary/50 hover:bg-primary/5 transition-all">
            <Upload className="w-8 h-8 text-muted-foreground" />
            <span className="text-sm text-muted-foreground">
              {file ? file.name : "Click to upload STL file "}
              {(isExternal || isPrivate) && <span className="text-destructive">*</span>}
            </span>
            <input type="file" className="hidden" accept=".stl,.obj,.ply,.dcm,.zip,.rar" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
        </SECTION>

        {form.products.map((pf, index) => {
          const selected = byId.get(pf.product_id);
          const productName = selected?.name ?? "";
          const area = selected?.restoration_area ?? "none";
          const allowed = index === 0 ? products : products.filter((p) => p.accessibility === masterAccessibility);
          const suffix = index === 0 ? "" : ` (${index + 1})`;
          const onScope = (type: string, partials?: number[][]) => setForm((prev) => {
            const updated = [...prev.products];
            updated[index] = { ...updated[index], restoration_type: type, partials: partials ?? [[]] };
            return { ...prev, products: updated };
          });

          return (
            <div key={index} className="space-y-5">
              <SECTION title={`Product Selection${suffix}`}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2 space-y-2">
                    <Label>Product <span className="text-destructive">*</span></Label>
                    <Select value={pf.product_id} onValueChange={(v) => {
                      const p = allowed.find((x) => x.id === v);
                      if (!p) return;
                      if (index === 0 && form.products.length > 1 && masterAccessibility && p.accessibility !== masterAccessibility) {
                        toast.error("Remove additional products before changing accessibility type.");
                        return;
                      }
                      setProductField(index, "product_id", v);
                      if (index === 0 && p.accessibility === "private" && !form.client_company) set("client_company", "Zimmer");
                    }}>
                      <SelectTrigger><SelectValue placeholder="Select a product..." /></SelectTrigger>
                      <SelectContent>
                        {allowed.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>

                  {masterAccessibility === "internal" && (
                    <div className="space-y-2">
                      <Label>Lote Number</Label>
                      <Input placeholder={`e.g. ${selected?.category ?? "ORD"}.${year}.7 (automatically generated)`}
                        value={pf.reference} onChange={(e) => setProductField(index, "reference", e.target.value)} />
                    </div>
                  )}

                  {(productName === "MESH 4U" || productName === "Ti AccuraMesh") && (
                    <div className="flex items-start gap-6">
                      <div className="space-y-2">
                        <Label>Porosity</Label>
                        <Input placeholder="1.25mm" value={pf.porosity} onChange={(e) => setProductField(index, "porosity", e.target.value)} />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor={`breaking_line_${index}`} className="whitespace-nowrap">Breaking Line</Label>
                        <input id={`breaking_line_${index}`} type="checkbox" className="mx-1 w-4 h-4" checked={pf.breaking_line}
                          onChange={(e) => setProductField(index, "breaking_line", e.target.checked)} />
                      </div>
                    </div>
                  )}

                  {QS_PRODUCTS.includes(productName) && (
                    <div className="space-y-2">
                      <div className="font-medium text-sm flex items-center gap-1">
                        <Label htmlFor={`quick_smile_${index}`} className="whitespace-nowrap">Order Quick Smile</Label>
                        {productName !== "iCMF Ti" && (
                          <span className="relative group">
                            <Info className="w-3.5 h-3.5 text-muted-foreground cursor-pointer" />
                            <span className="absolute left-5 top-1/2 -translate-y-1/2 hidden group-hover:block w-96 max-w-[90vw] border border-muted-foreground bg-white text-foreground text-xs p-3 rounded shadow-lg whitespace-normal z-50">
                              <span className="block">By adding a Quicksmile to this product, you&apos;ll have a Quicksmile for each jaw and/or segment of teeth selected in the restoration area.</span>
                              <span className="block mt-3">If you don&apos;t want a Quicksmile on your entire order, please click on <strong>&quot;+ Add Product&quot;</strong>, add another Implantize, skip the Quicksmile check and select the area that doesn&apos;t require a Quicksmile.</span>
                            </span>
                          </span>
                        )}
                      </div>
                      <input id={`quick_smile_${index}`} type="checkbox" checked={pf.quick_smile}
                        onChange={(e) => setProductField(index, "quick_smile", e.target.checked)}
                        className="flex h-9 w-9 rounded-md border border-input bg-transparent shadow-sm cursor-pointer appearance-none checked:bg-primary checked:border-primary checked:bg-[url('data:image/svg+xml,%3Csvg%20viewBox%3D%220%200%2016%2016%22%20fill%3D%22white%22%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E%3Cpath%20d%3D%22M12.207%204.793a1%201%200%20010%201.414l-5%205a1%201%200%2001-1.414%200l-2-2a1%201%200%20011.414-1.414L6.5%209.086l4.293-4.293a1%201%200%20011.414%200z%22%2F%3E%3C%2Fsvg%3E')] checked:bg-no-repeat checked:bg-center checked:bg-contain" />
                    </div>
                  )}

                  {productName === "OEM Individualized Printing" && (
                    <div className="space-y-2">
                      <Label>Material</Label>
                      <div className="flex flex-wrap">
                        {MATERIALS_OEM.map((mat) => {
                          const on = pf.material.includes(mat);
                          return (
                            <button key={mat} type="button"
                              onClick={() => setProductField(index, "material", on ? pf.material.filter((m) => m !== mat) : [...pf.material, mat])}
                              className={`mx-2 px-4 py-1 text-sm font-medium rounded-lg border-2 transition-all ${on
                                ? "bg-primary text-white border-primary" : "bg-white text-gray-700 border-gray-200 hover:border-primary/50"}`}>
                              {mat}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </SECTION>

              {area !== "none" && (
                <SECTION title={`Restoration Area${suffix}`}>
                  <div className="space-y-4">
                    {area === "odontogram" && (productName === "AXIS One" ? (
                      <>
                        <div className="text-sm font-medium text-muted-foreground">Implant Placement <span className="text-destructive">*</span></div>
                        <Odontogram type="implant" product_name={productName}
                          selectedImplants={pf.selected_implants} onImplantsChange={(v) => setProductField(index, "selected_implants", v)}
                          selectedTeeth={pf.selected_teeth} onTeethChange={(v) => setProductField(index, "selected_teeth", v)} />
                      </>
                    ) : (
                      <>
                        <div className="text-sm font-medium text-muted-foreground">Teeth (Odontogram) <span className="text-destructive">*</span></div>
                        <Odontogram type="teeth" product_name={productName} selectedTeeth={pf.selected_teeth}
                          onTeethChange={(v) => setProductField(index, "selected_teeth", v)} onScopeChange={onScope} />
                      </>
                    ))}
                    {area === "facial" && (
                      <>
                        <div className="text-sm font-medium text-muted-foreground">Bones / Facial <span className="text-destructive">*</span></div>
                        <Odontogram type="bones" product_name={productName} selectedBones={pf.selected_bones}
                          onBonesChange={(v) => setProductField(index, "selected_bones", v)} />
                        {productName.includes("iCMF") && (
                          <>
                            <div className="text-sm font-medium text-muted-foreground mt-4">Teeth (Odontogram)</div>
                            <Odontogram type="teeth" product_name={productName} selectedTeeth={pf.selected_teeth}
                              onTeethChange={(v) => setProductField(index, "selected_teeth", v)} onScopeChange={onScope} />
                          </>
                        )}
                      </>
                    )}
                  </div>
                </SECTION>
              )}

              {index > 0 && (
                <Button type="button" size="sm" variant="outline" onClick={() => removeProduct(index)}
                  className="text-destructive hover:text-destructive border-destructive/30 hover:bg-destructive/5">
                  Remove Product ({index + 1})
                </Button>
              )}
            </div>
          );
        })}

        <SECTION title="Additional Notes">
          <Textarea value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Any additional notes or instructions..." rows={3} />
        </SECTION>

        {(isDoctor || isDistributor) && (
          <SECTION title="Terms & Conditions">
            <div className="space-y-2">
              <Label>Accept Terms and Conditions <span className="text-destructive">*</span></Label>
              <div className="flex items-start gap-3">
                <input id="terms" type="checkbox" className="mt-1 w-4 h-4 cursor-pointer" checked={form.terms} onChange={(e) => set("terms", e.target.checked)} />
                <label htmlFor="terms" className="text-sm leading-relaxed cursor-pointer">
                  I accept the{" "}
                  <span className="text-primary underline hover:opacity-80" onClick={(e) => { e.preventDefault(); setTermsOpen(true); }}>
                    Terms and Conditions
                  </span>
                </label>
              </div>
            </div>
            <TermsViewDialog open={termsOpen} onOpenChange={setTermsOpen} pdfs={termsPdfs} />
          </SECTION>
        )}

        <div className="flex justify-between items-center gap-3 pt-4">
          <Button type="button" variant="outline" onClick={addProduct}>+ Add Product</Button>
          <Button type="submit" size="lg" disabled={isSubmitDisabled}>
            {isLoading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <PlusCircle className="w-4 h-4 mr-2" />}
            Create Order
          </Button>
        </div>
      </form>
    </div>
  );
}

/** Terms and Conditions, view mode (Base44 TermsAndConditionsDialog variant="view_mode"). */
function TermsViewDialog({ open, onOpenChange, pdfs }: { open: boolean; onOpenChange: (v: boolean) => void; pdfs: Record<string, string> }) {
  const [lang, setLang] = useState<"EN" | "PT">("EN");
  const [loading, setLoading] = useState(true);
  const url = pdfs[lang] ?? pdfs.EN ?? Object.values(pdfs)[0] ?? null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] flex flex-col">
        <DialogTitle>{lang === "EN" ? "Terms and Conditions" : "Termos Legais e Condições"}</DialogTitle>
        <div className="relative w-full h-[60vh] border rounded-md overflow-hidden">
          {url ? (
            <>
              {loading && <div className="absolute inset-0 flex items-center justify-center bg-background/70"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>}
              <iframe key={url} src={`${url}#toolbar=0&navpanes=0&scrollbar=1`} className="w-full h-full" title="Terms and Conditions" onLoad={() => setLoading(false)} />
            </>
          ) : <p className="p-6 text-sm text-muted-foreground text-center">The Terms and Conditions document is not available.</p>}
        </div>
        <div className="flex justify-center">
          <div className="inline-flex rounded-md border overflow-hidden text-xs font-medium">
            {(["PT", "EN"] as const).map((l, i) => (
              <button key={l} type="button" onClick={() => { setLang(l); setLoading(true); }}
                className={`px-5 py-2 ${i ? "border-l" : ""} ${lang === l ? "bg-foreground text-background" : "bg-background text-muted-foreground hover:bg-muted"}`}>
                {l === "PT" ? "Portuguese" : "English"}
              </button>
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
