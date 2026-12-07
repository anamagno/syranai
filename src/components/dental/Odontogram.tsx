"use client";

/* Ported from Base44 components/dental/Odontogram.jsx (same behaviour). */
import { useEffect, useState } from "react";

const UPPER = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
const LOWER = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];
const ALL_TEETH = [...UPPER, ...LOWER];

const FACIAL_AREAS = [
  "Maxilla (Upper jaw)", "Mandible (Lower jaw)",
  "Zygomatic L (Cheekbone)", "Zygomatic R (Cheekbone)",
  "Orbital L (Eye socket)", "Orbital R (Eye socket)",
  "Nasal bone", "Frontal bone",
  "Temporal L", "Temporal R",
  "Palatine", "Condyle L", "Condyle R"
];

const IMIOS_FACIAL_AREAS = [
  "Maxilla (Upper jaw)", "Mandible (Lower jaw)", "Mentum"
];

export { UPPER, LOWER, FACIAL_AREAS, IMIOS_FACIAL_AREAS };

const SELECTOR_OPTIONS = [
  { label: "All", value: "all" },
  { label: "Upper all", value: "upper_all" },
  { label: "Lower all", value: "lower_all" },
  { label: "Partial", value: "partial" }
];

const ODONTOGRAM_STYLES: Record<string, { selected: string; hover: string }> = {
  teeth: {
    selected: "bg-primary border-primary text-white shadow-md scale-110",
    hover: "hover:border-primary/60 hover:bg-primary/5",
  },
  implant: {
    selected: "bg-[#037980] border-[#037980] text-white shadow-md scale-110",
    hover: "hover:border-[#037980]/60 hover:bg-[#037980]/5",
  },
};

function getJaw(num: number): "upper" | "lower" | null {
  if (UPPER.includes(num)) return "upper";
  if (LOWER.includes(num)) return "lower";
  return null;
}

function ToothButton({ num, selected, onClick, clickable, dimmed, showTooltip, type = "teeth" }: {
  num: number; selected: boolean; onClick: (n: number) => void; clickable: boolean; dimmed: boolean; showTooltip: boolean; type?: "teeth" | "implant";
}) {
  const styles = ODONTOGRAM_STYLES[type] ?? ODONTOGRAM_STYLES.teeth;
  const toothColor = type === "implant" ? "[#037980]" : "primary";

  return (
    <div className="relative group">
      <button
        type="button"
        onClick={() => clickable && onClick(num)}
        className={`
          w-9 h-9 rounded-md border-2 text-xs font-bold transition-all duration-150
          ${selected
            ? styles.selected
            : dimmed
            ? "bg-gray-50 border-gray-200 text-gray-300 cursor-not-allowed"
            : "bg-white border-gray-300 text-gray-600"}
          ${clickable && !selected && !dimmed ? `hover:border-${toothColor}/60 hover:bg-${toothColor}/5 cursor-pointer` : ""}
          ${!clickable && !dimmed ? "cursor-default" : ""}
        `}>
        {num}
      </button>
      {showTooltip && (
        <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 z-10 pointer-events-none">
          <div className="bg-gray-800 text-white text-xs rounded px-2 py-1 whitespace-nowrap shadow-lg">
            {type === "implant" ? "Add another product"
              : "Create another partial"}
          </div>
          <div className="w-2 h-2 bg-gray-800 rotate-45 mx-auto -mt-1" />
        </div>
      )}
    </div>
  );
}

function ImplantPlacement({ selectedImplants = [], onImplantsChange, selectedTeeth = [], onTeethChange }: {
  selectedImplants?: number[]; onImplantsChange?: (v: number[]) => void; selectedTeeth?: number[]; onTeethChange?: (v: number[]) => void;
}) {
  // The jaw the user is currently placing implants in (the OTHER jaw gets locked/dimmed)
  const activeJaw = selectedImplants.length > 0 ? getJaw(selectedImplants[0]) : null;

  useEffect(() => {
    if (!activeJaw && selectedTeeth.length > 0) {
      onTeethChange?.([]);
    }
  }, [activeJaw]);


  const toggleImplant = (num: number) => {
    const jaw = getJaw(num);
    // If this tooth belongs to the locked jaw, allow toggling
    if (activeJaw && jaw !== activeJaw) return;

    const updated = selectedImplants.includes(num)
      ? selectedImplants.filter((t) => t !== num)
      : [...selectedImplants, num];

    onImplantsChange?.(updated);
  };

  const [hoveredTooth, setHoveredTooth] = useState<number | null>(null);
  
  const toggleTooth = (num: number) => {
    const jaw = getJaw(num); // jaw of the clicked tooth
    // Restoration teeth can only be picked from the active (implant) jaw
    if (activeJaw && jaw !== activeJaw) return;

    const updated = selectedTeeth.includes(num)
      ? selectedTeeth.filter((t) => t !== num)
      : [...selectedTeeth, num];

    onTeethChange?.(updated);
  };

  const renderRow = (row: number[], jaw: "upper" | "lower", type: "teeth" | "implant") => {
    const isImplantRow = type === "implant";
    const jawLocked = activeJaw && activeJaw !== jaw;

    return (
      <div className="space-y-2 flex-col flex items-center">
        <p className="text-xs text-center text-muted-foreground">
          {jaw === "upper" ? "Upper" : "Lower"}
        </p>

        <div className="flex gap-1 flex-wrap">
          {row.map((num) => {
            const selectedImplant = selectedImplants.includes(num);
            const selectedTooth = selectedTeeth.includes(num);
            const selected = isImplantRow ? selectedImplant : selectedTooth;
            const dimmed = jawLocked && !selected;
            const breaksContiguity = !isImplantRow && !selectedTooth && selectedTeeth.length > 0 && !isContiguous(selectedTeeth, num);

            return (
              <div key={num}
                onMouseEnter={() => setHoveredTooth(num)}
                onMouseLeave={() => setHoveredTooth(null)}
              >
                <ToothButton
                  key={num}
                  num={num}
                  selected={isImplantRow ? selectedImplant : selectedTooth}
                  onClick={isImplantRow ? toggleImplant : toggleTooth}
                  clickable={isImplantRow ? !dimmed : (!dimmed && !breaksContiguity)}
                  dimmed={!!dimmed}
                  showTooltip={isImplantRow ? false : (breaksContiguity && hoveredTooth === num)}
                  type={type}
                />
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3 select-none">
      <p className="text-sm text-foreground">
        1) Select the teeth where the <span className="font-semibold">implant(s)</span> will be placed:
      </p>
      {renderRow(UPPER, "upper", "implant")}
      <div className="border-t-2 border-dashed border-muted my-1" />
      {renderRow(LOWER, "lower", "implant")}

      {activeJaw &&
      <>
        <p className="text-sm text-foreground mt-8">
          2) Now select the teeth corresponding to the <span className="font-semibold">restoration area</span>:
        </p>
        {renderRow(activeJaw === "upper" ? UPPER : LOWER, activeJaw, "teeth")}
      </>
      }
    </div>
  );
}

function PartialSelector({ index, teeth, partials, onChange, singleJawMode }: {
  index: number; teeth: number[]; partials: number[][]; onChange: (v: number[]) => void; singleJawMode: boolean;
}) {
  const [hoveredTooth, setHoveredTooth] = useState<number | null>(null);

  const toggleTooth = (num: number) => {
    onChange(
      teeth.includes(num)
        ? teeth.filter((t) => t !== num)
        : [...teeth, num]
    );
  };

  const isUsedElsewhere = (num: number) => {
    return partials
      .slice(0, index)
      .some((p) => p.includes(num));
  };

  const lockedJaw = singleJawMode && teeth.length > 0 ? getJaw(teeth[0]) : null;

  const renderRow = (row: number[], jawLabel: "upper" | "lower") => {
    return row.map((num) => {
      const selected = teeth.includes(num);
      const usedElsewhere = isUsedElsewhere(num);
      const jawLocked = singleJawMode && lockedJaw && getJaw(num) !== lockedJaw;

      const teethInThisJaw = teeth.filter((t) => getJaw(t) === jawLabel);
      const needsNewSelector =
        !selected &&
        !usedElsewhere &&
        !jawLocked &&
        teethInThisJaw.length > 0 &&
        !isContiguous(teeth, num);

      const dimmed = usedElsewhere || jawLocked;

      return (
        <div
          key={num}
          onMouseEnter={() => setHoveredTooth(num)}
          onMouseLeave={() => setHoveredTooth(null)}>
          <ToothButton
            num={num}
            selected={selected}
            onClick={toggleTooth}
            clickable={!dimmed && !needsNewSelector}
            dimmed={!!dimmed}
            showTooltip={needsNewSelector && hoveredTooth === num} />
        </div>
      );
    });
  };

  return (
    <div className="flex-1 space-y-1 select-none">
      <p className="text-muted-foreground mb-2 pr-1 text-xs text-center">Select teeth</p>
      <div className="flex items-center gap-2">
        <span className="text-xs w-12 text-right shrink-0 text-muted-foreground">Upper</span>
        <div className="flex gap-1 flex-wrap">
          {renderRow(UPPER, "upper")}
        </div>
      </div>
      <div className="border-t-2 border-dashed border-muted ml-14 my-1" />
      <div className="flex items-center gap-2">
        <span className="text-xs w-12 text-right shrink-0 text-muted-foreground">Lower</span>
        <div className="flex gap-1 flex-wrap">
          {renderRow(LOWER, "lower")}
        </div>
      </div>
    </div>
  );
}

function isContiguous(selectedTeeth: number[], num: number) {
  const jaw = getJaw(num);
  const row = jaw === "upper" ? UPPER : LOWER;
  const selectedInRow = selectedTeeth.filter((t) => getJaw(t) === jaw);
  if (selectedInRow.length === 0) return true;

  const indices = selectedInRow.map((t) => row.indexOf(t));
  const targetIdx = row.indexOf(num);
  const min = Math.min(...indices);
  const max = Math.max(...indices);

  return targetIdx === min - 1 || targetIdx === max + 1;
}

function TeethOdontogram({ selectedTeeth, onTeethChange, onScopeChange, singleJawMode }: {
  selectedTeeth: number[]; onTeethChange: (v: number[]) => void; onScopeChange?: (scope: string, partials?: number[][]) => void; singleJawMode: boolean;
}) {
  const [scope, setScope] = useState("partial");
  const [partials, setPartials] = useState<number[][]>([[]]);

  const visibleOptions = singleJawMode
    ? SELECTOR_OPTIONS.filter(o => o.value !== "all")  // hide "All"
    : SELECTOR_OPTIONS;

  const handleScopeChange = (val: string) => {
    if (val === "all") onTeethChange(ALL_TEETH);
    else if (val === "upper_all") onTeethChange(UPPER);
    else if (val === "lower_all") onTeethChange(LOWER);
    else if (val === "partial") {
      setPartials([[]]);
      onTeethChange([]);
    }
    // Notify parent of restoration type
    onScopeChange?.(val);
    setScope(val);
  };

  const updatePartial = (index: number, teeth: number[]) => {
    const updated = partials.map((p, i) => (i === index ? teeth : p));
    setPartials(updated);
    onTeethChange(updated.flat());
    // In partial mode, also pass the partials structure up so NewOrder can split orders
    onScopeChange?.("partial", updated);
  };

  const addPartial = () => {
    const last = partials[partials.length - 1];
    if (last.length === 0) return;
    const updated = [...partials, []];
    setPartials(updated);
    onScopeChange?.("partial", updated);
  };

  const removePartial = () => {
    if (partials.length <= 1) return;
    const updated = partials.slice(0, -1);
    setPartials(updated);
    onTeethChange(updated.flat());
    onScopeChange?.("partial", updated);
  };

  const lastIsEmpty = partials[partials.length - 1].length === 0;

  return (
    <div className="flex gap-6">
      {/* Selector panel */}
      <div className="flex flex-col gap-2.5 min-w-[120px] pt-6">
        {visibleOptions.map((opt) => {
          const isPartialOpt = opt.value === "partial";
          return (
            <label key={opt.value} className="text-gray-700 my-1 text-sm flex items-center gap-2 cursor-pointer select-none">
              <input
                type="radio"
                name="odontogram-scope"
                value={opt.value}
                checked={scope === opt.value}
                onChange={() => handleScopeChange(opt.value)}
                className="accent-primary w-4 h-4" />
              {isPartialOpt && scope === "partial" ? (
                <span className="flex items-center gap-1">
                  Partial
                  {!singleJawMode &&
                  <span className="inline-flex items-center gap-0.5 ml-1 text-gray-500">
                    ({partials.length}
                    <span className="flex flex-col leading-none ml-0.5">
                      <button
                        type="button"
                        onClick={addPartial}
                        disabled={lastIsEmpty}
                        className={`text-[10px] leading-none px-0.5 rounded transition-colors
                          ${lastIsEmpty ? "text-gray-300 cursor-not-allowed" : "hover:text-primary cursor-pointer"}`}
                        title="Add another partial">
                        ▲
                      </button>
                      <button
                        type="button"
                        onClick={removePartial}
                        disabled={partials.length <= 1}
                        className={`text-[10px] leading-none px-0.5 rounded transition-colors
                          ${partials.length <= 1 ? "text-gray-300 cursor-not-allowed" : "hover:text-primary cursor-pointer"}`}
                        title="Remove last partial">
                        ▼
                      </button>
                    </span>
                    )
                  </span>}
                </span>
              ) : (
                opt.label
              )}
            </label>
          );
        })}
      </div>

      {/* Right panel */}
      <div className="flex-1">
        {scope !== "partial" ? (
          <div className="space-y-1 select-none">
            <p className="text-muted-foreground mb-2 pr-1 text-xs text-center">Preview</p>
            <div className="flex items-center gap-2">
              <span className="text-xs w-12 text-right shrink-0 text-muted-foreground">Upper</span>
              <div className="flex gap-1 flex-wrap">
                {UPPER.map((t) => (
                  <ToothButton key={t} num={t} selected={selectedTeeth.includes(t)}
                    onClick={() => {}} clickable={false} dimmed={false} showTooltip={false} />
                ))}
              </div>
            </div>
            <div className="border-t-2 border-dashed border-muted ml-14 my-1" />
            <div className="flex items-center gap-2">
              <span className="text-xs w-12 text-right shrink-0 text-muted-foreground">Lower</span>
              <div className="flex gap-1 flex-wrap">
                {LOWER.map((t) => (
                  <ToothButton key={t} num={t} selected={selectedTeeth.includes(t)}
                    onClick={() => {}} clickable={false} dimmed={false} showTooltip={false} />
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-6">
            {partials.map((teeth, idx) => (
              <div key={idx}>
                {idx > 0 && <div className="border-t border-gray-200 mb-4" />}
                <PartialSelector
                  index={idx}
                  teeth={teeth}
                  partials={partials}
                  onChange={(updated) => updatePartial(idx, updated)}
                  singleJawMode={singleJawMode} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function Odontogram({
  type = "teeth",
  selectedTeeth = [],
  selectedBones = [],
  selectedImplants = [],
  onTeethChange,
  onBonesChange,
  onImplantsChange,
  onScopeChange,
  singleJawMode = false,
  product_name,
}: {
  type?: "teeth" | "bones" | "implant";
  selectedTeeth?: number[]; selectedBones?: string[]; selectedImplants?: number[];
  onTeethChange?: (v: number[]) => void; onBonesChange?: (v: string[]) => void; onImplantsChange?: (v: number[]) => void;
  onScopeChange?: (scope: string, partials?: number[][]) => void;
  singleJawMode?: boolean; product_name?: string;
}) {
  const toggleBone = (bone: string) => {
    if (!onBonesChange) return;
    onBonesChange(
      selectedBones.includes(bone)
        ? selectedBones.filter((b) => b !== bone)
        : [...selectedBones, bone]
    );
  };

  if (type === "bones") {
    return (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">Select affected facial/cranial areas:</p>
        <div className="flex flex-wrap gap-2">
          {product_name === "iMIOS" ?
          IMIOS_FACIAL_AREAS.map((area) => (
            <button
              key={area}
              type="button"
              onClick={() => toggleBone(area)}
              className={`
                px-3 py-2 rounded-lg border-2 text-sm font-medium transition-all
                ${selectedBones.includes(area)
                  ? "bg-primary border-primary text-white"
                  : "bg-white border-gray-200 text-gray-700 hover:border-primary/50"}
              `}>
              {area}
            </button>
          ))
          :
          FACIAL_AREAS.map((area) => (
            <button
              key={area}
              type="button"
              onClick={() => toggleBone(area)}
              className={`
                px-3 py-2 rounded-lg border-2 text-sm font-medium transition-all
                ${selectedBones.includes(area)
                  ? "bg-primary border-primary text-white"
                  : "bg-white border-gray-200 text-gray-700 hover:border-primary/50"}
              `}>
              {area}
            </button>
          ))}
        </div>
        {selectedBones.length > 0 && (
          <p className="text-sm text-muted-foreground">{selectedBones.length} area(s) selected</p>
        )}
      </div>
    );
  }

  if (type === "implant") {
    return (
      <ImplantPlacement
        selectedImplants={selectedImplants}
        onImplantsChange={onImplantsChange}
        selectedTeeth={selectedTeeth}
        onTeethChange={onTeethChange}
      />
    );
  }

  return (
    <TeethOdontogram
      selectedTeeth={selectedTeeth}
      onTeethChange={onTeethChange ?? (() => {})}
      onScopeChange={onScopeChange}
      singleJawMode={singleJawMode}
    />
  );
}