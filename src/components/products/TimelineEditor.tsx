"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { DragDropContext, Draggable, Droppable, type DropResult } from "@hello-pangea/dnd";
import { toast } from "sonner";
import {
  AlertTriangle, ArrowDown, ArrowUp, ChevronDown, ChevronRight, ChevronUp, Clock, Factory, GripVertical,
  Layers, Loader2, Network, Pencil, Plus, Save, Search, Trash2, User, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const DialogFooter = ({ children }: { children: React.ReactNode }) => <div className="flex justify-end gap-2">{children}</div>;
import { PHASE_STYLE } from "@/lib/products";
import {
  loadTimelineEditor, saveTimelineEditor, taskTemplateImpact,
  type EditorData, type EditorStep, type EditorSubtask, type EditorTemplate, type TemplateChange, type TemplateForm,
} from "@/lib/actions/timeline";

/**
 * Task Timeline editor (supervisors), opened by the timeline's Edit button.
 *  - left: the product's timeline, grouped by phase. Drag to reorder inside a phase, bin removes a step,
 *    the link button edits "depends on / releases" and turns red when the step has no links.
 *  - right: all task templates by phase. Drag one into its phase on the left to add it.
 *    The pencil edits the template itself (changes every product and not-started order task using it).
 *  - "Add task" (top of the templates column) creates a new task template.
 * Nothing is stored until "Save": new templates, template edits and the timeline go together
 * (one transaction, one history entry per product that changed).
 */

type Phase = EditorTemplate["phase"];
const PHASES: Phase[] = ["ordering", "designing", "production", "delivery", "closing"];
const NONE = "__none";

const titleOf = (t: { title_pt: string; title_en: string }, lang: "pt" | "en") =>
  (lang === "pt" ? t.title_pt || t.title_en : t.title_en || t.title_pt) || "Untitled";

export function TimelineEditor({ productId, lang, onClose }: {
  productId: string;
  lang: "pt" | "en";
  onClose: () => void;
}) {
  const router = useRouter();
  const [data, setData] = useState<EditorData | null>(null);
  const [steps, setSteps] = useState<EditorStep[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [openPhases, setOpenPhases] = useState<Record<string, boolean>>({});
  const [openSubs, setOpenSubs] = useState<Record<string, boolean>>({});
  const [linking, setLinking] = useState<string | null>(null);
  // template being edited in the dialog ("new" = Add task)
  const [editingTpl, setEditingTpl] = useState<EditorTemplate | "new" | null>(null);
  // new / edited templates, stored only on Save
  const [changes, setChanges] = useState<Record<string, TemplateChange>>({});

  /** Templates as they'll be after Save: server data + edits + new ones. */
  const templates = useMemo<EditorTemplate[]>(() => {
    if (!data) return [];
    const edited = data.templates.map((t) => (changes[t.id] ? { ...t, ...changes[t.id].form } : t));
    const added = Object.values(changes).filter((c) => c.isNew).map((c) => ({ id: c.id, usedIn: [], ...c.form }));
    return [...edited, ...added];
  }, [data, changes]);
  const tplById = useMemo(() => new Map(templates.map((t) => [t.id, t])), [templates]);
  const phaseOfStep = (s: EditorStep): Phase => tplById.get(s.task_template_id)?.phase ?? "closing";

  /** Steps in timeline order = phase by phase, keeping the order inside each phase. */
  const ordered = (list: EditorStep[], map = tplById) =>
    PHASES.flatMap((p) => list.filter((s) => (map.get(s.task_template_id)?.phase ?? "closing") === p));

  useEffect(() => {
    let alive = true;
    loadTimelineEditor(productId).then((r) => {
      if (!alive) return;
      if (!r.ok) { toast.error(r.error); onClose(); return; }
      const map = new Map(r.data.templates.map((t) => [t.id, t]));
      setData(r.data);
      setSteps(ordered(r.data.steps, map));
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per product
  }, [productId]);

  const update = (next: EditorStep[]) => { setSteps(ordered(next)); setDirty(true); };
  const usedTemplates = useMemo(() => new Set(steps.map((s) => s.task_template_id)), [steps]);
  const byPhase = (p: Phase) => steps.filter((s) => phaseOfStep(s) === p);
  const number = (id: string) => steps.findIndex((s) => s.id === id) + 1;

  // ---------- drag & drop ----------
  const onDragEnd = ({ source, destination, draggableId }: DropResult) => {
    if (!destination || !destination.droppableId.startsWith("phase:")) return;
    const destPhase = destination.droppableId.slice(6) as Phase;
    const inPhase = byPhase(destPhase);

    if (draggableId.startsWith("tpl:")) {
      const tpl = tplById.get(draggableId.slice(4));
      if (!tpl) return;
      if (tpl.phase !== destPhase) return toast.error(`“${titleOf(tpl, lang)}” is a ${PHASE_STYLE[tpl.phase]?.label ?? tpl.phase} task: drop it in that phase.`);
      if (usedTemplates.has(tpl.id)) return;
      const step: EditorStep = { id: crypto.randomUUID(), task_template_id: tpl.id, depends_on: [], releases: [], is_check_point: false };
      inPhase.splice(destination.index, 0, step);
    } else {
      const srcPhase = source.droppableId.slice(6);
      if (srcPhase !== destPhase) return toast.error("A task can only move inside its own phase.");
      const [moved] = inPhase.splice(source.index, 1);
      inPhase.splice(destination.index, 0, moved);
    }
    update([...steps.filter((s) => phaseOfStep(s) !== destPhase), ...inPhase]);
  };

  const removeStep = (id: string) => {
    update(steps.filter((s) => s.id !== id).map((s) => ({
      ...s, depends_on: s.depends_on.filter((x) => x !== id), releases: s.releases.filter((x) => x !== id),
    })));
  };

  // ---------- save / cancel ----------
  const cancel = () => {
    if (dirty && !window.confirm("Discard the changes to the timeline?")) return;
    onClose();
  };
  const save = async () => {
    const edited = Object.values(changes).filter((c) => !c.isNew);
    if (edited.length && !window.confirm(
      `You edited ${edited.length} existing task${edited.length === 1 ? "" : "s"}. Saving also changes every product using ${edited.length === 1 ? "it" : "them"} `
      + "and the tasks of open orders that haven't started yet. Save?")) return;
    setSaving(true);
    const r = await saveTimelineEditor(productId, ordered(steps), Object.values(changes));
    setSaving(false);
    if (!r.ok) return toast.error(r.error);
    toast.success(edited.length
      ? `Saved · also updated ${r.data.products} other product(s) and ${r.data.order_tasks} order task(s)`
      : "Timeline saved");
    router.refresh();
    onClose();
  };

  /** Dialog "Apply": keeps the template change in the draft. */
  const applyTemplate = (id: string | null, form: TemplateForm) => {
    const tid = id ?? crypto.randomUUID();
    setChanges((c) => ({ ...c, [tid]: { id: tid, isNew: id ? !!c[id]?.isNew : true, form } }));
    setDirty(true);
    setEditingTpl(null);
    if (!id) setOpenPhases((o) => ({ ...o, [form.phase]: true }));
  };

  if (!data) {
    return (
      <Card><CardContent className="py-16 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></CardContent></Card>
    );
  }

  const q = search.trim().toLowerCase();
  const visibleTemplates = (p: Phase) => templates.filter((t) => t.phase === p
    && (!q || t.title_pt.toLowerCase().includes(q) || t.title_en.toLowerCase().includes(q)));
  const unlinked = steps.filter((s) => !s.depends_on.length && !s.releases.length).length;

  return (
    <DragDropContext onDragEnd={onDragEnd}>
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_22rem] gap-6 items-start">
        {/* ---------- left: the product's timeline ---------- */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-base flex items-center gap-2"><Layers className="w-4 h-4" />Task Timeline ({steps.length} tasks)</CardTitle>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" className="h-8 text-xs" onClick={cancel} disabled={saving}>
                  <X className="w-4 h-4 mr-1" />Cancel
                </Button>
                <Button size="sm" className="h-8 text-xs" onClick={save} disabled={saving || !dirty}>
                  {saving ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Save className="w-4 h-4 mr-1" />}Save
                </Button>
              </div>
            </div>
            {unlinked > 0 && (
              <p className="text-xs text-red-600 flex items-center gap-1.5 mt-1">
                <AlertTriangle className="w-3.5 h-3.5" />{unlinked} {unlinked === 1 ? "task isn't" : "tasks aren't"} linked to any other task
              </p>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            {PHASES.map((p) => {
              const list = byPhase(p);
              const style = PHASE_STYLE[p];
              return (
                <div key={p}>
                  <p className={`text-sm font-semibold mb-2 ${style.text}`}>{style.label}</p>
                  <Droppable droppableId={`phase:${p}`}>
                    {(drop, snap) => (
                      <div ref={drop.innerRef} {...drop.droppableProps}
                        className={`space-y-2 rounded-lg min-h-12 transition-colors ${snap.isDraggingOver ? `${style.bg} ring-1 ring-primary/20 p-1` : ""}`}>
                        {list.length === 0 && !snap.isDraggingOver && (
                          <p className="text-xs text-muted-foreground border border-dashed rounded-lg py-3 text-center">
                            Drag {style.label} tasks here
                          </p>
                        )}
                        {list.map((s, i) => {
                          const tpl = tplById.get(s.task_template_id);
                          const noLinks = !s.depends_on.length && !s.releases.length;
                          return (
                            <Draggable key={s.id} draggableId={`step:${s.id}`} index={i}>
                              {(drag, ds) => (
                                <div ref={drag.innerRef} {...drag.draggableProps} className="flex items-start gap-2">
                                  <div className={`flex-1 min-w-0 rounded-lg border bg-card overflow-hidden ${ds.isDragging ? "shadow-lg ring-1 ring-primary/30" : ""}`}>
                                    <div className="flex items-center gap-3 p-3">
                                      <span {...drag.dragHandleProps} className="text-muted-foreground/60 hover:text-foreground cursor-grab" title="Drag to reorder">
                                        <GripVertical className="w-4 h-4" />
                                      </span>
                                      <span className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0 ${style.bg} ${style.text}`}>
                                        {number(s.id)}
                                      </span>
                                      <p className="flex-1 min-w-0 text-sm font-medium truncate">{tpl ? titleOf(tpl, lang) : "Unknown task"}</p>
                                      {tpl && <TaskMeta tpl={tpl} />}
                                    </div>
                                    {tpl && tpl.subtasks.length > 0 && (
                                      <SubtaskToggle open={!!openSubs[s.id]} onToggle={() => setOpenSubs((o) => ({ ...o, [s.id]: !o[s.id] }))}
                                        subtasks={tpl.subtasks} lang={lang} />
                                    )}
                                  </div>
                                  <div className="flex flex-col gap-1 pt-1.5 shrink-0">
                                    <Button type="button" size="icon" variant="ghost" onClick={() => setLinking(s.id)}
                                      className={`h-7 w-7 ${noLinks ? "text-red-600 hover:text-red-700 bg-red-50 hover:bg-red-100" : "text-muted-foreground"}`}
                                      title={noLinks ? "No task points to this one and it doesn't point to any task: click to link it" : "Links (depends on / releases)"}>
                                      {noLinks ? <AlertTriangle className="w-4 h-4" /> : <Network className="w-4 h-4" />}
                                    </Button>
                                    <Button type="button" size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground hover:text-destructive"
                                      title="Remove from the timeline" onClick={() => removeStep(s.id)}>
                                      <Trash2 className="w-4 h-4" />
                                    </Button>
                                  </div>
                                </div>
                              )}
                            </Draggable>
                          );
                        })}
                        {drop.placeholder}
                      </div>
                    )}
                  </Droppable>
                </div>
              );
            })}
          </CardContent>
        </Card>

        {/* ---------- right: task templates ---------- */}
        <Card className="lg:sticky lg:top-4">
          <CardHeader className="space-y-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">Task Templates</CardTitle>
              <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => setEditingTpl("new")}>
                <Plus className="w-4 h-4 mr-1" />Add task
              </Button>
            </div>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search tasks" className="pl-9 h-9" />
            </div>
          </CardHeader>
          <CardContent className="max-h-[calc(100vh-12rem)] overflow-y-auto space-y-2">
            {PHASES.map((p) => {
              const list = visibleTemplates(p);
              if (q && list.length === 0) return null;
              const style = PHASE_STYLE[p];
              const open = q ? true : !!openPhases[p];
              return (
                <div key={p}>
                  <button type="button" onClick={() => setOpenPhases((o) => ({ ...o, [p]: !o[p] }))}
                    className={`flex items-center gap-1 text-sm font-semibold ${style.text}`}>
                    {open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}{style.label}
                    <span className="text-xs font-normal text-muted-foreground ml-1">({list.length})</span>
                  </button>
                  <Droppable droppableId={`tpl:${p}`} isDropDisabled>
                    {(drop) => (
                      <div ref={drop.innerRef} {...drop.droppableProps} className={open ? "space-y-2 mt-2 ml-1" : "hidden"}>
                        {open && list.map((t, i) => {
                          const used = usedTemplates.has(t.id);
                          return (
                            <Draggable key={t.id} draggableId={`tpl:${t.id}`} index={i} isDragDisabled={used}>
                              {(drag, ds) => (
                                <div ref={drag.innerRef} {...drag.draggableProps} {...drag.dragHandleProps}
                                  className={`rounded-lg border bg-card overflow-hidden ${used ? "opacity-50" : "cursor-grab hover:border-primary/40"} ${ds.isDragging ? "shadow-lg ring-1 ring-primary/30" : ""}`}>
                                  <div className="flex items-start gap-2 px-3 py-2">
                                    <div className="flex-1 min-w-0">
                                      <p className="text-sm font-medium leading-snug">
                                        {titleOf(t, lang)}
                                        {changes[t.id] && (
                                          <span className="ml-1.5 align-middle text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                            {changes[t.id].isNew ? "New" : "Edited"}
                                          </span>
                                        )}
                                      </p>
                                      <p className="text-xs text-muted-foreground truncate" title={t.usedIn.join(", ")}>
                                        {used ? "In this timeline · " : ""}{t.usedIn.length ? `Used in: ${t.usedIn.join(", ")}` : "Not used by any product"}
                                      </p>
                                    </div>
                                    <Button type="button" size="icon" variant="ghost" className="h-7 w-7 shrink-0 text-muted-foreground"
                                      title="Edit task template" onClick={() => setEditingTpl(t)}>
                                      <Pencil className="w-3.5 h-3.5" />
                                    </Button>
                                  </div>
                                  {t.subtasks.length > 0 && (
                                    <SubtaskToggle open={!!openSubs[`t:${t.id}`]} onToggle={() => setOpenSubs((o) => ({ ...o, [`t:${t.id}`]: !o[`t:${t.id}`] }))}
                                      subtasks={t.subtasks} lang={lang} small />
                                  )}
                                </div>
                              )}
                            </Draggable>
                          );
                        })}
                        {open && list.length === 0 && <p className="text-xs text-muted-foreground">No tasks.</p>}
                        {drop.placeholder}
                      </div>
                    )}
                  </Droppable>
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>

      {linking && (
        <LinksDialog stepId={linking} steps={steps} lang={lang} tplById={tplById} onClose={() => setLinking(null)}
          onChange={(next) => update(next)} />
      )}
      {editingTpl && (
        <TemplateDialog template={editingTpl === "new" ? null : editingTpl} isNew={editingTpl === "new" || !!changes[editingTpl.id]?.isNew}
          data={data} lang={lang} onClose={() => setEditingTpl(null)}
          onApply={(form) => applyTemplate(editingTpl === "new" ? null : editingTpl.id, form)} />
      )}
    </DragDropContext>
  );
}

function TaskMeta({ tpl }: { tpl: EditorTemplate }) {
  return (
    <div className="flex items-center gap-2 shrink-0 text-xs text-muted-foreground">
      {tpl.duration_hours > 0 && <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5" />{tpl.duration_hours}h</span>}
      {tpl.machine_model && (
        <span className="hidden md:flex items-center gap-1 bg-slate-100 text-slate-700 border border-slate-200 px-2 py-0.5 rounded-full">
          <Factory className="w-3 h-3" />{tpl.machine_model}
        </span>
      )}
      <span className="flex items-center gap-1 bg-primary/10 text-primary px-2 py-0.5 rounded-full capitalize">
        <User className="w-3 h-3" />{tpl.department}
      </span>
    </div>
  );
}

function SubtaskToggle({ open, onToggle, subtasks, lang, small }: {
  open: boolean; onToggle: () => void; subtasks: EditorSubtask[]; lang: "pt" | "en"; small?: boolean;
}) {
  return (
    <>
      {open && (
        <ol className={`px-4 pb-2 space-y-0.5 list-decimal list-inside text-muted-foreground ${small ? "text-[11px]" : "text-xs"}`}>
          {subtasks.map((s, i) => <li key={s.id ?? i}>{titleOf(s, lang)}{s.has_input && <span className="ml-1 text-primary/70">({s.input_label || "input"})</span>}</li>)}
        </ol>
      )}
      <button type="button" onClick={onToggle}
        className={`w-full flex items-center justify-center gap-1 py-1 text-muted-foreground hover:text-foreground hover:bg-muted/30 border-t border-border/50 ${small ? "text-[11px]" : "text-xs"}`}>
        {open ? <><ChevronUp className="w-3 h-3" />Hide subtasks</> : <><ChevronDown className="w-3 h-3" />View subtasks</>}
      </button>
    </>
  );
}

// ---------- links (depends on / releases) ----------

function LinksDialog({ stepId, steps, lang, tplById, onClose, onChange }: {
  stepId: string; steps: EditorStep[]; lang: "pt" | "en"; tplById: Map<string, EditorTemplate>;
  onClose: () => void; onChange: (next: EditorStep[]) => void;
}) {
  const step = steps.find((s) => s.id === stepId);
  if (!step) return null;
  const label = (s: EditorStep) => {
    const t = tplById.get(s.task_template_id);
    return `${steps.indexOf(s) + 1}. ${t ? titleOf(t, lang) : "Unknown task"}`;
  };

  /** Keeps both sides in sync: A depends on B  <=>  B releases A. */
  const toggle = (otherId: string, kind: "depends_on" | "releases") => {
    const back = kind === "depends_on" ? "releases" : "depends_on";
    const on = !step[kind].includes(otherId);
    onChange(steps.map((s) => {
      if (s.id === stepId) return { ...s, [kind]: on ? [...s[kind], otherId] : s[kind].filter((x) => x !== otherId) };
      if (s.id === otherId) return { ...s, [back]: on ? [...s[back], stepId] : s[back].filter((x) => x !== stepId) };
      return s;
    }));
  };
  const setCheckPoint = (v: boolean) => onChange(steps.map((s) => (s.id === stepId ? { ...s, is_check_point: v } : s)));

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader><DialogTitle className="text-base">{label(step)}</DialogTitle></DialogHeader>
        <div className="max-h-[60vh] overflow-y-auto border rounded-lg">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-muted/60 text-xs text-muted-foreground">
              <tr>
                <th className="text-left font-medium px-3 py-2">Task</th>
                <th className="font-medium px-2 py-2 w-24">Depends on</th>
                <th className="font-medium px-2 py-2 w-20">Releases</th>
              </tr>
            </thead>
            <tbody>
              {steps.filter((s) => s.id !== stepId).map((s) => {
                const dep = step.depends_on.includes(s.id);
                const rel = step.releases.includes(s.id);
                return (
                  <tr key={s.id} className="border-t">
                    <td className="px-3 py-1.5">{label(s)}</td>
                    <td className="text-center"><input type="checkbox" className="accent-primary w-4 h-4" checked={dep} disabled={rel} onChange={() => toggle(s.id, "depends_on")} /></td>
                    <td className="text-center"><input type="checkbox" className="accent-primary w-4 h-4" checked={rel} disabled={dep} onChange={() => toggle(s.id, "releases")} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="accent-primary w-4 h-4" checked={step.is_check_point} onChange={(e) => setCheckPoint(e.target.checked)} />
          Check point
        </label>
        <DialogFooter><Button onClick={onClose}>Done</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------- task template edit ----------

const EMPTY_TEMPLATE: TemplateForm = {
  phase: "ordering", title_pt: "", title_en: "", department: "", station: null, duration_hours: 0,
  machine_model: null, machine_duration_hours: null, subtasks: [],
};

/** Edit an existing template (template set) or create one (template null). Apply keeps it in the draft. */
function TemplateDialog({ template, isNew, data, lang, onClose, onApply }: {
  template: EditorTemplate | null; isNew: boolean; data: EditorData; lang: "pt" | "en";
  onClose: () => void; onApply: (form: TemplateForm) => void;
}) {
  const [form, setForm] = useState<TemplateForm>(template ? {
    phase: template.phase, title_pt: template.title_pt, title_en: template.title_en, department: template.department,
    station: template.station, duration_hours: template.duration_hours, machine_model: template.machine_model,
    machine_duration_hours: template.machine_duration_hours, subtasks: template.subtasks.map((s) => ({ ...s })),
  } : EMPTY_TEMPLATE);
  const [impact, setImpact] = useState<{ products: string[]; orderTasks: number } | null>(null);
  const set = <K extends keyof TemplateForm>(k: K, v: TemplateForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const setSub = (i: number, patch: Partial<EditorSubtask>) =>
    set("subtasks", form.subtasks.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const moveSub = (i: number, d: -1 | 1) => {
    const list = [...form.subtasks];
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    set("subtasks", list);
  };

  useEffect(() => {
    if (!template || isNew) return;
    taskTemplateImpact(template.id).then((r) => { if (r.ok) setImpact(r.data); });
  }, [template, isNew]);

  const stations = data.stations.filter((s) => !s.phase || s.phase === form.phase);

  const apply = () => {
    if (!form.title_pt.trim() || !form.title_en.trim()) return toast.error("Please fill in the Portuguese and English titles.");
    if (!form.department) return toast.error("Please choose the department.");
    if (form.subtasks.some((s) => !s.title_pt.trim() || !s.title_en.trim())) return toast.error("Every subtask needs a Portuguese and an English title.");
    onApply(form);
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-base">{template ? `Edit task: ${titleOf(template, lang)}` : "New task"}</DialogTitle>
        </DialogHeader>

        {!isNew && template && <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 flex gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-medium">This changes the task everywhere it&apos;s used.</p>
            {impact ? (
              <p className="text-xs mt-1">
                {impact.products.length ? <>Products: {impact.products.join(", ")}.</> : "No products use it."}{" "}
                Open orders: {impact.orderTasks} task{impact.orderTasks === 1 ? "" : "s"} not started yet will change too.
                Tasks already started or finished keep what they have.
              </p>
            ) : <p className="text-xs mt-1 flex items-center gap-1"><Loader2 className="w-3 h-3 animate-spin" />Checking products and orders…</p>}
          </div>
        </div>}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Title (Portuguese)"><Input value={form.title_pt} onChange={(e) => set("title_pt", e.target.value)} /></Field>
          <Field label="Title (English)"><Input value={form.title_en} onChange={(e) => set("title_en", e.target.value)} /></Field>
          <Field label="Phase">
            <Select value={form.phase} onValueChange={(v) => set("phase", v as Phase)}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{PHASES.map((p) => <SelectItem key={p} value={p}>{PHASE_STYLE[p].label}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field label="Department">
            <Select value={form.department} onValueChange={(v) => set("department", v)}>
              <SelectTrigger className="w-full"><SelectValue placeholder="Select department" /></SelectTrigger>
              <SelectContent>{data.departments.map((d) => <SelectItem key={d} value={d} className="capitalize">{d}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field label="Station">
            <Select value={form.station ?? NONE} onValueChange={(v) => set("station", v === NONE ? null : v)}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>No station</SelectItem>
                {stations.map((s) => <SelectItem key={s.name} value={s.name}>{s.name}</SelectItem>)}
                {form.station && !stations.some((s) => s.name === form.station) && <SelectItem value={form.station}>{form.station}</SelectItem>}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Staff hours">
            <Input type="number" min={0} step="0.25" value={form.duration_hours} onChange={(e) => set("duration_hours", Number(e.target.value))} />
          </Field>
          <Field label="Machine">
            <Select value={form.machine_model ?? NONE} onValueChange={(v) => set("machine_model", v === NONE ? null : v)}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>No machine</SelectItem>
                {data.machineModels.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                {form.machine_model && !data.machineModels.includes(form.machine_model) && <SelectItem value={form.machine_model}>{form.machine_model}</SelectItem>}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Machine hours">
            <Input type="number" min={0} step="0.25" disabled={!form.machine_model} value={form.machine_duration_hours ?? 0}
              onChange={(e) => set("machine_duration_hours", Number(e.target.value))} />
          </Field>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label className="text-xs">Subtasks</Label>
            <Button type="button" size="sm" variant="outline" className="h-7 text-xs"
              onClick={() => set("subtasks", [...form.subtasks, { id: null, title_pt: "", title_en: "", has_input: false, input_label: "", is_input_required: false }])}>
              <Plus className="w-3.5 h-3.5 mr-1" />Add subtask
            </Button>
          </div>
          {form.subtasks.length === 0 && <p className="text-xs text-muted-foreground">No subtasks.</p>}
          {form.subtasks.map((s, i) => (
            <div key={s.id ?? `new-${i}`} className="rounded-lg border p-2 space-y-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-muted-foreground w-5 text-center">{i + 1}</span>
                <Input className="h-8 text-sm" placeholder="Portuguese" value={s.title_pt} onChange={(e) => setSub(i, { title_pt: e.target.value })} />
                <Input className="h-8 text-sm" placeholder="English" value={s.title_en} onChange={(e) => setSub(i, { title_en: e.target.value })} />
                <Button type="button" size="icon" variant="ghost" className="h-7 w-7 shrink-0" disabled={i === 0} onClick={() => moveSub(i, -1)}><ArrowUp className="w-3.5 h-3.5" /></Button>
                <Button type="button" size="icon" variant="ghost" className="h-7 w-7 shrink-0" disabled={i === form.subtasks.length - 1} onClick={() => moveSub(i, 1)}><ArrowDown className="w-3.5 h-3.5" /></Button>
                <Button type="button" size="icon" variant="ghost" className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive"
                  onClick={() => set("subtasks", form.subtasks.filter((_, j) => j !== i))}><Trash2 className="w-3.5 h-3.5" /></Button>
              </div>
              <div className="flex items-center gap-3 pl-7 text-xs">
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" className="accent-primary" checked={s.has_input} onChange={(e) => setSub(i, { has_input: e.target.checked })} />Has input
                </label>
                {s.has_input && (
                  <>
                    <Input className="h-7 text-xs max-w-56" placeholder="Input label" value={s.input_label} onChange={(e) => setSub(i, { input_label: e.target.value })} />
                    <label className="flex items-center gap-1.5">
                      <input type="checkbox" className="accent-primary" checked={s.is_input_required} onChange={(e) => setSub(i, { is_input_required: e.target.checked })} />Required
                    </label>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>

        <p className="text-xs text-muted-foreground">Nothing is stored yet: the task is saved with the timeline&apos;s Save button.</p>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={apply}>{template ? "Apply changes" : "Add task"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="space-y-1.5"><Label className="text-xs">{label}</Label>{children}</div>;
}
