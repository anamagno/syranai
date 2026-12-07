"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { Download, Eye, FilePen, FileText, Loader2, Trash2, Upload } from "lucide-react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faSlash, faUserDoctor } from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { ORDER_FILES_BUCKET } from "@/lib/orders/constants";
import {
  addOrderFile, deleteOrderFile, prepareOrderUpload, renameOrderFile, toggleFileDoctorVisibility,
} from "@/lib/actions/order-comms";
import { STLViewer } from "@/components/dental/STLViewer";
import type { FileView, Me } from "../types";
import { useAct } from "../shared";

/** Order "Files" card and task files (Base44 OrderFiles / TaskFileSection). */

const extOf = (f: FileView) => (f.original_name.split(".").pop() ?? f.url.split("?")[0].split(".").pop() ?? "").toLowerCase();

const FILE_TYPE: Record<string, string> = {
  stl: "3D Model (STL)", obj: "3D Model (OBJ)", ply: "3D Model (PLY)", zip: "Archive (ZIP)", rar: "Archive (RAR)",
  dcm: "Medical Imaging (DICOM)", dicom: "Medical Imaging (DICOM)", pdf: "PDF Document",
};

function DoctorIcon({ visible }: { visible: boolean }) {
  return visible ? <FontAwesomeIcon icon={faUserDoctor} /> : (
    <span className="relative inline-flex items-center justify-center">
      <FontAwesomeIcon icon={faUserDoctor} />
      <FontAwesomeIcon icon={faSlash} className="absolute text-red-500" style={{ fontSize: "1.2em" }} />
    </span>
  );
}

async function download(f: FileView) {
  try {
    const blob = await fetch(f.url).then((r) => { if (!r.ok) throw new Error(); return r.blob(); });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = f.original_name || "file";
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  } catch {
    window.open(f.url, "_blank", "noopener");
  }
}

/** Browser -> private bucket, then the row is saved by the server. */
function useUpload(orderId: string, taskId: string | null) {
  const { act } = useAct();
  const [uploading, setUploading] = useState(false);
  const upload = async (file: File) => {
    setUploading(true);
    try {
      const prep = await prepareOrderUpload(orderId, taskId, file.name);
      if (!prep.ok) { toast.error(prep.error); return; }
      const { error } = await createClient().storage.from(ORDER_FILES_BUCKET)
        .uploadToSignedUrl(prep.data.path, prep.data.token, file, { contentType: file.type || "application/octet-stream" });
      if (error) { toast.error(`Upload failed: ${error.message}`); return; }
      await act(() => addOrderFile(orderId, taskId, prep.data.path, file.name));
    } finally { setUploading(false); }
  };
  return { upload, uploading };
}

function FileRow({ f, me, external, onOpen, onRename, white }: {
  f: FileView; me: Me; external: boolean; onOpen: () => void; onRename: () => void; white?: boolean;
}) {
  const { act, busy } = useAct();
  const own = f.uploaded_by_id === me.id;
  const canManage = me.role === "supervisor" || own;
  return (
    <div className={`flex items-center gap-3 p-2.5 rounded-lg border ${white ? "bg-white" : "bg-muted/10"}`}>
      <FileText className="w-4 h-4 text-primary flex-shrink-0" />
      <p className="flex-1 text-sm text-primary hover:underline truncate cursor-pointer" onClick={onOpen}>{f.name || "File"}</p>
      <span className="text-xs text-muted-foreground flex-shrink-0">{f.uploaded_by}</span>
      {canManage && (
        <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground flex-shrink-0" onClick={onRename} title="Rename file">
          <FilePen className="w-3.5 h-3.5" />
        </Button>
      )}
      <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground flex-shrink-0" onClick={() => download(f)} title="Download file">
        <Download className="w-3.5 h-3.5" />
      </Button>
      <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground flex-shrink-0" onClick={onOpen} title="Open file">
        <Eye className="w-3.5 h-3.5" />
      </Button>
      {me.role !== "doctor" && external && (
        <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground flex-shrink-0" title="Doctor visibility"
          disabled={!own || busy} onClick={() => act(() => toggleFileDoctorVisibility(f.id))}>
          <DoctorIcon visible={f.is_visible_to_doctor} />
        </Button>
      )}
      {canManage && (
        <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive flex-shrink-0" disabled={busy}
          onClick={() => act(() => deleteOrderFile(f.id), "File deleted")}>
          <Trash2 className="w-3.5 h-3.5" />
        </Button>
      )}
    </div>
  );
}

function RenameDialog({ file, onClose }: { file: FileView; onClose: () => void }) {
  const { act, busy } = useAct();
  const [value, setValue] = useState(file.name);
  const save = async () => { if (await act(() => renameOrderFile(file.id, value)) !== null) onClose(); };
  return (
    <div className="fixed inset-0 z-[100] bg-black/50 flex items-center justify-center" onClick={onClose}>
      <div className="bg-white rounded-lg p-5 w-80 shadow-xl space-y-4" onClick={(e) => e.stopPropagation()}>
        <h4 className="text-sm font-medium text-slate-700">Rename file</h4>
        <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()}
          className="w-full border rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary" />
        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" onClick={save} disabled={busy}>Save</Button>
        </div>
      </div>
    </div>
  );
}

/** Full-screen preview: images, videos, PDF, STL. */
export function FileViewer({ file, onClose }: { file: FileView; onClose: () => void }) {
  const ext = extOf(file);
  const isImg = ["jpg", "jpeg", "png", "gif", "webp"].includes(ext);
  const isVideo = ["mp4", "webm", "ogg"].includes(ext);
  return (
    <div className="fixed inset-0 z-[100] bg-black/70 flex items-center justify-center" onClick={onClose}>
      <div className="relative w-[90%] h-[90%] bg-white rounded-lg overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <button className="absolute top-3 right-3 z-10 bg-black/60 text-white rounded-full px-2 py-1" onClick={onClose}>✕</button>
        <div className="w-full h-full flex items-center justify-center bg-black">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {isImg && <img src={file.url} alt={file.name} className="max-w-full max-h-full" />}
          {isVideo && <video src={file.url} controls className="max-w-full max-h-full" />}
          {ext === "pdf" && <iframe src={file.url} className="w-full h-full" title={file.name} />}
          {ext === "stl" && <STLViewer url={file.url} />}
          {!isImg && !isVideo && ext !== "pdf" && ext !== "stl" && <p className="text-white">Preview not available</p>}
        </div>
      </div>
    </div>
  );
}

/** Content of the order "Files" card: the order file, Geral and Production. */
export function OrderFiles({ orderId, files, me, external }: { orderId: string; files: FileView[]; me: Me; external: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const { upload, uploading } = useUpload(orderId, null);
  const [open, setOpen] = useState<FileView | null>(null);
  const [renaming, setRenaming] = useState<FileView | null>(null);
  const orderFiles = files.filter((f) => f.type === "order");
  const geral = files.filter((f) => f.type === "geral");
  const production = files.filter((f) => f.type === "task");

  return (
    <>
      {orderFiles.map((f) => (
        <div key={f.id} className="rounded-lg border bg-muted/10 p-3 space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-foreground uppercase tracking-wide">Order File</p>
            <span className="text-[11px] text-muted-foreground">{FILE_TYPE[extOf(f)] ?? (extOf(f).toUpperCase() || "Unknown")}</span>
          </div>
          <button type="button" onClick={() => download(f)} className="text-primary hover:underline text-sm flex items-center gap-2">
            <FileText className="w-4 h-4" /> Download Order File
          </button>
        </div>
      ))}

      <div className="space-y-3">
        <div>
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-slate-500 text-sm font-normal">Geral</h3>
            <Button size="sm" variant="outline" className="px-3 h-7 text-xs gap-1" onClick={() => ref.current?.click()} disabled={uploading}>
              {uploading ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Upload className="w-3 h-3 mr-1" />}
              {uploading ? "Uploading..." : "Upload File"}
            </Button>
            <input ref={ref} type="file" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f); }} />
          </div>
          <div className="h-px bg-border mb-3" />
          <p className="text-xs text-muted-foreground mb-2">{geral.length === 0 ? "No geral files yet." : `${geral.length} file(s) attached`}</p>
          <div className="space-y-2">
            {geral.map((f) => <FileRow key={f.id} f={f} me={me} external={external} onOpen={() => setOpen(f)} onRename={() => setRenaming(f)} />)}
          </div>
        </div>

        <div className="mt-8">
          <h3 className="text-slate-500 mb-3 text-sm font-normal">Production</h3>
          <div className="h-px bg-border mb-3" />
          <div className="space-y-2">
            {production.length === 0 ? <p className="text-xs text-muted-foreground">No task files yet.</p>
              : production.map((f) => <FileRow key={f.id} f={f} me={me} external={external} onOpen={() => setOpen(f)} onRename={() => setRenaming(f)} />)}
          </div>
        </div>
      </div>

      {renaming && <RenameDialog file={renaming} onClose={() => setRenaming(null)} />}
      {open && <FileViewer file={open} onClose={() => setOpen(null)} />}
    </>
  );
}

/** Files inside a task row. */
export function TaskFiles({ orderId, taskId, files, me, external }: { orderId: string; taskId: string; files: FileView[]; me: Me; external: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const { upload, uploading } = useUpload(orderId, taskId);
  const [open, setOpen] = useState<FileView | null>(null);
  const [renaming, setRenaming] = useState<FileView | null>(null);
  return (
    <div className="space-y-2 pt-2 border-t border-border/50">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-muted-foreground">Files ({files.length})</p>
        <Button size="sm" variant="outline" className="h-7 text-xs bg-white/50 hover:bg-white/50" onClick={() => ref.current?.click()} disabled={uploading}>
          {uploading ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Upload className="w-3 h-3 mr-1" />}
          {uploading ? "Uploading..." : "Upload"}
        </Button>
        <input ref={ref} type="file" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f); }} />
      </div>
      {files.length === 0 && <p className="text-xs text-muted-foreground">No files yet.</p>}
      {files.map((f) => <FileRow key={f.id} f={f} me={me} external={external} white onOpen={() => setOpen(f)} onRename={() => setRenaming(f)} />)}
      {renaming && <RenameDialog file={renaming} onClose={() => setRenaming(null)} />}
      {open && <FileViewer file={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
