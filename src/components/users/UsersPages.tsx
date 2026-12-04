"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { Briefcase, Building2, Pencil, ShieldCheck, Stethoscope, Truck, X } from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { assignDistributor } from "@/lib/actions/users";
import type { InviteRow, Person, PreRegistered } from "@/lib/queries/users";
import {
  InviteButton, MessageDialog, PendingApprovals, PendingInviteApprovals, PersonHeader, SearchBox, SentInvitations, SignoutRequests,
} from "./UsersShared";

type Base = {
  meId: string;
  people: Person[];
  pendingSignups: Person[];
  signoutRequests: Person[];
  sentInvites: InviteRow[];
  pendingInvites: InviteRow[];
  invitesDirectly: boolean;
};

const match = (s: string, ...fields: (string | null | undefined)[]) =>
  !s || fields.some((f) => (f || "").toLowerCase().includes(s.toLowerCase()));

const profileHref = (id: string) => `/users/${id}`;

function Header({ icon, title, subtitle, children }: { icon: React.ReactNode; title: string; subtitle: string; children?: React.ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
      className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
      <div>
        <h1 className="text-3xl font-bold flex items-center gap-3">{icon} {title}</h1>
        <p className="text-muted-foreground mt-1">{subtitle}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </motion.div>
  );
}

function Grid<T extends { id: string }>({ items, empty, render }: { items: T[]; empty: string; render: (item: T) => React.ReactNode }) {
  if (!items.length) return <Card className="p-12 text-center text-muted-foreground">{empty}</Card>;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {items.map((item, i) => (
        <motion.div key={item.id} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 12) * 0.05 }}>
          <Card className="p-5 hover:shadow-md transition-shadow h-full">{render(item)}</Card>
        </motion.div>
      ))}
    </div>
  );
}

const Line = ({ label, value, strong }: { label: string; value: string | null | undefined; strong?: boolean }) =>
  value ? <p>{label}: <span className={`text-foreground ${strong ? "font-medium" : ""}`}>{value}</span></p> : null;

/* ------------------------------------------------------------------ */
/* Supervisors                                                         */
/* ------------------------------------------------------------------ */

export function SupervisorsView(p: Base) {
  const [search, setSearch] = useState("");
  const [target, setTarget] = useState<Person | null>(null);
  const list = p.people.filter((s) => match(search, s.name));

  return (
    <div className="p-6 md:p-8 max-w-7xl mx-auto space-y-6">
      <Header icon={<ShieldCheck className="w-8 h-8 text-primary" />} title="Supervisors" subtitle={`${list.length} supervisors with admin permissions`}>
        <InviteButton role="supervisor" label="Invite Supervisor" withExisting={false} invitesDirectly={p.invitesDirectly} />
      </Header>
      <SignoutRequests people={p.signoutRequests} />
      <SentInvitations invites={p.sentInvites} />
      <SearchBox value={search} onChange={setSearch} placeholder="Search supervisors..." />
      <Grid items={list} empty="No supervisors found." render={(s) => (
        <PersonHeader person={s} onMessage={s.id !== p.meId ? () => setTarget(s) : undefined} />
      )} />
      <MessageDialog target={target} onClose={() => setTarget(null)} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Employees                                                           */
/* ------------------------------------------------------------------ */

type TaskStats = Record<string, { total: number; overdueCount: number; overdueHours: number; nonConforming: number }>;
const formatHours = (h: number) => `${Math.floor(h)}h ${Math.round((h - Math.floor(h)) * 60)}m`;

export function EmployeesView(p: Base & { stats: TaskStats }) {
  const [search, setSearch] = useState("");
  const [target, setTarget] = useState<Person | null>(null);
  const list = p.people.filter((e) => match(search, e.name, e.department));

  return (
    <div className="p-6 md:p-8 max-w-7xl mx-auto space-y-6">
      <Header icon={<Briefcase className="w-8 h-8 text-primary" />} title="Employees" subtitle={`${list.length} team members`}>
        <InviteButton role="employee" label="Invite Employee" withExisting={false} invitesDirectly={p.invitesDirectly} />
      </Header>
      <PendingInviteApprovals invites={p.pendingInvites} role="employee" />
      <PendingApprovals people={p.pendingSignups} />
      <SignoutRequests people={p.signoutRequests} />
      <SentInvitations invites={p.sentInvites} />
      <SearchBox value={search} onChange={setSearch} placeholder="Search employees..." />
      <Grid items={list} empty="No employees found." render={(emp) => {
        const s = p.stats[emp.id] ?? { total: 0, overdueCount: 0, overdueHours: 0, nonConforming: 0 };
        return (
          <>
            <PersonHeader person={emp} nameFallback="" profileHref={emp.id !== p.meId ? profileHref(emp.id) : null} onMessage={() => setTarget(emp)} />
            {emp.department && (
              <div className="mt-3 pt-3 border-t border-border text-sm text-muted-foreground">
                <p className="flex items-center gap-1.5"><Building2 className="w-3.5 h-3.5" />{emp.department}</p>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-border">
              <Badge variant="outline" className="text-foreground text-xs font-semibold rounded-md">{s.total} tasks total</Badge>
              {s.overdueCount > 0 && (
                <Badge variant="outline" className="text-xs bg-orange-100 text-orange-700 border-orange-200">
                  {s.overdueCount} overdue tasks: {formatHours(s.overdueHours)}
                </Badge>
              )}
              {s.nonConforming > 0 && (
                <Badge className="text-xs bg-orange-100 text-orange-700 border-orange-200 hover:bg-orange-100">{s.nonConforming} non-compliant tasks</Badge>
              )}
            </div>
          </>
        );
      }} />
      <MessageDialog target={target} onClose={() => setTarget(null)} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Distributors                                                        */
/* ------------------------------------------------------------------ */

export function DistributorsView(p: Base & { doctorsByDistributor: Record<string, string[]>; preRegistered: PreRegistered[]; canOpenProfile: boolean }) {
  const [search, setSearch] = useState("");
  const [target, setTarget] = useState<Person | null>(null);
  const list = p.people.filter((d) => match(search, d.name, d.company_name));

  return (
    <div className="p-6 md:p-8 max-w-7xl mx-auto space-y-6">
      <Header icon={<Truck className="w-8 h-8 text-primary" />} title="Distributors" subtitle={`${list.length} distribution partners`}>
        <InviteButton role="distributor" label="Invite Distributor" withExisting preRegistered={p.preRegistered} invitesDirectly={p.invitesDirectly} />
      </Header>
      <PendingInviteApprovals invites={p.pendingInvites} role="distributor" />
      <PendingApprovals people={p.pendingSignups} />
      <SignoutRequests people={p.signoutRequests} />
      <SentInvitations invites={p.sentInvites} />
      <SearchBox value={search} onChange={setSearch} placeholder="Search distributors..." />
      <Grid items={list} empty="No distributors found." render={(d) => {
        const doctors = p.doctorsByDistributor[d.id] ?? [];
        return (
          <>
            <PersonHeader person={d} profileHref={p.canOpenProfile && d.id !== p.meId ? profileHref(d.id) : null} onMessage={() => setTarget(d)} />
            <div className="mt-3 pt-3 border-t border-border space-y-1 text-sm text-muted-foreground">
              <Line label="Company" value={d.company_name} strong />
              <Line label="Country" value={d.country} />
              <Line label="Phone" value={d.phone} />
              <Line label="Special request" value={d.request} />
            </div>
            <div className="mt-3 pt-3 border-t border-border text-sm text-muted-foreground">
              <p>Doctors: <span className="text-foreground">{doctors.length ? doctors.join(", ") : "No doctors assigned"}</span></p>
            </div>
          </>
        );
      }} />
      <MessageDialog target={target} onClose={() => setTarget(null)} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Doctors                                                             */
/* ------------------------------------------------------------------ */

export function DoctorsView(p: Base & {
  isDistributor: boolean;
  isSupervisor: boolean;
  canAssign: boolean;
  canOpenProfile: boolean;
  distributors: { id: string; name: string }[];
  preRegistered: PreRegistered[];
}) {
  const [search, setSearch] = useState("");
  const [target, setTarget] = useState<Person | null>(null);
  const list = p.people.filter((d) => match(search, d.name, d.email));
  const distName = new Map(p.distributors.map((d) => [d.id, d.name]));

  return (
    <div className="p-6 md:p-8 max-w-7xl mx-auto space-y-6">
      <Header icon={<Stethoscope className="w-8 h-8 text-primary" />} title="Doctors" subtitle={`${list.length} doctors registered`}>
        {/* TODO: "News for the app" (AppNewsDialog) uses the BoneEasy app's Base44 function publishNews */}
        <InviteButton role="doctor" label="Invite Doctor" withExisting={!p.isDistributor} preRegistered={p.preRegistered} invitesDirectly={p.invitesDirectly} />
      </Header>
      <PendingInviteApprovals invites={p.pendingInvites} role="doctor" />
      <PendingApprovals people={p.pendingSignups} />
      <SignoutRequests people={p.signoutRequests} />
      <SentInvitations invites={p.sentInvites} />
      <SearchBox value={search} onChange={setSearch} placeholder="Search doctors..." />
      <Grid items={list} empty="No doctors found." render={(doc) => (
        <>
          <PersonHeader person={doc} nameFallback="--"
            extraName={p.isSupervisor && !doc.is_integrated
              ? <span className="w-2.5 h-2.5 rounded-full bg-red-500 inline-block flex-shrink-0" title="To integrate" /> : null}
            profileHref={p.canOpenProfile && doc.id !== p.meId ? profileHref(doc.id) : null}
            onMessage={() => setTarget(doc)} />
          <div className="mt-3 pt-3 border-t border-border space-y-1 text-sm text-muted-foreground">
            <Line label="Medical License" value={doc.doctor_code} />
            <Line label="Clinic" value={doc.clinic_name} />
            <Line label="Phone" value={doc.phone} />
            <Line label="Special request" value={doc.request} />
          </div>
          {p.canAssign && (
            <DistributorAssign doctor={doc} distributors={p.distributors}
              currentName={doc.distributor_id ? (distName.get(doc.distributor_id) ?? "Unknown") : null} />
          )}
        </>
      )} />
      <MessageDialog target={target} onClose={() => setTarget(null)} />
    </div>
  );
}

function DistributorAssign({ doctor, distributors, currentName }: {
  doctor: Person; distributors: { id: string; name: string }[]; currentName: string | null;
}) {
  const [editing, setEditing] = useState(false);
  const [saving, start] = useTransition();
  const router = useRouter();

  const choose = (v: string) => start(async () => {
    const id = v === "_clear_" ? null : v;
    const r = await assignDistributor(doctor.id, id);
    if (r.ok) { toast.success(id ? "Distributor assigned" : "Distributor cleared"); setEditing(false); router.refresh(); }
    else toast.error(r.error);
  });

  return (
    <div className="mt-3 pt-3 border-t border-border text-sm text-muted-foreground">
      {editing ? (
        <div className="flex items-center gap-2">
          <Select onValueChange={choose} disabled={saving}>
            <SelectTrigger className="flex-1 bg-transparent mt-1 text-sm"><SelectValue placeholder="Select distributor..." /></SelectTrigger>
            <SelectContent>
              <SelectItem value="_clear_">Clear distributor</SelectItem>
              {distributors.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button variant="ghost" size="icon" className="shrink-0 mt-1" onClick={() => setEditing(false)}><X className="w-4 h-4" /></Button>
        </div>
      ) : currentName ? (
        <div className="flex items-center justify-between gap-2">
          <p>Distributor: <span className="text-foreground">{currentName}</span></p>
          <Button variant="ghost" size="icon" className="h-9 w-9 hover:bg-transparent hover:text-primary" onClick={() => setEditing(true)}>
            <Pencil className="w-4 h-4" />
          </Button>
        </div>
      ) : (
        <Button variant="outline" size="sm" className="h-8 text-xs hover:text-primary" onClick={() => setEditing(true)}>Assign distributor</Button>
      )}
    </div>
  );
}
