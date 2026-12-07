"use client";

import { useState } from "react";
import { AlertTriangle, CornerDownRight, PlusCircle, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { deleteMessage, replyToMessage, sendMessage } from "@/lib/actions/order-comms";
import type { Me, MessageView, Person, TaskView } from "../types";
import { fmtDateTime, titleOf, useAct } from "../shared";

/** Order "Messages" card and task messages (Base44 OrderMessages / TaskMessageSection). */

const DELETED_PEEK = ["Sales and Client Support", "Logistics", "Quality"];

function ConfirmDelete({ m, onCancel, onDone }: { m: MessageView; onCancel: () => void; onDone: () => void }) {
  const { act, busy } = useAct();
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-sm" onClick={onCancel} />
      <div className="relative bg-white rounded-2xl shadow-2xl border border-slate-100 p-6 max-w-sm w-full mx-4 space-y-4">
        <div className="flex items-start gap-3">
          <div className="shrink-0 w-9 h-9 rounded-full bg-red-50 flex items-center justify-center"><AlertTriangle className="w-4 h-4 text-red-500" /></div>
          <div>
            <p className="text-sm font-semibold text-slate-800">Delete message?</p>
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">This action will delete the message. Supervisors and the author can still view its contents.</p>
          </div>
        </div>
        <div className="bg-slate-50 rounded-lg px-3 py-2 border border-slate-100">
          <p className="text-xs font-medium text-slate-700 truncate">{m.subject}</p>
          <p className="text-xs text-slate-400 mt-0.5 line-clamp-2">{m.body}</p>
        </div>
        <div className="flex gap-2 justify-end pt-1">
          <Button size="sm" variant="ghost" className="h-8 text-xs px-3" onClick={onCancel} disabled={busy}>Cancel</Button>
          <Button size="sm" className="h-8 text-xs px-3 bg-red-500 hover:bg-red-600 text-white" disabled={busy}
            onClick={async () => { if (await act(() => deleteMessage(m.id)) !== null) onDone(); }}>
            {busy ? "Deleting..." : "Delete"}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Threads: top-level messages with their replies indented. */
function Threads({ messages, me, white }: { messages: MessageView[]; me: Me; white?: boolean }) {
  const { act, busy } = useAct();
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [confirm, setConfirm] = useState<MessageView | null>(null);
  const ids = new Set(messages.map((m) => m.id));
  const top = messages.filter((m) => !m.reply_to || !ids.has(m.reply_to));
  const thread = (parent: string, depth = 1): { m: MessageView; depth: number }[] =>
    messages.filter((m) => m.reply_to === parent).flatMap((r) => [{ m: r, depth }, ...thread(r.id, depth + 1)]);

  const canDelete = (m: MessageView) => me.role === "supervisor" || m.from_user_id === me.id;
  const canPeek = (m: MessageView) => me.role === "supervisor" || m.from_user_id === me.id || DELETED_PEEK.includes(me.department ?? "");

  const render = (m: MessageView, depth: number) => {
    const deleted = m.is_deleted;
    const indent = Math.min(depth, 4) * 24;
    const to = [m.tagged_department, ...m.to_names].filter(Boolean).join(", ") || "All";
    return (
      <div key={m.id}>
        {depth > 0 && <div className="flex items-center gap-1 mb-1" style={{ marginLeft: `${indent - 8}px` }}><span className="text-slate-400 text-sm">↳</span></div>}
        <div className={`rounded-xl border ${white ? "bg-white" : "bg-muted/10"} shadow-sm overflow-hidden text-xs ${deleted ? "text-muted-foreground" : ""}`}
          style={{ marginLeft: depth > 0 ? `${indent}px` : 0 }}>
          <div className="px-4 py-3">
            <div className="flex items-center justify-between mb-2">
              <p className={`font-bold text-xs ${deleted ? "" : "text-slate-800"}`}>{deleted ? `Deleted: ${m.subject}` : m.subject}</p>
              {!deleted && canDelete(m) && (
                <button onClick={() => setConfirm(m)} className="text-slate-300 hover:text-red-400 transition-colors ml-2 shrink-0" title="Delete message">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="flex items-start justify-between">
              <div className="space-y-0.5">
                <p className={deleted ? "" : "text-slate-700"}>
                  From: <span className={deleted ? "" : "font-semibold text-foreground capitalize"}>{m.from_department || "—"}</span>{" "}
                  <span className={deleted ? "" : "text-slate-600"}>({m.from_name})</span>
                </p>
                <p className={deleted ? "" : "text-slate-700"}>
                  To: <span className={`${deleted ? "" : "font-semibold text-foreground"} capitalize`}>{to}</span>
                </p>
              </div>
              <span className={`text-[11px] shrink-0 ml-4 ${deleted ? "" : "text-slate-400"}`}>{fmtDateTime(m.sent_at)}</span>
            </div>
          </div>
          <div className="px-4 py-3">
            {deleted ? (canPeek(m)
              ? <div className="group"><p className="whitespace-pre-wrap text-xs leading-relaxed opacity-30 group-hover:opacity-100 transition-opacity duration-150">{m.body}</p></div>
              : <p className="text-[11px] italic">Message deleted</p>)
              : <p className="text-slate-700 whitespace-pre-wrap">{m.body}</p>}
          </div>
          {!deleted && (
            <div className="border-t">
              <button className="w-full py-2 text-xs text-muted-foreground hover:bg-white hover:text-primary transition-colors flex items-center justify-center gap-1"
                onClick={() => { setReplyingTo(replyingTo === m.id ? null : m.id); setReply(""); }}>
                <CornerDownRight className="w-3 h-3" />{replyingTo === m.id ? "Cancel Reply" : "Reply"}
              </button>
            </div>
          )}
          {replyingTo === m.id && !deleted && (
            <div className="px-4 pb-3 space-y-2 border-t bg-white">
              <Textarea placeholder="Write your reply..." value={reply} onChange={(e) => setReply(e.target.value)} className="text-xs min-h-[60px] mt-3" />
              <div className="flex gap-2 justify-end">
                <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setReplyingTo(null)}>Cancel</Button>
                <Button size="sm" className="h-7 text-xs" disabled={busy || !reply.trim()}
                  onClick={async () => { if (await act(() => replyToMessage(m.id, reply)) !== null) { setReplyingTo(null); setReply(""); } }}>
                  {busy ? "Sending..." : "Send Reply"}
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      {confirm && <ConfirmDelete m={confirm} onCancel={() => setConfirm(null)} onDone={() => setConfirm(null)} />}
      <div className="space-y-3">
        {top.map((m) => (
          <div key={m.id} className="space-y-1.5">
            {render(m, 0)}
            {thread(m.id).map(({ m: r, depth }) => render(r, depth))}
          </div>
        ))}
      </div>
    </>
  );
}

/** New message form. Doctors/distributors can't tag; pinning to tasks only on order messages. */
function NewMessageForm({ orderId, taskId, me, staff, tasks, departments, external, hasDoctor, hasDistributor, onClose }: {
  orderId: string; taskId: string | null; me: Me; staff: Person[]; tasks: TaskView[] | null; departments: string[];
  external: boolean; hasDoctor: boolean; hasDistributor: boolean; onClose: () => void;
}) {
  const { act, busy } = useAct();
  const client = me.role === "doctor" || me.role === "distributor";
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [dept, setDept] = useState("");
  const [users, setUsers] = useState<string[]>([]);
  const [pins, setPins] = useState<string[]>([]);
  const options = [
    { value: "all", label: "All" }, { value: "supervisor", label: "Supervisor" },
    ...departments.map((d) => ({ value: d, label: d })),
    ...(external && hasDoctor ? [{ value: "doctor", label: "Doctor" }] : []),
    ...(external && hasDistributor ? [{ value: "distributor", label: "Distributor" }] : []),
  ];
  const toggle = (list: string[], id: string, on: boolean) => (on ? [...list, id] : list.filter((x) => x !== id));
  const submit = async () => {
    const r = await act(() => sendMessage({ orderId, taskId, subject, body, taggedDepartment: dept, userIds: users, pinTaskIds: pins }));
    if (r !== null) onClose();
  };

  return (
    <div className={`space-y-2 p-3 rounded-lg border ${taskId ? "bg-white" : "bg-muted/10 mb-3"}`}>
      <Input placeholder="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} className="text-xs h-8" />
      <Textarea placeholder="Body..." value={body} onChange={(e) => setBody(e.target.value)} className="text-xs min-h-[60px]" />
      {!client && (
        <>
          <Select value={dept} onValueChange={setDept}>
            <SelectTrigger className="h-8 text-xs"><SelectValue placeholder={external ? "Tag department, doctor or distributor..." : "Tag department..."} /></SelectTrigger>
            <SelectContent className="text-xs">
              {options.map((o) => <SelectItem key={o.value} value={o.value} className="text-xs text-muted-foreground py-1">{o.label}</SelectItem>)}
            </SelectContent>
          </Select>
          <div className="rounded-md border p-2 space-y-2 max-h-24 overflow-y-auto bg-white">
            <p className="text-xs text-muted-foreground">Tag users...</p>
            {staff.map((u) => {
              const on = users.includes(u.id);
              return (
                <label key={u.id} className="flex items-center gap-2 text-xs cursor-pointer">
                  <input type="checkbox" checked={on} onChange={(e) => setUsers(toggle(users, u.id, e.target.checked))} />
                  <span className={`text-xs ${on ? "text-foreground" : "text-muted-foreground"}`}>{u.name}{u.department ? ` · ${u.department}` : ""}</span>
                </label>
              );
            })}
          </div>
          {tasks && (
            <div className="rounded-md border p-2 space-y-2 max-h-24 overflow-y-auto bg-white">
              <p className="text-xs text-muted-foreground">Pin in tasks...</p>
              {tasks.map((t) => {
                const on = pins.includes(t.id);
                return (
                  <label key={t.id} className="flex items-center gap-2 text-xs cursor-pointer">
                    <input type="checkbox" checked={on} onChange={(e) => setPins(toggle(pins, t.id, e.target.checked))} />
                    <span className={`text-xs capitalize ${on ? "text-foreground" : "text-muted-foreground"}`}>{t.phase} - {titleOf(t, me.lang)}</span>
                  </label>
                );
              })}
            </div>
          )}
        </>
      )}
      {users.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {users.map((id) => <span key={id} className="text-[10px] px-2 py-1 rounded-full bg-slate-100 border">{staff.find((s) => s.id === id)?.name}</span>)}
        </div>
      )}
      {pins.length > 0 && tasks && (
        <div className="flex flex-wrap gap-1">
          {pins.map((id) => { const t = tasks.find((x) => x.id === id); return t ? <span key={id} className="text-[10px] px-2 py-1 rounded-full bg-slate-100 border">{titleOf(t, me.lang)}</span> : null; })}
        </div>
      )}
      <div className="flex items-center justify-between">
        {!client ? <span className="text-[10px] text-muted-foreground pl-1">* If no tag is selected, the message is sent to all employees</span> : <span />}
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={onClose}>Cancel</Button>
          <Button size="sm" className="h-7 text-xs" onClick={submit} disabled={busy || !subject.trim() || !body.trim()}>{busy ? "Sending..." : "Send"}</Button>
        </div>
      </div>
    </div>
  );
}

type Common = { orderId: string; me: Me; staff: Person[]; departments: string[]; external: boolean; hasDoctor: boolean; hasDistributor: boolean };

/** Content of the order "Messages" card: Geral threads + the task messages (click opens the task). */
export function OrderMessages({ messages, tasks, ...c }: Common & { messages: MessageView[]; tasks: TaskView[] }) {
  const [showForm, setShowForm] = useState(false);
  const geral = messages.filter((m) => m.type === "order");
  const production = messages.filter((m) => m.type === "task" && !m.is_pinned && !m.is_deleted);
  const client = c.me.role === "doctor" || c.me.role === "distributor";
  const number = new Map(tasks.map((t, i) => [t.id, i + 1]));
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const hasTop = geral.some((m) => !m.reply_to);

  return (
    <div className="space-y-5">
      <div>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-slate-500 text-sm font-normal">Geral</h3>
          <Button size="sm" variant="outline" className="px-3 h-7 text-xs gap-1" onClick={() => setShowForm((v) => !v)}>
            <PlusCircle className="w-3 h-3" /> New Message
          </Button>
        </div>
        <div className="h-px bg-border mb-3" />
        {showForm && <NewMessageForm {...c} taskId={null} tasks={tasks} onClose={() => setShowForm(false)} />}
        {!hasTop && !showForm && <p className="text-xs text-muted-foreground">No geral messages yet.</p>}
        <Threads messages={geral} me={c.me} />
      </div>

      {production.length > 0 && (
        <div>
          <h3 className="text-slate-500 mb-3 text-sm font-normal">Production</h3>
          <div className="h-px bg-border mb-3" />
          <div className="space-y-2">
            {production.map((m) => {
              const t = m.task_id ? byId.get(m.task_id) : null;
              const ref = client ? `"${t ? titleOf(t, c.me.lang) : "?"}"` : (m.task_id && number.get(m.task_id)) || "?";
              return (
                <button key={m.id} type="button"
                  className="block w-full text-left cursor-pointer rounded-xl border bg-muted/10 shadow-sm overflow-hidden text-xs hover:bg-muted/20 transition-colors"
                  onClick={() => {
                    document.getElementById(`task-${m.task_id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
                    window.dispatchEvent(new CustomEvent("openTaskMessages", { detail: { taskId: m.task_id } }));
                  }}>
                  <div className="px-4 py-3">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <p className="font-bold text-xs">Task {ref}: {m.subject}</p>
                      <span className="text-[11px] text-slate-400 shrink-0">{fmtDateTime(m.sent_at)}</span>
                    </div>
                    <p className="text-slate-700 text-xs line-clamp-2">{m.body}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/** Messages inside a task row (pinned order messages included). */
export function TaskMessages({ taskId, messages, ...c }: Common & { taskId: string; messages: MessageView[] }) {
  const [showForm, setShowForm] = useState(false);
  return (
    <div className="space-y-2 pt-2 border-t border-border/50">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-muted-foreground">Messages ({messages.length})</p>
        <Button size="sm" variant="outline" className="bg-white/50 px-3 h-7 text-xs gap-1 hover:bg-white/50" onClick={() => setShowForm((v) => !v)}>
          <PlusCircle className="w-3 h-3 mr-1" />New Message
        </Button>
      </div>
      {showForm && <NewMessageForm {...c} taskId={taskId} tasks={null} onClose={() => setShowForm(false)} />}
      {messages.length === 0 && !showForm && <p className="text-xs text-muted-foreground">No messages yet.</p>}
      <Threads messages={messages} me={c.me} white />
    </div>
  );
}
