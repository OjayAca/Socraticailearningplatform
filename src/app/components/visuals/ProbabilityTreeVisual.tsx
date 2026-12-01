import { useMemo } from "react";
import type { ProbabilityTreeData, ProbabilityTreeNode } from "@mindguide/contracts";
import type { VisualRendererProps } from "./visual-theme";

interface PositionedNode {
  node: ProbabilityTreeNode;
  x: number;
  y: number;
  depth: number;
}

function buildTreeLayout(data: ProbabilityTreeData): {
  positioned: Map<string, PositionedNode>;
  rootX: number;
  rootY: number;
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
  const totalLeaves = Math.max(leafCounter, 2);
  const stepY = 54;
  const padY = 28;
  const colWidth = maxDepth >= 3 ? 135 : 165;
  const rootX = 52;
  const width = rootX + maxDepth * colWidth + 95;
  const height = totalLeaves * stepY + padY * 2;

  const positioned = new Map<string, PositionedNode>();
  for (const node of data.nodes) {
    const depth = depths.get(node.id) ?? 1;
    const yIdx = rawY.get(node.id) ?? 0;
    positioned.set(node.id, {
      node,
      x: rootX + depth * colWidth,
      y: padY + yIdx * stepY + stepY / 2,
      depth,
    });
  }

  return {
    positioned,
    rootX,
    rootY: padY + rootCenter * stepY + stepY / 2,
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
        className="min-w-[340px] w-full select-none rounded-xl border border-slate-200/80 bg-slate-50/70 p-2 dark:border-slate-700/80 dark:bg-slate-950/60"
      >
        {/* Edges */}
        {data.nodes.map((node) => {
          const target = layout.positioned.get(node.id);
          if (!target) return null;
          const parentPos = node.parentId ? layout.positioned.get(node.parentId) : null;
          const x1 = parentPos ? parentPos.x : layout.rootX;
          const y1 = parentPos ? parentPos.y : layout.rootY;
          const x2 = target.x;
          const y2 = target.y;
          const active = highlightedNodeIds.has(node.id);
          const midX = (x1 + x2) / 2;
          const midY = (y1 + y2) / 2 - 7;
          const clickable = Boolean(node.partId);

          return (
            <g key={`edge-${node.id}`}>
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={active ? "#7c3aed" : "#94a3b8"}
                strokeWidth={active ? 2.5 : 1.5}
              />
              {node.branchLabel && (
                <g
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
                  className={clickable ? "cursor-pointer" : undefined}
                >
                  <rect
                    x={midX - 28}
                    y={midY - 10}
                    width={56}
                    height={16}
                    rx={6}
                    className={
                      active
                        ? "fill-violet-100 stroke-violet-500 dark:fill-violet-950 dark:stroke-violet-400"
                        : "fill-white/95 stroke-slate-200 dark:fill-slate-900 dark:stroke-slate-700"
                    }
                    strokeWidth={1}
                  />
                  <text
                    x={midX}
                    y={midY + 2}
                    textAnchor="middle"
                    className={`text-[10px] font-semibold ${
                      active ? "fill-violet-800 dark:fill-violet-200" : "fill-slate-700 dark:fill-slate-300"
                    }`}
                  >
                    {node.branchLabel}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {/* Root node */}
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
            y={layout.rootY + 29}
            textAnchor="middle"
            className="fill-slate-700 text-[11px] font-bold dark:fill-slate-200"
          >
            {data.rootLabel}
          </text>
        </g>

        {/* Child nodes */}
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
              <text
                x={pos.x + 17}
                y={pos.y + 4}
                className={`text-[11px] font-semibold ${
                  selected
                    ? "fill-violet-800 dark:fill-violet-200"
                    : "fill-slate-800 dark:fill-slate-200"
                }`}
              >
                {node.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
