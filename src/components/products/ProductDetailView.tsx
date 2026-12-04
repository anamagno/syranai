"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { toast } from "sonner";
import {
  ArrowLeft, BookOpen, ChevronDown, ChevronUp, Clock, Download, Factory, FileText, HeartPulse, History,
  Layers, Loader2, Package, Pencil, Plus, PlusCircle, Save, Tag, Trash2, Upload, User, X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { createClient } from "@/lib/supabase/client";
import { TimelineEditor } from "./TimelineEditor";
import {
  DOC_LANGUAGES, DOC_TYPES, HISTORY_FIELD_LABELS, PHASE_STYLE, PRODUCTS_BUCKET, productFileUrl,
  type Accessibility, type DocLinks, type DocType,
} from "@/lib/products";
import {
  backfillProductHistory, deleteProduct, discardProductUpload, prepareProductUpload, removeProductDoc,
  saveProduct, setProductDoc, type ProductForm,
} from "@/lib/actions/products";

// ---------- types (filled by app/(app)/products/[id]/page.tsx) ----------

export type ProductDetail = ProductForm & {
  id: string;
  imageLink: string | null;
  description: string;
  templateLink: string | null;
  docs: Record<DocType, DocLinks>;      // full links, only what this user may see
  docFiles: Record<DocType, Record<string, string>>; // stored values (editors only), for file names
  is_active: boolean;
};

export type TimelineTask = {
  id: string; order: number; title: string; phase: string | null; hours: number;
  department: string | null; station: string | null; machineModel: string | null; machineHours: number;
  isCheckPoint: boolean; subtasks: string[];
};

export type HistoryEntry = {
  id: string; isCurrent: boolean; type: string; changeCount: number; changedFields: string[];
  snapshot: Record<string, unknown>; createdAt: string; by: string;
};

type Me = { role: string; canEdit: boolean; isSupervisor: boolean };

const EMPTY_FORM: ProductForm = {
  name: "", lote_indicator: "", accessibility: "internal", restoration_area: "none", image_url: "",
  description_pt: "", description_en: "", udi_di: "", production_label_fields: [], sterilization_label_template_url: "",
};

const toForm = (p: ProductDetail | null): ProductForm => (p ? {
  name: p.name, lote_indicator: p.lote_indicator, accessibility: p.accessibility, restoration_area: p.restoration_area,
  image_url: p.image_url, description_pt: p.description_pt, description_en: p.description_en, udi_di: p.udi_di,
  production_label_fields: p.production_label_fields, sterilization_label_template_url: p.sterilization_label_template_url,
} : EMPTY_FORM);

/** "products/<id>/ifu/en-1733-RGPR2530.pdf" or a Base44 link -> "RGPR2530.pdf" */
const fileNameOf = (stored: string) =>
  decodeURIComponent(stored.split("?")[0].split("/").pop() ?? stored)
    .replace(/^[a-z]{2}-/, "").replace(/^\d{10,}-/, "").replace(/^[a-f0-9]{9}_+/, "");

/** Browser -> bucket upload with a one-time link from the server. Returns the stored path. */
async function uploadProductFile(productId: string | null, kind: "image" | "label" | "ifu" | "surgical-protocol", file: File, lang?: string) {
  const prep = await prepareProductUpload({ productId, kind, fileName: file.name, lang });
  if (!prep.ok) { toast.error(prep.error); return null; }
  const { error } = await createClient().storage.from(PRODUCTS_BUCKET)
    .uploadToSignedUrl(prep.data.path, prep.data.token, file, { contentType: file.type || undefined });
  if (error) { toast.error(`Upload failed: ${error.message}`); return null; }
  return prep.data.path;
}

// ---------- page ----------

export function ProductDetailView({ me, product, timeline, history, canOrder, docLang, lang, openDoc }: {
  me: Me;
  product: ProductDetail | null; // null = new product
  timeline: TimelineTask[];
  history: HistoryEntry[];
  canOrder: boolean;
  docLang: string;
  /** language of task titles (system language) */
  lang: "pt" | "en";
  openDoc?: { docType: DocType; lang: string } | null;
}) {
  const isNew = !product;
  const [viewer, setViewer] = useState<{ url: string; title: string } | null>(null);
  const [editingTimeline, setEditingTimeline] = useState(false);

  // Opened from a product card (?docType=...&lang=...)
  useEffect(() => {
    if (!product || !openDoc) return;
    const url = product.docs[openDoc.docType]?.[openDoc.lang];
    if (url) setViewer({ url, title: `${openDoc.docType === "ifu_doc" ? "IFU" : "Surgical Protocol"} (${openDoc.lang})` });
  }, [product, openDoc]);

  const docCards = (["surgical_protocol", "ifu_doc"] as DocType[]).filter((t) =>
    product && product.accessibility === "external"
    && (me.canEdit || (me.role === "doctor" && Object.keys(product.docs[t]).length > 0)));
  const showTimeline = !isNew && (timeline.length > 0 || me.isSupervisor);

  return (
    <div className="p-6 md:p-8 max-w-6xl mx-auto space-y-6">
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
        <Link href="/products" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground mb-4">
          <ArrowLeft className="w-4 h-4" /> Back to Products
        </Link>
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-3xl font-bold flex items-center gap-3">
            {isNew ? "New Product" : product.name}
            {product && !product.is_active && <Badge variant="outline" className="text-xs font-medium text-muted-foreground">Deleted</Badge>}
          </h1>
          {canOrder && product && (
            <Button asChild className="gap-2">
              <Link href={`/orders/new?product_id=${product.id}`}><PlusCircle className="w-4 h-4" /> Order Product</Link>
            </Button>
          )}
        </div>
      </motion.div>

      {/* Basic Info, with Surgical Protocols / IFU on its side (external products) */}
      {docCards.length > 0 && product ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          <div className="lg:col-span-2"><BasicInfoCard me={me} product={product} /></div>
          <div className="space-y-6">
            {docCards.map((t) => (
              <DocsCard key={t} me={me} product={product} docType={t} docLang={docLang}
                onOpen={(url, title) => setViewer({ url, title })} />
            ))}
          </div>
        </div>
      ) : (
        <BasicInfoCard me={me} product={product} />
      )}

      {showTimeline && product && (editingTimeline
        ? <TimelineEditor productId={product.id} lang={lang} onClose={() => setEditingTimeline(false)} />
        : <TimelineCard me={me} tasks={timeline} onEdit={() => setEditingTimeline(true)} />)}

      {me.isSupervisor && product && history.length > 0 && <HistoryCard history={history} />}

      {me.isSupervisor && product && product.is_active && <SupervisorActions productId={product.id} name={product.name} hasHistory={history.length > 0} />}

      <Dialog open={!!viewer} onOpenChange={(o) => !o && setViewer(null)}>
        <DialogContent className="sm:max-w-4xl w-full p-0 overflow-hidden">
          <DialogHeader className="pt-5 pb-2 px-4">
            <DialogTitle className="text-sm truncate">{viewer?.title} - {product?.name}</DialogTitle>
          </DialogHeader>
          {viewer && <DocFrame url={viewer.url} title={viewer.title} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DocFrame({ url, title }: { url: string; title: string }) {
  const [loading, setLoading] = useState(true);
  return (
    <div className="relative w-full h-[75vh]">
      {loading && (
        <div className="absolute inset-0 flex items-center justify-center bg-background/70 z-10">
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
        </div>
      )}
      <iframe src={`${url}#toolbar=0&navpanes=0&scrollbar=0`} className="w-full h-full" title={title} onLoad={() => setLoading(false)} />
    </div>
  );
}

// ---------- Basic Info ----------

function BasicInfoCard({ me, product }: { me: Me; product: ProductDetail | null }) {
  const router = useRouter();
  const isNew = !product;
  const [editing, setEditing] = useState(isNew);
  const [form, setForm] = useState<ProductForm>(toForm(product));
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<"image" | "label" | null>(null);
  const [uploaded, setUploaded] = useState<string[]>([]); // files uploaded in this edit session

  const set = <K extends keyof ProductForm>(k: K, v: ProductForm[K]) => setForm((f) => ({ ...f, [k]: v }));

  const upload = async (kind: "image" | "label", file: File | undefined) => {
    if (!file) return;
    setUploading(kind);
    const path = await uploadProductFile(product?.id ?? null, kind, file);
    setUploading(null);
    if (!path) return;
    setUploaded((u) => [...u, path]);
    set(kind === "image" ? "image_url" : "sterilization_label_template_url", path);
  };

  const cancel = () => {
    // files uploaded but not saved are removed again
    for (const path of uploaded) void discardProductUpload(path);
    setUploaded([]);
    setForm(toForm(product));
    setEditing(false);
  };

  const save = async () => {
    setSaving(true);
    const r = await saveProduct(product?.id ?? null, form);
    setSaving(false);
    if (!r.ok) return toast.error(r.error);
    // uploads replaced during the session and not kept
    for (const path of uploaded) if (path !== form.image_url && path !== form.sterilization_label_template_url) void discardProductUpload(path);
    setUploaded([]);
    toast.success("Product saved");
    if (isNew) router.push(`/products/${r.data.id}`);
    else { setEditing(false); router.refresh(); }
  };

  useEffect(() => { if (!editing) setForm(toForm(product)); }, [product, editing]);

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle className="text-base flex items-center gap-2"><Package className="w-4 h-4" />Basic Info</CardTitle>
          {me.canEdit && (
            <div className="flex items-center gap-2">
              {editing ? (
                <>
                  {!isNew && (
                    <Button size="sm" variant="outline" className="h-8 text-xs" onClick={cancel} disabled={saving}>
                      <X className="w-4 h-4 mr-1" />Cancel
                    </Button>
                  )}
                  <Button size="sm" className="h-8 text-xs" onClick={save} disabled={saving || !!uploading}>
                    {saving ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Save className="w-4 h-4 mr-1" />}Save
                  </Button>
                </>
              ) : (
                <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => setEditing(true)}>
                  <Pencil className="w-4 h-4 mr-1" />Edit
                </Button>
              )}
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {editing ? (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Name">
                <Input value={form.name} onChange={(e) => set("name", e.target.value)} disabled={!isNew} placeholder="Product name" />
              </Field>
              <Field label="Category">
                <Input value={form.lote_indicator} onChange={(e) => set("lote_indicator", e.target.value)} placeholder="e.g. 5" />
              </Field>
              <Field label="Accessibility">
                <Select value={form.accessibility} onValueChange={(v) => set("accessibility", v as Accessibility)}>
                  <SelectTrigger className="w-full"><SelectValue placeholder="Select type" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="external">External</SelectItem>
                    <SelectItem value="internal">Internal</SelectItem>
                    <SelectItem value="private">Private</SelectItem>
                    <SelectItem value="complementary">Complementary</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Restoration Area">
                <Select value={form.restoration_area} onValueChange={(v) => set("restoration_area", v as ProductForm["restoration_area"])}>
                  <SelectTrigger className="w-full"><SelectValue placeholder="Select restoration" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="odontogram">Odontogram</SelectItem>
                    <SelectItem value="facial">Facial/bones</SelectItem>
                    <SelectItem value="none">None</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <Field label="Image">
              <div className="flex items-center gap-3">
                <div className="w-24 h-16 rounded-md border bg-muted/30 overflow-hidden flex items-center justify-center shrink-0">
                  {form.image_url
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={productFileUrl(form.image_url) ?? ""} alt="" className="w-full h-full object-cover" />
                    : <Package className="w-5 h-5 text-muted-foreground/40" />}
                </div>
                <FilePick accept="image/*" busy={uploading === "image"} label={form.image_url ? "Replace image" : "Upload image"}
                  onFile={(f) => upload("image", f)} />
                {form.image_url && (
                  <Button type="button" size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground hover:text-destructive"
                    title="Remove image" onClick={() => set("image_url", "")}>
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                )}
              </div>
            </Field>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Description (Portuguese)">
                <Textarea value={form.description_pt} onChange={(e) => set("description_pt", e.target.value)} placeholder="Product description..." rows={4} />
              </Field>
              <Field label="Description (English)">
                <Textarea value={form.description_en} onChange={(e) => set("description_en", e.target.value)} placeholder="Product description..." rows={4} />
              </Field>
            </div>

            {/* Production label: UDI-DI first, then the label fields and the template */}
            <div className="rounded-lg border bg-muted/20 p-4 space-y-4">
              {/*<p className="text-sm font-semibold flex items-center gap-2"><Tag className="w-4 h-4" />Production Label</p>*/}
              <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,16rem)_1fr] gap-4">
                <Field label="UDI-DI">
                  <Input value={form.udi_di} onChange={(e) => set("udi_di", e.target.value)} className="font-mono" placeholder="e.g. 05600000000000" />
                </Field>
                <Field label="Production label fields">
                  <LabelFieldsInput value={form.production_label_fields} onChange={(v) => set("production_label_fields", v)} />
                </Field>
              </div>
              <Field label="Sterilization label template">
                <div className="flex items-center gap-2 flex-wrap">
                  {form.sterilization_label_template_url ? (
                    <>
                      <TemplateChip href={productFileUrl(form.sterilization_label_template_url) ?? "#"} name={fileNameOf(form.sterilization_label_template_url)} />
                      <FilePick accept=".pdf" busy={uploading === "label"} label="Replace" onFile={(f) => upload("label", f)} />
                      <Button type="button" size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground hover:text-destructive"
                        title="Remove template" onClick={() => set("sterilization_label_template_url", "")}>
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </>
                  ) : (
                    <FilePick accept=".pdf" busy={uploading === "label"} label="Upload PDF template" onFile={(f) => upload("label", f)} />
                  )}
                </div>
              </Field>
            </div>
          </div>
        ) : product && (
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row gap-5">
              <div className="sm:w-1/3 max-w-sm shrink-0">
                {product.imageLink
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={product.imageLink} alt={product.name} className="rounded-xl border bg-muted/10 object-contain w-full h-auto block" />
                  : <div className="w-full aspect-video rounded-xl border bg-muted/30 flex items-center justify-center text-muted-foreground text-xs">No image</div>}
              </div>
              <div className="flex-1 min-w-0 space-y-1.5">
                <p className="text-lg font-semibold">{product.name}</p>
                <p className="text-sm text-muted-foreground"><span className="font-medium text-foreground">Category:</span> {product.lote_indicator || "—"}</p>
                <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-line">
                  {product.description || <span className="italic">No description provided.</span>}
                </p>
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}{hint && <span className="ml-2 font-normal text-muted-foreground">{hint}</span>}</Label>
      {children}
    </div>
  );
}

function FilePick({ accept, busy, label, onFile }: { accept: string; busy: boolean; label: string; onFile: (f: File | undefined) => void }) {
  return (
    <label className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border text-xs cursor-pointer hover:bg-muted ${busy ? "pointer-events-none opacity-60" : ""}`}>
      {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
      {busy ? "Uploading…" : label}
      <input type="file" className="hidden" accept={accept} onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
    </label>
  );
}

/** Small link to the label template PDF. */
function TemplateChip({ href, name }: { href: string; name: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer"
      className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border bg-background text-xs text-primary hover:bg-primary/5 max-w-64">
      <FileText className="w-3.5 h-3.5 shrink-0" /><span className="truncate">{name}</span>
    </a>
  );
}

/** Tag input: chips + one text box. Enter/comma adds, Backspace on an empty box removes the last chip. */
function LabelFieldsInput({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState("");
  const add = () => {
    const parts = text.split(",").map((s) => s.trim()).filter((s) => s && !value.includes(s));
    if (parts.length) onChange([...value, ...parts]);
    setText("");
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5 min-h-9 rounded-md border border-input bg-background px-2 py-1.5 focus-within:ring-1 focus-within:ring-ring">
      {value.map((f, i) => (
        <span key={`${f}-${i}`} className="inline-flex items-center gap-1 text-xs bg-primary/10 text-primary pl-2 pr-1 py-0.5 rounded-full">
          {f}
          <button type="button" className="rounded-full hover:bg-primary/20 p-0.5" title={`Remove ${f}`}
            onClick={() => onChange(value.filter((_, j) => j !== i))}>
            <X className="w-3 h-3" />
          </button>
        </span>
      ))}
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); }
          else if (e.key === "Backspace" && !text && value.length) onChange(value.slice(0, -1));
        }}
        onBlur={add}
        placeholder={value.length ? "Add field…" : "e.g. Porosidade"}
        className="flex-1 min-w-28 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
      />
    </div>
  );
}

// ---------- Surgical protocols / IFUs ----------

function DocsCard({ me, product, docType, docLang, onOpen }: {
  me: Me; product: ProductDetail; docType: DocType; docLang: string; onOpen: (url: string, title: string) => void;
}) {
  const router = useRouter();
  const docs = product.docs[docType];
  const files = product.docFiles[docType];
  const existing = Object.keys(docs);
  const available = DOC_LANGUAGES.filter((l) => !existing.includes(l.value));
  const [adding, setAdding] = useState<{ lang: string; uploading: boolean } | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const mine = existing.includes(docLang) ? [docLang] : existing.filter((l) => l === "en");
  const langs = me.canEdit || showAll ? existing : mine;
  const titleFor = (lang: string) => {
    const l = DOC_LANGUAGES.find((x) => x.value === lang);
    return (docType === "ifu_doc" ? l?.ifu : l?.surg) ?? `${DOC_TYPES[docType].title} (${lang})`;
  };

  const upload = async (file: File | undefined) => {
    if (!file || !adding?.lang) return;
    setAdding({ ...adding, uploading: true });
    const path = await uploadProductFile(product.id, DOC_TYPES[docType].folder, file, adding.lang);
    if (!path) return setAdding({ ...adding, uploading: false });
    const r = await setProductDoc(product.id, docType, adding.lang, path);
    if (!r.ok) { setAdding({ ...adding, uploading: false }); return toast.error(r.error); }
    toast.success("Document uploaded");
    setAdding(null);
    router.refresh();
  };

  const remove = async (lang: string) => {
    if (!window.confirm(`Remove the ${titleFor(lang)} (${lang.toUpperCase()})?`)) return;
    setBusy(lang);
    const r = await removeProductDoc(product.id, docType, lang);
    setBusy(null);
    if (r.ok) { toast.success("Document removed"); router.refresh(); } else toast.error(r.error);
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle className="text-base flex items-center gap-2">
            {docType === "ifu_doc" ? <BookOpen className="w-4 h-4" /> : <HeartPulse className="w-4 h-4" />}{DOC_TYPES[docType].title}
          </CardTitle>
          {me.canEdit && (
            <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => setAdding({ lang: "", uploading: false })}
              disabled={!!adding || available.length === 0}>
              <Plus className="w-4 h-4 mr-1" />Add
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {langs.length === 0 && !adding && <p className="text-xs text-muted-foreground text-center py-4">No documents uploaded yet.</p>}
        <div className="space-y-2">
          {langs.map((lang) => (
            <div key={lang} className="flex items-center gap-3 px-3 py-2 rounded-lg border bg-muted/20 cursor-pointer hover:bg-muted/40"
              onClick={() => onOpen(docs[lang], titleFor(lang))}>
              <span className="text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full bg-primary/10 text-primary shrink-0">{lang}</span>
              <div className="flex flex-col flex-1 min-w-0">
                <span className="text-sm truncate">{titleFor(lang)}</span>
                {me.canEdit && files[lang] && <span className="text-[10px] text-primary truncate">{fileNameOf(files[lang])}</span>}
              </div>
              <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                <Button asChild size="icon" variant="ghost" className="h-7 w-7" title="Download">
                  <a href={docs[lang]} target="_blank" rel="noopener noreferrer" download><Download className="w-3.5 h-3.5" /></a>
                </Button>
                {me.canEdit && (
                  <Button type="button" size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground hover:text-destructive"
                    title="Delete" disabled={busy === lang} onClick={() => remove(lang)}>
                    {busy === lang ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                  </Button>
                )}
              </div>
            </div>
          ))}

          {me.role === "doctor" && existing.length > 1 && (
            <button onClick={() => setShowAll((v) => !v)} className="ml-1 text-[10px] text-primary/60 hover:text-primary flex items-center gap-1 mt-2">
              {showAll ? <>Hide languages <ChevronUp className="w-3 h-3" /></> : <>View other languages <ChevronDown className="w-3 h-3" /></>}
            </button>
          )}

          {adding && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-primary/40 bg-primary/5">
              <Select value={adding.lang} onValueChange={(v) => setAdding({ ...adding, lang: v })}>
                <SelectTrigger className="h-8 w-32 text-sm shrink-0"><SelectValue placeholder="Language" /></SelectTrigger>
                <SelectContent>
                  {available.map((l) => <SelectItem key={l.value} value={l.value}>{l.label}</SelectItem>)}
                </SelectContent>
              </Select>
              <label className={`flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-md border cursor-pointer flex-1 ${
                adding.lang ? "border-primary/40 text-primary hover:bg-primary/5" : "text-muted-foreground opacity-50 pointer-events-none"}`}>
                {adding.uploading ? <><Loader2 className="w-3.5 h-3.5 animate-spin" />Uploading…</> : <><Upload className="w-3.5 h-3.5" />Choose PDF…</>}
                <input type="file" className="hidden" accept=".pdf" disabled={!adding.lang || adding.uploading}
                  onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
              </label>
              <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" onClick={() => setAdding(null)} disabled={adding.uploading}>
                <X className="w-4 h-4" />
              </Button>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

// ---------- Task timeline (view only for now) ----------

function TimelineCard({ me, tasks, onEdit }: { me: Me; tasks: TimelineTask[]; onEdit: () => void }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const staff = me.role === "supervisor" || me.role === "employee";

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle className="text-base flex items-center gap-2"><Layers className="w-4 h-4" />Task Timeline ({tasks.length} tasks)</CardTitle>
          {me.isSupervisor && (
            <Button size="sm" variant="outline" className="h-8 text-xs" onClick={onEdit}>
              <Pencil className="w-4 h-4 mr-1" />Edit
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {tasks.length === 0 ? (
          <p className="text-muted-foreground text-sm text-center py-6">No tasks defined.</p>
        ) : (
          <div className="space-y-2">
            {tasks.map((t) => {
              const ph = t.phase ? PHASE_STYLE[t.phase] : undefined;
              return (
                <div key={t.id} className="rounded-lg border bg-muted/20 overflow-hidden">
                  <div className="flex flex-col gap-2 p-3">
                    <div className="flex items-center gap-4">
                      <div className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0 ${ph ? `${ph.bg} ${ph.text}` : "bg-primary/10 text-primary"}`}>
                        {t.order}
                      </div>
                      <p className="flex-1 min-w-0 text-sm font-medium">{t.title || <span className="text-muted-foreground italic">Untitled</span>}</p>
                      <div className="flex items-center gap-3 shrink-0 text-xs text-muted-foreground">
                        {t.hours > 0 && <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5" />{t.hours}h</span>}
                        {t.department && (
                          <span className="flex items-center gap-1 capitalize bg-primary/10 text-primary px-2 py-0.5 rounded-full">
                            <User className="w-3 h-3" />{t.department}{t.station && ` - ${t.station}`}
                          </span>
                        )}
                      </div>
                    </div>
                    {t.machineModel && staff && (
                      <div className="ml-auto flex items-center gap-3 text-xs text-muted-foreground">
                        {t.machineHours > 0 && <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5" />{t.machineHours}h</span>}
                        <span className="flex items-center gap-1 bg-slate-100 text-slate-700 border border-slate-200 px-2 py-0.5 rounded-full">
                          <Factory className="w-3 h-3" />{t.machineModel}
                        </span>
                      </div>
                    )}
                  </div>
                  {t.subtasks.length > 0 && (
                    <>
                      {open[t.id] && (
                        <p className="px-4 pb-3 text-xs text-muted-foreground leading-relaxed whitespace-pre-wrap">
                          {t.subtasks.map((s, i) => `${i + 1}. ${s}`).join("\n")}
                        </p>
                      )}
                      <button onClick={() => setOpen((o) => ({ ...o, [t.id]: !o[t.id] }))}
                        className="w-full flex items-center justify-center gap-1 py-1.5 text-xs text-muted-foreground hover:text-foreground hover:bg-muted/20 border-t border-border/50">
                        {open[t.id] ? <><ChevronUp className="w-3 h-3" />Hide subtasks</> : <><ChevronDown className="w-3 h-3" />View subtasks</>}
                      </button>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ---------- Product history (supervisors) ----------

function changedPaths(a: unknown, b: unknown, path = ""): string[] {
  const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object";
  const keys = new Set([...Object.keys(isObj(a) ? a : {}), ...Object.keys(isObj(b) ? b : {})]);
  let out: string[] = [];
  for (const k of keys) {
    const p = path ? `${path}.${k}` : k;
    const x = isObj(a) ? a[k] : undefined;
    const y = isObj(b) ? b[k] : undefined;
    if (isObj(x) && isObj(y)) out = out.concat(changedPaths(x, y, p));
    else if (JSON.stringify(x) !== JSON.stringify(y)) out.push(p);
  }
  return out;
}

function JsonDiff({ data, changed, path = "" }: { data: Record<string, unknown>; changed: string[]; path?: string }) {
  return (
    <>
      {Object.entries(data).map(([k, v]) => {
        const p = path ? `${path}.${k}` : k;
        if (v && typeof v === "object") {
          return (
            <div key={p} className="ml-2">
              <div className={`font-medium ${changed.some((c) => c.startsWith(p)) ? "text-amber-600" : ""}`}>&quot;{k}&quot;:</div>
              <div className="ml-3 border-l pl-2"><JsonDiff data={v as Record<string, unknown>} changed={changed} path={p} /></div>
            </div>
          );
        }
        return (
          <div key={p} className={`flex gap-2 ${changed.includes(p) ? "bg-amber-100/40 rounded px-1" : ""}`}>
            <span className="text-muted-foreground">&quot;{k}&quot;:</span>
            <span className="font-mono text-xs break-all">{JSON.stringify(v)}</span>
          </div>
        );
      })}
    </>
  );
}

function HistoryCard({ history }: { history: HistoryEntry[] }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2"><History className="w-4 h-4" />Product History</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
          {history.map((h, i) => {
            const older = history[i + 1]; // list is newest first
            const changed = h.type === "created" || !older ? [] : changedPaths(older.snapshot, h.snapshot);
            return (
              <div key={h.id} className="text-sm border border-border/50 rounded-lg px-3 py-2 bg-muted/20">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">{new Date(h.createdAt).toLocaleString()}</span>
                  <div className="flex items-center gap-2">
                    {h.isCurrent && <Badge className="text-[10px] uppercase tracking-wide bg-primary/10 text-primary border-0 hover:bg-primary/10">Current</Badge>}
                    <span className="text-xs text-muted-foreground">{h.changeCount === 0 ? "Original" : `#${h.changeCount}`}</span>
                  </div>
                </div>
                <div className="mt-1">
                  <span className="font-medium">{h.by}</span> {h.type}{" "}
                  <span className="font-medium">{h.changedFields.map((f) => HISTORY_FIELD_LABELS[f] ?? f).join(", ")}</span>
                </div>
                <button onClick={() => setOpen((o) => ({ ...o, [h.id]: !o[h.id] }))} className="mt-2 text-xs text-muted-foreground hover:text-foreground">
                  {open[h.id] ? "Hide JSON" : "View JSON"}
                </button>
                {open[h.id] && (
                  <pre className="mt-2 text-[11px] leading-relaxed bg-background border rounded-md p-3 overflow-x-auto">
                    <div className="font-mono"><JsonDiff data={h.snapshot} changed={changed} /></div>
                  </pre>
                )}
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

// ---------- Delete / Backfill (supervisors) ----------

function SupervisorActions({ productId, name, hasHistory }: { productId: string; name: string; hasHistory: boolean }) {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState<"delete" | "backfill" | null>(null);

  const remove = async () => {
    setBusy("delete");
    const r = await deleteProduct(productId);
    setBusy(null);
    if (!r.ok) { setConfirm(false); return toast.error(r.error); }
    toast.success("Product deleted");
    router.push("/products");
  };
  const backfill = async () => {
    setBusy("backfill");
    const r = await backfillProductHistory(productId);
    setBusy(null);
    if (r.ok) { toast.success("Product backfilled into history"); router.refresh(); } else toast.error(r.error);
  };

  return (
    <div className="flex justify-end gap-2 pt-1">
      {!hasHistory && (
        <Button size="sm" variant="outline" className="text-muted-foreground" onClick={backfill} disabled={!!busy}>
          {busy === "backfill" && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}Backfill History
        </Button>
      )}
      <Button size="sm" variant="outline" className="text-destructive hover:text-destructive border-destructive/30 hover:bg-destructive/5"
        onClick={() => setConfirm(true)}>
        <Trash2 className="w-4 h-4 mr-1" />Delete
      </Button>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {name}?</AlertDialogTitle>
            <AlertDialogDescription>
              The product is deactivated: it can&apos;t be ordered anymore. Its orders, timeline, documents and
              history stay, and a &quot;deleted&quot; entry is added to the history.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy === "delete"}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); void remove(); }} disabled={busy === "delete"}
              className="bg-destructive text-white hover:bg-destructive/90">
              {busy === "delete" ? <Loader2 className="w-4 h-4 animate-spin" /> : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
