"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  CalendarDays, Check, ChevronLeft, ChevronRight, Eye, EyeOff, List, LockKeyhole, PartyPopper, Plus, Save,
  Search, UserMinus, UserSearch, X, type LucideIcon,
} from "lucide-react";
import {
  addDays, addMonths, endOfMonth, endOfWeek, format, isSameDay, isSameMonth, isWeekend, parseISO,
  startOfMonth, startOfWeek, subMonths,
} from "date-fns";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { addCalendarEvents } from "@/lib/actions/calendar";

export type CalendarEvent = {
  id: string; date: string; type: string; description: string | null; userId: string | null; userName: string | null;
};
export type StaffMember = { id: string; name: string };
type EventType = "national_holiday" | "closed" | "personal";

const EVENT_TYPES: Record<EventType, { label: string; badge: string; icon: LucideIcon; text: string }> = {
  national_holiday: { label: "Holiday", badge: "bg-amber-100 text-amber-800 border-amber-200", icon: PartyPopper, text: "text-amber-800" },
  closed: { label: "Closed", badge: "bg-red-100 text-red-700 border-red-200", icon: LockKeyhole, text: "text-red-700" },
  personal: { label: "Vacation", badge: "bg-orange-100 text-orange-700 border-orange-200", icon: UserMinus, text: "text-orange-700" },
};

/** Whose vacations are shown: only mine (default, as before), everyone, or one person. */
type VacationFilter = { kind: "me" } | { kind: "all" } | { kind: "user"; id: string; name: string };

const monthGrid = (month: Date) => {
  const days: Date[] = [];
  for (let d = startOfWeek(startOfMonth(month), { weekStartsOn: 1 }); d <= endOfWeek(endOfMonth(month), { weekStartsOn: 1 }); d = addDays(d, 1)) days.push(d);
  return days;
};

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export function CalendarView({ me, events, staff }: { me: StaffMember; events: CalendarEvent[]; staff: StaffMember[] }) {
  const router = useRouter();
  const [addEvent, setAddEvent] = useState<EventType | null>(null);
  const [selectedDays, setSelectedDays] = useState<Set<string>>(new Set());
  const [menuOpen, setMenuOpen] = useState(false);
  const [saving, start] = useTransition();
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const cancel = () => { setSelectedDays(new Set()); setAddEvent(null); };

  const save = () => {
    if (!addEvent || selectedDays.size === 0) return;
    start(async () => {
      const r = await addCalendarEvents({ type: addEvent, dates: [...selectedDays] });
      if (r.ok) {
        toast.success(r.data.skipped ? `${r.data.added} day(s) added, ${r.data.skipped} already existed` : "Event(s) created!");
        cancel();
        router.refresh();
      } else toast.error(r.error);
    });
  };

  return (
    <div className="p-6 md:p-8 max-w-7xl mx-auto space-y-6">
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
        className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold flex items-center gap-3">
            <CalendarDays className="w-8 h-8 text-primary" /> Calendar
          </h1>
          <p className="text-muted-foreground mt-1">Manage the worktime calendar</p>
        </div>

        <div className="relative inline-flex gap-2" ref={menuRef}>
          {addEvent ? (
            <>
              <Button variant="outline" className="gap-2" onClick={cancel} disabled={saving}><X className="w-4 h-4" /> Cancel</Button>
              <Button className="gap-2" onClick={save} disabled={saving || selectedDays.size === 0}>
                <Save className="w-4 h-4" /> {saving ? "Saving..." : "Save Dates"}
              </Button>
            </>
          ) : (
            <Button className="gap-2" onClick={() => setMenuOpen(true)}><Plus className="w-4 h-4" /> Add Event</Button>
          )}

          {menuOpen && (
            <div className="absolute top-full right-0 z-50 mt-2 w-fit whitespace-nowrap bg-primary/10 rounded-lg border p-3 space-y-1 text-xs">
              {([["personal", "Add vacation day(s)"], ["national_holiday", "Add holiday day(s)"], ["closed", "Add closed day(s)"]] as const).map(([type, label]) => (
                <Button key={type} variant="outline" className="flex gap-1.5 text-xs w-44"
                  onClick={() => { setAddEvent(type); setMenuOpen(false); }}>
                  {label}
                </Button>
              ))}
            </div>
          )}
        </div>
      </motion.div>

      <CompanyCalendar me={me} staff={staff} events={events} addEvent={addEvent}
        selectedDays={selectedDays} setSelectedDays={setSelectedDays} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Calendar                                                            */
/* ------------------------------------------------------------------ */

function CompanyCalendar({ me, staff, events, addEvent, selectedDays, setSelectedDays }: {
  me: StaffMember;
  staff: StaffMember[];
  events: CalendarEvent[];
  addEvent: EventType | null;
  selectedDays: Set<string>;
  setSelectedDays: React.Dispatch<React.SetStateAction<Set<string>>>;
}) {
  const [viewMode, setViewMode] = useState<"month" | "year">("month");
  const [currentMonth, setCurrentMonth] = useState(() => new Date());
  const [visible, setVisible] = useState<Record<EventType, boolean>>({ national_holiday: true, closed: true, personal: true });
  const [openList, setOpenList] = useState<EventType | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [vacationFilter, setVacationFilter] = useState<VacationFilter>({ kind: "me" });
  const legendRef = useRef<HTMLDivElement>(null);
  const today = new Date();

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (legendRef.current && !legendRef.current.contains(e.target as Node)) { setOpenList(null); setSearchOpen(false); }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  // While adding vacation days you always see your own, so you don't pick a day twice
  const filter: VacationFilter = addEvent === "personal" ? { kind: "me" } : vacationFilter;
  const vacationMatches = (e: CalendarEvent) =>
    filter.kind === "all" ? true : filter.kind === "me" ? e.userId === me.id : e.userId === filter.id;

  const vacations = useMemo(() => events.filter((e) => e.type === "personal" && vacationMatches(e)),
    [events, filter.kind, filter.kind === "user" ? filter.id : ""]); // eslint-disable-line react-hooks/exhaustive-deps

  const byDate = useMemo(() => {
    const m = new Map<string, { holiday?: CalendarEvent; closed?: CalendarEvent; vacations: CalendarEvent[] }>();
    const get = (d: string) => { let v = m.get(d); if (!v) { v = { vacations: [] }; m.set(d, v); } return v; };
    for (const e of events) {
      if (e.type === "national_holiday") get(e.date).holiday ??= e;
      else if (e.type === "closed") get(e.date).closed ??= e;
    }
    for (const e of vacations) get(e.date).vacations.push(e);
    return m;
  }, [events, vacations]);

  const lists: Record<EventType, CalendarEvent[]> = {
    national_holiday: events.filter((e) => e.type === "national_holiday"),
    closed: events.filter((e) => e.type === "closed"),
    personal: vacations,
  };

  // Days already taken for the event being added (can't be picked again)
  const isBlocked = (dateKey: string) =>
    !!addEvent && events.some((e) => e.date === dateKey && e.type === addEvent && (addEvent !== "personal" || e.userId === me.id));

  const toggleDay = (dateKey: string) =>
    setSelectedDays((prev) => { const next = new Set(prev); if (next.has(dateKey)) next.delete(dateKey); else next.add(dateKey); return next; });

  const filterLabel = filter.kind === "all" ? "Everyone" : filter.kind === "me" ? "Only me" : filter.name;

  return (
    <div className="space-y-4">
      {/* Legend */}
      <div className="flex flex-wrap items-center gap-3" ref={legendRef}>
        {(Object.keys(EVENT_TYPES) as EventType[]).map((key) => {
          const t = EVENT_TYPES[key];
          return (
            <span key={key} className={`relative flex items-center gap-1.5 text-xs px-2 py-0.5 rounded border font-medium ${t.badge}`}>
              {t.label}
              {key === "personal" && <span className="font-normal opacity-80">· {filterLabel}</span>}

              <button className="hover:opacity-70 transition" title="Show/Hide"
                onClick={() => setVisible((v) => ({ ...v, [key]: !v[key] }))}>
                {visible[key] ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
              </button>

              <button className="hover:opacity-70 transition" title="List of days"
                onClick={() => { setSearchOpen(false); setOpenList(openList === key ? null : key); }}>
                <List className="w-3 h-3" />
              </button>

              {key === "personal" && (
                <button className="hover:opacity-70 transition disabled:opacity-40" title="Search by employee"
                  disabled={addEvent === "personal"}
                  onClick={() => { setOpenList(null); setSearchOpen((v) => !v); }}>
                  <UserSearch className="w-3 h-3" />
                </button>
              )}

              {openList === key && (
                <div className={`absolute top-full left-0 z-50 mt-2 w-fit max-h-80 overflow-y-auto whitespace-nowrap rounded-lg border ${t.badge} p-3 space-y-1 text-sm`}>
                  <div className="font-semibold mb-2">
                    {t.label} Days{key === "personal" && ` · ${filterLabel}`} <span>({lists[key].length})</span>
                  </div>
                  {lists[key].length === 0 && <div className="text-xs text-foreground/70">No days.</div>}
                  {lists[key].map((item) => (
                    <div key={item.id} className="flex gap-1.5 text-xs text-foreground font-medium">
                      <span>{format(parseISO(item.date), "dd/MM/yyyy")}</span>
                      {item.description && <span>- {item.description}</span>}
                      {item.userName && <span>{item.userName}</span>}
                    </div>
                  ))}
                </div>
              )}

              {key === "personal" && searchOpen && (
                <VacationSearch me={me} staff={staff} events={events} current={filter}
                  onPick={(f) => { setVacationFilter(f); setSearchOpen(false); setVisible((v) => ({ ...v, personal: true })); }} />
              )}
            </span>
          );
        })}

        {/* View mode switcher */}
        <div className="ml-auto flex items-center gap-0.5 rounded-lg border border-border bg-muted/40 p-0.5">
          {(["month", "year"] as const).map((m) => (
            <button key={m} onClick={() => setViewMode(m)}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                viewMode === m ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>
              {m === "month" ? "Monthly" : "Annual"}
            </button>
          ))}
        </div>
      </div>

      {viewMode === "month" ? (
        <>
          <div className="flex items-center justify-between">
            <button onClick={() => setCurrentMonth(subMonths(currentMonth, 1))} className="p-1.5 rounded-md hover:bg-muted transition-colors">
              <ChevronLeft className="w-4 h-4" />
            </button>
            <h2 className="text-lg font-semibold">{format(currentMonth, "MMMM yyyy")}</h2>
            <button onClick={() => setCurrentMonth(addMonths(currentMonth, 1))} className="p-1.5 rounded-md hover:bg-muted transition-colors">
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="rounded-xl border border-border overflow-hidden">
            <div className="grid grid-cols-7 bg-muted/50">
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
                <div key={d} className="text-center text-xs font-semibold text-muted-foreground py-2 border-b border-r border-border last:border-r-0">{d}</div>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {monthGrid(currentMonth).map((day) => {
                const dateKey = format(day, "yyyy-MM-dd");
                const info = byDate.get(dateKey);
                const holiday = visible.national_holiday ? info?.holiday : undefined;
                const closed = visible.closed ? info?.closed : undefined;
                const vac = visible.personal ? (info?.vacations ?? []) : [];
                const inMonth = isSameMonth(day, currentMonth);
                const activeType: EventType | null = holiday ? "national_holiday" : closed ? "closed" : vac.length ? "personal" : null;
                const Icon = activeType ? EVENT_TYPES[activeType].icon : null;

                let cls = "bg-background";
                if (!inMonth) cls = "bg-muted/30 text-muted-foreground";
                else if (holiday) cls = "bg-amber-100";
                else if (closed) cls = "bg-red-100";
                else if (isWeekend(day)) cls = "bg-primary/10";
                else if (vac.length) cls = "bg-orange-100";

                const blocked = isBlocked(dateKey);
                return (
                  <div key={dateKey} className={`relative h-24 p-2 border-r border-b border-border [&:nth-child(7n)]:border-r-0 flex flex-col justify-start ${cls}`}>
                    <div className="flex items-center justify-between">
                      <div className={`text-sm font-medium w-6 h-6 flex items-center justify-center rounded-full ${isSameDay(day, today) ? "bg-primary text-white" : ""}`}>
                        {format(day, "d")}
                      </div>
                      {Icon && !addEvent && <Icon className={`w-3.5 h-3.5 ${inMonth ? EVENT_TYPES[activeType!].text : "text-muted-foreground"}`} />}
                    </div>

                    {addEvent && (
                      <div className="absolute top-1 right-1">
                        <input type="checkbox" checked={blocked || selectedDays.has(dateKey)} disabled={blocked}
                          onChange={() => toggleDay(dateKey)} className="w-3.5 h-3.5 accent-primary cursor-pointer" />
                      </div>
                    )}

                    <div className="mt-1 space-y-0.5 overflow-hidden text-[10px] leading-tight">
                      {holiday?.description && <div className="truncate">{holiday.description}</div>}
                      {vac.slice(0, 2).map((v) => <div key={v.id} className="truncate">{v.userName}</div>)}
                      {vac.length > 2 && <div className="text-muted-foreground" title={vac.map((v) => v.userName).join(", ")}>+{vac.length - 2} more</div>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      ) : (
        <YearView year={currentMonth.getFullYear()} byDate={byDate} visible={visible} />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Search by employee (the button that did nothing before)             */
/* ------------------------------------------------------------------ */

function VacationSearch({ me, staff, events, current, onPick }: {
  me: StaffMember; staff: StaffMember[]; events: CalendarEvent[]; current: VacationFilter; onPick: (f: VacationFilter) => void;
}) {
  const [query, setQuery] = useState("");
  const counts = useMemo(() => {
    const c = new Map<string, number>();
    for (const e of events) if (e.type === "personal" && e.userId) c.set(e.userId, (c.get(e.userId) ?? 0) + 1);
    return c;
  }, [events]);
  const total = [...counts.values()].reduce((a, b) => a + b, 0);

  const q = query.trim().toLowerCase();
  const people = staff
    .filter((s) => s.id !== me.id && (!q || s.name.toLowerCase().includes(q)))
    .sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) || a.name.localeCompare(b.name));

  const Row = ({ label, count, active, onClick }: { label: string; count: number; active: boolean; onClick: () => void }) => (
    <button onClick={onClick}
      className={`w-full flex items-center justify-between gap-3 px-2 py-1.5 rounded-md text-xs text-left transition-colors ${
        active ? "bg-orange-100 text-orange-800" : "text-foreground hover:bg-muted"}`}>
      <span className="truncate">{label}</span>
      <span className="flex items-center gap-1 text-muted-foreground flex-shrink-0">
        {count} day{count === 1 ? "" : "s"}{active && <Check className="w-3 h-3 text-orange-700" />}
      </span>
    </button>
  );

  return (
    <div className="absolute top-full left-0 z-50 mt-2 w-64 rounded-lg border border-border bg-card shadow-lg p-2 space-y-1 font-normal">
      <div className="relative mb-1">
        <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search employee..."
          className="w-full h-8 pl-7 pr-2 rounded-md border border-input bg-transparent text-xs outline-none focus:border-ring" />
      </div>
      {!q && (
        <>
          <Row label="Only me" count={counts.get(me.id) ?? 0} active={current.kind === "me"} onClick={() => onPick({ kind: "me" })} />
          <Row label="Everyone" count={total} active={current.kind === "all"} onClick={() => onPick({ kind: "all" })} />
          <div className="border-t border-border my-1" />
        </>
      )}
      <div className="max-h-60 overflow-y-auto space-y-0.5">
        {people.length === 0 && <p className="text-xs text-muted-foreground px-2 py-1">No employee found.</p>}
        {people.map((p) => (
          <Row key={p.id} label={p.name} count={counts.get(p.id) ?? 0}
            active={current.kind === "user" && current.id === p.id}
            onClick={() => onPick({ kind: "user", id: p.id, name: p.name })} />
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Annual view                                                         */
/* ------------------------------------------------------------------ */

function YearView({ year, byDate, visible }: {
  year: number;
  byDate: Map<string, { holiday?: CalendarEvent; closed?: CalendarEvent; vacations: CalendarEvent[] }>;
  visible: Record<EventType, boolean>;
}) {
  const months = Array.from({ length: 12 }, (_, i) => new Date(year, i, 1));
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {months.map((month) => (
        <div key={month.toISOString()} className="border rounded-lg p-2">
          <div className="text-sm font-semibold mb-2 text-center">{format(month, "MMMM")}</div>
          <div className="grid grid-cols-7 text-[10px] text-center text-muted-foreground mb-1">
            {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <div key={i}>{d}</div>)}
          </div>
          <div className="grid grid-cols-7 text-[10px] gap-y-1">
            {monthGrid(month).map((day) => {
              const dateKey = format(day, "yyyy-MM-dd");
              const info = byDate.get(dateKey);
              let cls = "bg-background";
              if (visible.national_holiday && info?.holiday) cls = "bg-amber-100";
              else if (visible.closed && info?.closed) cls = "bg-red-100";
              else if (isWeekend(day)) cls = "bg-primary/10";
              else if (visible.personal && info?.vacations.length) cls = "bg-orange-100";
              const names = visible.personal ? info?.vacations.map((v) => v.userName).join(", ") : undefined;
              return (
                <div key={dateKey} title={isSameMonth(day, month) ? names || undefined : undefined}
                  className={`text-center rounded ${isSameMonth(day, month) ? cls : "text-muted-foreground/40"}`}>
                  {format(day, "d")}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
