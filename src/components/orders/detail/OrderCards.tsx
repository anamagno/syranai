"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ChevronRight, CreditCard, FileText, Focus, Link as LinkIcon, Loader2, MapPin, Package, Pencil, Plus, Printer, ShieldAlert, User, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FACIAL_AREAS, IMIOS_FACIAL_AREAS, LOWER, Odontogram, UPPER } from "@/components/dental/Odontogram";
import {
  associateOrder, renameOrderLote, setOrderDistributor, setRestorationArea, setShippingAddress, setUnregisteredDoctor,
} from "@/lib/actions/order-detail";
import type { Me, OrderView, Person, TaskView } from "./types";
import { fmtDateTime, titleOf, useAct } from "./shared";

const Line = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div><span className="text-muted-foreground">{label}:</span> <span className="font-medium ml-1">{children}</span></div>
);
const Title = ({ icon: Icon, children }: { icon: React.ElementType; children: React.ReactNode }) => (
  <CardHeader className="pb-3"><CardTitle className="text-base flex items-center gap-2"><Icon className="w-4 h-4" />{children}</CardTitle></CardHeader>
);

// ---------------------------------------------------------------- patient & doctor / ordered by

export function PeopleCard({ order }: { order: OrderView }) {
  const { act, busy } = useAct();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const save = async () => { await act(() => setUnregisteredDoctor(order.id, name)); setAdding(false); };

  const patient = <Line label="Patient">{order.patient_name || "—"}</Line>;
  let body: React.ReactNode = null;
  if (order.accessibility !== "internal") {
    if (order.doctor) {
      body = (<><Title icon={User}>Patient & Doctor</Title><CardContent className="space-y-2 text-sm">{patient}
        <div className="mt-3 pt-3 border-t space-y-1 text-muted-foreground">
          <p>Doctor: <span className="text-foreground font-medium">{order.doctor.name}</span></p>
          {order.doctor.doctor_code && <p>License: <span className="text-foreground">{order.doctor.doctor_code}</span></p>}
          {(order.doctor.email || order.doctor.phone) && <p>Contact: <span className="text-foreground">{order.doctor.email || order.doctor.phone}</span></p>}
        </div></CardContent></>);
    } else if (order.unregistered_doctor_name) {
      body = (<><Title icon={User}>Patient & Doctor</Title><CardContent className="space-y-2 text-sm">{patient}
        <div className="mt-3 pt-3 border-t space-y-1 text-muted-foreground">
          <p>Doctor: <span className="text-foreground font-medium">{order.unregistered_doctor_name}</span></p>
          {order.unregistered_doctor_code && <p>License: <span className="text-foreground">{order.unregistered_doctor_code}</span></p>}
          <span className="text-xs">*The doctor is not logged in the app.</span>
        </div></CardContent></>);
    } else if (order.client_company_name) {
      body = (<><Title icon={User}>Patient & Doctor</Title><CardContent className="space-y-2 text-sm">{patient}
        <div className="mt-3 pt-3 border-t space-y-1 text-muted-foreground">
          {order.client_doctor_name && <p>Doctor: <span className="text-foreground">{order.client_doctor_name}</span></p>}
          <p>Client: <span className="text-foreground font-medium">{order.client_company_name}</span></p>
        </div></CardContent></>);
    } else {
      body = (<><Title icon={User}>Patient</Title><CardContent className="space-y-2 text-sm">{patient}
        <div className="mt-3 pt-3 border-t text-muted-foreground">
          {!adding ? (
            <button type="button" className="text-xs hover:text-primary" onClick={() => { setName(""); setAdding(true); }}>+ Add doctor</button>
          ) : (
            <div className="flex items-center gap-2">
              <Input className="h-7 text-xs" autoFocus value={name} placeholder="Type doctor name" disabled={busy}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") void save(); if (e.key === "Escape") setAdding(false); }} />
              <Button size="sm" className="h-7 text-xs px-2" disabled={busy} onClick={save}>Save</Button>
              <button type="button" onClick={() => setAdding(false)}><X className="w-3.5 h-3.5" /></button>
            </div>
          )}
        </div></CardContent></>);
    }
  }
  return (
    <Card>
      {body}
      {order.orderedBy && (
        <>
          <Title icon={User}>Ordered by</Title>
          <CardContent className="space-y-2 text-sm">
            <Line label="User">{order.orderedBy.name}</Line>
            <Line label="Department">{order.orderedBy.department || order.orderedBy.role || "—"}</Line>
            <Line label="Contact">{order.orderedBy.email || order.orderedBy.phone || "-"}</Line>
          </CardContent>
        </>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- billing / shipping

export function ShippingCard({ order, canEditAddress, canEditDistributor, distributors }: {
  order: OrderView; canEditAddress: boolean; canEditDistributor: boolean; distributors: Person[];
}) {
  const { act, busy } = useAct();
  const [editingAddress, setEditingAddress] = useState(false);
  const [address, setAddress] = useState("");
  const [editingDist, setEditingDist] = useState(false);
  return (
    <Card>
      {order.billing_address && (
        <>
          <Title icon={CreditCard}>Billing</Title>
          <CardContent className="space-y-2 text-sm">
            <Line label="Name">{order.billing_name || "—"}</Line>
            {order.billing_vat && <Line label="VAT">{order.billing_vat}</Line>}
            <Line label="Address">{order.billing_address}</Line>
          </CardContent>
        </>
      )}
      <Title icon={MapPin}>Shipping</Title>
      <CardContent className="space-y-2 text-sm">
        <Line label="Name">{order.shipping_name || "—"}</Line>
        <div className="flex items-center gap-2">
          <span className="text-muted-foreground">Address:</span>
          {!editingAddress ? (
            <>
              <span className="ml-1">{order.shipping_address || "—"}</span>
              {canEditAddress && (
                <button type="button" className="ml-1 text-muted-foreground hover:text-primary" title="Edit address"
                  onClick={() => { setAddress(order.shipping_address ?? ""); setEditingAddress(true); }}>
                  <Pencil className="w-3 h-3" />
                </button>
              )}
            </>
          ) : (
            <Input autoFocus className="h-8 ml-1" value={address} disabled={busy} onChange={(e) => setAddress(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape") setEditingAddress(false); if (e.key === "Enter") e.currentTarget.blur(); }}
              onBlur={async () => { if (address !== (order.shipping_address ?? "")) await act(() => setShippingAddress(order.id, address)); setEditingAddress(false); }} />
          )}
        </div>
        {order.accessibility === "external" && (
          <>
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">Distributor:</span>
              {!editingDist ? (
                <>
                  <span className="font-medium ml-1">{order.distributor?.name || "—"}</span>
                  {canEditDistributor && (
                    <button type="button" className="ml-1 text-muted-foreground hover:text-primary" title="Change distributor" onClick={() => setEditingDist(true)}>
                      <Pencil className="w-3 h-3" />
                    </button>
                  )}
                </>
              ) : (
                <div className="flex items-center gap-1 ml-1">
                  <Select value={order.distributor?.id} onValueChange={async (v) => { await act(() => setOrderDistributor(order.id, v)); setEditingDist(false); }}>
                    <SelectTrigger className="h-7 w-[180px] text-xs"><SelectValue placeholder="Select distributor" /></SelectTrigger>
                    <SelectContent>{distributors.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}</SelectContent>
                  </Select>
                  <button type="button" title="Cancel" className="p-1 text-muted-foreground hover:text-foreground" onClick={() => setEditingDist(false)}>
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
            <Line label="Country">{order.distributor?.country || "—"}</Line>
          </>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- product

export function ProductCard({ order, me, canEditLote, onPrintLabel, onPrintSterilization }: {
  order: OrderView; me: Me; canEditLote: boolean; onPrintLabel: () => void; onPrintSterilization: () => void;
}) {
  const { act, busy } = useAct();
  const [editing, setEditing] = useState(false);
  const [lote, setLote] = useState("");
  const staff = me.role === "supervisor" || me.role === "employee";
  const save = async () => {
    if (lote.trim() === order.lote) return setEditing(false);
    if (!window.confirm(`Change lote from "${order.lote}" to "${lote.trim()}"?`)) return;
    if (await act(() => renameOrderLote(order.id, lote), "Lote updated successfully.") !== null) setEditing(false);
  };
  return (
    <Card>
      <Title icon={Package}>Product</Title>
      <CardContent className="space-y-2 text-sm">
        <div>
          <span className="text-muted-foreground">Product:</span> <span className="font-medium ml-1">{order.product.name}</span>
          {staff && <span className="text-muted-foreground ml-1">{order.is_old_order ? "(version unavailable)" : `(version 1.${order.product_version || "0"})`}</span>}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-muted-foreground">Lote:</span>
          {!editing ? (
            <>
              <span className="font-medium ml-1">{order.lote}</span>
              {canEditLote && (
                <button type="button" className="ml-1 text-muted-foreground hover:text-primary" title="Edit lote" onClick={() => { setLote(order.lote); setEditing(true); }}>
                  <Pencil className="w-3 h-3" />
                </button>
              )}
            </>
          ) : (
            <div className="flex items-center gap-1 ml-1">
              <Input className="h-7 text-xs w-32" autoFocus value={lote} disabled={busy} onChange={(e) => setLote(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") void save(); if (e.key === "Escape") setEditing(false); }} />
              <Button size="sm" className="h-7 text-xs px-2" disabled={busy} onClick={save}>{busy ? <Loader2 className="w-3 h-3 animate-spin" /> : "Save"}</Button>
              <button type="button" onClick={() => setEditing(false)} disabled={busy}><X className="w-3.5 h-3.5" /></button>
            </div>
          )}
        </div>
        {order.total != null && <div><span className="text-muted-foreground">Amount:</span> <span className="font-semibold text-primary ml-1">€{order.total}</span></div>}
        {order.material.length > 0 && <Line label="Material">{order.material.join(", ")}</Line>}
        {staff && (
          <div className="flex flex-wrap gap-2 pt-1">
            <Button size="sm" variant="outline" className="h-8 text-xs" onClick={onPrintLabel}><Printer className="w-4 h-4 mr-1" />Print Production Label</Button>
            <Button size="sm" variant="outline" className="h-8 text-xs" onClick={onPrintSterilization}><Printer className="w-4 h-4 mr-1" />Print Sterilization Label</Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- associated orders

export function AssociatedOrdersCard({ order, canAssociate }: { order: OrderView; canAssociate: boolean }) {
  const [open, setOpen] = useState(false);
  if (!order.associated.length && !(canAssociate && !order.is_old_order)) return null;
  return (
    <Card id="associated-orders" className="scroll-mt-24">
      <Title icon={LinkIcon}>Associated Orders</Title>
      <CardContent>
        {order.associated.length > 0 && (
          <div className="space-y-2">
            {order.associated.map((a) => (
              <Link key={a.id} href={`/orders/${a.id}`} className="block rounded-xl border bg-muted/20 hover:bg-muted/40 transition-colors">
                <div className="px-4 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-sm truncate">{a.lote} — {a.product}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">{a.product}</p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                </div>
              </Link>
            ))}
          </div>
        )}
        {canAssociate && !order.is_old_order && (
          <div className="flex justify-end mt-3">
            <Button variant="ghost" size="sm" onClick={() => setOpen(true)}><Plus className="w-4 h-4 mr-1" />Associate Order</Button>
          </div>
        )}
      </CardContent>
      {open && <AssociateDialog order={order} onClose={() => setOpen(false)} />}
    </Card>
  );
}

function AssociateDialog({ order, onClose }: { order: OrderView; onClose: () => void }) {
  const { act, busy } = useAct();
  const [lote, setLote] = useState("");
  const go = async () => {
    const v = lote.trim();
    if (!v) return;
    if (v === order.lote) return void (await act(async () => ({ ok: false, error: "You cannot associate an order with itself." } as const)));
    if (await act(() => associateOrder(order.id, v), `Order "${v}" associated successfully.`) !== null) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader><DialogTitle className="text-sm flex items-center gap-2"><LinkIcon className="w-4 h-4" />Associate Order</DialogTitle></DialogHeader>
        <p className="text-xs text-muted-foreground">
          Enter the reference of the order you want to associate with <strong>{order.lote}</strong>. All existing associated orders will be linked together.
        </p>
        <Input autoFocus value={lote} disabled={busy} placeholder="e.g. 7.26.12" onChange={(e) => setLote(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") void go(); }} />
        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button size="sm" disabled={busy || !lote.trim()} onClick={go}>
            {busy ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <LinkIcon className="w-3.5 h-3.5 mr-1" />}Associate
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- restoration area

function ToothRow({ label, bold, row, selected, color = "bg-primary border-primary" }: {
  label: string; bold?: boolean; row: number[]; selected: number[]; color?: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className={`${bold ? "font-bold" : ""} text-xs text-muted-foreground w-12 text-right shrink-0`}>{label}</span>
      <div className="flex gap-1 flex-wrap">
        {row.map((t) => (
          <div key={t} className={`w-9 h-9 rounded-md border-2 text-xs font-bold flex items-center justify-center ${
            selected.includes(t) ? `${color} text-white shadow-md scale-110` : "bg-white border-gray-300 text-gray-300"}`}>{t}</div>
        ))}
      </div>
    </div>
  );
}

export function RestorationAreaCard({ order, canEdit }: { order: OrderView; canEdit: boolean }) {
  const { act, busy } = useAct();
  const area = order.restoration_area;
  const teeth = area.teeth ?? [];
  const bones = area.bones ?? [];
  const [editing, setEditing] = useState(false);
  const [editTeeth, setEditTeeth] = useState<number[]>(teeth);
  const [editBones, setEditBones] = useState<string[]>(bones);
  if (!teeth.length && !bones.length) return null;
  const isAxis = order.product.name === "AXIS One";
  const jawRow = order.jaw === "upper" ? UPPER : LOWER;

  return (
    <Card>
      <Title icon={Focus}>Restoration Area</Title>
      <CardContent>
        {teeth.length > 0 && (
          <>
            <div className="text-sm text-muted-foreground mb-3">Teeth Odontogram</div>
            {editing ? (
              <Odontogram type="teeth" selectedTeeth={editTeeth} onTeethChange={setEditTeeth} singleJawMode />
            ) : isAxis ? (
              <div className="space-y-1 select-none">
                <ToothRow label={order.jaw === "upper" ? "Upper" : "Lower"} bold row={jawRow} selected={teeth} />
                {(area.implants?.length ?? 0) > 0 && (
                  <>
                    <div className="text-sm text-muted-foreground my-3">Implant Position</div>
                    <ToothRow label={order.jaw === "upper" ? "Upper" : "Lower"} bold row={jawRow} selected={area.implants ?? []} color="bg-[#037980] border-[#037980]" />
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-1 select-none">
                <ToothRow label="Upper" bold={order.jaw === "upper"} row={UPPER} selected={teeth} />
                <div className="border-t-2 border-dashed border-muted ml-14 my-1" />
                <ToothRow label="Lower" bold={order.jaw === "lower"} row={LOWER} selected={teeth} />
              </div>
            )}
          </>
        )}
        {bones.length > 0 && (
          <>
            <div className={`text-sm font-medium text-muted-foreground ${teeth.length ? "mt-8" : ""}`}>Facial Bones</div>
            {editing ? (
              <Odontogram type="bones" selectedBones={editBones} onBonesChange={setEditBones} product_name={order.product.name} />
            ) : (
              <div className="flex flex-wrap gap-2 mt-2">
                {(order.product.name === "iMIOS" ? IMIOS_FACIAL_AREAS : FACIAL_AREAS).map((a) => (
                  <div key={a} className={`px-3 py-2 rounded-lg border-2 text-sm font-medium ${
                    bones.includes(a) ? "bg-primary border-primary text-white" : "bg-white border-gray-200 text-gray-300"}`}>{a}</div>
                ))}
              </div>
            )}
          </>
        )}
        {canEdit && (
          <div className="flex justify-end gap-2 mt-3">
            {editing ? (
              <>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => { setEditTeeth(teeth); setEditBones(bones); setEditing(false); }}>Cancel</Button>
                <Button size="sm" disabled={busy} onClick={async () => {
                  if (await act(() => setRestorationArea(order.id, { teeth: editTeeth, bones: editBones }), "Restoration area updated.") !== null) setEditing(false);
                }}>{busy && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}Save</Button>
              </>
            ) : (
              <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => { setEditTeeth(teeth); setEditBones(bones); setEditing(true); }}>
                <Pencil className="w-4 h-4 mr-1" />Edit
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- notes / occurrences

export function NotesCard({ order }: { order: OrderView }) {
  const special = order.doctor?.request || order.distributor?.request || null;
  if (!order.notes && !special) return null;
  return (
    <Card>
      <Title icon={FileText}>Order Notes</Title>
      <CardContent className="space-y-3">
        {special && (
          <div className="rounded-lg border bg-muted/10 p-3 space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide">{order.doctor?.request ? "Doctor" : "Distributor"} Request</p>
            <p className="text-sm">{special}</p>
          </div>
        )}
        {order.notes && <p className="text-sm whitespace-pre-line">{order.notes}</p>}
      </CardContent>
    </Card>
  );
}

export function OccurrencesCard({ tasks, lang }: { tasks: TaskView[]; lang: "pt" | "en" }) {
  const repeated = tasks.filter((t) => t.occurrence && t.occurrence.type === "repetition");
  if (!repeated.length) return null;
  return (
    <Card>
      <Title icon={ShieldAlert}>Occurrences</Title>
      <CardContent>
        <p className="text-muted-foreground text-sm">{repeated.length} occurrences registered.</p>
        <div className="mt-3 space-y-2">
          {repeated.map((t) => {
            const [motive, notes] = (t.occurrence!.motive ?? "").split("_<<NOTES>>_");
            return (
              <a key={t.id} href={`#task-${t.id}`} className="block rounded-xl border bg-muted/10 shadow-sm text-xs hover:bg-muted/20 transition-colors">
                <div className="px-4 py-3">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <p className="text-muted-foreground truncate">
                      {t.occurrence!.by && `${t.occurrence!.by} on `}Task {t.sequence_order}: {titleOf(t, lang)}
                    </p>
                    <span className="text-[11px] text-slate-400 shrink-0">{fmtDateTime(t.occurrence!.created_at)}</span>
                  </div>
                  <p className="font-bold line-clamp-2">{motive}{notes && <span className="font-normal"> - {notes}</span>}</p>
                </div>
              </a>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
