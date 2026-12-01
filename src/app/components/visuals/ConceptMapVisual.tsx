import { useMemo } from "react";
import type { ConceptMapData, ConceptMapNode } from "@mindguide/contracts";
import { getAccentPalette, type VisualRendererProps } from "./visual-theme";

interface NodePoint {
  x: number;
  y: number;
}

function layoutConceptNodes(data: ConceptMapData): {
  positions: Map<string, NodePoint>;
  width: number;
  height: number;
} {
  const positions = new Map<string, NodePoint>();
  const layout = data.layout ?? "flow";

  if (layout === "bipartite") {
    const leftNodes: ConceptMapNode[] = [];
    const rightNodes: ConceptMapNode[] = [];
    data.nodes.forEach((node, idx) => {
      if (node.group === "right") rightNodes.push(node);
      else if (node.group === "left") leftNodes.push(node);
      else if (idx % 2 === 0) leftNodes.push(node);
      else rightNodes.push(node);
    });
    const maxRows = Math.max(leftNodes.length, rightNodes.length, 2);
    const height = Math.max(190, maxRows * 52 + 48);
    leftNodes.forEach((node, idx) => {
      positions.set(node.id, { x: 96, y: 46 + idx * 50 });
    });
    rightNodes.forEach((node, idx) => {
      positions.set(node.id, { x: 324, y: 46 + idx * 50 });
    });
    return { positions, width: 420, height };
  }

  if (layout === "radial" && data.nodes.length >= 3) {
    const centerNode = data.nodes.find((n) => n.group === "center") ?? data.nodes[0];
    const outerNodes = data.nodes.filter((n) => n.id !== centerNode.id);
    const cx = 210;
    const cy = 120;
    const rx = 132;
    const ry = 82;
    positions.set(centerNode.id, { x: cx, y: cy });
    outerNodes.forEach((node, idx) => {
      const angle = (idx / outerNodes.length) * Math.PI * 2 - Math.PI / 2;
      positions.set(node.id, {
        x: cx + Math.cos(angle) * rx,
        y: cy + Math.sin(angle) * ry,
      });
    });
    return { positions, width: 420, height: 240 };
  }

  // Flow layout: clean grid rows (up to 3 nodes per row)
  const cols = Math.min(3, data.nodes.length);
  const rows = Math.ceil(data.nodes.length / cols);
  const width = 420;
  const height = Math.max(165, rows * 72 + 28);
  const colStep = width / (cols + 1);
  data.nodes.forEach((node, idx) => {
    const row = Math.floor(idx / cols);
    const col = idx % cols;
    positions.set(node.id, {
      x: (col + 1) * colStep,
      y: 44 + row * 68,
    });
  });
  return { positions, width, height };
}

/**
 * Interactive node-and-edge / bipartite mapping diagram for relations, functions,
 * proof structures, and decision workflows.
 *
 * @param props - See {@link VisualRendererProps}.
 * @returns Interactive SVG concept/mapping diagram.
 */
export function ConceptMapVisual({
  data,
  selectedPartId,
  onSelectPart,
}: VisualRendererProps<ConceptMapData>) {
  const layout = useMemo(() => layoutConceptNodes(data), [data]);

  return (
    <svg
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      role="img"
      aria-label="Interactive concept map diagram"
      className="w-full select-none rounded-xl border border-slate-200/80 bg-slate-50/70 p-2 dark:border-slate-700/80 dark:bg-slate-950/60"
    >
      <defs>
        <marker
          id="mg-concept-arrow"
          viewBox="0 0 10 10"
          refX={8}
          refY={5}
          markerWidth={6}
          markerHeight={6}
          orient="auto-start-reverse"
        >
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#7c3aed" />
        </marker>
      </defs>

      {data.layout === "bipartite" && (
        <>
          {data.leftGroupLabel && (
            <text x={96} y={20} textAnchor="middle" className="fill-slate-500 text-[11px] font-bold uppercase dark:fill-slate-400">
              {data.leftGroupLabel}
            </text>
          )}
          {data.rightGroupLabel && (
            <text x={324} y={20} textAnchor="middle" className="fill-slate-500 text-[11px] font-bold uppercase dark:fill-slate-400">
              {data.rightGroupLabel}
            </text>
          )}
        </>
      )}

      {/* Edges */}
      {data.edges.map((edge) => {
        const from = layout.positions.get(edge.from);
        const to = layout.positions.get(edge.to);
        if (!from || !to) return null;
        const active = Boolean(selectedPartId && edge.partId === selectedPartId);
        const clickable = Boolean(edge.partId);
        const midX = (from.x + to.x) / 2;
        const midY = (from.y + to.y) / 2 - 6;
        return (
          <g
            key={edge.id}
            role={clickable ? "button" : undefined}
            tabIndex={clickable ? 0 : undefined}
            aria-label={edge.label ? `Connection ${edge.label}` : "Concept connection"}
            onClick={() => edge.partId && onSelectPart(edge.partId)}
            onKeyDown={(event) => {
              if (clickable && (event.key === "Enter" || event.key === " ")) {
                event.preventDefault();
                if (edge.partId) onSelectPart(edge.partId);
              }
            }}
            className={clickable ? "cursor-pointer" : undefined}
          >
            <line
              x1={from.x}
              y1={from.y}
              x2={to.x}
              y2={to.y}
              stroke={active ? "#7c3aed" : "#94a3b8"}
              strokeWidth={active ? 2.5 : 1.5}
              markerEnd={edge.directed !== false ? "url(#mg-concept-arrow)" : undefined}
            />
            {edge.label && (
              <text
                x={midX}
                y={midY}
                textAnchor="middle"
                className="fill-slate-700 text-[10px] font-semibold dark:fill-slate-300"
              >
                {edge.label}
              </text>
            )}
          </g>
        );
      })}

      {/* Nodes */}
      {data.nodes.map((node) => {
        const pos = layout.positions.get(node.id);
        if (!pos) return null;
        const palette = getAccentPalette(node.accent);
        const selected = Boolean(selectedPartId && node.partId === selectedPartId);
        const clickable = Boolean(node.partId);
        const boxW = Math.min(122, Math.max(70, node.label.length * 7.2 + 20));
        return (
          <g
            key={node.id}
            role={clickable ? "button" : undefined}
            tabIndex={clickable ? 0 : undefined}
            aria-label={`Node ${node.label}`}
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
            <rect
              x={pos.x - boxW / 2}
              y={pos.y - 16}
              width={boxW}
              height={32}
              rx={10}
              fill={selected ? palette.fillStrong : "#ffffff"}
              stroke={selected ? palette.stroke : "#cbd5e1"}
              strokeWidth={selected ? 2.2 : 1.5}
              className={selected ? "" : "dark:fill-slate-900 dark:stroke-slate-700"}
            />
            <text
              x={pos.x}
              y={pos.y + 4}
              textAnchor="middle"
              className={`text-[11px] font-semibold ${
                selected ? "fill-violet-950 dark:fill-white" : "fill-slate-800 dark:fill-slate-200"
              }`}
            >
              {node.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
