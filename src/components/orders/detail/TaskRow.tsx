"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  ArrowBigRightDash, Ban, ChevronDown, ChevronUp, Clock, Factory, Info, MessageSquare, Paperclip, Pause, Play, PlayCircle,
  RotateCcw, Send, UserPen, X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  assignTask, finishMachine, pauseTask, releaseTask, resumeTask, setNonConformity, setSubtaskChecked, setSubtaskInput, startTask,
} from "@/lib/actions/order-tasks";
import {
  canInteractWithTask, canPauseTask, canSendClientLinks, canSetNonConform, canStartTask, hasManagingPermissions,
  isOrderClientOnDoctorTask,
} from "@/lib/orders/permissions";
import type { Me, MachineOption, OrderView, Person, SubtaskView, TaskView } from "./types";
import { fmtShort, titleOf, useAct } from "./shared";
import { TaskNotifyButton } from "./comms/TaskNotifyButton";
import { MachineCountdown, MachinePickerDialog, NonConformityDialog } from "./TaskDialogs";

const PAUSE_MOTIVES = ["Waiting on material", "Break", "Client hold", "Continue next day"];
const PHASE_TEXT: Record<string, string> = {
  ordering: "text-[#215F9A]", designing: "text-[#3B7D23]", production: "text-[#417D87]", delivery: "text-[#7030A0]", closing: "text-amber-700",
};
const PHASE_BG: Record<string, string> = {
  ordering: "bg-[#215F9A]", designing: "bg-[#3B7D23]", production: "bg-[#417D87]", delivery: "bg-[#7030A0]", closing: "bg-amber-700",
};

/** Slots filled by parts 3 and 5 (task files, task messages, order PDF on the closing task). */
export type TaskSlots = {
  files?: (task: TaskView) => React.ReactNode;
  messages?: (task: TaskView) => React.ReactNode;
  counts?: (task: TaskView) => { files: number; messages: number };
  closingExtra?: (task: TaskView) => React.ReactNode;
};

export function TaskRow({ task, order, me, staff, isOrderFinished, machines, formUrl, onRedo, slots, autoOpenMessages }: {
  task: TaskView; order: OrderView; me: Me; staff: Person[]; isOrderFinished: boolean; machines: MachineOption[];
  formUrl: string; onRedo: (task: TaskView) => void; slots: TaskSlots; autoOpenMessages: boolean;
}) {
  const { act, busy } = useAct();
  const o = { doctor_id: order.doctor?.id ?? null, distributor_id: order.distributor?.id ?? null };
  const isSup = me.role === "supervisor";
  const isEmp = me.role === "employee";
  const showDoctorFeatures = isOrderClientOnDoctorTask(me, task, o);
  const showEmployeeFeatures = isSup || isEmp;
  const canInteract = canInteractWithTask(me, task, o);
  const isStarted = task.workflow_started;
  const isDoctorTask = task.department === "doctor";
  const titleLow = (task.title_pt ?? "").toLowerCase();
  const isClosingTask = titleLow === "fecho do processo" || titleLow === "fecho de processo" || (task.title_en ?? "").toLowerCase() === "process closing";
  const isClientSatisfaction = task.title_pt === "Satisfação do cliente";

  const autoOpen = task.status === "in_progress" || task.status === "pending";
  const [showSubtasks, setShowSubtasks] = useState(autoOpen);
  const [showFiles, setShowFiles] = useState(autoOpen);
  const [showMessages, setShowMessages] = useState(autoOpen || autoOpenMessages);
  useEffect(() => { setShowSubtasks(autoOpen); setShowFiles(autoOpen); setShowMessages(autoOpen || autoOpenMessages); }, [autoOpen, autoOpenMessages]);
  // clicking a task message in the order "Messages" card opens this task's messages
  useEffect(() => {
    const onOpen = (e: Event) => { if ((e as CustomEvent<{ taskId: string }>).detail?.taskId === task.id) setShowMessages(true); };
    window.addEventListener("openTaskMessages", onOpen);
    return () => window.removeEventListener("openTaskMessages", onOpen);
  }, [task.id]);

  const [pauseOpen, setPauseOpen] = useState(false);
  const [pauseChoice, setPauseChoice] = useState<string | null>(null);
  const [pauseDetail, setPauseDetail] = useState("");
  const [assignOpen, setAssignOpen] = useState(false);
  const [nonConformOpen, setNonConformOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [releaseConfirm, setReleaseConfirm] = useState(false);

  // inputs are typed locally and saved 500 ms after the last key (same as Base44)
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  useEffect(() => () => Object.values(timers.current).forEach(clearTimeout), []);
  const onInput = (s: SubtaskView, value: string) => {
    setInputs((x) => ({ ...x, [s.id]: value }));
    clearTimeout(timers.current[s.id]);
    timers.current[s.id] = setTimeout(async () => {
      const r = await setSubtaskInput(s.id, value);
      if (!r.ok) toast.error(r.error);
    }, 500);
  };
  const valueOf = (s: SubtaskView) => inputs[s.id] ?? s.input_value ?? "";

  const hasMachine = !!task.machine_model;
  const machineStarted = task.machine_status === "running" || task.machine_status === "done";
  const pendingInputs = task.subtasks.some((s) => s.input_required && !valueOf(s) && !s.is_checked);
  const releaseBlocked = pendingInputs || (hasMachine && task.machine_status !== "done");

  const onMachineDone = useCallback(async () => {
    const r = await finishMachine(task.id);
    if (!r.ok) return toast.error(r.error);
    if (r.data.done) toast.success(r.data.completed ? "Machine finished and task completed! Next task is now pending" : "Machine finished! Please finish the task");
  }, [task.id]);

  const completedLabel = (() => {
    if (task.status !== "completed" || !task.started_at) return null;
    const ms = new Date(task.completed_at || task.updated_at).getTime() - new Date(task.started_at).getTime();
    if (ms <= 0) return null;
    const min = Math.round(ms / 60000), h = Math.floor(min / 60), m = min % 60;
    return h > 0 ? (m > 0 ? `Completed in ${h}h ${m}m` : `Completed in ${h}h`) : `Completed in ${m}m`;
  })();
  const pauseMotive = task.status === "paused" ? [...task.pauses].reverse().find((p) => !p.resumed_at)?.motive ?? null : null;
  const statusLabel = task.status === "completed" ? ((showEmployeeFeatures || showDoctorFeatures) ? completedLabel || "Completed" : "Completed")
    : task.status === "paused" ? (pauseMotive ? `Paused - ${pauseMotive}` : "Paused")
    : task.status === "in_progress" ? "In Process" : task.status === "pending" ? "Pending" : "";
  const statusClass = task.status === "completed" ? PHASE_TEXT[task.phase ?? ""] ?? ""
    : task.status === "paused" ? `${PHASE_BG[task.phase ?? ""] ?? "bg-gray-500"} text-white`
    : task.status === "in_progress" ? "bg-[#D2BE13] text-white" : "bg-gray-100 text-gray-500";

  const counts = slots.counts?.(task);
  const expandable = task.subtasks.length > 0 && (showEmployeeFeatures || showDoctorFeatures);
  const assignees: Person[] = [
    ...staff,
    ...(isDoctorTask && order.doctor ? [order.doctor] : []),
    ...(isDoctorTask && order.distributor ? [order.distributor] : []),
  ];

  return (
    <div className="rounded-lg border bg-muted/10 relative">
      <div className="flex items-center gap-4 p-3">
        <div className="flex-1 min-w-0">
          <p className={`font-medium text-sm flex items-center gap-1 ${task.status === "completed" ? "line-through text-muted-foreground" : ""}`}>
            <span>{titleOf(task, me.lang)}</span>
            {task.occurrence?.motive && (
              <span className="relative group">
                <Info className="w-3.5 h-3.5 text-muted-foreground cursor-pointer" />
                <span className="absolute left-5 top-1/2 -translate-y-1/2 hidden group-hover:block bg-gray-500 text-white text-xs px-2 py-1 rounded shadow-lg whitespace-nowrap z-50">
                  {task.occurrence.motive.split("_<<NOTES>>_")[0]}
                </span>
              </span>
            )}
          </p>
          <div className="flex items-center gap-2 mt-1 flex-wrap">
            {task.duration_hours > 0 && <span className="flex items-center gap-1 text-xs text-muted-foreground"><Clock className="w-3 h-3" />{task.duration_hours}h</span>}
            {hasMachine && <span className="flex items-center gap-1 text-xs text-muted-foreground"><Factory className="w-3 h-3" />{(task.machine_duration_hours ?? 0) > 0 && `${task.machine_duration_hours}h`}</span>}
            {canStartTask(me, task) && !isStarted && !order.is_old_order && (
              <button type="button" title="Start task" disabled={busy} onClick={() => act(() => startTask(task.id))}
                className="text-muted-foreground hover:text-primary transition-colors"><PlayCircle className="w-4 h-4" /></button>
            )}
            {task.status === "none" && task.depends_on.length > 0 && task.depends_on_completed.length > 0 && (
              <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${statusClass}`}>waiting {task.depends_on_completed.length}/{task.depends_on.length}</span>
            )}
            {task.status !== "none" && (isStarted || task.status === "completed") && (
              <>
                <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${statusClass}`}>{statusLabel}</span>
                {canPauseTask(me, task) && task.status === "in_progress" && (
                  <span className="relative">
                    <button type="button" title="Pause task" onClick={() => setPauseOpen((v) => !v)} className="text-muted-foreground hover:text-primary"><Pause className="w-3 h-3" /></button>
                    {pauseOpen && (
                      <div className="absolute top-6 left-0 w-60 rounded-xl border bg-card shadow-xl p-3 z-30">
                        <p className="text-xs font-medium mb-2">Why are you pausing?</p>
                        <div className="flex flex-wrap gap-1.5 mb-2">
                          {PAUSE_MOTIVES.map((m) => (
                            <button key={m} type="button" onClick={() => setPauseChoice((c) => (c === m ? null : m))}
                              className={`text-[11px] px-2.5 py-1 rounded-full border ${pauseChoice === m ? "bg-primary text-white border-primary" : "text-muted-foreground hover:border-primary/50"}`}>{m}</button>
                          ))}
                        </div>
                        <textarea className="w-full text-xs border rounded-md p-1.5 resize-none bg-transparent" rows={2} value={pauseDetail}
                          onChange={(e) => setPauseDetail(e.target.value)} placeholder="Add detail" />
                        <div className="flex gap-1.5 mt-2">
                          <Button variant="ghost" size="sm" className="flex-1 h-7 text-xs" onClick={() => { setPauseOpen(false); setPauseChoice(null); setPauseDetail(""); }}>Cancel</Button>
                          <Button size="sm" className="flex-1 h-7 text-xs" disabled={busy} onClick={async () => {
                            const motive = [pauseChoice, pauseDetail.trim()].filter(Boolean).join(": ");
                            setPauseOpen(false); setPauseChoice(null); setPauseDetail("");
                            await act(() => pauseTask(task.id, motive || null));
                          }}>Pause</Button>
                        </div>
                      </div>
                    )}
                  </span>
                )}
                {canPauseTask(me, task) && task.status === "paused" && (
                  <button type="button" title="Resume task" disabled={busy} onClick={() => act(() => resumeTask(task.id))} className="text-muted-foreground hover:text-primary"><Play className="w-3 h-3" /></button>
                )}
                {(isEmp || isSup) && task.status === "completed" && !isOrderFinished && (
                  <button type="button" title="Redo task" onClick={() => onRedo(task)} className="text-muted-foreground hover:text-primary"><RotateCcw className="w-3 h-3" /></button>
                )}
              </>
            )}
          </div>
        </div>

        {(isSup || isEmp || showDoctorFeatures) && (
          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <Badge variant="outline" className="text-xs capitalize">
              {task.employeeName ? `${task.department} - ${task.employeeName}` : task.department || "Unassigned"}{task.station ? ` · ${task.station}` : ""}
            </Badge>
            {hasManagingPermissions(me) && !isOrderFinished && task.status !== "completed" && (
              <span className="relative flex items-center">
                <button type="button" title="Reassign task" onClick={() => setAssignOpen((v) => !v)} className="text-muted-foreground hover:text-primary"><UserPen className="w-4 h-4" /></button>
                {assignOpen && (
                  <div className="absolute bottom-8 right-0 rounded-xl border bg-card shadow-xl p-3 z-30">
                    <div className="flex items-center justify-between mb-2.5">
                      <p className="text-xs font-medium pl-1">{task.status === "in_progress" ? "Reassign task to:" : "Assign task to:"}</p>
                      <Button size="icon" variant="ghost" className="h-5 w-5" onClick={() => setAssignOpen(false)}><X size={13} /></Button>
                    </div>
                    <Select onValueChange={async (id) => {
                      setAssignOpen(false);
                      const who = assignees.find((p) => p.id === id);
                      await act(() => assignTask(task.id, id), `Task reassigned to ${who?.name ?? "user"}`);
                    }}>
                      <SelectTrigger className="w-44 h-8 text-xs"><SelectValue placeholder="Select user" /></SelectTrigger>
                      <SelectContent>{assignees.map((p) => <SelectItem key={p.id} value={p.id} className="text-xs">{p.name}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                )}
              </span>
            )}
            {hasManagingPermissions(me) && !isOrderFinished && task.status !== "completed" && (
              <TaskNotifyButton taskId={task.id} assigned={!!task.employee_id} />
            )}
            {(canSetNonConform(me) || task.non_conforming) && task.status === "completed" && (
              <span className="relative group flex items-center">
                <button type="button" title={canSetNonConform(me) ? "Mark non-compliance" : "Non-compliant task"} disabled={busy}
                  className={`${task.non_conforming ? "text-red-500" : "text-muted-foreground"} ${canSetNonConform(me) ? "hover:text-destructive" : "cursor-default"}`}
                  onClick={canSetNonConform(me) ? () => (task.non_conforming ? act(() => setNonConformity(task.id, null), "Non-conformity removed") : setNonConformOpen(true)) : undefined}>
                  <Ban className="w-4 h-4" />
                </button>
                {task.non_conforming && (
                  <span className="absolute right-6 top-1/2 -translate-y-1/2 hidden group-hover:block bg-red-600 text-white text-xs px-2 py-1 rounded shadow-lg whitespace-nowrap z-50">{task.non_conforming}</span>
                )}
              </span>
            )}
          </div>
        )}
      </div>

      {showSubtasks && (showEmployeeFeatures || showDoctorFeatures) && (
        <div className="px-4 pb-3 space-y-1.5">
          {task.is_check_point && order.associated.length > 0 && (
            <div className="mb-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
              <strong>Checkpoint!</strong>
              <p>Please check that all products from the associated orders (<strong>{order.associated.map((a) => a.product.toLowerCase()).join(", ")}</strong>) are ready before continuing:{" "}
                <a href="#associated-orders" className="font-bold underline">view Associated Orders</a></p>
            </div>
          )}
          {task.subtasks.map((s) => {
            const value = valueOf(s);
            const noInput = s.input_required && !value;
            const title = titleOf(s, me.lang);
            return (
              <div key={s.id} className="flex items-center gap-2 flex-wrap min-w-0">
                <input type="checkbox" checked={s.is_checked} disabled={!isStarted || !canInteract || noInput || busy}
                  title={noInput ? "Fill in the required input first" : ""}
                  className="shrink-0 accent-primary w-3.5 h-3.5 cursor-pointer disabled:cursor-not-allowed"
                  onChange={(e) => act(() => setSubtaskChecked(s.id, e.target.checked))} />
                <span className="text-xs text-muted-foreground min-w-0">{s.is_auto_generated ? `${title} (automatically generated)` : title}</span>
                {isClientSatisfaction && s.title_pt.includes("Envio do formulário") && (
                  <span className="flex items-center gap-1 h-6">
                    <a href={formUrl} target="_blank" rel="noopener noreferrer" title="Open form" className="text-primary text-xs font-medium hover:underline">Formulário de Satisfação</a>
                    {canSendClientLinks(me) && (
                      <Button variant="ghost" size="icon" className="h-6 w-6" title="Send form" disabled={busy || !isStarted}
                        onClick={async () => {
                          // TODO: notification
                          // await sendOrderNotification({ event: "fillForm", order, currentUser, recipients: [orderDoctor], url: formUrl });
                          if (await act(() => setSubtaskChecked(s.id, true)) !== null) toast.success("Form successfully sent!");
                        }}>
                        <Send className="text-primary w-3 h-3" />
                      </Button>
                    )}
                  </span>
                )}
                {/* Google review link: off in Base44 (giveGoogleReview = false)
                    {giveGoogleReview && subtask.title.includes("Envio do link") && <a href={reviewUrl}>Link para Avaliação</a> + send:
                      await sendNotification({ event: "giveReview", currentUser, recipients: [orderDoctor], url: reviewUrl }); } */}
                {s.has_input && (
                  <input type="text" value={value} title={value} disabled={!isStarted || !canInteract}
                    onChange={(e) => onInput(s, e.target.value)}
                    placeholder={s.input_label || (s.input_required ? "Required..." : "Optional...")}
                    className="text-xs px-1.5 py-0.5 border rounded bg-transparent focus:outline-none focus:ring-1 focus:ring-primary w-full max-w-[200px]" />
                )}
                {s.input_required && <span className={`text-xs ${s.is_checked ? "text-muted-foreground" : "text-destructive"}`}>*</span>}
              </div>
            );
          })}

          {hasMachine && isStarted && (
            <div className="!mt-5 rounded-lg bg-white/50 border p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground uppercase tracking-wide font-medium"><Factory className="w-3.5 h-3.5" />Machine · {task.machine_model}</span>
                {(task.machine_duration_hours ?? 0) > 0 && !machineStarted && <span className="text-[11px] text-muted-foreground">{task.machine_duration_hours}h</span>}
              </div>
              {machineStarted && <MachineCountdown task={task} onDone={onMachineDone} />}
              {!machineStarted && canInteract && !isOrderFinished && showEmployeeFeatures && (
                <div className="space-y-1">
                  <button type="button" onClick={() => setPickerOpen(true)}
                    className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-md border border-[#417D87] text-[#417D87] hover:bg-[#E8F2F4]">
                    <PlayCircle className="w-3.5 h-3.5" />Start machine
                  </button>
                  <p className="text-[10px] text-muted-foreground">Select a specific machine and confirm duration to start</p>
                </div>
              )}
            </div>
          )}

          {task.status !== "none" && (
            <p className="text-[10px] text-muted-foreground italic mt-4">
              {task.pending_at && `Pending at: ${fmtShort(task.pending_at)}. `}
              {task.started_at && `Started at: ${fmtShort(task.started_at)}. `}
              {task.completed_at && `Completed at: ${fmtShort(task.completed_at)}. `}
            </p>
          )}

          {isStarted && task.status === "in_progress" && canInteract && (
            <div className="relative pt-2">
              <button type="button" title="Release Next Task" disabled={releaseBlocked || busy}
                onClick={() => (task.subtasks.some((s) => !s.is_checked) ? setReleaseConfirm(true) : act(() => releaseTask(task.id)))}
                className={`mt-2 text-xs px-3 py-1.5 rounded-md flex items-center gap-1 ${releaseBlocked ? "bg-white text-muted-foreground border cursor-not-allowed opacity-50" : "bg-primary text-white hover:bg-primary/90"}`}>
                <ArrowBigRightDash className="w-4 h-4" />
              </button>
              {releaseConfirm && (
                <div className="absolute bottom-10 left-0 w-48 rounded-xl border bg-card shadow-xl p-2 z-30">
                  <p className="text-xs text-center px-2 pb-2">You have unchecked subtasks. Confirm release next task(s)?</p>
                  <div className="flex gap-1">
                    <Button variant="ghost" size="sm" className="flex-1 h-8 text-xs" onClick={() => setReleaseConfirm(false)}>Cancel</Button>
                    <Button size="sm" className="flex-1 h-8 text-xs" disabled={busy} onClick={async () => { setReleaseConfirm(false); await act(() => releaseTask(task.id)); }}>Yes</Button>
                  </div>
                </div>
              )}
            </div>
          )}

          {isClosingTask && showEmployeeFeatures && slots.closingExtra?.(task)}
        </div>
      )}

      {(showEmployeeFeatures || showDoctorFeatures) && showFiles && slots.files && <div className="px-4 pb-3">{slots.files(task)}</div>}
      {(showEmployeeFeatures || showDoctorFeatures) && showMessages && slots.messages && <div className="px-4 pb-3">{slots.messages(task)}</div>}

      {expandable && (
        <div className="flex border-t border-border/50">
          <button type="button" onClick={() => setShowSubtasks((v) => !v)}
            className="flex-1 flex items-center justify-center gap-1 py-1.5 text-xs text-muted-foreground hover:text-foreground hover:bg-muted/30">
            {showSubtasks ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            {showSubtasks ? "Hide subtasks" : `View subtasks (${task.subtasks.length})`}
          </button>
          {slots.files && (
            <>
              <div className="w-px bg-border/50" />
              <button type="button" onClick={() => setShowFiles((v) => !v)}
                className="flex-1 flex items-center justify-center gap-1 py-1.5 text-xs text-muted-foreground hover:text-foreground hover:bg-muted/30">
                <Paperclip className="w-3 h-3" />{showFiles ? "Hide files" : `Files (${counts?.files ?? 0})`}
              </button>
            </>
          )}
          {slots.messages && (
            <>
              <div className="w-px bg-border/50" />
              <button type="button" onClick={() => setShowMessages((v) => !v)}
                className="flex-1 flex items-center justify-center gap-1 py-1.5 text-xs text-muted-foreground hover:text-foreground hover:bg-muted/30">
                <MessageSquare className="w-3 h-3" />{showMessages ? "Hide messages" : `Messages (${counts?.messages ?? 0})`}
              </button>
            </>
          )}
        </div>
      )}

      {nonConformOpen && <NonConformityDialog taskId={task.id} onClose={() => setNonConformOpen(false)} />}
      {pickerOpen && <MachinePickerDialog task={task} machines={machines} onClose={() => setPickerOpen(false)} />}
    </div>
  );
}
