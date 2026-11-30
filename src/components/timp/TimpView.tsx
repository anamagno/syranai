"use client";

import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Download, Fingerprint, Loader2, Mail, Plus, PlusCircle, X } from "lucide-react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faApple, faWindows } from "@fortawesome/free-brands-svg-icons";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { discardTimpUpload, prepareTimpUpload, publishTimpVersion } from "@/lib/actions/timp";
import { isMacOs, osLabel, TIMP_BUCKET } from "@/lib/timp";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export type TimpVersion = {
  id: string; name: string | null; version: string; state: string | null;
  releasedDate: string; operativeSystem: string | null; url: string;
};
export type TimpContact = { name: string; email: string; area: "it" | "sales" };

const linkClass = "text-primary underline underline-offset-2 hover:text-primary/80";

export function TimpView({ versions, contacts, canPublish, osOptions, stateOptions }: {
  versions: TimpVersion[];
  contacts: TimpContact[];
  canPublish: boolean;
  osOptions: string[];
  stateOptions: string[];
}) {
  const [showTicket, setShowTicket] = useState(false);
  const ticketRef = useRef<HTMLDivElement>(null);

  const openTicket = () => {
    setShowTicket(true);
    // wait for it to render, then scroll to it
    setTimeout(() => ticketRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };

  return (
    <div className="p-6 md:p-8 max-w-7xl mx-auto space-y-6">
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
        className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold flex items-center gap-3">
            <Fingerprint className="w-8 h-8 text-primary" /> Tailored Implant™
          </h1>
          <p className="text-muted-foreground mt-1">Developed by Bone Easy for you.</p>
        </div>
        {canPublish && <NewVersionDialog osOptions={osOptions} stateOptions={stateOptions} />}
      </motion.div>

      <p className="text-sm text-foreground mt-2">
        The development and launch of the tailored implant 3D modeling software with features for doctors to validate designs is a
        significant advancement in the field of medical technology. The software will have various functionalities to facilitate the
        design, customization, and validation of implants for individual patients.
      </p>

      {/* Download (same as before) */}
      <div className="space-y-3">
        <h2 className="text-lg font-semibold text-foreground">Download Tailored Implant™</h2>
        <div className="rounded-lg border border-border overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow className="bg-primary/10 hover:bg-primary/10">
                {["Version", "State", "Date", "Operative System", "Files"].map((h) => (
                  <TableHead key={h} className="text-xs font-semibold uppercase tracking-wide">{h}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {versions.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="text-center text-muted-foreground text-sm py-8">No versions available yet.</TableCell>
                </TableRow>
              )}
              {versions.map((t) => (
                <TableRow key={t.id} className="hover:bg-muted/30">
                  <TableCell className="text-sm" title={t.name ?? undefined}>{t.version || "—"}</TableCell>
                  <TableCell className="text-sm">{t.state || "-"}</TableCell>
                  <TableCell className="text-sm">{t.releasedDate?.split("T")[0] || "—"}</TableCell>
                  <TableCell className="text-sm">
                    {t.operativeSystem ? (
                      <span className="flex items-center gap-2">
                        <FontAwesomeIcon icon={isMacOs(t.operativeSystem) ? faApple : faWindows} className="w-4 h-4" />
                        {osLabel(t.operativeSystem)}
                      </span>
                    ) : <span className="text-muted-foreground">—</span>}
                  </TableCell>
                  <TableCell className="text-sm">
                    <a href={t.url} target="_blank" rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-primary hover:underline font-medium">
                      <Download className="w-4 h-4" /> Download files
                    </a>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>

      {/* Assistance */}
      <div className="space-y-2 pt-4">
        <h2 className="text-lg font-semibold text-foreground">Do you need assistance?</h2>
        <p className="text-sm text-foreground">
          If you are having any problem installing or running the app, please follow these{" "}
          {/* TODO: open the TIMP manual (see recommendation: legal_documents, document_type "timpManual") */}
          <button className={linkClass} onClick={() => toast.info("The installation manual will be available soon.")}>instructions</button>
          {" "}or <ContactsLink contacts={contacts} />.
        </p>
        <p className="text-sm text-foreground">
          If you have questions, requests or need to report a bug on the app, please leave a{" "}
          <button className={linkClass} onClick={openTicket}>TIMP support ticket</button>.
        </p>
      </div>

      {/* Support ticket (design only) */}
      <AnimatePresence>
        {showTicket && (
          <motion.div ref={ticketRef} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }}
            className="space-y-3 scroll-mt-6">
            <h2 className="text-lg font-semibold text-foreground">Send a TIMP support ticket</h2>
            <TicketForm onClose={() => setShowTicket(false)} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* "contact" link: IT + Sales names and emails                         */
/* ------------------------------------------------------------------ */

function ContactsLink({ contacts }: { contacts: TimpContact[] }) {
  const [open, setOpen] = useState(false);
  const groups = [
    { title: "Technical support (IT)", list: contacts.filter((c) => c.area === "it") },
    { title: "Sales and Client Support", list: contacts.filter((c) => c.area === "sales") },
  ];
  return (
    <span className="relative inline-block">
      <button className={linkClass} onClick={() => setOpen((v) => !v)}>contact</button>
      <AnimatePresence>
        {open && (
          <>
            <span className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
            <motion.span initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 4 }}
              className="absolute left-0 top-6 z-50 block w-80 rounded-xl border border-border bg-card p-3 shadow-xl">
              {groups.map((g) => (
                <span key={g.title} className="block mb-2 last:mb-0">
                  <span className="block text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1">{g.title}</span>
                  {g.list.length === 0 ? (
                    <span className="block text-xs text-muted-foreground">No contacts available.</span>
                  ) : g.list.map((c) => (
                    <span key={c.email} className="flex items-center justify-between gap-2 py-1">
                      <span className="text-sm text-foreground truncate">{c.name}</span>
                      <a href={`mailto:${c.email}`} className="text-xs text-primary hover:underline inline-flex items-center gap-1 truncate">
                        <Mail className="w-3 h-3 flex-shrink-0" />{c.email}
                      </a>
                    </span>
                  ))}
                </span>
              ))}
            </motion.span>
          </>
        )}
      </AnimatePresence>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Support ticket form: design only, not saved yet                     */
/* ------------------------------------------------------------------ */

function TicketForm({ onClose }: { onClose: () => void }) {
  const [batch, setBatch] = useState("");
  const [description, setDescription] = useState("");
  const [images, setImages] = useState<{ file: File; preview: string }[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);

  // free the image previews when they go away
  useEffect(() => () => images.forEach((i) => URL.revokeObjectURL(i.preview)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const addImages = (files: FileList | null) => {
    if (!files) return;
    const next = [...files].filter((f) => f.type.startsWith("image/")).map((file) => ({ file, preview: URL.createObjectURL(file) }));
    setImages((prev) => [...prev, ...next]);
  };
  const removeImage = (i: number) =>
    setImages((prev) => { URL.revokeObjectURL(prev[i].preview); return prev.filter((_, j) => j !== i); });

  const cancel = () => {
    images.forEach((i) => URL.revokeObjectURL(i.preview));
    setBatch(""); setDescription(""); setImages([]);
    onClose();
  };

  const submit = () => {
    // TODO: save the ticket (support tickets table + images in storage) once the database is ready
    toast.info("Support tickets are not connected yet.");
  };

  const canSubmit = batch.trim() !== "" && description.trim() !== "";

  return (
    <div className="space-y-2">
      <div className="h-8 rounded-md bg-primary/10" />
      <div className="rounded-lg border border-border bg-card p-4 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
          <div className="flex items-center gap-2">
            <Label htmlFor="timp-batch" className="text-sm font-normal whitespace-nowrap">Order batch:</Label>
            <Input id="timp-batch" value={batch} onChange={(e) => setBatch(e.target.value)} className="h-8 max-w-44" />
            <span className="text-destructive text-sm">*</span>
          </div>
          {/* Filled in from the order once tickets are connected to the database */}
          <p className="text-sm text-foreground">Product: <span className="text-muted-foreground"></span></p>
          <p className="text-sm text-foreground">Patient name: <span className="text-muted-foreground"></span></p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="timp-desc" className="text-sm font-normal">
            Describe the occurrence <span className="text-destructive">*</span>
          </Label>
          <Textarea id="timp-desc" value={description} onChange={(e) => setDescription(e.target.value)} className="min-h-28" />
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <span className="text-sm">Attach images</span>
            <button onClick={() => fileInput.current?.click()} title="Add images"
              className="w-6 h-6 rounded bg-muted flex items-center justify-center text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors">
              <Plus className="w-4 h-4" />
            </button>
            <input ref={fileInput} type="file" accept="image/*" multiple className="hidden"
              onChange={(e) => { addImages(e.target.files); e.target.value = ""; }} />
          </div>
          {images.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {images.map((img, i) => (
                <div key={img.preview} className="relative w-20 h-20 rounded-md overflow-hidden border border-border group">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={img.preview} alt={img.file.name} className="w-full h-full object-cover" />
                  <button onClick={() => removeImage(i)} title="Remove"
                    className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/60 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="outline" className="w-28" onClick={cancel}>Cancel</Button>
          <Button className="w-28" disabled={!canSubmit} onClick={submit}>Submit</Button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* New Version (supervisors + IT)                                      */
/* ------------------------------------------------------------------ */

const today = () => new Date().toISOString().split("T")[0];

function NewVersionDialog({ osOptions, stateOptions }: { osOptions: string[]; stateOptions: string[] }) {
  const empty = () => ({
    version: "", name: "", operativeSystem: osOptions[0] ?? "", state: stateOptions[0] ?? "",
    releasedDate: today(), description: "",
  });
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(empty);
  const [file, setFile] = useState<File | null>(null);
  const [step, setStep] = useState<"idle" | "uploading" | "saving">("idle");
  const busy = step !== "idle";

  const reset = () => { setForm(empty()); setFile(null); };
  const set = (k: keyof ReturnType<typeof empty>) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    if (!file) return toast.error("Please select a zip file.");
    if (!form.version.trim()) return toast.error("Please enter a version number.");

    // 1. one-time upload link from the server
    setStep("uploading");
    const prep = await prepareTimpUpload({ version: form.version, operativeSystem: form.operativeSystem, fileName: file.name });
    if (!prep.ok) { setStep("idle"); return toast.error(prep.error); }

    // 2. upload straight from the browser (installers are too big to pass through the server)
    const { error: upErr } = await createClient().storage.from(TIMP_BUCKET)
      .uploadToSignedUrl(prep.data.path, prep.data.token, file, { contentType: file.type || "application/zip" });
    if (upErr) { setStep("idle"); return toast.error(`Upload failed: ${upErr.message}`); }

    // 3. save the version
    setStep("saving");
    const r = await publishTimpVersion({ path: prep.data.path, ...form });
    setStep("idle");
    if (!r.ok) {
      await discardTimpUpload(prep.data.path);
      return toast.error(`Failed to publish version: ${r.error}`);
    }
    toast.success("New version published.");
    setOpen(false);
    reset();
  };

  return (
    <>
      <Button className="gap-2" onClick={() => setOpen(true)}>
        <PlusCircle className="w-4 h-4" /> New Version
      </Button>
      <Dialog open={open} onOpenChange={(o) => { if (busy) return; setOpen(o); if (!o) reset(); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Publish New Version</DialogTitle></DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="v-version">Version</Label>
              <Input id="v-version" placeholder="e.g. 1.0.0" value={form.version} onChange={(e) => set("version")(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="v-name">Name</Label>
              <Input id="v-name" placeholder="Release name" value={form.name} onChange={(e) => set("name")(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Operative System</Label>
                <Select value={form.operativeSystem || undefined} onValueChange={set("operativeSystem")}>
                  <SelectTrigger><SelectValue placeholder="Select..." /></SelectTrigger>
                  <SelectContent>
                    {osOptions.map((o) => <SelectItem key={o} value={o}>{osLabel(o)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>State</Label>
                <Select value={form.state || undefined} onValueChange={set("state")}>
                  <SelectTrigger><SelectValue placeholder="Select..." /></SelectTrigger>
                  <SelectContent>
                    {stateOptions.map((s) => <SelectItem key={s} value={s} className="capitalize">{s}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="v-date">Release Date</Label>
              <Input id="v-date" type="date" value={form.releasedDate} onChange={(e) => set("releasedDate")(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="v-desc">Description</Label>
              <Input id="v-desc" placeholder="Optional release notes" value={form.description} onChange={(e) => set("description")(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Zip File</Label>
              <Input type="file" accept=".zip" className="cursor-pointer" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              {file && <p className="text-xs text-muted-foreground">{file.name} ({(file.size / 1024 / 1024).toFixed(1)} MB)</p>}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button>
            <Button disabled={busy} onClick={submit}>
              {step === "uploading" ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Uploading...</>
                : step === "saving" ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Saving...</>
                : "Publish Version"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
