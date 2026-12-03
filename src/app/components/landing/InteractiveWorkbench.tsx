import { useId, useRef, useState, type KeyboardEvent } from "react";
import { ArrowRight, Check, LockKeyhole, RotateCcw } from "lucide-react";
import {
  WORKBENCH_SCENARIOS,
  type WorkbenchResponseMode,
  type WorkbenchScenarioId,
} from "./landing-data";
import { getNextRovingIndex } from "./roving-focus";

const WORKBENCH_STEPS = [
  { number: "1", label: "Understand" },
  { number: "2", label: "Justify" },
  { number: "3", label: "Solve" },
  { number: "4", label: "Interpret" },
] as const;

interface DiagramProps {
  mode: WorkbenchResponseMode;
}

function LogicImplicationSvg({ mode }: DiagramProps) {
  const idPrefix = useId();
  const navyArrowId = `${idPrefix}-arrow-navy`;
  const tealArrowId = `${idPrefix}-arrow-teal`;
  const brassArrowId = `${idPrefix}-arrow-brass`;
  const isJustified = mode === "justified";
  const isShortcut = mode === "shortcut";

  return (
    <svg
      viewBox="0 0 360 240"
      role="img"
      aria-label="Implication and contrapositive equivalence diagram"
      className="h-auto w-full"
    >
      <defs>
        <marker
          id={navyArrowId}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto"
        >
          <path d="M 0 1 L 8 5 L 0 9 z" fill="currentColor" />
        </marker>
        <marker
          id={tealArrowId}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto"
        >
          <path d="M 0 1 L 8 5 L 0 9 z" fill="var(--lp-accent)" />
        </marker>
        <marker
          id={brassArrowId}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto"
        >
          <path d="M 0 1 L 8 5 L 0 9 z" fill="var(--lp-brass)" />
        </marker>
      </defs>

      {/* Top row: Direct implication p -> q */}
      <rect
        x="24"
        y="30"
        width="124"
        height="52"
        rx="10"
        fill="var(--lp-surface-muted)"
        stroke={isShortcut ? "var(--lp-brass)" : "var(--lp-border-strong)"}
        strokeWidth={isShortcut ? 2 : 1.25}
      />
      <text
        x="86"
        y="53"
        textAnchor="middle"
        fill="var(--lp-ink)"
        fontSize="14"
        fontWeight="600"
      >
        p: n² is even
      </text>
      <text
        x="86"
        y="71"
        textAnchor="middle"
        fill="var(--lp-muted)"
        fontSize="13"
      >
        Hard to factor
      </text>

      <rect
        x="212"
        y="30"
        width="124"
        height="52"
        rx="10"
        fill="var(--lp-surface-muted)"
        stroke={isShortcut ? "var(--lp-brass)" : "var(--lp-border-strong)"}
        strokeWidth={isShortcut ? 2 : 1.25}
      />
      <text
        x="274"
        y="53"
        textAnchor="middle"
        fill="var(--lp-ink)"
        fontSize="14"
        fontWeight="600"
      >
        q: n is even
      </text>
      <text
        x="274"
        y="71"
        textAnchor="middle"
        fill="var(--lp-muted)"
        fontSize="13"
      >
        Target claim
      </text>

      <line
        x1="148"
        y1="56"
        x2="206"
        y2="56"
        stroke={isShortcut ? "var(--lp-brass)" : "var(--lp-ink)"}
        strokeWidth="1.75"
        strokeDasharray={isShortcut ? "5 4" : undefined}
        markerEnd={isShortcut ? `url(#${brassArrowId})` : `url(#${navyArrowId})`}
      />
      <text
        x="180"
        y="22"
        textAnchor="middle"
        fill="var(--lp-muted)"
        fontSize="13"
      >
        Direct: p → q
      </text>

      {/* Equivalence connector */}
      <line
        x1="180"
        y1="94"
        x2="180"
        y2="132"
        stroke={isJustified ? "var(--lp-accent)" : "var(--lp-border-strong)"}
        strokeWidth="1.5"
        strokeDasharray="3 3"
      />
      <rect
        x="116"
        y="102"
        width="128"
        height="24"
        rx="12"
        fill="var(--lp-surface)"
        stroke={isJustified ? "var(--lp-accent)" : "var(--lp-border-strong)"}
        strokeWidth="1.25"
      />
      <text
        x="180"
        y="118"
        textAnchor="middle"
        fill={isJustified ? "var(--lp-accent)" : "var(--lp-muted)"}
        fontSize="13"
        fontWeight="600"
      >
        Equivalence (≡)
      </text>

      {/* Bottom row: Contrapositive ~q -> ~p */}
      <rect
        x="24"
        y="148"
        width="124"
        height="58"
        rx="10"
        fill={isJustified ? "var(--lp-accent-soft)" : "var(--lp-surface-muted)"}
        stroke={isJustified ? "var(--lp-accent)" : "var(--lp-border-strong)"}
        strokeWidth={isJustified ? 2 : 1.25}
      />
      <text
        x="86"
        y="173"
        textAnchor="middle"
        fill="var(--lp-ink)"
        fontSize="14"
        fontWeight="600"
      >
        ¬q: n = 2k + 1
      </text>
      <text
        x="86"
        y="193"
        textAnchor="middle"
        fill={isJustified ? "var(--lp-accent)" : "var(--lp-muted)"}
        fontSize="13"
      >
        Assume n odd
      </text>

      <rect
        x="212"
        y="148"
        width="124"
        height="58"
        rx="10"
        fill={isJustified ? "var(--lp-brass-soft)" : "var(--lp-surface-muted)"}
        stroke={isJustified ? "var(--lp-brass)" : "var(--lp-border-strong)"}
        strokeWidth={isJustified ? 2 : 1.25}
      />
      <text
        x="274"
        y="173"
        textAnchor="middle"
        fill="var(--lp-ink)"
        fontSize="14"
        fontWeight="600"
      >
        ¬p: n² odd
      </text>
      <text
        x="274"
        y="193"
        textAnchor="middle"
        fill={isJustified ? "var(--lp-brass)" : "var(--lp-muted)"}
        fontSize="13"
      >
        2(2k² + 2k) + 1
      </text>

      <line
        x1="148"
        y1="177"
        x2="206"
        y2="177"
        stroke={isJustified ? "var(--lp-accent)" : "var(--lp-muted)"}
        strokeWidth="2"
        markerEnd={isJustified ? `url(#${tealArrowId})` : `url(#${navyArrowId})`}
      />
      <text
        x="180"
        y="227"
        textAnchor="middle"
        fill={isJustified ? "var(--lp-accent)" : "var(--lp-muted)"}
        fontSize="13"
        fontWeight="600"
      >
        Contrapositive: ¬q → ¬p
      </text>
    </svg>
  );
}

function BayesTreeSvg({ mode }: DiagramProps) {
  const isJustified = mode === "justified";
  const isShortcut = mode === "shortcut";

  return (
    <svg
      viewBox="0 0 360 240"
      role="img"
      aria-label="Bayes probability tree separating true positives and false positives"
      className="h-auto w-full"
    >
      {/* Root */}
      <circle
        cx="38"
        cy="120"
        r="16"
        fill="var(--lp-surface-muted)"
        stroke="var(--lp-border-strong)"
        strokeWidth="1.5"
      />
      <text
        x="38"
        y="125"
        textAnchor="middle"
        fill="var(--lp-ink)"
        fontSize="13"
        fontWeight="700"
      >
        Pop
      </text>

      {/* Top branch: Condition (0.02) */}
      <line
        x1="54"
        y1="112"
        x2="132"
        y2="62"
        stroke={isJustified ? "var(--lp-accent)" : "var(--lp-ink)"}
        strokeWidth={isJustified ? 2.25 : 1.5}
      />
      <text
        x="75"
        y="68"
        fill={isJustified ? "var(--lp-accent)" : "var(--lp-muted)"}
        fontSize="13"
        fontWeight="600"
      >
        0.02
      </text>
      <rect
        x="132"
        y="38"
        width="82"
        height="36"
        rx="8"
        fill={isJustified ? "var(--lp-accent-soft)" : "var(--lp-surface-muted)"}
        stroke={isJustified ? "var(--lp-accent)" : "var(--lp-border-strong)"}
        strokeWidth="1.5"
      />
      <text
        x="173"
        y="61"
        textAnchor="middle"
        fill="var(--lp-ink)"
        fontSize="13"
        fontWeight="600"
      >
        Cond (C)
      </text>

      {/* Top leaf: Positive given C (0.019) */}
      <line
        x1="214"
        y1="56"
        x2="254"
        y2="46"
        stroke={isJustified ? "var(--lp-accent)" : "var(--lp-ink)"}
        strokeWidth={isJustified ? 2.25 : 1.5}
      />
      <rect
        x="254"
        y="24"
        width="92"
        height="46"
        rx="8"
        fill={isJustified ? "var(--lp-accent-soft)" : "var(--lp-surface-muted)"}
        stroke={isJustified ? "var(--lp-accent)" : "var(--lp-border-strong)"}
        strokeWidth={isJustified ? 2 : 1.25}
      />
      <text
        x="300"
        y="44"
        textAnchor="middle"
        fill="var(--lp-ink)"
        fontSize="13"
        fontWeight="600"
      >
        + | 0.95
      </text>
      <text
        x="300"
        y="61"
        textAnchor="middle"
        fill={isJustified ? "var(--lp-accent)" : "var(--lp-muted)"}
        fontSize="13"
      >
        0.019 joint
      </text>

      {/* Bottom branch: Healthy (0.98) */}
      <line
        x1="54"
        y1="128"
        x2="132"
        y2="178"
        stroke={isShortcut ? "var(--lp-brass)" : "var(--lp-ink)"}
        strokeWidth={isShortcut || isJustified ? 2 : 1.5}
      />
      <text
        x="72"
        y="181"
        fill={isShortcut ? "var(--lp-brass)" : "var(--lp-muted)"}
        fontSize="13"
        fontWeight="600"
      >
        0.98
      </text>
      <rect
        x="132"
        y="162"
        width="82"
        height="36"
        rx="8"
        fill="var(--lp-surface-muted)"
        stroke={isShortcut ? "var(--lp-brass)" : "var(--lp-border-strong)"}
        strokeWidth="1.5"
      />
      <text
        x="173"
        y="185"
        textAnchor="middle"
        fill="var(--lp-ink)"
        fontSize="13"
        fontWeight="600"
      >
        Healthy
      </text>

      {/* Bottom leaf: False positive (0.098) */}
      <line
        x1="214"
        y1="180"
        x2="254"
        y2="170"
        stroke={isShortcut || isJustified ? "var(--lp-brass)" : "var(--lp-muted)"}
        strokeWidth={isShortcut || isJustified ? 2 : 1.5}
      />
      <rect
        x="254"
        y="146"
        width="92"
        height="46"
        rx="8"
        fill={
          isShortcut || isJustified
            ? "var(--lp-brass-soft)"
            : "var(--lp-surface-muted)"
        }
        stroke={
          isShortcut || isJustified
            ? "var(--lp-brass)"
            : "var(--lp-border-strong)"
        }
        strokeWidth={isShortcut || isJustified ? 2 : 1.25}
      />
      <text
        x="300"
        y="166"
        textAnchor="middle"
        fill="var(--lp-ink)"
        fontSize="13"
        fontWeight="600"
      >
        + | 0.10
      </text>
      <text
        x="300"
        y="183"
        textAnchor="middle"
        fill={isShortcut || isJustified ? "var(--lp-brass)" : "var(--lp-muted)"}
        fontSize="13"
      >
        0.098 false +
      </text>

      {/* Summary label */}
      <text
        x="180"
        y="224"
        textAnchor="middle"
        fill={isJustified ? "var(--lp-accent)" : "var(--lp-muted)"}
        fontSize="13"
        fontWeight="600"
      >
        {isJustified
          ? "P(C | +) = 0.019 / 0.117 ≈ 16.2%"
          : "Total + = 0.019 true + 0.098 false"}
      </text>
    </svg>
  );
}

function CombinatoricsSplitSvg({ mode }: DiagramProps) {
  const isJustified = mode === "justified";
  const isShortcut = mode === "shortcut";

  const cases = [
    { label: "2 Eng, 2 Ana", formula: "C(4,2) · C(6,2)", count: "90", y: 34 },
    { label: "3 Eng, 1 Ana", formula: "C(4,3) · C(6,1)", count: "24", y: 100 },
    { label: "4 Eng, 0 Ana", formula: "C(4,4) · C(6,0)", count: "1", y: 166 },
  ];

  return (
    <svg
      viewBox="0 0 360 240"
      role="img"
      aria-label="Disjoint case partition for combinatorics panel selection"
      className="h-auto w-full"
    >
      {cases.map((item) => (
        <g key={item.label}>
          <rect
            x="20"
            y={item.y}
            width="238"
            height="46"
            rx="10"
            fill={isJustified ? "var(--lp-accent-soft)" : "var(--lp-surface-muted)"}
            stroke={
              isJustified
                ? "var(--lp-accent)"
                : isShortcut
                  ? "var(--lp-brass)"
                  : "var(--lp-border-strong)"
            }
            strokeWidth={isJustified ? 1.75 : 1.25}
          />
          <text
            x="34"
            y={item.y + 20}
            fill="var(--lp-ink)"
            fontSize="13"
            fontWeight="600"
          >
            {item.label}
          </text>
          <text
            x="34"
            y={item.y + 37}
            fill="var(--lp-muted)"
            fontSize="13"
          >
            {item.formula}
          </text>
          <rect
            x="270"
            y={item.y}
            width="70"
            height="46"
            rx="10"
            fill={isJustified ? "var(--lp-brass-soft)" : "var(--lp-surface-muted)"}
            stroke={
              isJustified ? "var(--lp-brass)" : "var(--lp-border-strong)"
            }
            strokeWidth={isJustified ? 1.75 : 1.25}
          />
          <text
            x="305"
            y={item.y + 28}
            textAnchor="middle"
            fill="var(--lp-ink)"
            fontSize="14"
            fontWeight="700"
          >
            {item.count}
          </text>
        </g>
      ))}
      <text
        x="180"
        y="232"
        textAnchor="middle"
        fill={
          isJustified
            ? "var(--lp-accent)"
            : isShortcut
              ? "var(--lp-brass)"
              : "var(--lp-muted)"
        }
        fontSize="13"
        fontWeight="600"
      >
        {isJustified
          ? "Disjoint sum: 90 + 24 + 1 = 115 panels"
          : isShortcut
            ? "C(4,2) × C(8,2) overlaps cases 3 and 4"
            : "Disjoint cases prevent double-counting"}
      </text>
    </svg>
  );
}

/**
 * Renders the interactive above-the-fold Socratic reasoning workbench where
 * visitors can switch topics, test bare-answer interception vs. justified
 * reasoning, step through progressive hints, and inspect live math diagrams.
 *
 * @returns The interactive landing-page reasoning workbench section.
 */
export function InteractiveWorkbench() {
  const [scenarioId, setScenarioId] = useState<WorkbenchScenarioId>("logic");
  const [mode, setMode] = useState<WorkbenchResponseMode>("initial");
  const [hintTier, setHintTier] = useState<number>(0);
  const headingId = useId();
  const tabIdPrefix = useId();
  const topicTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const radioRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const scenario =
    WORKBENCH_SCENARIOS.find((item) => item.id === scenarioId) ??
    WORKBENCH_SCENARIOS[0];

  const handleSelectScenario = (nextId: WorkbenchScenarioId) => {
    setScenarioId(nextId);
    setMode("initial");
    setHintTier(0);
  };

  const handleTopicTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    const nextIndex = getNextRovingIndex(
      event.key,
      index,
      WORKBENCH_SCENARIOS.length,
      "horizontal",
    );
    if (nextIndex === null) {
      return;
    }
    const nextScenario = WORKBENCH_SCENARIOS[nextIndex];
    if (!nextScenario) {
      return;
    }
    event.preventDefault();
    handleSelectScenario(nextScenario.id);
    topicTabRefs.current[nextIndex]?.focus();
  };

  const handleRadioKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    const nextIndex =
      getNextRovingIndex(event.key, index, 2, "horizontal") ??
      getNextRovingIndex(event.key, index, 2, "vertical");
    if (nextIndex === null) {
      return;
    }
    event.preventDefault();
    setMode(nextIndex === 0 ? "shortcut" : "justified");
    radioRefs.current[nextIndex]?.focus();
  };

  const handleCycleHint = () => {
    setHintTier((prev) => (prev < 3 ? prev + 1 : 1));
  };

  const handleReset = () => {
    setMode("initial");
    setHintTier(0);
  };

  const activeStageIndex = mode === "justified" ? 3 : 1;
  const topicPanelId = `${tabIdPrefix}-topic-panel`;
  const activeTopicTabId = `${tabIdPrefix}-topic-tab-${scenario.id}`;

  return (
    <section
      aria-labelledby={headingId}
      className="mx-auto mt-10 w-full max-w-5xl rounded-2xl border border-[var(--lp-border)] bg-[var(--lp-surface)] text-left shadow-[0_24px_60px_-28px_rgba(15,23,42,0.14)] dark:shadow-[0_24px_60px_-28px_rgba(0,0,0,0.65)]"
    >
      <h2 id={headingId} className="sr-only">
        Interactive Socratic reasoning workbench
      </h2>

      {/* Top workbench bar */}
      <div className="flex flex-col gap-3 border-b border-[var(--lp-border)] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div
          role="tablist"
          aria-label="Choose a practice topic"
          className="inline-flex flex-wrap gap-1 rounded-xl bg-[var(--lp-surface-muted)] p-1"
        >
          {WORKBENCH_SCENARIOS.map((item, index) => {
            const isSelected = item.id === scenario.id;
            return (
              <button
                key={item.id}
                ref={(el) => {
                  topicTabRefs.current[index] = el;
                }}
                id={`${tabIdPrefix}-topic-tab-${item.id}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-controls={topicPanelId}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => handleSelectScenario(item.id)}
                onKeyDown={(event) => handleTopicTabKeyDown(event, index)}
                className={`lp-sm lp-transition-surface min-h-9 rounded-lg px-3 py-1.5 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lp-accent)] ${
                  isSelected
                    ? "bg-[var(--lp-surface)] text-[var(--lp-ink)] shadow-sm"
                    : "text-[var(--lp-muted)] hover:text-[var(--lp-ink)]"
                }`}
              >
                {item.topicLabel}
              </button>
            );
          })}
        </div>

        <p className="lp-sm font-medium text-[var(--lp-muted)]">
          {scenario.subjectLabel}
        </p>
      </div>

      {/* Main two-pane workbench */}
      <div
        id={topicPanelId}
        role="tabpanel"
        aria-labelledby={activeTopicTabId}
        tabIndex={0}
        className="grid divide-y divide-[var(--lp-border)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lp-accent)] lg:grid-cols-[1.15fr_0.85fr] lg:divide-x lg:divide-y-0"
      >
        {/* Left pane: Dialogue and gate interaction */}
        <div className="flex flex-col justify-between gap-6 p-5 sm:p-7">
          <div>
            {/* Compact 4-stage rail */}
            <ol
              aria-label="Reasoning stage progress"
              className="lp-tabular grid grid-cols-2 gap-2 border-b border-[var(--lp-border)] pb-4 sm:grid-cols-4"
            >
              {WORKBENCH_STEPS.map((step, index) => {
                const isDone =
                  mode === "justified" || index < activeStageIndex;
                const isCurrent =
                  mode !== "justified" && index === activeStageIndex;
                return (
                  <li
                    key={step.number}
                    aria-current={isCurrent ? "step" : undefined}
                    className={`lp-sm flex items-center gap-2 font-medium ${
                      isDone
                        ? "text-[var(--lp-accent)]"
                        : isCurrent
                          ? "font-semibold text-[var(--lp-ink)]"
                          : "text-[var(--lp-muted)]"
                    }`}
                  >
                    <span
                      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[0.875rem] font-semibold ${
                        isDone
                          ? "border-[var(--lp-btn-bg)] bg-[var(--lp-btn-bg)] text-white"
                          : isCurrent
                            ? "border-[var(--lp-ink)] text-[var(--lp-ink)]"
                            : "border-[var(--lp-border-strong)] text-[var(--lp-muted)]"
                      }`}
                    >
                      {isDone ? (
                        <>
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span className="sr-only">Completed</span>
                        </>
                      ) : (
                        step.number
                      )}
                    </span>
                    <span className="truncate">{step.label}</span>
                  </li>
                );
              })}
            </ol>

            {/* Problem statement */}
            <p className="lp-display mt-5 text-[1.0625rem] font-medium leading-[1.6] text-[var(--lp-ink)]">
              {scenario.prompt}
            </p>

            {/* Segmented action chooser: shortcut vs justified */}
            <div
              role="radiogroup"
              aria-label="Test how MINDGUIDE responds to your reasoning"
              className="mt-5 grid gap-2 sm:grid-cols-2"
            >
              <button
                ref={(el) => {
                  radioRefs.current[0] = el;
                }}
                type="button"
                role="radio"
                aria-checked={mode === "shortcut"}
                tabIndex={mode === "justified" ? -1 : 0}
                onClick={() => setMode("shortcut")}
                onKeyDown={(event) => handleRadioKeyDown(event, 0)}
                className={`lp-sm lp-transition-surface flex min-h-11 items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lp-accent)] ${
                  mode === "shortcut"
                    ? "border-[var(--lp-brass)] bg-[var(--lp-brass-soft)] text-[var(--lp-ink)]"
                    : "border-[var(--lp-border-strong)] bg-[var(--lp-surface)] text-[var(--lp-ink)] hover:border-[var(--lp-ink)]"
                }`}
              >
                <span>{scenario.shortcutAttempt.label}</span>
                <ArrowRight
                  className="h-4 w-4 shrink-0 text-[var(--lp-muted)]"
                  aria-hidden="true"
                />
              </button>

              <button
                ref={(el) => {
                  radioRefs.current[1] = el;
                }}
                type="button"
                role="radio"
                aria-checked={mode === "justified"}
                tabIndex={mode === "justified" ? 0 : -1}
                onClick={() => setMode("justified")}
                onKeyDown={(event) => handleRadioKeyDown(event, 1)}
                className={`lp-sm lp-transition-surface flex min-h-11 items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lp-accent)] ${
                  mode === "justified"
                    ? "border-[var(--lp-accent)] bg-[var(--lp-accent-soft)] text-[var(--lp-ink)]"
                    : "border-[var(--lp-border-strong)] bg-[var(--lp-surface)] text-[var(--lp-ink)] hover:border-[var(--lp-accent)]"
                }`}
              >
                <span>{scenario.justifiedAttempt.label}</span>
                <ArrowRight
                  className="h-4 w-4 shrink-0 text-[var(--lp-accent)]"
                  aria-hidden="true"
                />
              </button>
            </div>

            {/* Live transcript response ruled cleanly on the left */}
            <div className="mt-5 space-y-4">
              {mode !== "initial" ? (
                <div className="border-l-2 border-[var(--lp-border-strong)] pl-4">
                  <p className="lp-sm font-semibold text-[var(--lp-muted)]">
                    Student submission
                  </p>
                  <p className="lp-body mt-1 text-[var(--lp-ink)]">
                    {mode === "shortcut"
                      ? scenario.shortcutAttempt.learnerText
                      : scenario.justifiedAttempt.learnerText}
                  </p>
                </div>
              ) : null}

              <div aria-live="polite" className="space-y-4">
                <div
                  className={`border-l-2 pl-4 ${
                    mode === "shortcut"
                      ? "border-[var(--lp-brass)]"
                      : "border-[var(--lp-accent)]"
                  }`}
                >
                  <p className="lp-sm font-semibold text-[var(--lp-accent)]">
                    MINDGUIDE tutor
                  </p>
                  <p className="lp-body mt-1 text-[var(--lp-ink)]">
                    {mode === "initial"
                      ? scenario.initialTutorNote
                      : mode === "shortcut"
                        ? scenario.shortcutAttempt.tutorFeedback
                        : scenario.justifiedAttempt.tutorFeedback}
                  </p>

                  {mode === "shortcut" ? (
                    <p className="lp-sm mt-2 flex items-center gap-1.5 font-medium text-[var(--lp-brass)]">
                      <LockKeyhole className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{scenario.shortcutAttempt.missingCheck}</span>
                    </p>
                  ) : null}

                  {mode === "justified" ? (
                    <p className="lp-sm mt-2 font-medium text-[var(--lp-brass)]">
                      {scenario.justifiedAttempt.unlockedSolution}
                    </p>
                  ) : null}
                </div>

                {hintTier > 0 ? (
                  <div className="border-l-2 border-[var(--lp-border-strong)] pl-4">
                    <p className="lp-body text-[var(--lp-muted)]">
                      {scenario.progressiveHints[hintTier - 1]}
                    </p>
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          {/* Bottom hint & reset controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--lp-border)] pt-4">
            <button
              type="button"
              onClick={handleCycleHint}
              className="lp-sm lp-transition-ink inline-flex min-h-11 items-center gap-2 font-semibold text-[var(--lp-accent)] hover:text-[var(--lp-accent-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lp-accent)]"
            >
              <span>
                {hintTier === 0
                  ? "Need a hint? (Tier 1 of 3)"
                  : hintTier < 3
                    ? `Show next hint (Tier ${hintTier + 1} of 3)`
                    : "Cycle back to Tier 1 hint"}
              </span>
            </button>

            {(mode !== "initial" || hintTier > 0) && (
              <button
                type="button"
                onClick={handleReset}
                className="lp-sm lp-transition-ink inline-flex min-h-11 items-center gap-1.5 font-medium text-[var(--lp-muted)] hover:text-[var(--lp-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lp-accent)]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset problem</span>
              </button>
            )}
          </div>
        </div>

        {/* Right pane: Live SVG mathematical visualization */}
        <div className="flex flex-col justify-between bg-[var(--lp-surface-muted)]/45 p-5 sm:p-7">
          <div>
            <p className="lp-sm font-semibold text-[var(--lp-muted)]">
              Concept visual
            </p>
            <div className="mt-4">
              {scenario.id === "logic" ? (
                <LogicImplicationSvg mode={mode} />
              ) : scenario.id === "bayes" ? (
                <BayesTreeSvg mode={mode} />
              ) : (
                <CombinatoricsSplitSvg mode={mode} />
              )}
            </div>
          </div>

          <p className="lp-sm mt-4 border-t border-[var(--lp-border)] pt-4 text-[var(--lp-muted)]">
            {mode === "justified"
              ? "All four reasoning checks passed. Solution and formative evidence unlocked."
              : "Worked solution remains locked until the method and derivation are justified."}
          </p>
        </div>
      </div>
    </section>
  );
}
