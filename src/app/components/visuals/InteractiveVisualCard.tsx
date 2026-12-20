import { useState } from "react";
import { ChevronDown, ChevronUp, Sparkles } from "lucide-react";
import type { TutorVisual, TutorVisualPart } from "@mindguide/contracts";
import { FormattedMathText, MathText } from "../shared/MathText";
import { ConceptMapVisual } from "./ConceptMapVisual";
import { DistributionPlotVisual } from "./DistributionPlotVisual";
import { FunctionGraphVisual } from "./FunctionGraphVisual";
import { ProbabilityTreeVisual } from "./ProbabilityTreeVisual";
import { TruthTableVisual } from "./TruthTableVisual";
import { VISUAL_KIND_LABELS, getAccentPalette } from "./visual-theme";
import { VennDiagramVisual } from "./VennDiagramVisual";

const DELIMITED_FORMULA_RE = /(?:\$[^$\n]+\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\])/;
const MATH_FORMULA_SYNTAX_RE = /(?:\\[a-zA-Z]+|[=^_{}<>+\-*/×÷|∈⊆∪∩¬∧∨])/;
const MULTI_WORD_PROSE_RE = /\b[a-z]{3,}\s+[a-z]{3,}\s+[a-z]{3,}\b/i;

function renderVisualFormula(formula: string) {
  const trimmed = formula.trim();
  if (
    !DELIMITED_FORMULA_RE.test(trimmed) &&
    MATH_FORMULA_SYNTAX_RE.test(trimmed) &&
    !MULTI_WORD_PROSE_RE.test(trimmed)
  ) {
    return <MathText latex={trimmed} />;
  }
  return <FormattedMathText text={trimmed} />;
}

/** Props for {@link InteractiveVisualCard}. */
export interface InteractiveVisualCardProps {
  visual: TutorVisual;
}

function renderVisualBody(
  visual: TutorVisual,
  selectedPartId: string | null,
  onSelectPart: (partId: string) => void,
) {
  switch (visual.kind) {
    case "venn_diagram":
      return visual.venn ? (
        <VennDiagramVisual data={visual.venn} selectedPartId={selectedPartId} onSelectPart={onSelectPart} />
      ) : null;
    case "probability_tree":
      return visual.tree ? (
        <ProbabilityTreeVisual data={visual.tree} selectedPartId={selectedPartId} onSelectPart={onSelectPart} />
      ) : null;
    case "distribution_plot":
      return visual.distribution ? (
        <DistributionPlotVisual data={visual.distribution} selectedPartId={selectedPartId} onSelectPart={onSelectPart} />
      ) : null;
    case "function_graph":
      return visual.graph ? (
        <FunctionGraphVisual data={visual.graph} selectedPartId={selectedPartId} onSelectPart={onSelectPart} />
      ) : null;
    case "truth_table":
      return visual.truthTable ? (
        <TruthTableVisual data={visual.truthTable} selectedPartId={selectedPartId} onSelectPart={onSelectPart} />
      ) : null;
    case "concept_map":
      return visual.conceptMap ? (
        <ConceptMapVisual data={visual.conceptMap} selectedPartId={selectedPartId} onSelectPart={onSelectPart} />
      ) : null;
  }
}

/**
 * Renders an explorable, tappable diagram or interactive math visualization inside an
 * assistant message bubble, pairing the visual canvas with tappable part chips and a live
 * explanation panel.
 *
 * @param props - See {@link InteractiveVisualCardProps}.
 * @returns Interactive visual card element.
 */
export function InteractiveVisualCard({ visual }: InteractiveVisualCardProps) {
  const [expanded, setExpanded] = useState(true);
  const [selectedPartId, setSelectedPartId] = useState<string | null>(
    visual.parts[0]?.id ?? null,
  );

  const selectedPart: TutorVisualPart | undefined = visual.parts.find(
    (part) => part.id === selectedPartId,
  );

  const handleSelectPart = (partId: string) => {
    setSelectedPartId((prev) => (prev === partId ? null : partId));
  };

  return (
    <section
      aria-label={visual.title}
      className="mt-3 rounded-xl border border-slate-200/90 bg-slate-50/70 p-3 text-slate-800 dark:border-slate-700/80 dark:bg-slate-950/60 dark:text-slate-100"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-violet-700 dark:bg-violet-950/70 dark:text-violet-300">
              <Sparkles aria-hidden="true" className="h-3 w-3" />
              {VISUAL_KIND_LABELS[visual.kind]}
            </span>
          </div>
          <h4 className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
            <FormattedMathText text={visual.title} />
          </h4>
          {visual.caption && (
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              <FormattedMathText text={visual.caption} />
            </p>
          )}
        </div>
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <span>{expanded ? "Hide" : "Show"}</span>
          {expanded ? (
            <ChevronUp aria-hidden="true" className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {expanded && (
        <div className="mt-3 space-y-3">
          {renderVisualBody(visual, selectedPartId, handleSelectPart)}

          {/* Tappable label chips for mobile & keyboard accessibility */}
          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {visual.interactiveHint ?? "Tap a part below or on the diagram to inspect it:"}
            </p>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Diagram parts">
              {visual.parts.map((part) => {
                const active = selectedPartId === part.id;
                const palette = getAccentPalette(part.accent);
                return (
                  <button
                    key={part.id}
                    type="button"
                    aria-label={part.label}
                    aria-pressed={active}
                    onClick={() => handleSelectPart(part.id)}
                    className={`min-h-11 rounded-lg border px-3 py-1.5 text-xs font-medium transition motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                      active
                        ? palette.pillActive
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    }`}
                  >
                    <FormattedMathText text={part.label} />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Live explanation panel */}
          <div
            aria-live="polite"
            className="rounded-lg border border-slate-200/90 bg-white p-3 text-xs leading-5 text-slate-700 dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-200"
          >
            {selectedPart ? (
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-950 dark:text-white">
                    <FormattedMathText text={selectedPart.label} />
                  </span>
                  {selectedPart.formula && (
                    <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${getAccentPalette(selectedPart.accent).badge}`}>
                      {renderVisualFormula(selectedPart.formula)}
                    </span>
                  )}
                </div>
                <p>
                  <FormattedMathText text={selectedPart.explanation} />
                </p>
              </div>
            ) : (
              <p className="text-slate-500 dark:text-slate-400">
                Select any labeled part above to reveal its explanation.
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
