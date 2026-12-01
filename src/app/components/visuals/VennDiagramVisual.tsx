import { useMemo, useState } from "react";
import type { VennDiagramData, VennDiagramRegion, VennRegionId } from "@mindguide/contracts";
import type { VisualRendererProps } from "./visual-theme";

type SetOperationKey = "union" | "intersection" | "a_minus_b" | "b_minus_a" | "complement_a";

const SET_OPERATION_OPTIONS: ReadonlyArray<{
  key: SetOperationKey;
  label: string;
  activeRegions: readonly VennRegionId[];
}> = [
  { key: "union", label: "A ∪ B", activeRegions: ["onlyA", "both", "onlyB", "abOnly", "acOnly", "bcOnly", "allThree"] },
  { key: "intersection", label: "A ∩ B", activeRegions: ["both", "abOnly", "allThree"] },
  { key: "a_minus_b", label: "A \\ B", activeRegions: ["onlyA", "acOnly"] },
  { key: "b_minus_a", label: "B \\ A", activeRegions: ["onlyB", "bcOnly"] },
  { key: "complement_a", label: "Aᶜ", activeRegions: ["onlyB", "onlyC", "bcOnly", "outside"] },
];

interface RegionGeometry {
  cx: number;
  cy: number;
  r?: number;
  rx?: number;
  ry?: number;
  defaultLabel: string;
}

const TWO_SET_POSITIONS: Record<VennRegionId, RegionGeometry> = {
  onlyA: { cx: 112, cy: 112, rx: 32, ry: 44, defaultLabel: "Only A" },
  both: { cx: 180, cy: 112, rx: 24, ry: 40, defaultLabel: "A ∩ B" },
  onlyB: { cx: 248, cy: 112, rx: 32, ry: 44, defaultLabel: "Only B" },
  outside: { cx: 322, cy: 186, rx: 24, ry: 16, defaultLabel: "Outside" },
  onlyC: { cx: 180, cy: 175, rx: 24, ry: 18, defaultLabel: "Only C" },
  abOnly: { cx: 180, cy: 90, rx: 18, ry: 16, defaultLabel: "A ∩ B" },
  acOnly: { cx: 145, cy: 140, rx: 18, ry: 16, defaultLabel: "A ∩ C" },
  bcOnly: { cx: 215, cy: 140, rx: 18, ry: 16, defaultLabel: "B ∩ C" },
  allThree: { cx: 180, cy: 125, rx: 16, ry: 16, defaultLabel: "A ∩ B ∩ C" },
};

const THREE_SET_POSITIONS: Record<VennRegionId, RegionGeometry> = {
  onlyA: { cx: 118, cy: 76, rx: 26, ry: 22, defaultLabel: "Only A" },
  onlyB: { cx: 242, cy: 76, rx: 26, ry: 22, defaultLabel: "Only B" },
  onlyC: { cx: 180, cy: 176, rx: 28, ry: 20, defaultLabel: "Only C" },
  abOnly: { cx: 180, cy: 72, rx: 18, ry: 16, defaultLabel: "A ∩ B" },
  both: { cx: 180, cy: 72, rx: 18, ry: 16, defaultLabel: "A ∩ B" },
  acOnly: { cx: 140, cy: 132, rx: 18, ry: 16, defaultLabel: "A ∩ C" },
  bcOnly: { cx: 220, cy: 132, rx: 18, ry: 16, defaultLabel: "B ∩ C" },
  allThree: { cx: 180, cy: 114, rx: 16, ry: 16, defaultLabel: "A ∩ B ∩ C" },
  outside: { cx: 322, cy: 196, rx: 24, ry: 16, defaultLabel: "Outside" },
};

function regionIsActive(
  region: VennDiagramRegion,
  selectedPartId: string | null,
  activeOperation: SetOperationKey | null,
): boolean {
  if (activeOperation) {
    const op = SET_OPERATION_OPTIONS.find((item) => item.key === activeOperation);
    if (op && op.activeRegions.includes(region.id)) return true;
  }
  if (selectedPartId && region.partId === selectedPartId) return true;
  return Boolean(!selectedPartId && !activeOperation && region.highlighted);
}

/**
 * Interactive 2-set or 3-set Venn diagram with tappable regions and optional set-operation explorer.
 *
 * @param props - See {@link VisualRendererProps}.
 * @returns Interactive SVG Venn diagram and set-operation toggle bar.
 */
export function VennDiagramVisual({
  data,
  selectedPartId,
  onSelectPart,
}: VisualRendererProps<VennDiagramData>) {
  const [activeOperation, setActiveOperation] = useState<SetOperationKey | null>(null);
  const isThreeSet = data.sets.length === 3;
  const positions = isThreeSet ? THREE_SET_POSITIONS : TWO_SET_POSITIONS;
  const showOperations = data.showSetOperations ?? !isThreeSet;

  const setA = data.sets.find((s) => s.id === "A") ?? data.sets[0];
  const setB = data.sets.find((s) => s.id === "B") ?? data.sets[1];
  const setC = data.sets.find((s) => s.id === "C");

  const operationLabels = useMemo(() => {
    const aName = setA?.label ?? "A";
    const bName = setB?.label ?? "B";
    return {
      union: `${aName} ∪ ${bName}`,
      intersection: `${aName} ∩ ${bName}`,
      a_minus_b: `${aName} \\ ${bName}`,
      b_minus_a: `${bName} \\ ${aName}`,
      complement_a: `${aName}ᶜ`,
    };
  }, [setA?.label, setB?.label]);

  return (
    <div className="space-y-3">
      {showOperations && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Explore set operations">
          <span className="mr-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Highlight:
          </span>
          {SET_OPERATION_OPTIONS.map((op) => {
            const active = activeOperation === op.key;
            return (
              <button
                key={op.key}
                type="button"
                aria-pressed={active}
                onClick={() => setActiveOperation((prev) => (prev === op.key ? null : op.key))}
                className={`min-h-8 rounded-lg border px-2.5 py-1 text-xs font-medium transition motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                  active
                    ? "border-violet-500 bg-violet-100 text-violet-900 dark:border-violet-400 dark:bg-violet-950/70 dark:text-violet-100"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                {operationLabels[op.key] || op.label}
              </button>
            );
          })}
        </div>
      )}

      <svg
        viewBox={isThreeSet ? "0 0 360 225" : "0 0 360 215"}
        role="img"
        aria-label="Interactive Venn diagram"
        className="w-full max-w-md select-none overflow-visible rounded-xl border border-slate-200/80 bg-slate-50/70 p-2 dark:border-slate-700/80 dark:bg-slate-950/60"
      >
        {/* Universal set U */}
        <rect
          x={10}
          y={10}
          width={340}
          height={isThreeSet ? 205 : 195}
          rx={12}
          fill="none"
          stroke="currentColor"
          strokeOpacity={0.22}
          strokeWidth={1.5}
          className="text-slate-500 dark:text-slate-400"
        />
        <text
          x={22}
          y={28}
          className="fill-slate-500 text-[11px] font-semibold dark:fill-slate-400"
        >
          U
        </text>

        {/* Circles */}
        {isThreeSet ? (
          <>
            <circle cx={142} cy={88} r={62} fill="rgba(124, 58, 237, 0.12)" stroke="#7c3aed" strokeWidth={2} />
            <circle cx={218} cy={88} r={62} fill="rgba(2, 132, 199, 0.12)" stroke="#0284c7" strokeWidth={2} />
            <circle cx={180} cy={146} r={62} fill="rgba(5, 150, 105, 0.12)" stroke="#059669" strokeWidth={2} />
            <text x={78} y={32} className="fill-violet-700 text-xs font-bold dark:fill-violet-300">
              {setA?.label ?? "A"}
            </text>
            <text x={250} y={32} className="fill-sky-700 text-xs font-bold dark:fill-sky-300">
              {setB?.label ?? "B"}
            </text>
            <text x={180} y={208} textAnchor="middle" className="fill-emerald-700 text-xs font-bold dark:fill-emerald-300">
              {setC?.label ?? "C"}
            </text>
          </>
        ) : (
          <>
            <circle cx={140} cy={112} r={72} fill="rgba(124, 58, 237, 0.12)" stroke="#7c3aed" strokeWidth={2} />
            <circle cx={220} cy={112} r={72} fill="rgba(2, 132, 199, 0.12)" stroke="#0284c7" strokeWidth={2} />
            <text x={92} y={34} textAnchor="middle" className="fill-violet-700 text-xs font-bold dark:fill-violet-300">
              {setA?.label ?? "A"}
            </text>
            <text x={268} y={34} textAnchor="middle" className="fill-sky-700 text-xs font-bold dark:fill-sky-300">
              {setB?.label ?? "B"}
            </text>
          </>
        )}

        {/* Interactive Region Hotspots */}
        {data.regions.map((region) => {
          const geom = positions[region.id];
          const active = regionIsActive(region, selectedPartId, activeOperation);
          const clickable = Boolean(region.partId);
          const text = region.label ?? geom.defaultLabel;
          return (
            <g
              key={region.id}
              role={clickable ? "button" : undefined}
              tabIndex={clickable ? 0 : undefined}
              aria-label={`Venn region ${text}`}
              aria-pressed={clickable ? selectedPartId === region.partId : undefined}
              onClick={() => {
                setActiveOperation(null);
                if (region.partId) onSelectPart(region.partId);
              }}
              onKeyDown={(event) => {
                if (clickable && (event.key === "Enter" || event.key === " ")) {
                  event.preventDefault();
                  setActiveOperation(null);
                  if (region.partId) onSelectPart(region.partId);
                }
              }}
              className={clickable ? "cursor-pointer focus:outline-none" : undefined}
            >
              <ellipse
                cx={geom.cx}
                cy={geom.cy}
                rx={geom.rx ?? 24}
                ry={geom.ry ?? 24}
                fill={active ? "rgba(124, 58, 237, 0.28)" : "rgba(255, 255, 255, 0.01)"}
                stroke={active ? "#6d28d9" : clickable ? "rgba(100, 116, 139, 0.35)" : "none"}
                strokeDasharray={active ? undefined : "3 3"}
                strokeWidth={active ? 2 : 1}
              />
              <text
                x={geom.cx}
                y={geom.cy + 4}
                textAnchor="middle"
                className={`pointer-events-none text-[11px] font-semibold ${
                  active
                    ? "fill-violet-950 dark:fill-white"
                    : "fill-slate-800 dark:fill-slate-200"
                }`}
              >
                {text}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
