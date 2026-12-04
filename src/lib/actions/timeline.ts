"use server";

import { revalidatePath } from "next/cache";
import { authorize, run } from "./guard";
import { fetchAll } from "@/lib/queries/fetch-all";
import type { Database } from "@/types/database";

/**
 * Task Timeline editor (product page). Supervisors only.
 * Reads happen when the editor opens, so the product page stays light.
 */

type Phase = Database["public"]["Enums"]["order_phase"];
const PHASES: Phase[] = ["ordering", "designing", "production", "delivery", "closing"];

export type EditorSubtask = {
  id: string | null; title_pt: string; title_en: string;
  has_input: boolean; input_label: string; is_input_required: boolean;
};
export type EditorTemplate = {
  id: string; phase: Phase; title_pt: string; title_en: string; department: string; station: string | null;
  duration_hours: number; machine_model: string | null; machine_duration_hours: number | null;
  subtasks: EditorSubtask[];
  usedIn: string[]; // "External products", "Implantize", ...
};
export type EditorStep = {
  id: string; task_template_id: string; depends_on: string[]; releases: string[]; is_check_point: boolean;
};
export type EditorData = {
  templates: EditorTemplate[];
  steps: EditorStep[];
  departments: string[];
  stations: { name: string; phase: Phase | null }[];
  machineModels: string[];
};

const GROUP_LABEL: Record<string, string> = {
  external: "External products", private: "Private products", internal: "Internal products", complementary: "Complementary products",
};

export async function loadTimelineEditor(productId: string) {
  return run(async (): Promise<EditorData> => {
    const { admin } = await authorize({ roles: ["supervisor"] });

    const [templates, subtasks, workflows, products, steps, departments, stations, machines] = await Promise.all([
      fetchAll((from, to) => admin.from("task_templates")
        .select("id, phase, title_pt, title_en, department, station, duration_hours, machine_model, machine_duration_hours")
        .order("id").range(from, to)),
      fetchAll((from, to) => admin.from("subtask_templates")
        .select("id, task_template_id, title_pt, title_en, has_input, input_label, is_input_required, sequence_order")
        .order("id").range(from, to)),
      fetchAll((from, to) => admin.from("product_workflows").select("product_id, task_template_id").order("id").range(from, to)),
      admin.from("products").select("id, name, accessibility").eq("is_active", true).order("name"),
      admin.from("product_workflows")
        .select("id, task_template_id, depends_on_task_ids, releases_task_ids, is_check_point, sequence_order")
        .eq("product_id", productId).order("sequence_order"),
      admin.from("departments").select("name").eq("is_active", true).order("sort_order"),
      admin.from("stations").select("name, phase").eq("is_active", true).order("sequence_order"),
      admin.from("machines").select("model"),
    ]);
    for (const r of [products, steps, departments, stations, machines]) if (r.error) throw r.error;

    // "Used in": a whole group when every active product of that accessibility has the task, otherwise names
    const productById = new Map(products.data!.map((p) => [p.id, p]));
    const groupSize = new Map<string, number>();
    for (const p of products.data!) groupSize.set(p.accessibility, (groupSize.get(p.accessibility) ?? 0) + 1);
    const usersOf = new Map<string, Set<string>>();
    for (const w of workflows) {
      if (!productById.has(w.product_id)) continue; // deleted products don't count
      if (!usersOf.has(w.task_template_id)) usersOf.set(w.task_template_id, new Set());
      usersOf.get(w.task_template_id)!.add(w.product_id);
    }
    const usedIn = (templateId: string) => {
      const ids = [...(usersOf.get(templateId) ?? [])].map((id) => productById.get(id)!);
      const out: string[] = [];
      for (const [group, size] of groupSize) {
        const inGroup = ids.filter((p) => p.accessibility === group);
        if (inGroup.length === 0) continue;
        if (inGroup.length === size && size > 1) out.push(GROUP_LABEL[group] ?? group);
        else out.push(...inGroup.map((p) => p.name).sort((a, b) => a.localeCompare(b)));
      }
      return out;
    };

    const subsOf = new Map<string, EditorSubtask[]>();
    for (const s of [...subtasks].sort((a, b) => a.sequence_order - b.sequence_order)) {
      if (!subsOf.has(s.task_template_id)) subsOf.set(s.task_template_id, []);
      subsOf.get(s.task_template_id)!.push({
        id: s.id, title_pt: s.title_pt, title_en: s.title_en, has_input: s.has_input,
        input_label: s.input_label ?? "", is_input_required: !!s.is_input_required,
      });
    }

    const extraDepartments = [...new Set(templates.map((t) => t.department).filter(Boolean))];
    return {
      templates: templates.map((t) => ({
        ...t, duration_hours: Number(t.duration_hours ?? 0),
        subtasks: subsOf.get(t.id) ?? [], usedIn: usedIn(t.id),
      })).sort((a, b) => PHASES.indexOf(a.phase) - PHASES.indexOf(b.phase) || a.title_pt.localeCompare(b.title_pt)),
      steps: steps.data!.map((s) => ({
        id: s.id, task_template_id: s.task_template_id, is_check_point: !!s.is_check_point,
        depends_on: s.depends_on_task_ids ?? [], releases: s.releases_task_ids ?? [],
      })),
      // active departments + any other value already used by templates (e.g. "doctor")
      departments: [...new Set([...departments.data!.map((d) => d.name), ...extraDepartments])],
      stations: stations.data!.map((s) => ({ name: s.name, phase: s.phase })),
      machineModels: [...new Set(machines.data!.map((m) => m.model).filter(Boolean))].sort(),
    };
  });
}

/** What a template change reaches: shown in the warning before saving. */
export async function taskTemplateImpact(templateId: string) {
  return run(async () => {
    const { admin } = await authorize({ roles: ["supervisor"] });
    const [wf, tasks] = await Promise.all([
      admin.from("product_workflows").select("product:products ( name, is_active )").eq("task_template_id", templateId),
      admin.from("order_tasks").select("id, order:orders!inner ( status )", { count: "exact", head: true })
        .eq("task_template_id", templateId).in("status", ["none", "pending"])
        .is("started_at", null).is("completed_at", null)
        .in("order.status", ["awaiting_terms", "processing"]),
    ]);
    if (wf.error) throw wf.error;
    if (tasks.error) throw tasks.error;
    const products = wf.data.map((w) => w.product).filter((p) => p?.is_active).map((p) => p!.name).sort();
    return { products, orderTasks: tasks.count ?? 0 };
  });
}

export type TemplateForm = Omit<EditorTemplate, "id" | "usedIn">;
export type TemplateChange = { id: string; isNew: boolean; form: TemplateForm };

const templateData = (f: TemplateForm) => ({
  title_pt: f.title_pt, title_en: f.title_en, phase: f.phase, department: f.department,
  station: f.station ?? "", duration_hours: Number(f.duration_hours) || 0,
  machine_model: f.machine_model ?? "",
  machine_duration_hours: f.machine_model ? Number(f.machine_duration_hours) || 0 : "",
  subtasks: f.subtasks.map((s) => ({
    id: s.id ?? "", title_pt: s.title_pt, title_en: s.title_en, has_input: s.has_input,
    input_label: s.has_input ? s.input_label : "", is_input_required: s.has_input && s.is_input_required,
  })),
});

/**
 * The editor's Save button: new task templates, edited templates and the product's timeline,
 * all stored together (one transaction). Edited templates also change every product using them
 * and the not-started tasks of open orders. One history entry per product that changed.
 */
export async function saveTimelineEditor(productId: string, steps: EditorStep[], templates: TemplateChange[]) {
  return run(async () => {
    const { profile, admin } = await authorize({ roles: ["supervisor"] });
    for (const t of templates) {
      if (!PHASES.includes(t.form.phase)) throw new Error("Please choose the phase of every task.");
      if (!t.form.title_pt?.trim() || !t.form.title_en?.trim()) throw new Error("Every task needs a Portuguese and an English title.");
      if (!t.form.department?.trim()) throw new Error(`Task "${t.form.title_pt}" needs a department.`);
      if (t.form.subtasks.some((s) => !s.title_pt.trim() || !s.title_en.trim())) {
        throw new Error(`Every subtask of "${t.form.title_pt}" needs a Portuguese and an English title.`);
      }
    }
    const { data, error } = await admin.rpc("save_timeline_editor", {
      p_product_id: productId,
      p_templates: templates.map((t) => ({ id: t.id, is_new: t.isNew, data: templateData(t.form) })),
      p_steps: steps.map((s) => ({
        id: s.id, task_template_id: s.task_template_id, depends_on: s.depends_on, releases: s.releases, is_check_point: s.is_check_point,
      })),
      p_actor: profile.id,
    });
    if (error) throw new Error(error.message);
    // TODO: send notification (task template changed) to the people with affected tasks
    revalidatePath("/products", "layout");
    return data as { products: number; order_tasks: number };
  });
}
