import { z } from "zod";
import {
  TUTOR_VISUAL_KINDS,
  type ConceptMapData,
  type ConceptMapEdge,
  type ConceptMapNode,
  type DistributionBar,
  type DistributionInterval,
  type DistributionMarker,
  type DistributionPlotData,
  type FunctionGraphData,
  type FunctionGraphHighlight,
  type FunctionGraphHorizontalLine,
  type FunctionGraphPoint,
  type FunctionGraphSeries,
  type FunctionGraphVerticalLine,
  type ProbabilityTreeData,
  type ProbabilityTreeNode,
  type TruthTableColumn,
  type TruthTableData,
  type TruthTableRow,
  type TutorVisual,
  type TutorVisualAccent,
  type TutorVisualKind,
  type TutorVisualPart,
  type VennDiagramData,
  type VennDiagramRegion,
  type VennDiagramSet,
  type VennRegionId,
  type VennSetId,
} from "../../../packages/contracts/src/index";
import { DANGEROUS_LATEX_RE, stripControlCharacters } from "./latex-security";

const ACCENTS = ["violet", "indigo", "emerald", "amber", "sky", "rose"] as const;
const VENN_SET_IDS = ["A", "B", "C"] as const;
const VENN_REGION_IDS = [
  "onlyA",
  "onlyB",
  "both",
  "onlyC",
  "abOnly",
  "acOnly",
  "bcOnly",
  "allThree",
  "outside",
] as const;
const TREE_NODE_TYPES = ["chance", "decision", "outcome"] as const;
const DISTRIBUTION_VARIANTS = ["normal", "discrete_bars", "number_line"] as const;
const CONCEPT_MAP_LAYOUTS = ["flow", "bipartite", "radial"] as const;
const CONCEPT_MAP_GROUPS = ["left", "right", "center"] as const;

const txt = z.string();
const accentEnum = z.enum(ACCENTS);

/**
 * Compact JSON-Schema-safe Zod schema for `TutorVisual` attached to Gemini `Turn` outputs.
 * Length/item bounds are enforced in {@link normalizeTutorVisual} rather than in JSON Schema
 * so Gemini's structured-output state machine stays compact.
 */
export const tutorVisualSchema = z.object({
  kind: z.enum(TUTOR_VISUAL_KINDS),
  title: txt,
  caption: txt.optional(),
  interactiveHint: txt.optional(),
  parts: z.array(
    z.object({
      id: txt,
      label: txt,
      explanation: txt,
      formula: txt.optional(),
      accent: accentEnum.optional(),
    }),
  ),
  venn: z
    .object({
      sets: z.array(z.object({ id: z.enum(VENN_SET_IDS), label: txt })),
      regions: z.array(
        z.object({
          id: z.enum(VENN_REGION_IDS),
          label: txt.optional(),
          partId: txt.optional(),
          highlighted: z.boolean().optional(),
        }),
      ),
      showSetOperations: z.boolean().optional(),
    })
    .optional(),
  tree: z
    .object({
      rootLabel: txt,
      nodes: z.array(
        z.object({
          id: txt,
          parentId: txt.nullable(),
          label: txt,
          branchLabel: txt.optional(),
          nodeType: z.enum(TREE_NODE_TYPES).optional(),
          partId: txt.optional(),
        }),
      ),
    })
    .optional(),
  distribution: z
    .object({
      variant: z.enum(DISTRIBUTION_VARIANTS),
      xLabel: txt.optional(),
      yLabel: txt.optional(),
      mean: z.number().optional(),
      stdDev: z.number().optional(),
      min: z.number().optional(),
      max: z.number().optional(),
      shadedIntervals: z
        .array(
          z.object({
            from: z.number(),
            to: z.number(),
            label: txt.optional(),
            partId: txt.optional(),
            accent: accentEnum.optional(),
          }),
        )
        .optional(),
      bars: z
        .array(
          z.object({
            x: txt,
            value: z.number(),
            highlighted: z.boolean().optional(),
            partId: txt.optional(),
          }),
        )
        .optional(),
      markers: z
        .array(
          z.object({
            value: z.number(),
            label: txt,
            partId: txt.optional(),
            accent: accentEnum.optional(),
          }),
        )
        .optional(),
    })
    .optional(),
  graph: z
    .object({
      xMin: z.number(),
      xMax: z.number(),
      yMin: z.number(),
      yMax: z.number(),
      xLabel: txt.optional(),
      yLabel: txt.optional(),
      series: z.array(
        z.object({
          id: txt,
          label: txt,
          points: z.array(z.object({ x: z.number(), y: z.number() })),
          dashed: z.boolean().optional(),
          accent: accentEnum.optional(),
        }),
      ),
      verticalLines: z
        .array(
          z.object({
            x: z.number(),
            label: txt,
            dashed: z.boolean().optional(),
            partId: txt.optional(),
          }),
        )
        .optional(),
      horizontalLines: z
        .array(
          z.object({
            y: z.number(),
            label: txt,
            dashed: z.boolean().optional(),
            partId: txt.optional(),
          }),
        )
        .optional(),
      highlights: z
        .array(
          z.object({
            x: z.number(),
            y: z.number(),
            label: txt,
            hollow: z.boolean().optional(),
            partId: txt.optional(),
          }),
        )
        .optional(),
      interactiveScrubber: z.boolean().optional(),
    })
    .optional(),
  truthTable: z
    .object({
      columns: z.array(
        z.object({
          id: txt,
          label: txt,
          isTarget: z.boolean().optional(),
          partId: txt.optional(),
        }),
      ),
      rows: z.array(
        z.object({
          id: txt,
          cells: z.array(txt),
          partId: txt.optional(),
          highlighted: z.boolean().optional(),
        }),
      ),
      revealStepByStep: z.boolean().optional(),
    })
    .optional(),
  conceptMap: z
    .object({
      layout: z.enum(CONCEPT_MAP_LAYOUTS).optional(),
      leftGroupLabel: txt.optional(),
      rightGroupLabel: txt.optional(),
      nodes: z.array(
        z.object({
          id: txt,
          label: txt,
          group: z.enum(CONCEPT_MAP_GROUPS).optional(),
          partId: txt.optional(),
          accent: accentEnum.optional(),
        }),
      ),
      edges: z.array(
        z.object({
          id: txt,
          from: txt,
          to: txt,
          label: txt.optional(),
          directed: z.boolean().optional(),
          partId: txt.optional(),
        }),
      ),
    })
    .optional(),
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function sanitizeText(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = stripControlCharacters(value).trim();
  if (!cleaned || DANGEROUS_LATEX_RE.test(cleaned)) return undefined;
  return cleaned.slice(0, maxLen);
}

function sanitizeId(value: unknown): string | undefined {
  return sanitizeText(value, 48);
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function sanitizeAccent(value: unknown): TutorVisualAccent | undefined {
  return typeof value === "string" && (ACCENTS as readonly string[]).includes(value)
    ? (value as TutorVisualAccent)
    : undefined;
}

function resolvePartId(value: unknown, validPartIds: ReadonlySet<string>): string | undefined {
  const id = sanitizeId(value);
  return id && validPartIds.has(id) ? id : undefined;
}

function normalizeParts(raw: unknown): TutorVisualPart[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const parts: TutorVisualPart[] = [];
  for (const item of raw) {
    if (parts.length >= 8 || !isRecord(item)) continue;
    const id = sanitizeId(item.id);
    const label = sanitizeText(item.label, 80);
    const explanation = sanitizeText(item.explanation, 400);
    if (!id || !label || !explanation || seen.has(id)) continue;
    seen.add(id);
    const formula = sanitizeText(item.formula, 180);
    const accent = sanitizeAccent(item.accent);
    parts.push({
      id,
      label,
      explanation,
      ...(formula ? { formula } : {}),
      ...(accent ? { accent } : {}),
    });
  }
  return parts;
}

function normalizeVenn(raw: unknown, validPartIds: ReadonlySet<string>): VennDiagramData | undefined {
  if (!isRecord(raw) || !Array.isArray(raw.sets) || !Array.isArray(raw.regions)) return undefined;
  const seenSets = new Set<VennSetId>();
  const sets: VennDiagramSet[] = [];
  for (const item of raw.sets) {
    if (sets.length >= 3 || !isRecord(item)) continue;
    const id = item.id;
    const label = sanitizeText(item.label, 80);
    if (
      typeof id !== "string" ||
      !(VENN_SET_IDS as readonly string[]).includes(id) ||
      !label ||
      seenSets.has(id as VennSetId)
    ) {
      continue;
    }
    seenSets.add(id as VennSetId);
    sets.push({ id: id as VennSetId, label });
  }
  if (sets.length < 2) return undefined;

  const seenRegions = new Set<VennRegionId>();
  const regions: VennDiagramRegion[] = [];
  for (const item of raw.regions) {
    if (regions.length >= 9 || !isRecord(item)) continue;
    const id = item.id;
    if (
      typeof id !== "string" ||
      !(VENN_REGION_IDS as readonly string[]).includes(id) ||
      seenRegions.has(id as VennRegionId)
    ) {
      continue;
    }
    seenRegions.add(id as VennRegionId);
    const label = sanitizeText(item.label, 80);
    const partId = resolvePartId(item.partId, validPartIds);
    const highlighted = typeof item.highlighted === "boolean" ? item.highlighted : undefined;
    regions.push({
      id: id as VennRegionId,
      ...(label ? { label } : {}),
      ...(partId ? { partId } : {}),
      ...(highlighted !== undefined ? { highlighted } : {}),
    });
  }
  if (regions.length < 2) return undefined;

  return {
    sets,
    regions,
    ...(typeof raw.showSetOperations === "boolean"
      ? { showSetOperations: raw.showSetOperations }
      : {}),
  };
}

function hasTreeCycle(nodes: readonly ProbabilityTreeNode[]): boolean {
  const parentMap = new Map<string, string | null>(nodes.map((n) => [n.id, n.parentId]));
  for (const node of nodes) {
    const visited = new Set<string>();
    let current: string | null = node.id;
    while (current !== null) {
      if (visited.has(current)) return true;
      visited.add(current);
      const next = parentMap.get(current);
      if (next === undefined) return true;
      current = next;
    }
  }
  return false;
}

function normalizeTree(raw: unknown, validPartIds: ReadonlySet<string>): ProbabilityTreeData | undefined {
  if (!isRecord(raw) || !Array.isArray(raw.nodes)) return undefined;
  const rootLabel = sanitizeText(raw.rootLabel, 80);
  if (!rootLabel) return undefined;

  const seen = new Set<string>();
  const candidateNodes: ProbabilityTreeNode[] = [];
  for (const item of raw.nodes) {
    if (candidateNodes.length >= 16 || !isRecord(item)) continue;
    const id = sanitizeId(item.id);
    const label = sanitizeText(item.label, 80);
    const parentId =
      item.parentId === null ||
      item.parentId === undefined ||
      (typeof item.parentId === "string" && item.parentId.trim() === "")
        ? null
        : sanitizeId(item.parentId);
    if (!id || !label || parentId === undefined || seen.has(id) || parentId === id) continue;
    seen.add(id);
    const branchLabel = sanitizeText(item.branchLabel, 80);
    const nodeType =
      typeof item.nodeType === "string" && (TREE_NODE_TYPES as readonly string[]).includes(item.nodeType)
        ? (item.nodeType as ProbabilityTreeNode["nodeType"])
        : undefined;
    const partId = resolvePartId(item.partId, validPartIds);
    candidateNodes.push({
      id,
      parentId,
      label,
      ...(branchLabel ? { branchLabel } : {}),
      ...(nodeType ? { nodeType } : {}),
      ...(partId ? { partId } : {}),
    });
  }

  const nodeIds = new Set(candidateNodes.map((n) => n.id));
  const nodes = candidateNodes.filter((n) => n.parentId === null || nodeIds.has(n.parentId));
  if (nodes.length < 2 || !nodes.some((n) => n.parentId === null) || hasTreeCycle(nodes)) {
    return undefined;
  }
  return { rootLabel, nodes };
}

function normalizeDistribution(
  raw: unknown,
  validPartIds: ReadonlySet<string>,
): DistributionPlotData | undefined {
  if (!isRecord(raw)) return undefined;
  const variant = raw.variant;
  if (
    typeof variant !== "string" ||
    !(DISTRIBUTION_VARIANTS as readonly string[]).includes(variant)
  ) {
    return undefined;
  }

  const xLabel = sanitizeText(raw.xLabel, 80);
  const yLabel = sanitizeText(raw.yLabel, 80);
  const mean = finiteNumber(raw.mean);
  const stdDev = finiteNumber(raw.stdDev);
  const min = finiteNumber(raw.min);
  const max = finiteNumber(raw.max);

  const shadedIntervals: DistributionInterval[] = [];
  if (Array.isArray(raw.shadedIntervals)) {
    for (const item of raw.shadedIntervals) {
      if (shadedIntervals.length >= 6 || !isRecord(item)) continue;
      const from = finiteNumber(item.from);
      const to = finiteNumber(item.to);
      if (from === undefined || to === undefined || from >= to) continue;
      const label = sanitizeText(item.label, 80);
      const partId = resolvePartId(item.partId, validPartIds);
      const accent = sanitizeAccent(item.accent);
      shadedIntervals.push({
        from,
        to,
        ...(label ? { label } : {}),
        ...(partId ? { partId } : {}),
        ...(accent ? { accent } : {}),
      });
    }
  }

  const bars: DistributionBar[] = [];
  if (Array.isArray(raw.bars)) {
    for (const item of raw.bars) {
      if (bars.length >= 16 || !isRecord(item)) continue;
      const x = sanitizeText(item.x, 80);
      const value = finiteNumber(item.value);
      if (!x || value === undefined || value < 0) continue;
      const highlighted = typeof item.highlighted === "boolean" ? item.highlighted : undefined;
      const partId = resolvePartId(item.partId, validPartIds);
      bars.push({
        x,
        value,
        ...(highlighted !== undefined ? { highlighted } : {}),
        ...(partId ? { partId } : {}),
      });
    }
  }

  const markers: DistributionMarker[] = [];
  if (Array.isArray(raw.markers)) {
    for (const item of raw.markers) {
      if (markers.length >= 8 || !isRecord(item)) continue;
      const value = finiteNumber(item.value);
      const label = sanitizeText(item.label, 80);
      if (value === undefined || !label) continue;
      const partId = resolvePartId(item.partId, validPartIds);
      const accent = sanitizeAccent(item.accent);
      markers.push({
        value,
        label,
        ...(partId ? { partId } : {}),
        ...(accent ? { accent } : {}),
      });
    }
  }

  if (variant === "normal") {
    if (mean === undefined || stdDev === undefined || stdDev <= 0) return undefined;
  } else if (variant === "discrete_bars") {
    if (bars.length < 2) return undefined;
  } else if (markers.length < 2 && shadedIntervals.length < 1) {
    return undefined;
  }

  return {
    variant: variant as DistributionPlotData["variant"],
    ...(xLabel ? { xLabel } : {}),
    ...(yLabel ? { yLabel } : {}),
    ...(mean !== undefined ? { mean } : {}),
    ...(stdDev !== undefined ? { stdDev } : {}),
    ...(min !== undefined ? { min } : {}),
    ...(max !== undefined && (min === undefined || max > min) ? { max } : {}),
    ...(shadedIntervals.length ? { shadedIntervals } : {}),
    ...(bars.length ? { bars } : {}),
    ...(markers.length ? { markers } : {}),
  };
}

function normalizeGraph(raw: unknown, validPartIds: ReadonlySet<string>): FunctionGraphData | undefined {
  if (!isRecord(raw) || !Array.isArray(raw.series)) return undefined;
  const xMin = finiteNumber(raw.xMin);
  const xMax = finiteNumber(raw.xMax);
  const yMin = finiteNumber(raw.yMin);
  const yMax = finiteNumber(raw.yMax);
  if (
    xMin === undefined ||
    xMax === undefined ||
    yMin === undefined ||
    yMax === undefined ||
    xMin >= xMax ||
    yMin >= yMax
  ) {
    return undefined;
  }

  const series: FunctionGraphSeries[] = [];
  for (const item of raw.series) {
    if (series.length >= 2 || !isRecord(item) || !Array.isArray(item.points)) continue;
    const id = sanitizeId(item.id);
    const label = sanitizeText(item.label, 80);
    if (!id || !label) continue;
    const points: FunctionGraphPoint[] = [];
    for (const pt of item.points) {
      if (points.length >= 40 || !isRecord(pt)) continue;
      const x = finiteNumber(pt.x);
      const y = finiteNumber(pt.y);
      if (x !== undefined && y !== undefined) points.push({ x, y });
    }
    if (points.length < 2) continue;
    const accent = sanitizeAccent(item.accent);
    series.push({
      id,
      label,
      points,
      ...(typeof item.dashed === "boolean" ? { dashed: item.dashed } : {}),
      ...(accent ? { accent } : {}),
    });
  }
  if (series.length < 1) return undefined;

  const verticalLines: FunctionGraphVerticalLine[] = [];
  if (Array.isArray(raw.verticalLines)) {
    for (const item of raw.verticalLines) {
      if (verticalLines.length >= 4 || !isRecord(item)) continue;
      const x = finiteNumber(item.x);
      const label = sanitizeText(item.label, 80);
      if (x === undefined || !label) continue;
      const partId = resolvePartId(item.partId, validPartIds);
      verticalLines.push({
        x,
        label,
        ...(typeof item.dashed === "boolean" ? { dashed: item.dashed } : {}),
        ...(partId ? { partId } : {}),
      });
    }
  }

  const horizontalLines: FunctionGraphHorizontalLine[] = [];
  if (Array.isArray(raw.horizontalLines)) {
    for (const item of raw.horizontalLines) {
      if (horizontalLines.length >= 4 || !isRecord(item)) continue;
      const y = finiteNumber(item.y);
      const label = sanitizeText(item.label, 80);
      if (y === undefined || !label) continue;
      const partId = resolvePartId(item.partId, validPartIds);
      horizontalLines.push({
        y,
        label,
        ...(typeof item.dashed === "boolean" ? { dashed: item.dashed } : {}),
        ...(partId ? { partId } : {}),
      });
    }
  }

  const highlights: FunctionGraphHighlight[] = [];
  if (Array.isArray(raw.highlights)) {
    for (const item of raw.highlights) {
      if (highlights.length >= 6 || !isRecord(item)) continue;
      const x = finiteNumber(item.x);
      const y = finiteNumber(item.y);
      const label = sanitizeText(item.label, 80);
      if (x === undefined || y === undefined || !label) continue;
      const partId = resolvePartId(item.partId, validPartIds);
      highlights.push({
        x,
        y,
        label,
        ...(typeof item.hollow === "boolean" ? { hollow: item.hollow } : {}),
        ...(partId ? { partId } : {}),
      });
    }
  }

  const xLabel = sanitizeText(raw.xLabel, 80);
  const yLabel = sanitizeText(raw.yLabel, 80);
  return {
    xMin,
    xMax,
    yMin,
    yMax,
    ...(xLabel ? { xLabel } : {}),
    ...(yLabel ? { yLabel } : {}),
    series,
    ...(verticalLines.length ? { verticalLines } : {}),
    ...(horizontalLines.length ? { horizontalLines } : {}),
    ...(highlights.length ? { highlights } : {}),
    ...(typeof raw.interactiveScrubber === "boolean"
      ? { interactiveScrubber: raw.interactiveScrubber }
      : {}),
  };
}

function normalizeTruthTable(
  raw: unknown,
  validPartIds: ReadonlySet<string>,
): TruthTableData | undefined {
  if (!isRecord(raw) || !Array.isArray(raw.columns) || !Array.isArray(raw.rows)) return undefined;
  const columns: TruthTableColumn[] = [];
  const seenCols = new Set<string>();
  for (const item of raw.columns) {
    if (columns.length >= 6 || !isRecord(item)) continue;
    const id = sanitizeId(item.id);
    const label = sanitizeText(item.label, 80);
    if (!id || !label || seenCols.has(id)) continue;
    seenCols.add(id);
    const partId = resolvePartId(item.partId, validPartIds);
    columns.push({
      id,
      label,
      ...(typeof item.isTarget === "boolean" ? { isTarget: item.isTarget } : {}),
      ...(partId ? { partId } : {}),
    });
  }
  if (columns.length < 2) return undefined;

  const rows: TruthTableRow[] = [];
  const seenRows = new Set<string>();
  for (const item of raw.rows) {
    if (rows.length >= 8 || !isRecord(item) || !Array.isArray(item.cells)) continue;
    const id = sanitizeId(item.id);
    if (!id || seenRows.has(id)) continue;
    seenRows.add(id);
    const cells: string[] = [];
    let hasUnsafeCell = false;
    for (let i = 0; i < columns.length; i += 1) {
      const rawCell = item.cells[i];
      if (rawCell === undefined) {
        cells.push("?");
        continue;
      }
      const cleaned = sanitizeText(rawCell, 80);
      if (!cleaned) {
        hasUnsafeCell = true;
        break;
      }
      cells.push(cleaned);
    }
    if (hasUnsafeCell) continue;
    const partId = resolvePartId(item.partId, validPartIds);
    rows.push({
      id,
      cells,
      ...(partId ? { partId } : {}),
      ...(typeof item.highlighted === "boolean" ? { highlighted: item.highlighted } : {}),
    });
  }
  if (rows.length < 2) return undefined;

  return {
    columns,
    rows,
    ...(typeof raw.revealStepByStep === "boolean"
      ? { revealStepByStep: raw.revealStepByStep }
      : {}),
  };
}

function normalizeConceptMap(
  raw: unknown,
  validPartIds: ReadonlySet<string>,
): ConceptMapData | undefined {
  if (!isRecord(raw) || !Array.isArray(raw.nodes) || !Array.isArray(raw.edges)) return undefined;
  const seenNodes = new Set<string>();
  const nodes: ConceptMapNode[] = [];
  for (const item of raw.nodes) {
    if (nodes.length >= 12 || !isRecord(item)) continue;
    const id = sanitizeId(item.id);
    const label = sanitizeText(item.label, 80);
    if (!id || !label || seenNodes.has(id)) continue;
    seenNodes.add(id);
    const group =
      typeof item.group === "string" && (CONCEPT_MAP_GROUPS as readonly string[]).includes(item.group)
        ? (item.group as ConceptMapNode["group"])
        : undefined;
    const partId = resolvePartId(item.partId, validPartIds);
    const accent = sanitizeAccent(item.accent);
    nodes.push({
      id,
      label,
      ...(group ? { group } : {}),
      ...(partId ? { partId } : {}),
      ...(accent ? { accent } : {}),
    });
  }
  if (nodes.length < 2) return undefined;

  const seenEdges = new Set<string>();
  const edges: ConceptMapEdge[] = [];
  for (const item of raw.edges) {
    if (edges.length >= 18 || !isRecord(item)) continue;
    const id = sanitizeId(item.id);
    const from = sanitizeId(item.from);
    const to = sanitizeId(item.to);
    if (!id || !from || !to || seenEdges.has(id) || !seenNodes.has(from) || !seenNodes.has(to)) {
      continue;
    }
    seenEdges.add(id);
    const label = sanitizeText(item.label, 80);
    const partId = resolvePartId(item.partId, validPartIds);
    edges.push({
      id,
      from,
      to,
      ...(label ? { label } : {}),
      ...(typeof item.directed === "boolean" ? { directed: item.directed } : {}),
      ...(partId ? { partId } : {}),
    });
  }

  const layout =
    typeof raw.layout === "string" && (CONCEPT_MAP_LAYOUTS as readonly string[]).includes(raw.layout)
      ? (raw.layout as ConceptMapData["layout"])
      : undefined;
  const leftGroupLabel = sanitizeText(raw.leftGroupLabel, 80);
  const rightGroupLabel = sanitizeText(raw.rightGroupLabel, 80);
  return {
    ...(layout ? { layout } : {}),
    ...(leftGroupLabel ? { leftGroupLabel } : {}),
    ...(rightGroupLabel ? { rightGroupLabel } : {}),
    nodes,
    edges,
  };
}

/**
 * Validates, clamps, and sanitizes an untrusted `TutorVisual` payload from Gemini or Firestore.
 * Drops mismatched sibling payloads and returns `undefined` instead of throwing if invalid.
 *
 * @param raw - Candidate visual object from model JSON or stored message.
 * @returns Sanitized {@link TutorVisual} or `undefined` when non-renderable.
 */
export function normalizeTutorVisual(raw: unknown): TutorVisual | undefined {
  if (!isRecord(raw)) return undefined;
  const kind = raw.kind;
  if (typeof kind !== "string" || !(TUTOR_VISUAL_KINDS as readonly string[]).includes(kind)) {
    return undefined;
  }

  const title = sanitizeText(raw.title, 140);
  if (!title) return undefined;
  const parts = normalizeParts(raw.parts);
  if (parts.length < 1) return undefined;

  const validPartIds = new Set(parts.map((part) => part.id));
  const caption = sanitizeText(raw.caption, 280);
  const interactiveHint = sanitizeText(raw.interactiveHint, 180);

  const base = {
    kind: kind as TutorVisualKind,
    title,
    ...(caption ? { caption } : {}),
    ...(interactiveHint ? { interactiveHint } : {}),
    parts,
  };

  switch (base.kind) {
    case "venn_diagram": {
      const venn = normalizeVenn(raw.venn, validPartIds);
      return venn ? { ...base, venn } : undefined;
    }
    case "probability_tree": {
      const tree = normalizeTree(raw.tree, validPartIds);
      return tree ? { ...base, tree } : undefined;
    }
    case "distribution_plot": {
      const distribution = normalizeDistribution(raw.distribution, validPartIds);
      return distribution ? { ...base, distribution } : undefined;
    }
    case "function_graph": {
      const graph = normalizeGraph(raw.graph, validPartIds);
      return graph ? { ...base, graph } : undefined;
    }
    case "truth_table": {
      const truthTable = normalizeTruthTable(raw.truthTable, validPartIds);
      return truthTable ? { ...base, truthTable } : undefined;
    }
    case "concept_map": {
      const conceptMap = normalizeConceptMap(raw.conceptMap, validPartIds);
      return conceptMap ? { ...base, conceptMap } : undefined;
    }
  }
}

/**
 * Extracts all human-readable text strings from a `TutorVisual` for server answer-leak checks.
 *
 * @param visual - Optional sanitized visual attachment.
 * @returns Array of non-empty strings contained in the visual.
 */
export function extractVisualText(visual?: TutorVisual): string[] {
  if (!visual) return [];
  const texts: string[] = [visual.title];
  if (visual.caption) texts.push(visual.caption);
  if (visual.interactiveHint) texts.push(visual.interactiveHint);
  for (const part of visual.parts) {
    texts.push(part.label, part.explanation);
    if (part.formula) texts.push(part.formula);
  }

  if (visual.venn) {
    for (const s of visual.venn.sets) texts.push(s.label);
    for (const r of visual.venn.regions) {
      if (r.label) texts.push(r.label);
    }
  }
  if (visual.tree) {
    texts.push(visual.tree.rootLabel);
    for (const n of visual.tree.nodes) {
      texts.push(n.label);
      if (n.branchLabel) texts.push(n.branchLabel);
    }
  }
  if (visual.distribution) {
    if (visual.distribution.xLabel) texts.push(visual.distribution.xLabel);
    if (visual.distribution.yLabel) texts.push(visual.distribution.yLabel);
    for (const iv of visual.distribution.shadedIntervals ?? []) {
      if (iv.label) texts.push(iv.label);
    }
    for (const bar of visual.distribution.bars ?? []) {
      texts.push(bar.x, String(bar.value));
    }
    for (const mk of visual.distribution.markers ?? []) {
      texts.push(mk.label, String(mk.value));
    }
  }
  if (visual.graph) {
    if (visual.graph.xLabel) texts.push(visual.graph.xLabel);
    if (visual.graph.yLabel) texts.push(visual.graph.yLabel);
    for (const s of visual.graph.series) texts.push(s.label);
    for (const vl of visual.graph.verticalLines ?? []) texts.push(vl.label, String(vl.x));
    for (const hl of visual.graph.horizontalLines ?? []) texts.push(hl.label, String(hl.y));
    for (const pt of visual.graph.highlights ?? []) {
      texts.push(pt.label, `(${pt.x}, ${pt.y})`);
    }
  }
  if (visual.truthTable) {
    for (const col of visual.truthTable.columns) texts.push(col.label);
    for (const row of visual.truthTable.rows) texts.push(...row.cells);
  }
  if (visual.conceptMap) {
    if (visual.conceptMap.leftGroupLabel) texts.push(visual.conceptMap.leftGroupLabel);
    if (visual.conceptMap.rightGroupLabel) texts.push(visual.conceptMap.rightGroupLabel);
    for (const n of visual.conceptMap.nodes) texts.push(n.label);
    for (const e of visual.conceptMap.edges) {
      if (e.label) texts.push(e.label);
    }
  }

  return texts.filter((entry) => entry.trim().length > 0);
}

/**
 * Produces a compact one-line summary of an attached visual for Gemini conversation memory
 * so follow-up turns remain aware of prior diagrams without embedding full visual JSON.
 *
 * @param visual - Optional visual attached to a prior tutor message.
 * @returns Single-line summary tag or `undefined` when no visual is present.
 */
export function summarizeVisualForContext(visual?: TutorVisual): string | undefined {
  if (!visual) return undefined;
  return `[Diagram shown: ${visual.kind} — ${visual.title}]`;
}
