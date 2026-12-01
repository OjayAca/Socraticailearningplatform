// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { TutorVisual } from "@mindguide/contracts";
import {
  extractVisualText,
  normalizeTutorVisual,
  summarizeVisualForContext,
} from "../../src/lib/learning/visual-spec";
import { historyMessage, studentMessage } from "../../src/lib/learning/student-response";
import {
  SYSTEM_PROMPT,
  exposesAnswer,
  turnJsonSchema,
  visualExposesAnswer,
} from "../../server/gemini";

const sampleVenn: TutorVisual = {
  kind: "venn_diagram",
  title: "Events $A$ and $B$",
  caption: "Compare overlapping and exclusive outcomes.",
  parts: [
    { id: "onlyA", label: "Only $A$", explanation: "Outcomes in $A$ but not $B$.", formula: "$A \\setminus B$" },
    { id: "both", label: "$A \\cap B$", explanation: "Outcomes shared by both events.", formula: "$P(A \\cap B)$" },
  ],
  venn: {
    sets: [
      { id: "A", label: "Event A" },
      { id: "B", label: "Event B" },
    ],
    regions: [
      { id: "onlyA", label: "Only A", partId: "onlyA" },
      { id: "both", label: "A ∩ B", partId: "both", highlighted: true },
      { id: "onlyB", label: "Only B" },
    ],
    showSetOperations: true,
  },
};

describe("tutor visual spec, schema budget, and sanitization", () => {
  it("keeps serialized turnJsonSchema + SYSTEM_PROMPT well within the 32k Gemini prompt budget and strips FSM-bloating constraints on visual", () => {
    const schemaLength = JSON.stringify(turnJsonSchema).length;
    expect(schemaLength).toBeLessThan(12_000);
    expect(schemaLength + SYSTEM_PROMPT.length + 4096).toBeLessThan(20_000);

    const visualSchemaJson = JSON.stringify((turnJsonSchema as { properties?: Record<string, unknown> }).properties?.visual);
    expect(visualSchemaJson).not.toContain('"minLength"');
    expect(visualSchemaJson).not.toContain('"maxLength"');
    expect(visualSchemaJson).not.toContain('"minItems"');
    expect(visualSchemaJson).not.toContain('"maxItems"');
    expect(visualSchemaJson).not.toContain('"anyOf"');
  });

  it("normalizes omitted or empty-string tree parentId values to null", () => {
    const tree = normalizeTutorVisual({
      kind: "probability_tree",
      title: "Root Branches",
      parts: [{ id: "p1", label: "Branch", explanation: "First split." }],
      tree: {
        rootLabel: "Start",
        nodes: [
          { id: "n1", label: "Event A", branchLabel: "0.5", partId: "p1" },
          { id: "n2", parentId: "", label: "Event B", branchLabel: "0.5" },
        ],
      },
    });
    expect(tree?.tree?.nodes[0].parentId).toBeNull();
    expect(tree?.tree?.nodes[1].parentId).toBeNull();
  });

  it("normalizes all 6 valid visual kinds and strips mismatched sibling objects", () => {
    const vennWithExtra = normalizeTutorVisual({
      ...sampleVenn,
      tree: { rootLabel: "Ignored", nodes: [] },
    });
    expect(vennWithExtra?.kind).toBe("venn_diagram");
    expect(vennWithExtra?.tree).toBeUndefined();

    const tree = normalizeTutorVisual({
      kind: "probability_tree",
      title: "Two-stage experiment",
      parts: [{ id: "p1", label: "Branch 1", explanation: "First outcome." }],
      tree: {
        rootLabel: "Start",
        nodes: [
          { id: "n1", parentId: null, label: "Pass", branchLabel: "0.6", partId: "p1" },
          { id: "n2", parentId: null, label: "Fail", branchLabel: "0.4" },
        ],
      },
    });
    expect(tree?.tree?.nodes).toHaveLength(2);

    const dist = normalizeTutorVisual({
      kind: "distribution_plot",
      title: "Normal Curve",
      parts: [{ id: "tail", label: "Upper Tail", explanation: "Values above mean + 1 SD." }],
      distribution: {
        variant: "normal",
        mean: 50,
        stdDev: 10,
        shadedIntervals: [{ from: 60, to: 85, label: "z > 1", partId: "tail" }],
      },
    });
    expect(dist?.distribution?.variant).toBe("normal");

    const graph = normalizeTutorVisual({
      kind: "function_graph",
      title: "Quadratic curve",
      parts: [{ id: "vertex", label: "Minimum", explanation: "Lowest point on the parabola." }],
      graph: {
        xMin: -3,
        xMax: 3,
        yMin: -1,
        yMax: 9,
        series: [{ id: "f", label: "f(x)", points: [{ x: -2, y: 4 }, { x: 0, y: 0 }, { x: 2, y: 4 }] }],
        highlights: [{ x: 0, y: 0, label: "Vertex", partId: "vertex" }],
        interactiveScrubber: true,
      },
    });
    expect(graph?.graph?.series[0].points).toHaveLength(3);

    const truth = normalizeTutorVisual({
      kind: "truth_table",
      title: "Conjunction",
      parts: [{ id: "col", label: "p ∧ q", explanation: "True only when both are true." }],
      truthTable: {
        columns: [
          { id: "p", label: "p" },
          { id: "q", label: "q" },
          { id: "pq", label: "p ∧ q", isTarget: true, partId: "col" },
        ],
        rows: [
          { id: "r1", cells: ["T", "T", "T"] },
          { id: "r2", cells: ["T", "F", "F"] },
        ],
        revealStepByStep: true,
      },
    });
    expect(truth?.truthTable?.rows).toHaveLength(2);

    const concept = normalizeTutorVisual({
      kind: "concept_map",
      title: "Mapping",
      parts: [{ id: "d", label: "Domain", explanation: "Input elements." }],
      conceptMap: {
        layout: "bipartite",
        nodes: [
          { id: "a", label: "1", group: "left", partId: "d" },
          { id: "b", label: "2", group: "right" },
        ],
        edges: [{ id: "e1", from: "a", to: "b", label: "f(1)" }],
      },
    });
    expect(concept?.conceptMap?.edges).toHaveLength(1);
  });

  it("drops malformed, cyclic, non-finite, or dangerous-LaTeX visuals gracefully", () => {
    expect(normalizeTutorVisual(null)).toBeUndefined();
    expect(normalizeTutorVisual({ kind: "venn_diagram", title: "No parts", parts: [] })).toBeUndefined();
    expect(
      normalizeTutorVisual({
        kind: "probability_tree",
        title: "Cyclic tree",
        parts: [{ id: "p1", label: "Loop", explanation: "Invalid" }],
        tree: {
          rootLabel: "Start",
          nodes: [
            { id: "a", parentId: "b", label: "A" },
            { id: "b", parentId: "a", label: "B" },
          ],
        },
      }),
    ).toBeUndefined();
    expect(
      normalizeTutorVisual({
        kind: "function_graph",
        title: "\\href{javascript:alert(1)}{bad}",
        parts: [{ id: "p1", label: "Point", explanation: "Safe" }],
        graph: {
          xMin: 0,
          xMax: 5,
          yMin: 0,
          yMax: 5,
          series: [{ id: "s", label: "f", points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }],
        },
      }),
    ).toBeUndefined();
    expect(
      normalizeTutorVisual({
        kind: "distribution_plot",
        title: "Bad normal",
        parts: [{ id: "p1", label: "SD", explanation: "Needs positive SD" }],
        distribution: { variant: "normal", mean: 0, stdDev: 0 },
      }),
    ).toBeUndefined();
  });

  it("detects leaked answers inside visuals and summarizes cleanly for context", () => {
    const leakingVisual: TutorVisual = {
      ...sampleVenn,
      parts: [{ id: "onlyA", label: "Answer", explanation: "The final answer is 42." }],
    };
    const reference = { finalAnswer: "42", answerSpecification: { kind: "number", value: 42 }, solutionSteps: [] };
    expect(visualExposesAnswer(leakingVisual, reference)).toBe(true);
    expect(
      exposesAnswer(
        {
          feedback: "Think about the overlap.",
          question: "Which region belongs to both sets?",
          evidence: [],
          leaksSolution: false,
          visual: leakingVisual,
        },
        reference,
      ),
    ).toBe(true);

    expect(extractVisualText(sampleVenn)).toContain("Events $A$ and $B$");
    expect(summarizeVisualForContext(sampleVenn)).toBe("[Diagram shown: venn_diagram — Events $A$ and $B$]");
  });

  it("preserves valid visuals and drops corrupt ones in client message schemas", () => {
    const parsedLive = studentMessage.parse({
      id: "m1",
      role: "assistant",
      phase: "problem_understanding",
      text: "Look at the overlap.",
      createdAt: 1000,
      visual: sampleVenn,
    });
    expect(parsedLive.visual?.kind).toBe("venn_diagram");

    const parsedCorrupt = historyMessage.parse({
      id: "m2",
      role: "assistant",
      phase: "problem_understanding",
      text: "Fallback text.",
      visual: { kind: "unknown_kind", title: "Broken" },
    });
    expect(parsedCorrupt.visual).toBeUndefined();
  });
});
