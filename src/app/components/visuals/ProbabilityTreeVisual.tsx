import { useMemo } from "react";
import type { ProbabilityTreeData, ProbabilityTreeNode } from "@mindguide/contracts";
import type { VisualRendererProps } from "./visual-theme";

interface PositionedNode {
  node: ProbabilityTreeNode;
  x: number;
  y: number;
  depth: number;
  hasChildren: boolean;
  wrappedLines: string[];
}

function estimateLabelWidth(text: string, fontSize: number): number {
  let width = 0;
  for (const ch of text) {
    if ("ilI1., '()|!:;".includes(ch)) {
      width += 0.36 * fontSize;
    } else if ("WMGOQ".includes(ch)) {
      width += 0.78 * fontSize;
    } else if (ch >= "A" && ch <= "Z") {
      width += 0.68 * fontSize;
    } else {
      width += 0.58 * fontSize;
    }
  }
  return width + 4;
}

function maxLineWidth(lines: readonly string[], fontSize: number): number {
  return lines.reduce((max, line) => Math.max(max, estimateLabelWidth(line, fontSize)), 0);
}

function wrapSvgLabel(text: string, maxCharsPerLine: number): string[] {
  const cleaned = text.trim().replace(/\s+/g, " ");
  if (!cleaned) return [""];
  if (cleaned.length <= maxCharsPerLine) return [cleaned];

  const words = cleaned.split(" ");
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
      continue;
    }
    if (current) {
      lines.push(current);
      if (lines.length === 2) {
        const prev = lines[1];
        lines[1] =
          prev.length >= maxCharsPerLine
            ? `${prev.slice(0, maxCharsPerLine - 1).trimEnd()}…`
            : `${prev}…`;
        return lines;
      }
      current = word;
    } else {
      lines.push(`${word.slice(0, maxCharsPerLine - 1)}…`);
      if (lines.length === 2) return lines;
      current = "";
    }
  }

  if (current) {
    if (lines.length < 2) {
      lines.push(current);
    } else {
      const prev = lines[1];
      lines[1] =
        prev.length >= maxCharsPerLine
          ? `${prev.slice(0, maxCharsPerLine - 1).trimEnd()}…`
          : `${prev}…`;
    }
  }

  return lines.slice(0, 2);
}

function computeBranchPillWidth(label: string): number {
  return Math.max(46, Math.ceil(estimateLabelWidth(label, 10)) + 20);
}

function buildTreeLayout(data: ProbabilityTreeData): {
  positioned: Map<string, PositionedNode>;
  rootX: number;
  rootY: number;
  rootLines: string[];
  width: number;
  height: number;
} {
  const childrenMap = new Map<string | null, ProbabilityTreeNode[]>();
  for (const node of data.nodes) {
    const key = node.parentId;
    const list = childrenMap.get(key) ?? [];
    list.push(node);
    childrenMap.set(key, list);
  }

  let leafCounter = 0;
  let maxDepth = 1;
  const rawY = new Map<string, number>();
  const depths = new Map<string, number>();

  function assignPositions(parentId: string | null, depth: number): number {
    const kids = childrenMap.get(parentId) ?? [];
    if (kids.length === 0) {
      const yIndex = leafCounter;
      leafCounter += 1;
      return yIndex;
    }
    maxDepth = Math.max(maxDepth, depth);
    const childCenters: number[] = [];
    for (const child of kids) {
      depths.set(child.id, depth);
      const center = assignPositions(child.id, depth + 1);
      rawY.set(child.id, center);
      childCenters.push(center);
    }
    return (childCenters[0] + childCenters[childCenters.length - 1]) / 2;
  }

  const rootCenter = assignPositions(null, 1);
  const rootLines = wrapSvgLabel(data.rootLabel, 18);
  const rootLabelWidth = maxLineWidth(rootLines, 11);
  const rootX = Math.max(68, Math.ceil(rootLabelWidth / 2) + 20);

  let maxBranchPillWidth = 46;
  let maxInternalLabelWidth = rootLabelWidth;
  const wrappedById = new Map<string, string[]>();
  const hasChildrenById = new Map<string, boolean>();

  for (const node of data.nodes) {
    const hasChildren = (childrenMap.get(node.id)?.length ?? 0) > 0;
    hasChildrenById.set(node.id, hasChildren);
    const wrappedLines = wrapSvgLabel(node.label, hasChildren ? 18 : 26);
    wrappedById.set(node.id, wrappedLines);
    if (hasChildren) {
      maxInternalLabelWidth = Math.max(maxInternalLabelWidth, maxLineWidth(wrappedLines, 11));
    }
    if (node.branchLabel) {
      maxBranchPillWidth = Math.max(maxBranchPillWidth, computeBranchPillWidth(node.branchLabel));
    }
  }

  const colWidth = Math.max(
    160,
    maxBranchPillWidth + 76,
    Math.ceil(maxInternalLabelWidth * 0.9) + 34,
  );
  const stepY = 78;
  const padTop = 34;
  const padBottom = 58;
  const isSingleLeaf = leafCounter <= 1;
  const height = isSingleLeaf ? 160 : leafCounter * stepY + padTop + padBottom;
  const singleRowY = 66;

  const positioned = new Map<string, PositionedNode>();
  let maxLeafRightExtent = rootX + maxDepth * colWidth + 102;

  for (const node of data.nodes) {
    const depth = depths.get(node.id) ?? 1;
    const yIdx = rawY.get(node.id) ?? 0;
    const hasChildren = hasChildrenById.get(node.id) ?? false;
    const wrappedLines = wrappedById.get(node.id) ?? [node.label];
    const x = rootX + depth * colWidth;
    const y = isSingleLeaf ? singleRowY : padTop + yIdx * stepY + stepY / 2;
    positioned.set(node.id, {
      node,
      x,
      y,
      depth,
      hasChildren,
      wrappedLines,
    });
    if (!hasChildren) {
      maxLeafRightExtent = Math.max(
        maxLeafRightExtent,
        x + 17 + maxLineWidth(wrappedLines, 11),
      );
    }
  }

  const width = Math.max(
    rootX + maxDepth * colWidth + 130,
    Math.ceil(maxLeafRightExtent) + 28,
  );

  return {
    positioned,
    rootX,
    rootY: isSingleLeaf ? singleRowY : padTop + rootCenter * stepY + stepY / 2,
    rootLines,
    width,
    height,
  };
}

/**
 * Interactive probability & decision tree diagram with path highlighting and tappable branches/nodes.
 *
 * @param props - See {@link VisualRendererProps}.
 * @returns Interactive SVG tree diagram.
 */
export function ProbabilityTreeVisual({
  data,
  selectedPartId,
  onSelectPart,
}: VisualRendererProps<ProbabilityTreeData>) {
  const layout = useMemo(() => buildTreeLayout(data), [data]);

  const highlightedNodeIds = useMemo(() => {
    const ids = new Set<string>();
    if (!selectedPartId) return ids;
    const parentLookup = new Map<string, string | null>(data.nodes.map((n) => [n.id, n.parentId]));
    for (const node of data.nodes) {
      if (node.partId === selectedPartId) {
        let cur: string | null = node.id;
        while (cur) {
          ids.add(cur);
          cur = parentLookup.get(cur) ?? null;
        }
      }
    }
    return ids;
  }, [data.nodes, selectedPartId]);

  return (
    <div className="overflow-x-auto">
      <svg
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        role="img"
        aria-label="Interactive probability tree diagram"
        style={{ minWidth: `${Math.min(layout.width, 460)}px` }}
        className="w-full select-none rounded-xl border border-slate-200/80 bg-slate-50/70 p-2 dark:border-slate-700/80 dark:bg-slate-950/60"
      >
        {/* Layer 1: Edges */}
        {data.nodes.map((node) => {
          const target = layout.positioned.get(node.id);
          if (!target) return null;
          const parentPos = node.parentId ? layout.positioned.get(node.parentId) : null;
          const x1 = parentPos ? parentPos.x : layout.rootX;
          const y1 = parentPos ? parentPos.y : layout.rootY;
          const x2 = target.x;
          const y2 = target.y;
          const active = highlightedNodeIds.has(node.id);

          return (
            <line
              key={`edge-${node.id}`}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={active ? "#7c3aed" : "#94a3b8"}
              strokeWidth={active ? 2.5 : 1.5}
            />
          );
        })}

        {/* Layer 2: Branch Pills */}
        {data.nodes.map((node) => {
          if (!node.branchLabel) return null;
          const target = layout.positioned.get(node.id);
          if (!target) return null;
          const parentPos = node.parentId ? layout.positioned.get(node.parentId) : null;
          const x1 = parentPos ? parentPos.x : layout.rootX;
          const y1 = parentPos ? parentPos.y : layout.rootY;
          const x2 = target.x;
          const y2 = target.y;
          const active = highlightedNodeIds.has(node.id);
          const clickable = Boolean(node.partId);
          const pillX = x1 + (x2 - x1) * 0.54;
          const pillY = y1 + (y2 - y1) * 0.54;
          const pillW = computeBranchPillWidth(node.branchLabel);
          const pillH = 20;

          return (
            <g
              key={`branch-${node.id}`}
              role={clickable ? "button" : undefined}
              tabIndex={clickable ? 0 : undefined}
              aria-label={`Branch ${node.branchLabel}`}
              onClick={() => node.partId && onSelectPart(node.partId)}
              onKeyDown={(event) => {
                if (clickable && (event.key === "Enter" || event.key === " ")) {
                  event.preventDefault();
                  if (node.partId) onSelectPart(node.partId);
                }
              }}
              className={clickable ? "cursor-pointer focus:outline-none" : undefined}
            >
              <rect
                x={pillX - pillW / 2}
                y={pillY - pillH / 2}
                width={pillW}
                height={pillH}
                rx={10}
                className={
                  active
                    ? "fill-violet-100 stroke-violet-500 dark:fill-violet-950 dark:stroke-violet-400"
                    : "fill-white stroke-slate-300 dark:fill-slate-900 dark:stroke-slate-700"
                }
                strokeWidth={1.2}
              />
              <text
                x={pillX}
                y={pillY + 3.5}
                textAnchor="middle"
                className={`text-[10px] font-semibold ${
                  active ? "fill-violet-800 dark:fill-violet-200" : "fill-slate-700 dark:fill-slate-300"
                }`}
              >
                {node.branchLabel}
              </text>
            </g>
          );
        })}

        {/* Layer 3: Root node & Child nodes */}
        <g>
          <circle
            cx={layout.rootX}
            cy={layout.rootY}
            r={16}
            className="fill-indigo-600 stroke-white dark:stroke-slate-900"
            strokeWidth={2}
          />
          <text
            x={layout.rootX}
            y={layout.rootY + 28}
            textAnchor="middle"
            paintOrder="stroke"
            strokeWidth={3}
            className="fill-slate-700 stroke-slate-50 text-[11px] font-bold dark:fill-slate-200 dark:stroke-slate-950"
          >
            {layout.rootLines.map((line, idx) => (
              <tspan key={idx} x={layout.rootX} dy={idx === 0 ? 0 : 13}>
                {line}
              </tspan>
            ))}
          </text>
        </g>

        {data.nodes.map((node) => {
          const pos = layout.positioned.get(node.id);
          if (!pos) return null;
          const active = highlightedNodeIds.has(node.id);
          const selected = Boolean(selectedPartId && node.partId === selectedPartId);
          const clickable = Boolean(node.partId);
          const isDecision = node.nodeType === "decision";

          return (
            <g
              key={node.id}
              role={clickable ? "button" : undefined}
              tabIndex={clickable ? 0 : undefined}
              aria-label={`Tree node ${node.label}`}
              aria-pressed={clickable ? selected : undefined}
              onClick={() => node.partId && onSelectPart(node.partId)}
              onKeyDown={(event) => {
                if (clickable && (event.key === "Enter" || event.key === " ")) {
                  event.preventDefault();
                  if (node.partId) onSelectPart(node.partId);
                }
              }}
              className={clickable ? "cursor-pointer focus:outline-none" : undefined}
            >
              {isDecision ? (
                <rect
                  x={pos.x - 11}
                  y={pos.y - 11}
                  width={22}
                  height={22}
                  rx={4}
                  className={
                    selected
                      ? "fill-violet-600 stroke-violet-300"
                      : active
                        ? "fill-violet-100 stroke-violet-600 dark:fill-violet-950 dark:stroke-violet-400"
                        : "fill-white stroke-slate-400 dark:fill-slate-900 dark:stroke-slate-500"
                  }
                  strokeWidth={2}
                />
              ) : (
                <circle
                  cx={pos.x}
                  cy={pos.y}
                  r={11}
                  className={
                    selected
                      ? "fill-violet-600 stroke-violet-300"
                      : active
                        ? "fill-violet-100 stroke-violet-600 dark:fill-violet-950 dark:stroke-violet-400"
                        : "fill-white stroke-slate-400 dark:fill-slate-900 dark:stroke-slate-500"
                  }
                  strokeWidth={2}
                />
              )}
              {pos.hasChildren ? (
                <text
                  x={pos.x}
                  y={pos.y + 25}
                  textAnchor="middle"
                  paintOrder="stroke"
                  strokeWidth={3}
                  className={`stroke-slate-50 text-[11px] font-semibold dark:stroke-slate-950 ${
                    selected
                      ? "fill-violet-800 dark:fill-violet-200"
                      : "fill-slate-800 dark:fill-slate-200"
                  }`}
                >
                  {pos.wrappedLines.map((line, idx) => (
                    <tspan key={idx} x={pos.x} dy={idx === 0 ? 0 : 13}>
                      {line}
                    </tspan>
                  ))}
                </text>
              ) : (
                <text
                  x={pos.x + 17}
                  y={pos.wrappedLines.length > 1 ? pos.y - 2 : pos.y + 4}
                  textAnchor="start"
                  className={`text-[11px] font-semibold ${
                    selected
                      ? "fill-violet-800 dark:fill-violet-200"
                      : "fill-slate-800 dark:fill-slate-200"
                  }`}
                >
                  {pos.wrappedLines.map((line, idx) => (
                    <tspan key={idx} x={pos.x + 17} dy={idx === 0 ? 0 : 13}>
                      {line}
                    </tspan>
                  ))}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
