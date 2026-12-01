import { useMemo, useState } from "react";
import type { FunctionGraphData, FunctionGraphPoint } from "@mindguide/contracts";
import { getAccentPalette, type VisualRendererProps } from "./visual-theme";

function interpolateSeriesY(points: readonly FunctionGraphPoint[], targetX: number): number | null {
  if (points.length < 2) return null;
  const sorted = [...points].sort((a, b) => a.x - b.x);
  if (targetX < sorted[0].x || targetX > sorted[sorted.length - 1].x) return null;
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (targetX >= a.x && targetX <= b.x) {
      if (b.x === a.x) return a.y;
      const t = (targetX - a.x) / (b.x - a.x);
      return a.y + t * (b.y - a.y);
    }
  }
  return null;
}

/**
 * Interactive 2D Cartesian function & curve plot with tappable feature points, asymptotes,
 * and an optional vertical-line x-scrubber.
 *
 * @param props - See {@link VisualRendererProps}.
 * @returns Interactive SVG coordinate graph and optional x-value scrubber.
 */
export function FunctionGraphVisual({
  data,
  selectedPartId,
  onSelectPart,
}: VisualRendererProps<FunctionGraphData>) {
  const [scrubX, setScrubX] = useState<number>(() => (data.xMin + data.xMax) / 2);
  const width = 420;
  const height = 240;
  const padL = 38;
  const padR = 18;
  const padT = 18;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const mapX = (x: number) => padL + ((x - data.xMin) / (data.xMax - data.xMin)) * plotW;
  const mapY = (y: number) => padT + ((data.yMax - y) / (data.yMax - data.yMin)) * plotH;

  const zeroX = data.xMin <= 0 && data.xMax >= 0 ? mapX(0) : null;
  const zeroY = data.yMin <= 0 && data.yMax >= 0 ? mapY(0) : null;

  const scrubReadouts = useMemo(() => {
    if (!data.interactiveScrubber) return [];
    return data.series.map((s) => ({
      id: s.id,
      label: s.label,
      y: interpolateSeriesY(s.points, scrubX),
    }));
  }, [data.interactiveScrubber, data.series, scrubX]);

  return (
    <div className="space-y-2.5">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Interactive function graph"
        className="w-full select-none rounded-xl border border-slate-200/80 bg-slate-50/70 p-2 dark:border-slate-700/80 dark:bg-slate-950/60"
      >
        {/* Outer frame */}
        <rect
          x={padL}
          y={padT}
          width={plotW}
          height={plotH}
          fill="none"
          stroke="currentColor"
          strokeOpacity={0.14}
        />

        {/* Axes */}
        {zeroY !== null && (
          <line x1={padL} y1={zeroY} x2={width - padR} y2={zeroY} stroke="currentColor" strokeOpacity={0.45} strokeWidth={1.5} />
        )}
        {zeroX !== null && (
          <line x1={zeroX} y1={padT} x2={zeroX} y2={height - padB} stroke="currentColor" strokeOpacity={0.45} strokeWidth={1.5} />
        )}

        {/* Vertical lines / asymptotes */}
        {(data.verticalLines ?? []).map((vl, idx) => {
          const x = mapX(vl.x);
          const selected = Boolean(selectedPartId && vl.partId === selectedPartId);
          const clickable = Boolean(vl.partId);
          return (
            <g
              key={`vl-${idx}`}
              role={clickable ? "button" : undefined}
              tabIndex={clickable ? 0 : undefined}
              aria-label={vl.label}
              onClick={() => vl.partId && onSelectPart(vl.partId)}
              onKeyDown={(event) => {
                if (clickable && (event.key === "Enter" || event.key === " ")) {
                  event.preventDefault();
                  if (vl.partId) onSelectPart(vl.partId);
                }
              }}
              className={clickable ? "cursor-pointer" : undefined}
            >
              <line
                x1={x}
                y1={padT}
                x2={x}
                y2={height - padB}
                stroke={selected ? "#e11d48" : "#f43f5e"}
                strokeDasharray={vl.dashed === false ? undefined : "5 4"}
                strokeWidth={selected ? 2.5 : 1.5}
              />
              <text x={x + 4} y={padT + 12} className="fill-rose-700 text-[10px] font-semibold dark:fill-rose-300">
                {vl.label}
              </text>
            </g>
          );
        })}

        {/* Horizontal lines / asymptotes */}
        {(data.horizontalLines ?? []).map((hl, idx) => {
          const y = mapY(hl.y);
          const selected = Boolean(selectedPartId && hl.partId === selectedPartId);
          const clickable = Boolean(hl.partId);
          return (
            <g
              key={`hl-${idx}`}
              role={clickable ? "button" : undefined}
              tabIndex={clickable ? 0 : undefined}
              aria-label={hl.label}
              onClick={() => hl.partId && onSelectPart(hl.partId)}
              onKeyDown={(event) => {
                if (clickable && (event.key === "Enter" || event.key === " ")) {
                  event.preventDefault();
                  if (hl.partId) onSelectPart(hl.partId);
                }
              }}
              className={clickable ? "cursor-pointer" : undefined}
            >
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke={selected ? "#0284c7" : "#38bdf8"}
                strokeDasharray={hl.dashed === false ? undefined : "5 4"}
                strokeWidth={selected ? 2.5 : 1.5}
              />
              <text x={padL + 6} y={y - 4} className="fill-sky-700 text-[10px] font-semibold dark:fill-sky-300">
                {hl.label}
              </text>
            </g>
          );
        })}

        {/* Curve series */}
        {data.series.map((s, idx) => {
          const palette = getAccentPalette(s.accent ?? (idx === 0 ? "violet" : "emerald"));
          const pts = s.points
            .map((p) => `${mapX(p.x).toFixed(1)},${mapY(p.y).toFixed(1)}`)
            .join(" ");
          return (
            <polyline
              key={s.id}
              fill="none"
              stroke={palette.stroke}
              strokeWidth={2.5}
              strokeDasharray={s.dashed ? "6 4" : undefined}
              points={pts}
            />
          );
        })}

        {/* Interactive x-scrubber vertical probe */}
        {data.interactiveScrubber && (
          <line
            x1={mapX(scrubX)}
            y1={padT}
            x2={mapX(scrubX)}
            y2={height - padB}
            stroke="#6366f1"
            strokeDasharray="3 3"
            strokeWidth={1.5}
          />
        )}

        {/* Feature highlight points */}
        {(data.highlights ?? []).map((pt, idx) => {
          const cx = mapX(pt.x);
          const cy = mapY(pt.y);
          const selected = Boolean(selectedPartId && pt.partId === selectedPartId);
          const clickable = Boolean(pt.partId);
          return (
            <g
              key={`pt-${idx}`}
              role={clickable ? "button" : undefined}
              tabIndex={clickable ? 0 : undefined}
              aria-label={`Point ${pt.label}`}
              onClick={() => pt.partId && onSelectPart(pt.partId)}
              onKeyDown={(event) => {
                if (clickable && (event.key === "Enter" || event.key === " ")) {
                  event.preventDefault();
                  if (pt.partId) onSelectPart(pt.partId);
                }
              }}
              className={clickable ? "cursor-pointer" : undefined}
            >
              <circle
                cx={cx}
                cy={cy}
                r={selected ? 6.5 : 5}
                fill={pt.hollow ? "#ffffff" : "#7c3aed"}
                stroke="#7c3aed"
                strokeWidth={2}
              />
              <text
                x={cx + 8}
                y={cy - 6}
                className="fill-slate-800 text-[10px] font-semibold dark:fill-slate-200"
              >
                {pt.label}
              </text>
            </g>
          );
        })}

        {/* Axis labels */}
        <text x={padL} y={height - 10} className="fill-slate-500 text-[10px] dark:fill-slate-400">
          {data.xMin}
        </text>
        <text x={width - padR} y={height - 10} textAnchor="end" className="fill-slate-500 text-[10px] dark:fill-slate-400">
          {data.xMax}
        </text>
        {data.xLabel && (
          <text x={width / 2} y={height - 8} textAnchor="middle" className="fill-slate-600 text-[11px] font-medium dark:fill-slate-300">
            {data.xLabel}
          </text>
        )}
        {data.yLabel && (
          <text x={14} y={padT + 10} className="fill-slate-600 text-[11px] font-medium dark:fill-slate-300">
            {data.yLabel}
          </text>
        )}
      </svg>

      {data.interactiveScrubber && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200/80 bg-white/80 px-3 py-2 text-xs dark:border-slate-700/80 dark:bg-slate-900/70">
          <label className="flex flex-1 items-center gap-2 font-medium text-slate-700 dark:text-slate-200">
            <span>Explore x = {scrubX.toFixed(2)}</span>
            <input
              type="range"
              aria-label="Explore x value"
              min={data.xMin}
              max={data.xMax}
              step={(data.xMax - data.xMin) / 40}
              value={scrubX}
              onChange={(event) => setScrubX(Number(event.target.value))}
              className="flex-1 accent-violet-600"
            />
          </label>
          <div className="flex flex-wrap gap-2 text-[11px] text-slate-600 dark:text-slate-300">
            {scrubReadouts.map((r) => (
              <span key={r.id} className="rounded bg-slate-100 px-2 py-0.5 dark:bg-slate-800">
                {r.label}: {r.y === null ? "—" : r.y.toFixed(2)}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
