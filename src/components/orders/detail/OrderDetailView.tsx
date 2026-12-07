"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, Cog, MessageSquare, Network, Paperclip, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { OrderStatusBadge } from "@/components/orders/OrderStatusBadge";
import { cancelOrder, createMissingTasks, deleteOrder, requestOrderCancel } from "@/lib/actions/order-detail";
import {
  acceptsTerms, canCancelOrders, canEditArea, canEditDates, canEditDelivery, canEditDistributor, canEditPayment,
  hasSupervisorPermissions, isIT, isStaff,
} from "@/lib/orders/permissions";
import type { OrderDetailData, TaskView } from "./types";
import { PHASE_CONFIG, PHASE_ORDER, useAct } from "./shared";
import { AwaitingTermsOverlay, CancelRequestOverlay, OrderControls, OrderRequests, TermsDialog } from "./OrderHeaderParts";
import {
  AssociatedOrdersCard, NotesCard, OccurrencesCard, PeopleCard, ProductCard, RestorationAreaCard, ShippingCard,
} from "./OrderCards";
import { OrderTimelineCard } from "./OrderTimelineCard";
import { WorkflowDialog } from "./WorkflowDialog";
import { TaskRow, type TaskSlots } from "./TaskRow";
import { RedoDialog, redoChain } from "./TaskDialogs";
import { OrderFiles, TaskFiles } from "./comms/Files";
import { OrderMessages, TaskMessages } from "./comms/Messages";
import { LabelDialog, SterilizationLabelDialog, productNameOf } from "./comms/Labels";
import { OrderPDFExport } from "./comms/OrderPDFExport";

/** Order page (Base44 OrderDetail). Data comes from the server; every change refreshes it. */
export function OrderDetailView({ data }: { data: OrderDetailData }) {
  const { me, order, tasks, comms } = data;
  const router = useRouter();
  const params = useSearchParams();
  const { act, busy } = useAct();
  const [workflowOpen, setWorkflowOpen] = useState(false);
  const [redo, setRedo] = useState<TaskView[] | null>(null);
  const [labelOpen, setLabelOpen] = useState(false);
  const [sterOpen, setSterOpen] = useState(false);

  const isSup = me.role === "supervisor";
  const staff = isStaff(me);
  const cancelled = order.status === "cancelled";
  const finished = order.status === "finished" || (cancelled && tasks.every((t) => t.status === "completed"));
  const old = order.is_old_order;
  const people = { doctor_id: order.doctor?.id ?? null, distributor_id: order.distributor?.id ?? null };
  const accepts = acceptsTerms(me, people);

  // Same as Base44: data refreshes every 15 s while the tab is visible
  useEffect(() => {
    const i = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, 15_000);
    return () => clearInterval(i);
  }, [router]);

  // Orders from 5436 on need the newest Tailored Implant to approve the design
  useEffect(() => {
    if (order.number >= 5436 && (me.role === "doctor" || isSup)) {
      const id = toast.info("You'll need to install the newest version of Tailored Implant to approve the design.", { duration: Infinity, closeButton: true });
      return () => { toast.dismiss(id); };
    }
  }, [order.number, me.role, isSup]);

  // ?task=<id> (links from notifications) and #task-<id> scroll to the task
  const highlight = params.get("task");
  useEffect(() => {
    const target = highlight ? `task-${highlight}` : window.location.hash.slice(1);
    if (!target) return;
    const t = setTimeout(() => document.getElementById(target)?.scrollIntoView({ behavior: "smooth", block: "start" }), 300);
    return () => clearTimeout(t);
  }, [highlight]);
  const openMessagesFor = params.get("openMessages") === "true" ? highlight : null;

  const groups = useMemo(() => PHASE_ORDER.map((p) => ({ phase: p, tasks: tasks.filter((t) => t.phase === p) })).filter((g) => g.tasks.length), [tasks]);
  const completed = tasks.filter((t) => t.status === "completed").length;
  const original = tasks.filter((t) => !(t.title_pt ?? "").startsWith("REPETITION (")).length;
  const repeated = tasks.length - original;

  const deliveryStarted = tasks.some((t) => t.status !== "none" && t.phase === "delivery");
  const canEditAddress = !old && ((me.role === "doctor" && me.id === order.doctor?.id && !deliveryStarted && !cancelled) || isSup || me.department === "Logistics");
  const areaEditable = canEditArea(me) && !old && !tasks.some((t) => t.status !== "none" && t.phase !== "ordering");
  const doctorTask = tasks.find((t) => t.department === "doctor");
  // files / messages / closing PDF inside each task row
  const external = order.accessibility === "external";
  const msgCommon = {
    orderId: order.id, me, staff: data.staff, departments: comms.departments, external,
    hasDoctor: !!order.doctor, hasDistributor: !!order.distributor,
  };
  const slots: TaskSlots = {
    files: (t) => <TaskFiles orderId={order.id} taskId={t.id} files={comms.files.filter((f) => f.task_id === t.id && f.type === "task")} me={me} external={external} />,
    messages: (t) => <TaskMessages {...msgCommon} taskId={t.id} messages={comms.messages.filter((m) => m.type === "task" && m.task_id === t.id)} />,
    counts: (t) => ({
      files: comms.files.filter((f) => f.task_id === t.id && f.type === "task").length,
      messages: comms.messages.filter((m) => m.type === "task" && m.task_id === t.id).length,
    }),
    closingExtra: () => <OrderPDFExport order={order} tasks={tasks} files={comms.files} messages={comms.messages} lang={me.lang}
      productName={productNameOf(order, comms.isMelat)} />,
  };
  const doctorCanCancel = me.role === "doctor" && me.id === order.doctor?.id && (!doctorTask || doctorTask.status !== "completed") && !cancelled;

  return (
    <div className="p-6 md:p-8 max-w-7xl mx-auto space-y-6">
      {/* sticky header */}
      <div className="flex items-center sticky top-0 z-20 bg-background border-b -mx-6 md:-mx-8 -mt-6 md:-mt-8 px-6 md:px-8 pt-6 md:pt-8 pb-3">
        <div className="flex-1 min-w-0">
          <Link href="/orders" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground mb-1">
            <ArrowLeft className="w-4 h-4" /> Back to Orders
          </Link>
          <h1 className="text-3xl font-bold mt-2">#{order.number} - {order.lote}</h1>
          <div className="flex flex-wrap items-center gap-2 mt-2">
            <OrderStatusBadge order={{ ...order, payment: order.payment }} tasks={tasks} variant="details" />
            {order.priority === "urgent" && <span className="text-sm font-semibold text-red-600">Urgent</span>}
          </div>
        </div>
        {staff && <OrderRequests orderId={order.id} requests={data.requests} meId={me.id} />}
      </div>

      {accepts && order.status === "awaiting_terms" && <TermsDialog orderId={order.id} pdfs={data.termsPdfs} />}
      {!accepts && order.status === "awaiting_terms" && <AwaitingTermsOverlay />}
      {order.request_cancel && !cancelled && <CancelRequestOverlay order={order} canDecide={canCancelOrders(me)} />}

      {!cancelled && (
        <div className="flex flex-wrap items-start justify-between gap-4">
          <OrderControls order={order}
            showUrgency={hasSupervisorPermissions(me) && !finished && !old}
            showPayment={canEditPayment(me)} showDelivery={canEditDelivery(me)} />
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <PeopleCard order={order} />
        <ShippingCard order={order} canEditAddress={canEditAddress} canEditDistributor={canEditDistributor(me)} distributors={data.distributors} />
        <ProductCard order={order} me={me} canEditLote={hasSupervisorPermissions(me) && !old}
          onPrintLabel={() => setLabelOpen(true)} onPrintSterilization={() => setSterOpen(true)} />
      </div>
      {labelOpen && <LabelDialog open onOpenChange={setLabelOpen} order={order} isMelat={comms.isMelat} />}
      {sterOpen && <SterilizationLabelDialog open onOpenChange={setSterOpen} order={order} isMelat={comms.isMelat} />}

      <OrderTimelineCard order={order} tasks={tasks} canEditPaid={canEditPayment(me)} canEditDates={canEditDates(me)} isSupervisor={isSup} />
      <AssociatedOrdersCard order={order} canAssociate={staff} />
      <RestorationAreaCard order={order} canEdit={areaEditable} />
      <NotesCard order={order} />

      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-base flex items-center gap-2"><Paperclip className="w-4 h-4" />Files</CardTitle></CardHeader>
        <CardContent className="space-y-5"><OrderFiles orderId={order.id} files={comms.files} me={me} external={external} /></CardContent>
      </Card>
      {!old && <OccurrencesCard tasks={tasks} lang={me.lang} />}
      <Card id="messages" className="scroll-mt-24">
        <CardHeader className="pb-3"><CardTitle className="text-base flex items-center gap-2"><MessageSquare className="w-4 h-4" />Messages</CardTitle></CardHeader>
        <CardContent><OrderMessages {...msgCommon} messages={comms.messages} tasks={tasks} /></CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Cog className="w-4 h-4" />Production Tasks ({completed} / {original}{repeated > 0 ? ` + ${repeated} repeated tasks` : ""})
            </CardTitle>
            <Button variant="ghost" size="icon" title="View production workflow" onClick={() => setWorkflowOpen(true)}><Network className="w-5 h-5" /></Button>
          </div>
        </CardHeader>
        <CardContent>
          {old ? <p className="text-muted-foreground text-sm">The production workflow cannot be traced in this app. Please navigate to DentLabSoft.</p>
            : tasks.length === 0 ? <p className="text-muted-foreground text-sm">No tasks generated yet.</p>
            : (
              <div className="space-y-4">
                {groups.map((g) => {
                  const cfg = PHASE_CONFIG[g.phase];
                  const done = g.tasks.filter((t) => t.status === "completed").length;
                  return (
                    <div key={g.phase} id={`phase-${g.phase}`} className="scroll-mt-24">
                      <div className={`rounded-lg border px-3 py-3 space-y-3 ${cfg.bg} ${cfg.border}`}>
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <span className={`text-xs font-semibold uppercase tracking-wide ${cfg.text}`}>{cfg.label}</span>
                            <span className={`text-xs font-medium ${cfg.text}`}>{done}/{g.tasks.length}</span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-white/70">
                            <div className={`h-1.5 rounded-full transition-all duration-500 ${cfg.bar}`} style={{ width: `${Math.round((done / g.tasks.length) * 100)}%` }} />
                          </div>
                        </div>
                        {g.tasks.map((t) => (
                          <div key={t.id} id={`task-${t.id}`} className={`scroll-mt-28 rounded-lg border ${t.status === "in_progress" ? "bg-[#FFFFE7]" : "bg-white"}`}>
                            <TaskRow task={t} order={order} me={me} staff={data.staff} isOrderFinished={finished} machines={data.machines}
                              formUrl={data.satisfactionFormUrl} onRedo={(task) => setRedo(redoChain(task, tasks))} slots={slots}
                              autoOpenMessages={openMessagesFor === t.id} />
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
        </CardContent>
      </Card>

      {/* footer actions */}
      <div className="flex flex-wrap justify-end gap-3 pb-6">
        {hasSupervisorPermissions(me) && !(old && order.status === "finished") && (
          <Button variant="outline" disabled={busy}
            onClick={() => window.confirm("Are you sure you want to recreate the tasks for this order?")
              && act(() => createMissingTasks(order.id), (n) => (n ? `${n} task(s) created` : "No missing tasks"))}>
            Create missing order tasks
          </Button>
        )}
        {canCancelOrders(me) && !cancelled && !finished && (
          <Button variant="destructive" disabled={busy}
            onClick={() => window.confirm("Are you sure you want to cancel this order? This will delete the order and all associated tasks.")
              && act(() => cancelOrder(order.id), order.associated.length
                ? `Order cancelled. You have ${order.associated.length} associated order(s): cancel them individually.`
                : "Order cancelled")}>
            Cancel Order
          </Button>
        )}
        {doctorCanCancel && (
          <Button size="sm" variant="outline" disabled={busy} className="text-destructive hover:text-destructive border-destructive/30 hover:bg-destructive/5"
            onClick={async () => {
              if (!window.confirm("Are you sure you want to cancel this order? This action might have associated costs.")) return;
              if (await act(() => requestOrderCancel(order.id)) !== null) router.push("/orders");
            }}>
            <Trash2 className="w-4 h-4 mr-1" />Send request to cancel order
          </Button>
        )}
        {isIT(me) && (
          <Button variant="destructive" disabled={busy}
            onClick={async () => {
              if (!window.confirm("Are you sure you want to DELETE this order? The order, its tasks, messages and files are deleted. This can't be undone.")) return;
              if (await act(() => deleteOrder(order.id), "Deleted order!") !== null) router.push("/orders");
            }}>
            DELETE Order
          </Button>
        )}
      </div>

      <WorkflowDialog open={workflowOpen} onOpenChange={setWorkflowOpen} tasks={tasks} lote={order.lote} lang={me.lang} />
      {redo && <RedoDialog tasks={redo} options={data.occurrenceOptions} lang={me.lang} onClose={() => setRedo(null)} />}
      <TaskNavigator tasks={me.role === "doctor" || me.role === "distributor"
        ? tasks.filter((t) => t.department === "doctor")
        : tasks.filter((t) => t.status === "in_progress" || t.status === "pending" || t.status === "paused")}
        label={me.role === "doctor" || me.role === "distributor" ? "View doctor task" : "Go to ongoing tasks"} />
    </div>
  );
}

/** Floating button: jumps between ongoing tasks (staff) or doctor tasks (doctor / distributor). */
function TaskNavigator({ tasks, label }: { tasks: TaskView[]; label: string }) {
  const [idx, setIdx] = useState(0);
  const [on, setOn] = useState(false);
  if (!tasks.length) return null;
  const go = (i: number) => {
    const n = (i + tasks.length) % tasks.length;
    setIdx(n);
    document.getElementById(`task-${tasks[n].id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  };
  return (
    <div className="fixed bottom-6 right-6 z-30 text-white font-semibold rounded-lg shadow-lg">
      {!on ? (
        <button type="button" className="bg-primary px-4 py-2 rounded-lg text-sm" onClick={() => { setOn(true); go(0); }}>
          {label}{label.startsWith("View") && tasks.length > 1 ? "s" : ""}
        </button>
      ) : (
        <div className="flex items-center gap-1 bg-primary px-2 py-1 rounded-lg text-sm">
          <button type="button" className="p-1" onClick={() => go(idx - 1)}>&lt;</button>
          <button type="button" className="px-2 py-1" onClick={() => go(idx)}>{idx + 1} / {tasks.length}</button>
          <button type="button" className="p-1" onClick={() => go(idx + 1)}>&gt;</button>
        </div>
      )}
    </div>
  );
}
