/**
 * Order detail page rules (same as Base44's OrderDetail / TaskRow).
 * Used by the page (what to show) and by the server actions (what to allow).
 */
type Who = { id: string; role: string; department: string | null };

const dep = (p: Who) => p.department ?? "";
export const isSupervisor = (p: Who) => p.role === "supervisor";
export const isStaff = (p: Who) => p.role === "supervisor" || p.role === "employee";
export const isIT = (p: Who) => dep(p).includes("IT");

/** Urgency, lote, missing tasks... */
export const hasSupervisorPermissions = (p: Who) =>
  isSupervisor(p) || ["Sales and Client Support", "Quality", "Logistics"].includes(dep(p));
/** Restoration area editing. */
export const canEditArea = (p: Who) => isSupervisor(p) || dep(p) === "Sales and Client Support";
/** Cancel / confirm cancellation. */
export const canCancelOrders = (p: Who) => isSupervisor(p) || ["Sales and Client Support", "Finance", "Logistics"].includes(dep(p));
export const canEditPayment = (p: Who) => isSupervisor(p) || dep(p) === "Finance";
export const canEditDelivery = (p: Who) => isSupervisor(p) || dep(p) === "Logistics";
export const canEditDates = (p: Who) => isSupervisor(p) || dep(p) === "Logistics";
export const canEditDistributor = (p: Who) => isSupervisor(p) || dep(p) === "Sales and Client Support";
/** Task assignment / notify button. */
export const hasManagingPermissions = (p: Who) => isSupervisor(p) || ["Sales and Client Support", "Logistics"].includes(dep(p));
export const canSetNonConform = (p: Who) => isSupervisor(p) || dep(p) === "Quality";
export const canSendClientLinks = (p: Who) => isSupervisor(p) || dep(p) === "Sales and Client Support";

/** Who accepts the Terms: the order's doctor, or its distributor when there's no doctor. */
export const acceptsTerms = (p: Who, o: { doctor_id: string | null; distributor_id: string | null }) =>
  (!!o.doctor_id && p.role === "doctor" && p.id === o.doctor_id) ||
  (!o.doctor_id && p.role === "distributor" && p.id === o.distributor_id);

type TaskLike = { department: string | null; employee_id: string | null; phase: string | null };
type OrderPeople = { doctor_id: string | null; distributor_id: string | null };

/** The order's doctor (or its distributor) on a doctor task. */
export const isOrderClientOnDoctorTask = (p: Who, t: TaskLike, o: OrderPeople) =>
  t.department === "doctor" &&
  ((p.role === "doctor" && !!o.doctor_id && p.id === o.doctor_id) ||
    (p.role === "distributor" && !!o.distributor_id && p.id === o.distributor_id));

/** Check subtasks, fill inputs, release, start machine. */
export const canInteractWithTask = (p: Who, t: TaskLike, o: OrderPeople) =>
  isSupervisor(p) || (!!t.department && t.department === p.department) || t.employee_id === p.id ||
  isOrderClientOnDoctorTask(p, t, o);

/** The play button. */
export const canStartTask = (p: Who, t: TaskLike) =>
  hasSupervisorPermissions(p) || (t.phase === "production" && dep(p).includes("Production"));

/** Pause / resume: the task's employee or a supervisor. */
export const canPauseTask = (p: Who, t: TaskLike) => isSupervisor(p) || t.employee_id === p.id;

// ---------------------------------------------------------------- New Order

const PRODUCTION_ORDERING = ["Production", "Chemical Production", "Quality Control"];
/** Employees of these departments order internal products only. */
export const isProductionOrderer = (p: Who) => p.role === "employee" && PRODUCTION_ORDERING.includes(dep(p));
/** Who opens New Order (same as Base44). */
export const canCreateOrders = (p: Who) =>
  isSupervisor(p) || p.role === "doctor" || p.role === "distributor" || isProductionOrderer(p) ||
  ["Sales and Client Support", "Logistics"].includes(dep(p));
/** Products each person can order. */
export const canOrderAccessibility = (p: Who, accessibility: string) =>
  p.role === "doctor" || p.role === "distributor" ? accessibility === "external"
    : isProductionOrderer(p) ? accessibility === "internal" : true;
