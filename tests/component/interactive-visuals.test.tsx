import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { TutorVisual } from "@mindguide/contracts";
import { TutorMessageBubble } from "@/app/components/session/TutorMessageBubble";

afterEach(cleanup);

const vennVisual: TutorVisual = {
  kind: "venn_diagram",
  title: "Set Operations Explorer",
  caption: "Inspect overlapping regions.",
  parts: [
    { id: "onlyA", label: "Only $A$", explanation: "Elements in $A$ outside $B$.", formula: "$A \\setminus B$" },
    { id: "both", label: "$A \\cap B$", explanation: "Elements shared by both sets.", formula: "$A \\cap B$" },
  ],
  venn: {
    sets: [
      { id: "A", label: "Set A" },
      { id: "B", label: "Set B" },
    ],
    regions: [
      { id: "onlyA", label: "Only A", partId: "onlyA" },
      { id: "both", label: "Both", partId: "both" },
      { id: "onlyB", label: "Only B" },
    ],
    showSetOperations: true,
  },
};

const treeVisual: TutorVisual = {
  kind: "probability_tree",
  title: "Two-Stage Probability Tree",
  parts: [
    { id: "hit", label: "First Success", explanation: "Initial branch with probability $p$." },
    { id: "joint", label: "Joint Outcome", explanation: "Multiply branch weights along the path." },
  ],
  tree: {
    rootLabel: "Start",
    nodes: [
      { id: "s1", parentId: null, label: "Success", branchLabel: "0.7", partId: "hit" },
      { id: "s2", parentId: "s1", label: "Follow-up", branchLabel: "0.5", partId: "joint" },
      { id: "f1", parentId: null, label: "Failure", branchLabel: "0.3" },
    ],
  },
};

const distributionVisual: TutorVisual = {
  kind: "distribution_plot",
  title: "Discrete Outcomes",
  parts: [
    { id: "b0", label: "x = 0", explanation: "Zero successes outcome." },
    { id: "b1", label: "x = 1", explanation: "One success outcome." },
  ],
  distribution: {
    variant: "discrete_bars",
    xLabel: "k",
    bars: [
      { x: "0", value: 0.25, partId: "b0" },
      { x: "1", value: 0.75, partId: "b1", highlighted: true },
    ],
  },
};

const graphVisual: TutorVisual = {
  kind: "function_graph",
  title: "Parabola Exploration",
  parts: [
    { id: "min", label: "Vertex", explanation: "Turning point at the origin." },
  ],
  graph: {
    xMin: -2,
    xMax: 2,
    yMin: 0,
    yMax: 4,
    series: [
      {
        id: "f",
        label: "f(x)",
        points: [
          { x: -2, y: 4 },
          { x: 0, y: 0 },
          { x: 2, y: 4 },
        ],
      },
    ],
    highlights: [{ x: 0, y: 0, label: "Origin", partId: "min" }],
    interactiveScrubber: true,
  },
};

const truthTableVisual: TutorVisual = {
  kind: "truth_table",
  title: "Implication Truth Table",
  parts: [
    { id: "imp", label: "p → q", explanation: "False only when p is true and q is false." },
    { id: "row2", label: "Counterexample Row", explanation: "True premise leading to false conclusion." },
  ],
  truthTable: {
    columns: [
      { id: "p", label: "p" },
      { id: "q", label: "q" },
      { id: "imp", label: "p → q", isTarget: true, partId: "imp" },
    ],
    rows: [
      { id: "r1", cells: ["T", "T", "T"] },
      { id: "r2", cells: ["T", "F", "F"], partId: "row2" },
    ],
    revealStepByStep: true,
  },
};

const conceptMapVisual: TutorVisual = {
  kind: "concept_map",
  title: "Function Mapping",
  parts: [
    { id: "dom", label: "Domain Element", explanation: "Each input maps to at most one output." },
  ],
  conceptMap: {
    layout: "bipartite",
    leftGroupLabel: "Domain",
    rightGroupLabel: "Codomain",
    nodes: [
      { id: "x1", label: "x₁", group: "left", partId: "dom" },
      { id: "y1", label: "y₁", group: "right" },
    ],
    edges: [{ id: "e1", from: "x1", to: "y1", label: "f" }],
  },
};

describe("interactive visual cards inside TutorMessageBubble", () => {
  it("renders Venn diagram with tappable regions, set operation toggles, and collapse control", () => {
    const { container } = render(
      <TutorMessageBubble role="assistant" text="Explore the sets below." visual={vennVisual} />,
    );
    expect(screen.getByText("Venn Diagram")).toBeVisible();
    expect(screen.getByText("Elements in", { exact: false })).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Venn region Both" }));
    expect(screen.getByText("Elements shared by both sets.")).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Set A ∪ Set B" }));
    expect(screen.getByRole("button", { name: "Set A ∪ Set B" })).toHaveAttribute("aria-pressed", "true");

    expect(container.querySelectorAll(".katex").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(screen.queryByRole("img", { name: "Interactive Venn diagram" })).toBeNull();
  });

  it("renders probability tree, distribution plot, function graph with scrubber, truth table with reveal toggle, and concept map", () => {
    const treeRender = render(<TutorMessageBubble role="assistant" text="Tree view" visual={treeVisual} />);
    fireEvent.click(treeRender.getByRole("button", { name: "Tree node Follow-up" }));
    expect(treeRender.getByText("Multiply branch weights along the path.")).toBeVisible();
    treeRender.unmount();

    const distRender = render(<TutorMessageBubble role="assistant" text="Bar view" visual={distributionVisual} />);
    fireEvent.click(distRender.getByRole("button", { name: "Bar 1: 0.75" }));
    expect(distRender.getByText("One success outcome.")).toBeVisible();
    distRender.unmount();

    const graphRender = render(<TutorMessageBubble role="assistant" text="Graph view" visual={graphVisual} />);
    const slider = graphRender.getByRole("slider", { name: "Explore x value" });
    fireEvent.change(slider, { target: { value: "1" } });
    expect(graphRender.getByText(/Explore x = 1\.00/)).toBeVisible();
    graphRender.unmount();

    const truthRender = render(<TutorMessageBubble role="assistant" text="Table view" visual={truthTableVisual} />);
    expect(truthRender.getByRole("button", { name: "Show target column" })).toBeVisible();
    fireEvent.click(truthRender.getByRole("button", { name: "Show target column" }));
    expect(truthRender.getByRole("button", { name: "Hide target column" })).toBeVisible();
    fireEvent.click(truthRender.getByRole("button", { name: "Counterexample Row" }));
    expect(truthRender.getByText("True premise leading to false conclusion.")).toBeVisible();
    truthRender.unmount();

    const conceptRender = render(<TutorMessageBubble role="assistant" text="Map view" visual={conceptMapVisual} />);
    expect(conceptRender.getByText("Each input maps to at most one output.")).toBeVisible();
    conceptRender.unmount();
  });

  it("positions internal probability tree labels below nodes, expands branch pills, and avoids leaf clipping", () => {
    const deepChainTree: TutorVisual = {
      kind: "probability_tree",
      title: "Two Dice Complementary View",
      parts: [
        { id: "d1", label: "Die 1", explanation: "Five of six outcomes are not a 6." },
        { id: "d2", label: "Die 2", explanation: "Rolls a 6 or not a 6 independently." },
      ],
      tree: {
        rootLabel: "Start Roll",
        nodes: [
          { id: "n1", parentId: null, label: "Roll 2 Dice", nodeType: "decision", partId: "d1" },
          { id: "n2", parentId: "n1", label: "Not a 6 on Die 1", branchLabel: "5/6", partId: "d1" },
          { id: "n3", parentId: "n2", label: "Not a 6 on Die 2", branchLabel: "5/6", partId: "d2" },
        ],
      },
    };

    const deepRender = render(<TutorMessageBubble role="assistant" text="Deep tree" visual={deepChainTree} />);
    const deepSvg = deepRender.getByRole("img", { name: "Interactive probability tree diagram" });
    const deepViewBox = deepSvg.getAttribute("viewBox")?.split(" ").map(Number) ?? [];
    const internalText1 = deepRender.getByText("Roll 2 Dice").closest("text");
    const internalText2 = deepRender.getByText("Not a 6 on Die 1").closest("text");
    const leafText = deepRender.getByText("Not a 6 on Die 2").closest("text");
    expect(internalText1).toHaveAttribute("text-anchor", "middle");
    expect(internalText2).toHaveAttribute("text-anchor", "middle");
    expect(leafText).toHaveAttribute("text-anchor", "start");
    expect(Number(leafText?.getAttribute("x"))).toBeLessThan(deepViewBox[2] - 80);
    deepRender.unmount();

    const complementTree: TutorVisual = {
      kind: "probability_tree",
      title: "Applying the Complement Rule",
      parts: [
        { id: "c1", label: "P(No 6s) = 25/36", explanation: "Complement outcome." },
        { id: "c2", label: "P(At least one 6) = ?", explanation: "Found by subtracting P(No 6s) from 1." },
      ],
      tree: {
        rootLabel: "Total Probability (1)",
        nodes: [
          { id: "split", parentId: null, label: "1.00", nodeType: "decision" },
          { id: "comp", parentId: "split", label: "No 6s (25/36)", branchLabel: "Complement", partId: "c1" },
          { id: "want", parentId: "split", label: "At least one 6 (?)", branchLabel: "Desired Event", partId: "c2" },
        ],
      },
    };

    const compRender = render(<TutorMessageBubble role="assistant" text="Complement tree" visual={complementTree} />);
    const compSvg = compRender.getByRole("img", { name: "Interactive probability tree diagram" });
    const compViewBox = compSvg.getAttribute("viewBox")?.split(" ").map(Number) ?? [];
    const splitLabel = compRender.getByText("1.00").closest("text");
    const leafWant = compRender.getByText("At least one 6 (?)").closest("text");
    const desiredPillGroup = compRender.getByRole("button", { name: "Branch Desired Event" });
    const desiredPillRect = desiredPillGroup.querySelector("rect");

    expect(splitLabel).toHaveAttribute("text-anchor", "middle");
    expect(leafWant).toHaveAttribute("text-anchor", "start");
    expect(Number(desiredPillRect?.getAttribute("width"))).toBeGreaterThan(56);
    expect(Number(leafWant?.getAttribute("x"))).toBeLessThan(compViewBox[2] - 80);
    compRender.unmount();
  });

  it("renders undelimited mathematical formulas in part badges via KaTeX", () => {
    const visualWithUndelimitedFormula: TutorVisual = {
      ...distributionVisual,
      parts: [
        {
          id: "b0",
          label: "Total outcomes",
          explanation: "Multiply the 6 outcomes on each die.",
          formula: "6 \\times 6 = 36",
        },
        {
          id: "b1",
          label: "Complement",
          explanation: "Subtract from 1.",
          formula: "$1 - \\frac{25}{36}$",
        },
      ],
    };
    const { container } = render(
      <TutorMessageBubble role="assistant" text="Sample space" visual={visualWithUndelimitedFormula} />,
    );
    expect(container.querySelector(".katex-html")?.textContent).toContain("6×6=36");
    expect(container.querySelector(".katex-html")?.textContent).not.toContain("\\times");
    expect(container.querySelector(".katex")).not.toBeNull();
  });
});
