import type { DistributionPlotData } from "@mindguide/contracts";
import { getAccentPalette, type VisualRendererProps } from "./visual-theme";

function gaussianDensity(x: number, mean: number, stdDev: number): number {
  const z = (x - mean) / stdDev;
  return Math.exp(-0.5 * z * z) / (stdDev * Math.sqrt(2 * Math.PI));
}

function NormalCurvePlot({
  data,
  selectedPartId,
  onSelectPart,
}: VisualRendererProps<DistributionPlotData>) {
  const mean = data.mean ?? 0;
  const stdDev = data.stdDev && data.stdDev > 0 ? data.stdDev : 1;
  const xMin = data.min ?? mean - 3.5 * stdDev;
  const xMax = data.max ?? mean + 3.5 * stdDev;
  const width = 420;
  const height = 210;
  const padL = 28;
  const padR = 20;
  const padT = 24;
  const baseY = 165;
  const plotW = width - padL - padR;
  const plotH = baseY - padT;
  const peak = gaussianDensity(mean, mean, stdDev);

  const mapX = (x: number) => padL + ((x - xMin) / (xMax - xMin)) * plotW;
  const mapY = (y: number) => baseY - (y / peak) * plotH * 0.9;

  const samples = 90;
  const curvePoints = Array.from({ length: samples + 1 }, (_, i) => {
    const x = xMin + (i / samples) * (xMax - xMin);
    const y = gaussianDensity(x, mean, stdDev);
    return { x: mapX(x), y: mapY(y), rawX: x };
  });
  const linePath = curvePoints
    .map((pt, idx) => `${idx === 0 ? "M" : "L"} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(" ");

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Interactive normal distribution plot"
      className="w-full select-none rounded-xl border border-slate-200/80 bg-slate-50/70 p-2 dark:border-slate-700/80 dark:bg-slate-950/60"
    >
      {/* Shaded intervals */}
      {(data.shadedIntervals ?? []).map((interval, idx) => {
        const clampedFrom = Math.max(xMin, interval.from);
        const clampedTo = Math.min(xMax, interval.to);
        if (clampedFrom >= clampedTo) return null;
        const steps = 32;
        const pts: string[] = [`M ${mapX(clampedFrom).toFixed(1)} ${baseY}`];
        for (let i = 0; i <= steps; i += 1) {
          const x = clampedFrom + (i / steps) * (clampedTo - clampedFrom);
          const y = gaussianDensity(x, mean, stdDev);
          pts.push(`L ${mapX(x).toFixed(1)} ${mapY(y).toFixed(1)}`);
        }
        pts.push(`L ${mapX(clampedTo).toFixed(1)} ${baseY} Z`);
        const palette = getAccentPalette(interval.accent);
        const selected = Boolean(selectedPartId && interval.partId === selectedPartId);
        const clickable = Boolean(interval.partId);
        return (
          <path
            key={`${interval.from}-${interval.to}-${idx}`}
            d={pts.join(" ")}
            fill={selected ? palette.fillStrong : palette.fill}
            stroke={selected ? palette.stroke : "none"}
            strokeWidth={selected ? 1.5 : 0}
            role={clickable ? "button" : undefined}
            tabIndex={clickable ? 0 : undefined}
            aria-label={interval.label ?? `Interval ${interval.from} to ${interval.to}`}
            onClick={() => interval.partId && onSelectPart(interval.partId)}
            onKeyDown={(event) => {
              if (clickable && (event.key === "Enter" || event.key === " ")) {
                event.preventDefault();
                if (interval.partId) onSelectPart(interval.partId);
              }
            }}
            className={clickable ? "cursor-pointer" : undefined}
          />
        );
      })}

      {/* Baseline & curve */}
      <line x1={padL} y1={baseY} x2={width - padR} y2={baseY} stroke="currentColor" strokeOpacity={0.35} />
      <path d={linePath} fill="none" stroke="#6d28d9" strokeWidth={2.5} />

      {/* Mean dashed line */}
      <line
        x1={mapX(mean)}
        y1={padT}
        x2={mapX(mean)}
        y2={baseY}
        stroke="#64748b"
        strokeDasharray="4 4"
        strokeWidth={1.2}
      />

      {/* Tappable markers */}
      {(data.markers ?? []).map((marker, idx) => {
        const clamped = Math.max(xMin, Math.min(xMax, marker.value));
        const mx = mapX(clamped);
        const palette = getAccentPalette(marker.accent);
        const selected = Boolean(selectedPartId && marker.partId === selectedPartId);
        const clickable = Boolean(marker.partId);
        return (
          <g
            key={`${marker.label}-${idx}`}
            role={clickable ? "button" : undefined}
            tabIndex={clickable ? 0 : undefined}
            aria-label={marker.label}
            onClick={() => marker.partId && onSelectPart(marker.partId)}
            onKeyDown={(event) => {
              if (clickable && (event.key === "Enter" || event.key === " ")) {
                event.preventDefault();
                if (marker.partId) onSelectPart(marker.partId);
              }
            }}
            className={clickable ? "cursor-pointer" : undefined}
          >
            <line x1={mx} y1={padT + 8} x2={mx} y2={baseY} stroke={palette.stroke} strokeWidth={selected ? 2.5 : 1.5} />
            <circle cx={mx} cy={baseY} r={selected ? 5 : 4} fill={palette.stroke} />
            <text
              x={mx}
              y={baseY + 15}
              textAnchor="middle"
              className="fill-slate-700 text-[10px] font-semibold dark:fill-slate-200"
            >
              {marker.label}
            </text>
          </g>
        );
      })}

      {data.xLabel && (
        <text
          x={width / 2}
          y={height - 6}
          textAnchor="middle"
          className="fill-slate-500 text-[11px] font-medium dark:fill-slate-400"
        >
          {data.xLabel}
        </text>
      )}
    </svg>
  );
}

function DiscreteBarsPlot({
  data,
  selectedPartId,
  onSelectPart,
}: VisualRendererProps<DistributionPlotData>) {
  const bars = data.bars ?? [];
  const maxVal = Math.max(...bars.map((b) => b.value), 0.0001);
  const width = Math.max(360, bars.length * 46 + 60);
  const height = 210;
  const padL = 38;
  const padR = 16;
  const padT = 22;
  const baseY = 164;
  const plotW = width - padL - padR;
  const slotW = plotW / Math.max(bars.length, 1);
  const barW = Math.min(34, slotW * 0.68);

  return (
    <div className="overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Interactive discrete distribution bar chart"
        className="min-w-[320px] w-full select-none rounded-xl border border-slate-200/80 bg-slate-50/70 p-2 dark:border-slate-700/80 dark:bg-slate-950/60"
      >
        <line x1={padL} y1={padT} x2={padL} y2={baseY} stroke="currentColor" strokeOpacity={0.3} />
        <line x1={padL} y1={baseY} x2={width - padR} y2={baseY} stroke="currentColor" strokeOpacity={0.35} />
        {bars.map((bar, idx) => {
          const h = ((bar.value / maxVal) * (baseY - padT - 14));
          const x = padL + idx * slotW + (slotW - barW) / 2;
          const y = baseY - h;
          const selected = Boolean(selectedPartId && bar.partId === selectedPartId);
          const highlighted = selected || Boolean(!selectedPartId && bar.highlighted);
          const clickable = Boolean(bar.partId);
          return (
            <g
              key={`${bar.x}-${idx}`}
              role={clickable ? "button" : undefined}
              tabIndex={clickable ? 0 : undefined}
              aria-label={`Bar ${bar.x}: ${bar.value}`}
              onClick={() => bar.partId && onSelectPart(bar.partId)}
              onKeyDown={(event) => {
                if (clickable && (event.key === "Enter" || event.key === " ")) {
                  event.preventDefault();
                  if (bar.partId) onSelectPart(bar.partId);
                }
              }}
              className={clickable ? "cursor-pointer" : undefined}
            >
              <rect
                x={x}
                y={y}
                width={barW}
                height={Math.max(2, h)}
                rx={4}
                fill={highlighted ? "#7c3aed" : "#94a3b8"}
                fillOpacity={highlighted ? 0.85 : 0.45}
                stroke={selected ? "#4c1d95" : "none"}
                strokeWidth={selected ? 2 : 0}
              />
              <text
                x={x + barW / 2}
                y={y - 5}
                textAnchor="middle"
                className="fill-slate-600 text-[10px] font-medium dark:fill-slate-300"
              >
                {Number.isInteger(bar.value) ? bar.value : bar.value.toFixed(2)}
              </text>
              <text
                x={x + barW / 2}
                y={baseY + 15}
                textAnchor="middle"
                className="fill-slate-700 text-[10px] font-semibold dark:fill-slate-200"
              >
                {bar.x}
              </text>
            </g>
          );
        })}
        {data.xLabel && (
          <text x={width / 2} y={height - 6} textAnchor="middle" className="fill-slate-500 text-[11px] dark:fill-slate-400">
            {data.xLabel}
          </text>
        )}
      </svg>
    </div>
  );
}

function NumberLinePlot({
  data,
  selectedPartId,
  onSelectPart,
}: VisualRendererProps<DistributionPlotData>) {
  const markerVals = (data.markers ?? []).map((m) => m.value);
  const intervalVals = (data.shadedIntervals ?? []).flatMap((iv) => [iv.from, iv.to]);
  const allVals = [...markerVals, ...intervalVals];
  const minVal = data.min ?? (allVals.length ? Math.min(...allVals) - 1 : 0);
  const maxVal = data.max ?? (allVals.length ? Math.max(...allVals) + 1 : 10);
  const span = Math.max(maxVal - minVal, 1);
  const width = 420;
  const height = 135;
  const padL = 32;
  const padR = 32;
  const lineY = 72;
  const mapX = (v: number) => padL + ((v - minVal) / span) * (width - padL - padR);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Interactive number line plot"
      className="w-full select-none rounded-xl border border-slate-200/80 bg-slate-50/70 p-2 dark:border-slate-700/80 dark:bg-slate-950/60"
    >
      {(data.shadedIntervals ?? []).map((iv, idx) => {
        const x1 = mapX(Math.max(minVal, iv.from));
        const x2 = mapX(Math.min(maxVal, iv.to));
        const palette = getAccentPalette(iv.accent);
        const selected = Boolean(selectedPartId && iv.partId === selectedPartId);
        const clickable = Boolean(iv.partId);
        return (
          <g
            key={`${iv.from}-${iv.to}-${idx}`}
            role={clickable ? "button" : undefined}
            tabIndex={clickable ? 0 : undefined}
            aria-label={iv.label ?? `Interval ${iv.from} to ${iv.to}`}
            onClick={() => iv.partId && onSelectPart(iv.partId)}
            onKeyDown={(event) => {
              if (clickable && (event.key === "Enter" || event.key === " ")) {
                event.preventDefault();
                if (iv.partId) onSelectPart(iv.partId);
              }
            }}
            className={clickable ? "cursor-pointer" : undefined}
          >
            <rect
              x={x1}
              y={lineY - 12}
              width={Math.max(4, x2 - x1)}
              height={24}
              rx={6}
              fill={selected ? palette.fillStrong : palette.fill}
              stroke={palette.stroke}
              strokeWidth={selected ? 2 : 1}
            />
            {iv.label && (
              <text x={(x1 + x2) / 2} y={lineY - 18} textAnchor="middle" className="fill-slate-700 text-[10px] font-semibold dark:fill-slate-200">
                {iv.label}
              </text>
            )}
          </g>
        );
      })}

      <line x1={padL} y1={lineY} x2={width - padR} y2={lineY} stroke="currentColor" strokeWidth={2} className="text-slate-400" />

      {(data.markers ?? []).map((mk, idx) => {
        const x = mapX(Math.max(minVal, Math.min(maxVal, mk.value)));
        const palette = getAccentPalette(mk.accent);
        const selected = Boolean(selectedPartId && mk.partId === selectedPartId);
        const clickable = Boolean(mk.partId);
        return (
          <g
            key={`${mk.label}-${idx}`}
            role={clickable ? "button" : undefined}
            tabIndex={clickable ? 0 : undefined}
            aria-label={mk.label}
            onClick={() => mk.partId && onSelectPart(mk.partId)}
            onKeyDown={(event) => {
              if (clickable && (event.key === "Enter" || event.key === " ")) {
                event.preventDefault();
                if (mk.partId) onSelectPart(mk.partId);
              }
            }}
            className={clickable ? "cursor-pointer" : undefined}
          >
            <circle cx={x} cy={lineY} r={selected ? 7 : 5.5} fill={palette.stroke} stroke="#fff" strokeWidth={1.5} />
            <text x={x} y={lineY + 22} textAnchor="middle" className="fill-slate-800 text-[10px] font-semibold dark:fill-slate-200">
              {mk.label}
            </text>
          </g>
        );
      })}

      {data.xLabel && (
        <text x={width / 2} y={height - 6} textAnchor="middle" className="fill-slate-500 text-[11px] dark:fill-slate-400">
          {data.xLabel}
        </text>
      )}
    </svg>
  );
}

/**
 * Interactive statistics & probability distribution plot (`normal`, `discrete_bars`, or `number_line`).
 *
 * @param props - See {@link VisualRendererProps}.
 * @returns Interactive SVG plot tailored to the distribution variant.
 */
export function DistributionPlotVisual(props: VisualRendererProps<DistributionPlotData>) {
  switch (props.data.variant) {
    case "normal":
      return <NormalCurvePlot {...props} />;
    case "discrete_bars":
      return <DiscreteBarsPlot {...props} />;
    case "number_line":
      return <NumberLinePlot {...props} />;
  }
}
