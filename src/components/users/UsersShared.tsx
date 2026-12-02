"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check, ChevronDown, ChevronUp, Clock, ExternalLink, Loader2, Mail, MessageCircle, Plus, Search, UserPlus, Users, X,
} from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  approveInvite, deleteSentInvite, denyInvite, inviteExistingUsers, inviteUser, sendUserMessage, setSignupStatus,
} from "@/lib/actions/users";
import type { InviteRow, Person, PreRegistered } from "@/lib/queries/users";

const initial = (s: string | null | undefined) => (s || "?")[0].toUpperCase();

/* ------------------------------------------------------------------ */
/* Card pieces                                                         */
/* ------------------------------------------------------------------ */

export function PersonHeader({ person, nameFallback = "Pending", extraName, profileHref, onMessage }: {
  person: Pick<Person, "name" | "email">;
  nameFallback?: string;
  extraName?: React.ReactNode;
  profileHref?: string | null;
  onMessage?: () => void;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <div className="w-11 h-11 shrink-0 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold">
          {initial(person.name || person.email)}
        </div>
        <div className="min-w-0">
          <p className="font-semibold truncate flex items-center gap-1.5">{person.name || nameFallback}{extraName}</p>
          <p className="text-sm text-muted-foreground truncate">{person.email}</p>
        </div>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        {profileHref && (
          <Link href={profileHref} title="View profile"
            className="inline-flex items-center justify-center h-9 w-9 rounded-md text-muted-foreground hover:text-primary transition-colors">
            <ExternalLink className="w-4 h-4" />
          </Link>
        )}
        {onMessage && (
          <Button variant="ghost" size="icon" title="Send message" onClick={onMessage}
            className="h-9 w-9 text-muted-foreground hover:text-primary hover:bg-transparent">
            <MessageCircle className="w-4 h-4" />
          </Button>
        )}
      </div>
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative max-w-sm">
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
      <Input placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} className="pl-10" />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Message dialog                                                      */
/* ------------------------------------------------------------------ */

export function MessageDialog({ target, onClose }: { target: Pick<Person, "id" | "name" | "email"> | null; onClose: () => void }) {
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [sending, start] = useTransition();
  useEffect(() => { if (!target) { setSubject(""); setBody(""); } }, [target]);

  const send = () => start(async () => {
    if (!target) return;
    const r = await sendUserMessage({ toUserId: target.id, subject, body });
    if (r.ok) { toast.success("Message sent"); onClose(); } else toast.error(r.error);
  });

  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Message {target?.name || target?.email}</DialogTitle></DialogHeader>
        <div className="flex items-center gap-2">
          <Label className="w-20">Subject:</Label>
          <Input className="flex-1" value={subject} onChange={(e) => setSubject(e.target.value)} />
        </div>
        <div className="space-y-3">
          <Label>Message</Label>
          <Textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write your message..." rows={4} />
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={send} disabled={sending || !body.trim() || !subject.trim()}>Send</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Invite: button (+ "existing" dropdown), new-user dialog, existing   */
/* ------------------------------------------------------------------ */

export function InviteButton({ role, label, withExisting, preRegistered = [], invitesDirectly }: {
  role: "supervisor" | "employee" | "doctor" | "distributor";
  label: string;
  withExisting: boolean;
  preRegistered?: PreRegistered[];
  invitesDirectly: boolean;
}) {
  const [menu, setMenu] = useState(false);
  const [openNew, setOpenNew] = useState(false);
  const [openOld, setOpenOld] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setMenu(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const roleName = role.charAt(0).toUpperCase() + role.slice(1);

  return (
    <div className="relative" ref={ref}>
      {withExisting ? (
        <Button className="gap-2" onClick={() => setMenu((v) => !v)}>
          <Plus className="w-4 h-4" /> {label} <ChevronDown className="w-4 h-4 ml-1 opacity-70" />
        </Button>
      ) : (
        <Button className="gap-2" onClick={() => setOpenNew(true)}><Plus className="w-4 h-4" /> {label}</Button>
      )}
      {menu && (
        <div className="absolute right-0 top-full mt-1 z-50 w-56 rounded-md border bg-popover p-1 shadow-md">
          <button className="w-full flex items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-primary/10"
            onClick={() => { setMenu(false); setOpenNew(true); }}>
            <UserPlus className="w-4 h-4 text-muted-foreground" /> Invite New {roleName}
          </button>
          <button className="w-full flex items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-primary/10"
            onClick={() => { setMenu(false); setOpenOld(true); }}>
            <Users className="w-4 h-4 text-muted-foreground" /> Invite Existing {roleName}
          </button>
        </div>
      )}
      <InviteNewDialog role={role} open={openNew} onOpenChange={setOpenNew} invitesDirectly={invitesDirectly} />
      {withExisting && (role === "doctor" || role === "distributor") && (
        <InviteExistingDialog role={role} open={openOld} onOpenChange={setOpenOld} people={preRegistered} />
      )}
    </div>
  );
}

function InviteNewDialog({ role, open, onOpenChange, invitesDirectly }: {
  role: string; open: boolean; onOpenChange: (o: boolean) => void; invitesDirectly: boolean;
}) {
  const [email, setEmail] = useState("");
  const [saving, start] = useTransition();
  const router = useRouter();
  useEffect(() => { if (open) setEmail(""); }, [open]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await inviteUser({ email, role });
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.data.result === "pending" ? `${role.charAt(0).toUpperCase() + role.slice(1)} invitation submitted for approval` : "Invitation sent");
      onOpenChange(false);
      router.refresh();
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle className="text-xl font-semibold">Invite New User</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="space-y-5 mt-2">
          <div className="space-y-2">
            <Label htmlFor="invite-email">Email Address</Label>
            <Input id="invite-email" type="email" placeholder="user@company.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <p className="text-xs text-muted-foreground">
            The user will complete their profile details after signing up.
            {!invitesDirectly && " A supervisor or Sales and Client Support has to approve this invitation before it is sent."}
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}Send Invitation
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function InviteExistingDialog({ role, open, onOpenChange, people }: {
  role: "doctor" | "distributor"; open: boolean; onOpenChange: (o: boolean) => void; people: PreRegistered[];
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [country, setCountry] = useState("all");
  const [saving, start] = useTransition();
  const router = useRouter();

  const countries = useMemo(() => [...new Set(people.map((p) => p.country).filter(Boolean) as string[])].sort(), [people]);
  const filtered = useMemo(() => {
    const s = search.toLowerCase();
    return people.filter((p) => (!s || (p.name || "").toLowerCase().includes(s) || (p.email || "").toLowerCase().includes(s))
      && (country === "all" || p.country === country));
  }, [people, search, country]);

  const close = () => { setSelected([]); setSearch(""); setCountry("all"); onOpenChange(false); };
  const toggle = (id: string) => setSelected((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const allSelected = filtered.length > 0 && filtered.every((p) => selected.includes(p.id));
  const toggleAll = () => {
    const ids = filtered.map((p) => p.id);
    setSelected((prev) => (allSelected ? prev.filter((id) => !ids.includes(id)) : [...new Set([...prev, ...ids])]));
  };

  const submit = () => start(async () => {
    const r = await inviteExistingUsers({ role, ids: selected });
    if (!r.ok) return void toast.error(r.error);
    const { sent, pending, skipped, failed } = r.data;
    const parts = [sent && `${sent} invitation(s) sent`, pending && `${pending} request(s) submitted for approval`, skipped && `${skipped} already invited`]
      .filter(Boolean).join(". ");
    if (sent + pending > 0) toast.success(parts); else if (!failed.length) toast.error(`All selected ${role}s were already invited.`);
    if (failed.length) toast.error(failed.join("\n"), { duration: Infinity, closeButton: true });
    close();
    router.refresh();
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="sm:max-w-[900px]">
        <DialogHeader>
          <DialogTitle className="text-xl font-semibold">{role === "doctor" ? "Invite Existing Doctors" : "Invite Existing Distributors"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input placeholder="Search by name or email..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
            </div>
            <Select value={country} onValueChange={setCountry}>
              <SelectTrigger className="w-40"><SelectValue placeholder="Country" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All countries</SelectItem>
                {countries.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="rounded-lg border border-border overflow-hidden">
            <div className="flex items-center gap-3 px-4 py-2 bg-muted/50 border-b border-border text-xs font-medium text-muted-foreground uppercase tracking-wide">
              <input type="checkbox" checked={allSelected} onChange={toggleAll} aria-label="Select all" className="accent-primary" />
              <span className="flex-1">Name</span>
              <span className="w-56 hidden sm:block">Email</span>
              <span className="w-24">Country</span>
            </div>
            <div className="overflow-y-auto max-h-72 divide-y divide-border">
              {filtered.length === 0 ? (
                <p className="text-center text-muted-foreground py-8 text-sm">No users found.</p>
              ) : filtered.map((p) => (
                <label key={p.id} className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-muted/30 transition-colors">
                  <input type="checkbox" checked={selected.includes(p.id)} onChange={() => toggle(p.id)} className="accent-primary" />
                  <span className="flex-1 text-sm font-medium truncate">{p.name || "—"}</span>
                  <span className="w-56 text-sm text-muted-foreground truncate hidden sm:block">{p.email || "—"}</span>
                  <span className="w-24 text-sm text-muted-foreground truncate">{p.country || "—"}</span>
                </label>
              ))}
            </div>
          </div>
          {selected.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {selected.length} user{selected.length > 1 ? "s" : ""} selected: {people.filter((p) => selected.includes(p.id)).map((p) => p.name).join(", ")}
            </p>
          )}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={close}>Cancel</Button>
          <Button onClick={submit} disabled={saving || selected.length === 0}>
            {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}Send Invitation{selected.length > 1 ? "s" : ""}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Pending lists                                                       */
/* ------------------------------------------------------------------ */

/** Self sign-ups waiting for approval (orange). */
export function PendingApprovals({ people }: { people: Person[] }) {
  const [expanded, setExpanded] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const router = useRouter();
  if (!people.length) return null;

  const act = async (p: Person, status: "approved" | "denied") => {
    setBusy(p.id);
    const r = await setSignupStatus(p.id, status);
    setBusy(null);
    if (r.ok) { toast.success(`${p.name || p.email} ${status}`); router.refresh(); }
    else toast.error(r.error);
  };

  return (
    <Card className="border-orange-200 bg-orange-50/50">
      <button className="w-full flex items-center justify-between p-4 text-left" onClick={() => setExpanded((e) => !e)}>
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-orange-500" />
          <span className="font-semibold text-sm text-orange-800">Pending Approvals</span>
          <Badge className="bg-orange-100 text-orange-700 text-xs border-orange-200">{people.length}</Badge>
        </div>
        {expanded ? <ChevronUp className="w-4 h-4 text-orange-500" /> : <ChevronDown className="w-4 h-4 text-orange-500" />}
      </button>
      {expanded && (
        <div className="px-4 pb-4 space-y-2">
          {people.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-3 bg-white rounded-lg border border-orange-100 p-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-full bg-orange-100 flex items-center justify-center text-orange-700 font-bold text-sm shrink-0">
                  {initial(p.name || p.email)}
                </div>
                <div className="min-w-0">
                  <p className="font-medium text-sm truncate">{p.name || "—"}</p>
                  <p className="text-xs text-muted-foreground truncate">{p.email}</p>
                  <p className="text-xs text-orange-600 capitalize mt-0.5">
                    {p.role}{p.department ? ` · ${p.department}` : ""}{p.clinic_name ? ` · ${p.clinic_name}` : ""}{p.company_name ? ` · ${p.company_name}` : ""}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button size="sm" variant="outline" className="h-8 gap-1 hover:text-red-600" disabled={busy === p.id} onClick={() => act(p, "denied")}>
                  <X className="w-3.5 h-3.5" /> Deny
                </Button>
                <Button size="sm" className="h-8 gap-1 bg-green-600 hover:bg-green-700 text-white" disabled={busy === p.id} onClick={() => act(p, "approved")}>
                  <Check className="w-3.5 h-3.5" /> Approve
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

/** Invitations waiting for approval by supervisors / Sales (blue). */
export function PendingInviteApprovals({ invites, role }: { invites: InviteRow[]; role: string }) {
  const [expanded, setExpanded] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const router = useRouter();
  if (!invites.length) return null;

  const act = async (inv: InviteRow, approve: boolean) => {
    setBusy(inv.id);
    const r = approve ? await approveInvite(inv.id) : await denyInvite(inv.id);
    setBusy(null);
    if (r.ok) { toast.success(approve ? `Invitation sent to ${inv.email}` : "Invite denied"); router.refresh(); }
    else toast.error(r.error);
  };
  const roleName = role.charAt(0).toUpperCase() + role.slice(1);

  return (
    <Card className="border-blue-200 bg-blue-50/50">
      <button className="w-full flex items-center justify-between p-4 text-left" onClick={() => setExpanded((e) => !e)}>
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-blue-500" />
          <span className="font-semibold text-blue-800">Pending {role} Invites</span>
          <Badge className="bg-blue-100 text-blue-700 border-blue-200">{invites.length}</Badge>
        </div>
        {expanded ? <ChevronUp className="w-4 h-4 text-blue-500" /> : <ChevronDown className="w-4 h-4 text-blue-500" />}
      </button>
      {expanded && (
        <div className="px-4 pb-4 space-y-2">
          {invites.map((inv) => (
            <div key={inv.id} className="flex items-center justify-between gap-3 bg-white rounded-lg border border-blue-100 p-3">
              <div className="min-w-0">
                <p className="text-sm font-medium">
                  <span className="capitalize">{inv.invitedByRole ?? "User"}</span>{" "}
                  <span className="font-semibold">{inv.invitedByName ?? "—"}</span> wants to invite
                </p>
                <p className="text-xs text-muted-foreground">{roleName}: {inv.email}</p>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" className="h-8 gap-1 border-red-200 text-red-600 hover:bg-red-50 hover:text-red-600"
                  disabled={busy === inv.id} onClick={() => act(inv, false)}>
                  <X className="w-3.5 h-3.5" /> Deny
                </Button>
                <Button size="sm" className="h-8 gap-1" disabled={busy === inv.id} onClick={() => act(inv, true)}>
                  <Check className="w-3.5 h-3.5" /> Approve
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

/** Invitations sent, not signed up yet (blue, collapsed). */
export function SentInvitations({ invites }: { invites: InviteRow[] }) {
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const router = useRouter();
  if (!invites.length) return null;

  const remove = async (inv: InviteRow) => {
    if (!window.confirm(`Delete the invitation for ${inv.email}?`)) return;
    setBusy(inv.id);
    const r = await deleteSentInvite(inv.id);
    setBusy(null);
    if (r.ok) { toast.success("Invitation deleted"); router.refresh(); } else toast.error(r.error);
  };

  return (
    <div className="rounded-lg border border-blue-200 bg-blue-50 p-3">
      <button className="w-full flex items-center justify-between gap-2 text-left" onClick={() => setExpanded((v) => !v)}>
        <div className="flex items-center gap-2">
          <Mail className="w-4 h-4 text-blue-500" />
          <span className="font-semibold text-sm text-blue-800">Pending Invitations</span>
          <Badge className="bg-blue-100 text-blue-700 text-xs border-blue-200 hover:bg-blue-100">{invites.length}</Badge>
        </div>
        {expanded ? <ChevronUp className="w-4 h-4 text-blue-500" /> : <ChevronDown className="w-4 h-4 text-blue-500" />}
      </button>
      {expanded && (
        <div className="mt-3 space-y-2">
          {invites.map((inv) => (
            <div key={inv.id} className="flex items-center justify-between bg-white rounded-lg px-3 py-2 border border-blue-100 text-sm">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="w-9 h-9 rounded-full bg-blue-100 flex items-center justify-center text-blue-700 font-bold text-sm shrink-0">{initial(inv.email)}</div>
                <div className="min-w-0">
                  <p className="text-foreground truncate">{inv.email}</p>
                  <p className="text-xs text-blue-600 capitalize mt-0.5">
                    {inv.isOldUser ? `Old ${inv.role}` : `New ${inv.role}`}
                    {inv.invitedByName ? ` · Invited by: ${inv.invitedByName}` : ""}
                    {inv.distributorName ? ` · Distributor: ${inv.distributorName}` : ""}
                  </p>
                </div>
              </div>
              <button onClick={() => remove(inv)} disabled={busy === inv.id} className="ml-3 p-1 rounded-md shrink-0 hover:text-destructive" title="Delete invitation">
                {busy === inv.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <X className="w-4 h-4" />}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
