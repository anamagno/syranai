"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Bell, Loader2 } from "lucide-react";
import { notifyTask } from "@/lib/actions/order-comms";

/** Bell on a task (Base44 TaskNotifyButton): reminds the assigned person, or the whole department. */
export function TaskNotifyButton({ taskId, assigned, label }: { taskId: string; assigned: boolean; label?: string }) {
  const [loading, setLoading] = useState(false);
  return (
    <button type="button" disabled={loading}
      title={assigned ? "Remind assigned employee" : "Notify department to accept task"}
      className="flex items-center gap-1.5 p-1.5 rounded-lg text-muted-foreground hover:text-amber-500 transition-colors"
      onClick={async (e) => {
        e.stopPropagation(); e.preventDefault();
        setLoading(true);
        const r = await notifyTask(taskId);
        setLoading(false);
        if (!r.ok) toast.error(r.error);
        else if (r.data.sent) toast.success(r.data.message);
        else toast.info(r.data.message);
      }}>
      {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bell className="w-4 h-4" />}
      {label && <span className="text-xs">{label}</span>}
    </button>
  );
}
