import type { TutorVisualAccent, TutorVisualKind } from "@mindguide/contracts";

export interface VisualAccentPalette {
  stroke: string;
  fill: string;
  fillStrong: string;
  pillActive: string;
  badge: string;
}

const VISUAL_ACCENT_PALETTES: Record<TutorVisualAccent, VisualAccentPalette> = {
  violet: {
    stroke: "#7c3aed",
    fill: "rgba(124, 58, 237, 0.16)",
    fillStrong: "rgba(124, 58, 237, 0.34)",
    pillActive: "border-violet-500 bg-violet-100 text-violet-900 dark:border-violet-400 dark:bg-violet-950/70 dark:text-violet-100",
    badge: "bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300",
  },
  indigo: {
    stroke: "#4f46e5",
    fill: "rgba(79, 70, 229, 0.16)",
    fillStrong: "rgba(79, 70, 229, 0.34)",
    pillActive: "border-indigo-500 bg-indigo-100 text-indigo-900 dark:border-indigo-400 dark:bg-indigo-950/70 dark:text-indigo-100",
    badge: "bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300",
  },
  emerald: {
    stroke: "#059669",
    fill: "rgba(5, 150, 105, 0.16)",
    fillStrong: "rgba(5, 150, 105, 0.34)",
    pillActive: "border-emerald-500 bg-emerald-100 text-emerald-900 dark:border-emerald-400 dark:bg-emerald-950/70 dark:text-emerald-100",
    badge: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300",
  },
  amber: {
    stroke: "#d97706",
    fill: "rgba(217, 119, 6, 0.18)",
    fillStrong: "rgba(217, 119, 6, 0.36)",
    pillActive: "border-amber-500 bg-amber-100 text-amber-900 dark:border-amber-400 dark:bg-amber-950/70 dark:text-amber-100",
    badge: "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200",
  },
  sky: {
    stroke: "#0284c7",
    fill: "rgba(2, 132, 199, 0.16)",
    fillStrong: "rgba(2, 132, 199, 0.34)",
    pillActive: "border-sky-500 bg-sky-100 text-sky-900 dark:border-sky-400 dark:bg-sky-950/70 dark:text-sky-100",
    badge: "bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-200",
  },
  rose: {
    stroke: "#e11d48",
    fill: "rgba(225, 29, 72, 0.16)",
    fillStrong: "rgba(225, 29, 72, 0.34)",
    pillActive: "border-rose-500 bg-rose-100 text-rose-900 dark:border-rose-400 dark:bg-rose-950/70 dark:text-rose-100",
    badge: "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200",
  },
};

export const VISUAL_KIND_LABELS: Record<TutorVisualKind, string> = {
  venn_diagram: "Venn Diagram",
  probability_tree: "Probability Tree",
  distribution_plot: "Distribution Plot",
  function_graph: "Function Graph",
  truth_table: "Truth Table",
  concept_map: "Concept Diagram",
};

/**
 * Resolves the color palette for an optional visual accent token.
 *
 * @param accent - Optional accent color identifier.
 * @returns Color tokens for SVG strokes, fills, and pills.
 */
export function getAccentPalette(accent?: TutorVisualAccent): VisualAccentPalette {
  return VISUAL_ACCENT_PALETTES[accent ?? "violet"];
}

/** Shared props passed to every interactive visual sub-renderer. */
export interface VisualRendererProps<T> {
  data: T;
  selectedPartId: string | null;
  onSelectPart: (partId: string) => void;
}
