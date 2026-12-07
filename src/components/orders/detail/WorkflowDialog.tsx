"use client";

/* Task workflow graph: ported from Base44 components/orders/OrderTasksWorkflow.jsx (same layout). */
import { useMemo } from "react";
import { Check, CircleDashed, LoaderCircle, Network, Pause, Play } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { TaskView } from "./types";
import { titleOf } from "./shared";

type N = { id: string; title: string; releases: string[] };
type E = { from: string; to: string; multi?: boolean; channelX?: number };

const PHASE_CLASSES: Record<string, string> = {
  ordering: "bg-blue-50 text-[#215F9A] border-blue-300",
  designing: "bg-[#E7F7E1] text-[#3B7D23] border-[#9ED08A]",
  production: "bg-[#E8F2F4] text-[#417D87] border-[#8DC0C9]",
  delivery: "bg-purple-50 text-[#7030A0] border-purple-300",
  closing: "bg-[#FDF3ED] text-amber-700 border-[#E19E71]",
};
const DEFAULT_PHASE = "bg-background text-foreground border-border";

const NODE_W = 232;
const NODE_H = 80;
const GAP_X = 30;
const GAP_Y = 96;
const CHANNEL_PAD = 6;
const CHANNEL_R = 10;

export function WorkflowDialog({ open, onOpenChange, tasks, lote, lang }: {
  open: boolean; onOpenChange: (v: boolean) => void; tasks: TaskView[]; lote: string; lang: "pt" | "en";
}) {
  const base = useMemo(() => tasks.filter((t) => t.repetition_count === 0), [tasks]);
  const graph = useMemo(() => buildGraph(base.map((t) => ({ id: t.id, title: titleOf(t, lang), releases: t.releases }))), [base, lang]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-6xl w-full max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Network className="w-4 h-4 text-primary" />Tasks Workflow — {lote}</DialogTitle>
        </DialogHeader>
        <div className="flex items-center gap-5 text-xs pb-1 flex-wrap text-muted-foreground">
          {([[CircleDashed, "Not started"], [LoaderCircle, "Pending"], [Play, "In progress"], [Pause, "Paused"], [Check, "Completed"]] as const).map(([I, l]) => (
            <span key={l} className="flex items-center gap-1.5"><I className="w-3.5 h-3.5" />{l}</span>
          ))}
        </div>
        <div className="overflow-auto flex-1 rounded-lg border bg-muted/40 p-6">
          {base.length === 0 ? <p className="text-sm text-center py-8 text-muted-foreground">No tasks to display.</p> : (
            <div className="relative" style={{ width: graph.width, height: graph.height }}>
              <svg width={graph.width} height={graph.height} className="absolute inset-0 pointer-events-none" style={{ overflow: "visible" }}>
                <defs>
                  <marker id="wf-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M0,0 L10,5 L0,10 z" className="fill-muted-foreground" />
                  </marker>
                </defs>
                {graph.edges.map((e, i) => {
                  const a = graph.nodes[e.from], b = graph.nodes[e.to];
                  const x1 = a.x + NODE_W / 2, y1 = a.y + NODE_H, x2 = b.x + NODE_W / 2, y2 = b.y;
                  const d = e.multi ? channelPath(x1, y1, x2, y2, e.channelX ?? x1) : elbow(x1, y1, x2, y2);
                  return <path key={i} d={d} fill="none" className="stroke-muted-foreground" strokeWidth={1.5} strokeOpacity={0.8} markerEnd="url(#wf-arrow)" />;
                })}
              </svg>
              {base.map((t) => {
                const pos = graph.nodes[t.id];
                if (!pos) return null;
                const Icon = t.status === "completed" ? Check : t.status === "pending" ? LoaderCircle : t.status === "in_progress" ? Play : t.status === "paused" ? Pause : CircleDashed;
                return (
                  <div key={t.id} title={titleOf(t, lang)} style={{ left: pos.x, top: pos.y }}
                    className={`absolute rounded-md border flex items-center gap-2.5 px-3 shadow-sm hover:shadow-md min-h-[80px] w-[232px] py-2 ${PHASE_CLASSES[t.phase ?? ""] ?? DEFAULT_PHASE}`}>
                    <Icon className="w-4 h-4 shrink-0" />
                    <div className="min-w-0 flex-1 text-[13px] font-medium leading-tight break-words">{titleOf(t, lang) || "Untitled"}</div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ---- Layout ---------------------------------------------------------------

// Short (adjacent-layer) connector: rounded elbow routed through the empty
// gap band between the two layers, so it never crosses a node.
function elbow(x1: number, y1: number, x2: number, y2: number) {
  if (Math.abs(x2 - x1) < 1) return `M ${x1} ${y1} L ${x2} ${y2}`;
  const midY = y1 + (y2 - y1) / 2;
  const r = Math.max(2, Math.min(14, Math.abs(x2 - x1) / 2, Math.abs(midY - y1) - 1, Math.abs(y2 - midY) - 1));
  const dir = x2 > x1 ? 1 : -1;
  return `M ${x1} ${y1}
    L ${x1} ${midY - r}
    Q ${x1} ${midY} ${x1 + r * dir} ${midY}
    L ${x2 - r * dir} ${midY}
    Q ${x2} ${midY} ${x2} ${midY + r}
    L ${x2} ${y2}`;
}

// Long (multi-layer) connector: drops into the source gap, runs across to a
// free vertical channel that threads between the intermediate-layer nodes,
// descends through it, then comes back in through the target gap. Rounded
// corners match the short elbow style, and the channel stays within the
// diagram width so arrows hug the tasks instead of shooting off to the side.
function channelPath(x1: number, y1: number, x2: number, y2: number, cx: number) {
  const drop = 16;
  const ys = y1 + drop;
  const yt = y2 - drop;
  const span = Math.max(0, yt - ys);
  const r = Math.max(2, Math.min(CHANNEL_R, drop, span / 2));

  // Channel at source column: straight down then single jog at the target gap.
  if (Math.abs(cx - x1) < 1) {
    const d = x2 > x1 ? 1 : -1;
    const rr = Math.min(r, Math.abs(x2 - x1) / 2);
    return `M ${x1} ${y1}
      L ${x1} ${yt - rr}
      Q ${x1} ${yt} ${x1 + rr * d} ${yt}
      L ${x2 - rr * d} ${yt}
      Q ${x2} ${yt} ${x2} ${yt + rr}
      L ${x2} ${y2}`;
  }

  // Channel at target column: single jog at the source gap then straight down.
  if (Math.abs(cx - x2) < 1) {
    const d = x2 > x1 ? 1 : -1;
    const rr = Math.min(r, Math.abs(x2 - x1) / 2);
    return `M ${x1} ${y1}
      L ${x1} ${ys - rr}
      Q ${x1} ${ys} ${x1 + rr * d} ${ys}
      L ${x2 - rr * d} ${ys}
      Q ${x2} ${ys} ${x2} ${ys + rr}
      L ${x2} ${y2}`;
  }

  // Middle channel: full S-path through the channel with clamped radii.
  const r1 = Math.min(r, Math.abs(cx - x1) / 2);
  const r2 = Math.min(r, Math.abs(cx - x2) / 2);
  const d1 = cx > x1 ? 1 : -1;
  const d2 = x2 > cx ? 1 : -1;
  return `M ${x1} ${y1}
    L ${x1} ${ys - r1}
    Q ${x1} ${ys} ${x1 + r1 * d1} ${ys}
    L ${cx - r1 * d1} ${ys}
    Q ${cx} ${ys} ${cx} ${ys + r1}
    L ${cx} ${yt - r2}
    Q ${cx} ${yt} ${cx + r2 * d2} ${yt}
    L ${x2 - r2 * d2} ${yt}
    Q ${x2} ${yt} ${x2} ${yt + r2}
    L ${x2} ${y2}`;
}

// Find an x position whose vertical line is clear of every node in the
// intermediate layers (fromL+1 .. toL-1), nearest to preferX so the connector
// stays close to its endpoints. Falls back to a right gutter only if the
// whole span is blocked.
function findChannel(layers: N[][], nodes: Record<string, { x: number; y: number }>, fromL: number, toL: number, preferX: number, maxRight: number) {
  const occ: number[][] = [];
  for (let l = fromL + 1; l <= toL - 1; l++) {
    (layers[l] || []).forEach((t) => {
      const x = nodes[t.id].x;
      occ.push([x - CHANNEL_PAD, x + NODE_W + CHANNEL_PAD]);
    });
  }
  if (!occ.length) return Math.max(CHANNEL_PAD, Math.min(preferX, maxRight - CHANNEL_PAD));

  occ.sort((a, b) => a[0] - b[0]);
  const merged: number[][] = [];
  for (const r of occ) {
    if (!merged.length || r[0] > merged[merged.length - 1][1]) merged.push([r[0], r[1]]);
    else merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], r[1]);
  }

  const lo = CHANNEL_PAD;
  const hi = maxRight - CHANNEL_PAD;
  const free: number[][] = [];
  let cur = lo;
  for (const r of merged) {
    if (r[0] > cur) free.push([cur, Math.min(r[0], hi)]);
    cur = Math.max(cur, r[1]);
    if (cur >= hi) break;
  }
  if (cur < hi) free.push([cur, hi]);

  if (!free.length) return maxRight + 28; // fallback: right gutter (expands width)

  let best = free[0][0], bestDist = Infinity;
  for (const [a, b] of free) {
    const cx = Math.max(a, Math.min(preferX, b));
    const d = Math.abs(cx - preferX);
    if (d < bestDist) { bestDist = d; best = cx; }
  }
  return best;
}

// Order nodes within each layer using the barycenter heuristic so that
// connected nodes sit close together horizontally, minimising edge crossings.
function orderLayers(layers: N[][], layer: Record<string, number>, incoming: Record<string, string[]>, outgoing: Record<string, string[]>) {
  const ordered = layers.map((col) => [...col]);
  ordered[0]?.sort((a, b) => (a.title || "").localeCompare(b.title || ""));

  const barycenter = (id: string, dir: "up" | "down") => {
    const neighbours = dir === "up" ? incoming[id] : outgoing[id];
    let sum = 0, n = 0;
    for (const nid of neighbours) {
      const l = layer[nid] || 0;
      const idx = ordered[l].findIndex((t) => t.id === nid);
      if (idx >= 0) { sum += idx; n++; }
    }
    return n ? sum / n : null;
  };

  const sweep = (dir: "up" | "down", bottomUp: boolean) => {
    const indices = ordered.map((_, i) => i);
    if (bottomUp) indices.reverse();
    for (const l of indices) {
      ordered[l].sort((a, b) => {
        const ba = barycenter(a.id, dir) ?? Infinity;
        const bb = barycenter(b.id, dir) ?? Infinity;
        return ba - bb || (a.title || "").localeCompare(b.title || "");
      });
    }
  };

  sweep("up", false);    // downward: place by predecessors
  sweep("down", true);  // upward: place by successors
  sweep("up", false);    // downward again to settle
  return ordered;
}

function buildGraph(orderTasks: N[]) {
  const ids = new Set(orderTasks.map((t) => t.id));
  const edgeSet = new Set<string>();
  const edges: E[] = [];
  orderTasks.forEach((t) => {
    (t.releases || []).forEach((to) => {
      if (ids.has(to) && to !== t.id) {
        const key = t.id + "->" + to;
        if (!edgeSet.has(key)) { edgeSet.add(key); edges.push({ from: t.id, to }); }
      }
    });
  });

  const incoming: Record<string, string[]> = {};
  const outgoing: Record<string, string[]> = {};
  orderTasks.forEach((t) => { incoming[t.id] = []; outgoing[t.id] = []; });
  edges.forEach((e) => { outgoing[e.from].push(e.to); incoming[e.to].push(e.from); });

  // Longest-path layering, so a junction always sits below every task it depends on
  const layer: Record<string, number> = {};
  const remaining = new Set(orderTasks.map((t) => t.id));
  let guard = 0;
  while (remaining.size && guard++ < orderTasks.length * 4) {
    let progressed = false;
    [...remaining].forEach((id) => {
      const ready = incoming[id].every((p) => layer[p] !== undefined && !remaining.has(p));
      if (ready) {
        layer[id] = incoming[id].length ? Math.max(...incoming[id].map((p) => layer[p])) + 1 : 0;
        remaining.delete(id);
        progressed = true;
      }
    });
    if (!progressed) {
      [...remaining].forEach((id) => { layer[id] = orderTasks.length; });
      break;
    }
  }

  const maxLayer = Math.max(0, ...Object.values(layer));
  const layerArr: N[][] = Array.from({ length: maxLayer + 1 }, () => []);
  orderTasks.forEach((t) => layerArr[layer[t.id] || 0].push(t));

  const layers = orderLayers(layerArr, layer, incoming, outgoing);

  const nodes: Record<string, { x: number; y: number }> = {};
  const stepIndex: Record<string, number> = {};
  let step = 1;
  let maxRight = 0;
  layers.forEach((col, l) => {
    col.forEach((t, i) => {
      const x = i * (NODE_W + GAP_X);
      nodes[t.id] = { x, y: l * (NODE_H + GAP_Y) };
      stepIndex[t.id] = step++;
      maxRight = Math.max(maxRight, x + NODE_W);
    });
  });

  layers.forEach((col) => {
    const colWidth = col.length * NODE_W + Math.max(0, col.length - 1) * GAP_X;
    const offsetX = Math.max(0, (maxRight - colWidth) / 2);
    col.forEach((t, i) => { nodes[t.id].x = offsetX + i * (NODE_W + GAP_X); });
  });

  // Multi-layer edges route through a free vertical channel between the
  // intermediate-layer nodes so they bypass them without leaving the diagram.
  let extraWidth = 0;
  edges.forEach((e) => {
    const span = layer[e.to] - layer[e.from];
    if (span > 1) {
      e.multi = true;
      const x1 = nodes[e.from].x + NODE_W / 2;
      const x2 = nodes[e.to].x + NODE_W / 2;
      // Prefer source or target column when free — produces a single-turn
      // L-path instead of an S-curve through a middle channel (zigzag).
      const cx1 = findChannel(layers, nodes, layer[e.from], layer[e.to], x1, maxRight);
      const cx2 = findChannel(layers, nodes, layer[e.from], layer[e.to], x2, maxRight);
      e.channelX = Math.abs(cx1 - x1) <= Math.abs(cx2 - x2) ? cx1 : cx2;
      extraWidth = Math.max(extraWidth, e.channelX - maxRight + 16);
    } else {
      e.multi = false;
    }
  });

  const width = maxRight + Math.max(0, extraWidth);
  const height = (maxLayer + 1) * (NODE_H + GAP_Y) - GAP_Y;

  return { nodes, edges, width, height, stepIndex };
}