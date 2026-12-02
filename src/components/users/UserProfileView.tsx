"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { ArrowLeft, Loader2, Save, Trash2, UserCircle } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { RoleBadge } from "@/components/users/RoleBadge";
import { blockUserAccount, updateUserProfile, type ProfileForm } from "@/lib/actions/users";

type User = {
  id: string; name: string | null; email: string; role: string; phone: string | null; department: string | null;
  doctor_code: string | null; clinic_name: string | null; request: string | null; company_name: string | null;
  country: string | null; is_active: boolean;
};

export function UserProfileView({ user, isSupervisor, isSelf, departments, distributorName, backHref }: {
  user: User; isSupervisor: boolean; isSelf: boolean; departments: string[]; distributorName: string | null; backHref: string;
}) {
  const v = (x: string | null) => x ?? "";
  const [form, setForm] = useState<ProfileForm>({
    name: v(user.name), phone: v(user.phone), doctor_code: v(user.doctor_code), clinic_name: v(user.clinic_name),
    request: v(user.request), company_name: v(user.company_name), country: v(user.country), department: v(user.department),
  });
  const [saving, startSave] = useTransition();
  const [deleting, startDelete] = useTransition();
  const router = useRouter();
  const set = (key: keyof ProfileForm) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  // Sales and Client Support edits doctor/distributor details, but not name or phone
  const canEditDetails = user.is_active;
  const canEditBasics = isSupervisor && user.is_active;
  const departmentOptions = form.department && !departments.includes(form.department) ? [form.department, ...departments] : departments;

  const save = () => startSave(async () => {
    const r = await updateUserProfile(user.id, form);
    if (r.ok) { toast.success("Profile updated"); router.refresh(); } else toast.error(r.error);
  });

  const block = () => startDelete(async () => {
    const r = await blockUserAccount(user.id);
    if (r.ok) { toast.success("Account deleted"); router.push(r.data.backTo); } else toast.error(r.error);
  });

  const field = (label: string, key: keyof ProfileForm, editable: boolean, wide = false) => (
    <div className={`space-y-2 ${wide ? "col-span-1 sm:col-span-2" : ""}`}>
      <Label>{label}</Label>
      <Input value={form[key] ?? ""} onChange={(e) => set(key)(e.target.value)} disabled={!editable} />
    </div>
  );

  return (
    <div className="p-6 md:p-8 max-w-2xl mx-auto space-y-6">
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
        <Link href={backHref} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground mb-4">
          <ArrowLeft className="w-4 h-4" /> Back
        </Link>
        <h1 className="text-3xl font-bold flex items-center gap-3">
          <UserCircle className="w-8 h-8 text-primary" /> User Profile
        </h1>
      </motion.div>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold text-2xl">
              {(user.name || user.email || "?")[0].toUpperCase()}
            </div>
            <div>
              <p className="text-xl font-semibold">{user.name || "—"}</p>
              <p className="text-muted-foreground">{user.email}</p>
              <div className="mt-1 flex items-center gap-2">
                <RoleBadge role={user.role} />
                {!user.is_active && <span className="text-xs border rounded-full px-2.5 py-0.5 border-gray-300 text-gray-500">Account deleted</span>}
              </div>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {field("Name", "name", canEditBasics)}
            <div className="space-y-2">
              <Label>Email</Label>
              <Input value={user.email} disabled className="bg-muted/40" />
            </div>
            {field("Phone", "phone", canEditBasics)}
          </div>

          {user.role === "doctor" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-border">
              {field("Medical License Number", "doctor_code", canEditDetails)}
              {field("Clinic Name", "clinic_name", canEditDetails)}
              {field("Special request", "request", canEditDetails, true)}
              <div className="col-span-1 sm:col-span-2 space-y-2">
                <Label>Distributor</Label>
                <Input value={distributorName ?? "No distributor assigned yet."} disabled className="bg-muted/40" />
              </div>
            </div>
          )}

          {user.role === "distributor" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-border">
              {field("Company Name", "company_name", canEditDetails)}
              {field("Country", "country", canEditDetails)}
              {field("Special request", "request", canEditDetails, true)}
            </div>
          )}

          {user.role === "employee" && (
            <div className="pt-4 border-t border-border space-y-2">
              <Label>Department</Label>
              {canEditBasics ? (
                <Select value={form.department || undefined} onValueChange={set("department")}>
                  <SelectTrigger><SelectValue placeholder="Select department..." /></SelectTrigger>
                  <SelectContent>{departmentOptions.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}</SelectContent>
                </Select>
              ) : (
                <Input value={form.department ?? ""} disabled className="bg-muted/40" />
              )}
            </div>
          )}

          {user.is_active && (isSupervisor || user.role === "doctor" || user.role === "distributor") && (
            <div className="flex justify-end pt-2">
              <Button onClick={save} disabled={saving}>
                {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
                Save Changes
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {isSupervisor && user.is_active && !isSelf && (
        <div className="flex justify-end pt-2 pb-6">
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button size="sm" variant="outline" disabled={deleting}
                className="text-destructive hover:text-destructive border-destructive/30 hover:bg-destructive/5">
                <Trash2 className="w-4 h-4 mr-1" />{deleting ? "Deleting..." : "Delete Account"}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete this account?</AlertDialogTitle>
                <AlertDialogDescription>
                  {user.name || user.email} will no longer be able to log in, and will disappear from the user lists.
                  Their name stays on past orders, tasks and history.
                  {user.role === "distributor" && " Their doctors will be left without a distributor."}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={block} className="bg-destructive text-white hover:bg-destructive/90">Delete Account</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}
    </div>
  );
}
