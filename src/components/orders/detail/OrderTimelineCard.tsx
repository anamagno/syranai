"use client";

import { useMemo, useState } from "react";
import { CalendarDays, Check, Clock, Loader2, Pencil, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { sendCompletionMessage, setExpectedCompletion, setPaidDate, setSurgeryDate } from "@/lib/actions/order-detail";
import type { OrderView, TaskView } from "./types";
import { fmtDay, PHASE_CONFIG, PHASE_ORDER, useAct } from "./shared";

function DateEdit({ value, onSave, onCancel, busy, allowEmpty }: {
  value: string; onSave: (v: string) => void; onCancel: () => void; busy: boolean; allowEmpty?: boolean;
}) {
  const [v, setV] = useState(value);
  return (
    <div className="flex items-center gap-1.5">
      <input type="date" value={v} onChange={(e) => setV(e.target.value)}
        className="text-sm border border-input rounded px-2 py-0.5 bg-background focus:outline-none focus:ring-1 focus:ring-ring" />
      <button type="button" disabled={busy || (!v && !allowEmpty)} onClick={() => onSave(v)} className="text-green-600 hover:text-green-700 disabled:opacity-40">
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
      </button>
      <button type="button" onClick={onCancel} className="text-muted-foreground hover:text-foreground"><X className="w-4 h-4" /></button>
    </div>
  );
}

export function OrderTimelineCard({ order, tasks, canEditPaid, canEditDates, isSupervisor }: {
  order: OrderView; tasks: TaskView[]; canEditPaid: boolean; canEditDates: boolean; isSupervisor: boolean;
}) {
  const { act, busy } = useAct();
  const [editing, setEditing] = useState<"paid" | "expected" | "surgery" | null>(null);
  const [payConfirm, setPayConfirm] = useState<string | null>(null);
  const [message, setMessage] = useState(false);

  const phases = PHASE_ORDER.filter((p) => tasks.some((t) => t.phase === p));
  const active = phases.filter((p) => tasks.some((t) => t.phase === p && (t.status === "in_progress" || t.status === "pending")));
  const done = phases.filter((p) => tasks.filter((t) => t.phase === p).every((t) => t.status === "completed"));
  const finished = tasks.length > 0 && tasks.every((t) => t.status === "completed");
  const completed = tasks.filter((t) => t.status === "completed").length;
  const progress = tasks.length ? Math.round((completed / tasks.length) * 100) : 0;
  const hours = useMemo(() => tasks.reduce<Record<string, number>>((acc, t) => {
    if (t.phase) acc[t.phase] = (acc[t.phase] ?? 0) + (t.duration_hours || 0);
    return acc;
  }, {}), [tasks]);
  const showExpected = isSupervisor || order.expected_completion_confirmed;
  const day = (v: string | null) => (v ? v.slice(0, 10) : "");

  const saveExpected = async (v: string) => {
    if (await act(() => setExpectedCompletion(order.id, v)) !== null) {
      setEditing(null);
      if (order.doctor) setMessage(true);
    }
  };
  const savePaid = async (v: string) => {
    if (order.payment === "to_pay") return setPayConfirm(v);
    if (await act(() => setPaidDate(order.id, v)) !== null) setEditing(null);
  };

  return (
    <Card>
      <CardHeader className="pb-3"><CardTitle className="text-base flex items-center gap-2"><CalendarDays className="w-4 h-4" />Timeline</CardTitle></CardHeader>
      <CardContent className="space-y-5">
        <div className="flex flex-wrap gap-6 text-sm">
          <div>
            <p className="text-xs text-muted-foreground mb-0.5">Order Created</p>
            <p className="font-medium">{fmtDay(order.created_at)}</p>
          </div>
          <div className="relative">
            <p className="text-xs text-muted-foreground mb-0.5">Order Paid</p>
            {canEditPaid ? (editing === "paid"
              ? <DateEdit value={day(order.paid_at)} busy={busy} onSave={savePaid} onCancel={() => setEditing(null)} />
              : <div className="flex items-center gap-1.5"><p className="font-medium">{fmtDay(order.paid_at)}</p>
                  <button type="button" title="Edit paid date" onClick={() => setEditing("paid")} className="text-muted-foreground hover:text-foreground"><Pencil className="w-3 h-3" /></button></div>
            ) : order.paid_at ? <p className="font-medium">{fmtDay(order.paid_at)}</p> : <p className="text-muted-foreground mt-0.5 text-xs italic">Pending</p>}
            {payConfirm && (
              <div className="absolute top-full left-0 mt-2 z-30 w-64 bg-background border rounded-lg shadow-md p-4">
                <p className="text-sm mb-3">Confirming this date will also mark the order as <b>paid</b>.</p>
                <div className="flex justify-end gap-2">
                  <Button variant="secondary" size="sm" onClick={() => { setPayConfirm(null); setEditing(null); }}>Cancel</Button>
                  <Button size="sm" disabled={busy} onClick={async () => { await act(() => setPaidDate(order.id, payConfirm)); setPayConfirm(null); setEditing(null); }}>Confirm</Button>
                </div>
              </div>
            )}
          </div>
          <div>
            <p className="text-xs text-muted-foreground mb-0.5">Expected Completion</p>
            {canEditDates ? (editing === "expected"
              ? <DateEdit value={day(order.expected_completion_date)} busy={busy} onSave={saveExpected} onCancel={() => setEditing(null)} />
              : <div className="flex items-center gap-1.5"><p className="font-medium">{fmtDay(order.expected_completion_date)}</p>
                  <button type="button" title="Edit expected date" onClick={() => setEditing("expected")} className="text-muted-foreground hover:text-foreground"><Pencil className="w-3 h-3" /></button></div>
            ) : showExpected ? <p className="font-medium">{fmtDay(order.expected_completion_date)}</p> : <p className="text-xs text-muted-foreground italic mt-0.5">To be confirmed</p>}
          </div>
          <div>
            <p className="text-xs text-muted-foreground mb-0.5">Surgery Date</p>
            {canEditDates ? (editing === "surgery"
              ? <DateEdit value={day(order.surgery_date)} busy={busy} allowEmpty
                  onSave={async (v) => { if (await act(() => setSurgeryDate(order.id, v || null)) !== null) setEditing(null); }} onCancel={() => setEditing(null)} />
              : <div className="flex items-center gap-1.5"><p className="font-medium">{fmtDay(order.surgery_date)}</p>
                  <button type="button" title="Edit surgery date" onClick={() => setEditing("surgery")} className="text-muted-foreground hover:text-foreground"><Pencil className="w-3 h-3" /></button></div>
            ) : order.surgery_date ? <p className="font-medium">{fmtDay(order.surgery_date)}</p> : <p className="text-sm">Not Scheduled</p>}
          </div>
        </div>

        {!order.is_old_order && (
          <>
            <div>
              <p className="text-xs text-muted-foreground mb-2">Status</p>
              <div className="flex gap-2">
                {phases.map((p) => {
                  const cfg = PHASE_CONFIG[p];
                  const isCurrent = active.includes(p);
                  const isDone = finished || done.includes(p);
                  return (
                    <button type="button" key={p}
                      onClick={() => document.getElementById(`phase-${p}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}
                      className={`flex-1 text-left rounded-lg p-3 border-2 transition-all hover:shadow-md ${
                        isCurrent ? `${cfg.bg} ${cfg.activeBorder}` : isDone ? "bg-gray-50 border-gray-300" : "bg-gray-50 border-gray-200"}`}>
                      <div className="flex items-center gap-1.5 mb-1">
                        {isDone ? <Check className="w-3 h-3 text-gray-500 shrink-0" /> : <div className={`w-2 h-2 rounded-full shrink-0 ${isCurrent ? cfg.dot : "bg-gray-300"}`} />}
                        <span className={`text-xs font-semibold truncate ${isCurrent ? cfg.text : isDone ? "text-gray-500" : "text-gray-400"}`}>{cfg.label}</span>
                      </div>
                      <div className={`flex items-center gap-1 text-xs mt-0.5 ${isCurrent ? cfg.text : "text-gray-400"}`}>
                        <Clock className="w-3 h-3 shrink-0" /><span>{hours[p] ?? 0}h</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs text-muted-foreground">Overall Progression</p>
                <span className="text-xs font-semibold">{progress}%</span>
              </div>
              <Progress value={progress} className="bg-zinc-200 h-2" />
            </div>
          </>
        )}
      </CardContent>
      {message && <CompletionMessageDialog order={order} first={!order.expected_completion_confirmed} onClose={() => setMessage(false)} />}
    </Card>
  );
}

/** After changing the expected date: message to the doctor (first time "set", then "updated" with a motive). */
function CompletionMessageDialog({ order, first, onClose }: { order: OrderView; first: boolean; onClose: () => void }) {
  const { act, busy } = useAct();
  const [lang, setLang] = useState<"en" | "pt">("en");
  const [motive, setMotive] = useState("");
  const date = fmtDay(order.expected_completion_date);
  const motiveInput = (
    <Input value={motive} onChange={(e) => setMotive(e.target.value)} placeholder={lang === "en" ? "type motive*" : "escreva motivo*"}
      className="inline-flex h-8 mx-1 text-sm w-auto" style={{ width: Math.max(120, motive.length * 8) }} />
  );
  const text = first
    ? (lang === "en"
      ? { subject: "Expected Completion Date was SET", body: <>Dear Dr.<br />Hope this message finds you well.<br />We appreciate your trust in our team. The estimated end of production is <b>{date}</b>. If there is any inconvenience on your part, please let us know.<br /><br />Best Regards.</> }
      : { subject: "Data de Conclusão Prevista foi CRIADA", body: <>Caro/a Dr./Dra.<br />Espero que esta mensagem o/a encontre bem.<br />Agradecemos a sua confiança no nosso serviço. Informo que a data estimada de conclusão de produção é <b>{date}</b>. Caso haja algum inconveniente da sua parte, por favor, informe-nos.<br /><br />Com os melhores cumprimentos.</> })
    : (lang === "en"
      ? { subject: "Expected Completion Date was UPDATED", body: <>Dear Dr.<br />Hope this message finds you well.<br />I inform you that the estimated end of production has changed to <b>{date}</b> due to {motiveInput}. However, we will do our best to conclude as soon as possible. If there is any inconvenience on your part, please let us know.<br /><br />Best Regards.</> }
      : { subject: "Data de Conclusão Prevista foi ATUALIZADA", body: <>Caro/a Dr./Dra.<br />Espero que esta mensagem o/a encontre bem.<br />Informo que a data estimada de conclusão de produção foi alterada para <b>{date}</b> devido a {motiveInput}. No entanto, faremos o nosso melhor para concluir o mais brevemente possível. Caso haja algum inconveniente da sua parte, por favor, informe-nos.<br /><br />Com os melhores cumprimentos.</> });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-2xl overflow-hidden">
        <div className="flex items-start justify-between px-5 pt-5 pb-3">
          <div>
            <h2 className="font-bold text-base">{text.subject}</h2>
            {order.doctor && <p className="text-sm text-gray-500 mt-0.5">To: Doctor {order.doctor.email && <span className="underline">({order.doctor.email})</span>}</p>}
          </div>
          <button type="button" onClick={onClose} className="text-gray-500 hover:text-gray-800 ml-4"><X className="w-5 h-5" /></button>
        </div>
        <div className="px-5 pb-4 text-sm leading-relaxed">{text.body}</div>
        <div className="flex items-center justify-between px-5 py-3 border-t">
          <div className="flex items-center rounded-md border overflow-hidden text-xs font-medium">
            {(["en", "pt"] as const).map((l, i) => (
              <button key={l} type="button" onClick={() => setLang(l)}
                className={`px-3 py-1.5 ${i ? "border-l" : ""} ${lang === l ? "bg-gray-900 text-white" : "bg-white text-gray-600 hover:bg-gray-50"}`}>
                {l === "en" ? "English" : "Portuguese"}
              </button>
            ))}
          </div>
          <Button disabled={busy || (!first && !motive.trim())}
            onClick={async () => { if (await act(() => sendCompletionMessage(order.id, { first, lang, motive }), "Notification sent to doctor.") !== null) onClose(); }}>
            {busy ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Send className="w-3.5 h-3.5 mr-1" />}Send to doctor
          </Button>
        </div>
      </div>
    </div>
  );
}
