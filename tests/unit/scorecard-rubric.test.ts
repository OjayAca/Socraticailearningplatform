// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  INDICATOR_POINT_TABLES,
  computeDeterministicScorecard,
  type ScorecardClassificationInput,
} from "../../server/scorecard-rubric";
import type { ReasoningPhase } from "@mindguide/contracts";

function fullClassification(): ScorecardClassificationInput {
  return {
    accuracy: {
      indicators: {
        mathematicalExecution: "full",
        intermediateSteps: "full",
        notationAndPrecision: "full",
      },
      evidence: ["4 + 8 + 12 = 24, 24 / 3 = 8"],
      evidenceIds: ["comp_student"],
      reason: "Complete accurate computation.",
      improvementAdvice: "None",
      confidence: "high",
    },
    logicalValidity: {
      indicators: {
        stepSoundness: "full",
        assumptionsSupported: "full",
        explicitVerification: "full",
      },
      evidence: ["Checking 8 * 3 = 24 confirms the sum."],
      evidenceIds: ["comp_student", "verify_student"],
      reason: "Sound steps with explicit check.",
      improvementAdvice: "None",
      confidence: "high",
    },
    methodSelection: {
      indicators: {
        methodAppropriateness: "full",
        preconditionsLinked: "full",
        domainAwareness: "full",
      },
      evidence: ["Arithmetic mean because all values have equal weight."],
      evidenceIds: ["method_student"],
      reason: "Method preconditions matched to givens.",
      improvementAdvice: "None",
      confidence: "high",
    },
    explanationQuality: {
      indicators: {
        contextualMeaning: "full",
        unitsAndScope: "full",
        limitationsOrNuance: "full",
      },
      evidence: ["Each observation contributes equally; summarizes center, not spread."],
      evidenceIds: ["interp_student"],
      reason: "Clear contextual interpretation with scope and nuance.",
      improvementAdvice: "None",
      confidence: "high",
    },
  };
}

function cleanGates(): Partial<Record<ReasoningPhase, { attemptCount?: number; correctiveCycleCount?: number; status?: string; selfCorrected?: boolean }>> {
  return {
    problem_understanding: { status: "accepted", attemptCount: 1, correctiveCycleCount: 0, selfCorrected: false },
    relevant_information_identification: { status: "accepted", attemptCount: 1, correctiveCycleCount: 0, selfCorrected: false },
    method_selection: { status: "accepted", attemptCount: 1, correctiveCycleCount: 0, selfCorrected: false },
    formula_theorem_justification: { status: "accepted", attemptCount: 1, correctiveCycleCount: 0, selfCorrected: false },
    guided_computation_or_proof: { status: "accepted", attemptCount: 1, correctiveCycleCount: 0, selfCorrected: false },
    verification_and_checking: { status: "accepted", attemptCount: 1, correctiveCycleCount: 0, selfCorrected: false },
    result_interpretation: { status: "accepted", attemptCount: 1, correctiveCycleCount: 0, selfCorrected: false },
  };
}

describe("computeDeterministicScorecard", () => {
  it("keeps indicator point tables summing to 25 per criterion", () => {
    for (const table of Object.values(INDICATOR_POINT_TABLES)) {
      const maxSum = Object.values(table).reduce((sum, weights) => sum + weights.full, 0);
      expect(maxSum).toBe(25);
    }
  });

  it("awards 100/100 for all-full indicators, correct math, and unassisted clean gates", () => {
    const result = computeDeterministicScorecard(fullClassification(), {
      gateEvaluations: cleanGates(),
      supportHistory: [],
      math: "correct",
    });

    expect(result.accuracy.score).toBe(25);
    expect(result.logicalValidity.score).toBe(25);
    expect(result.methodSelection.score).toBe(25);
    expect(result.explanationQuality.score).toBe(25);
    expect(result.accuracy.source).toBe("hybrid");
    expect(result.logicalValidity.source).toBe("hybrid");
    expect(result.methodSelection.source).toBe("hybrid");
    expect(result.explanationQuality.source).toBe("hybrid");
    expect(result.accuracy.indicators).toEqual({
      mathematicalExecution: "full",
      intermediateSteps: "full",
      notationAndPrecision: "full",
    });
  });

  it("does not penalize concise valid work with word-count or regex caps", () => {
    const concise = fullClassification();
    concise.accuracy.evidence = ["24/3=8"];
    concise.explanationQuality.evidence = ["8 per item"];
    const result = computeDeterministicScorecard(concise, {
      gateEvaluations: cleanGates(),
      supportHistory: [],
      math: "correct",
    });

    expect(result.accuracy.score).toBe(25);
    expect(result.explanationQuality.score).toBe(25);
  });

  it("caps bare correct answers (intermediateSteps: none) at 18 and supplies fallback advice", () => {
    const input = fullClassification();
    input.accuracy.indicators.intermediateSteps = "none";
    const result = computeDeterministicScorecard(input, {
      gateEvaluations: cleanGates(),
      supportHistory: [],
      math: "correct",
    });

    expect(result.accuracy.score).toBe(18);
    expect(result.accuracy.improvementAdvice).toContain("intermediate");
  });

  it("overrides accuracy outcome via checkMath=incorrect and grants bounded partial credit only when intermediate steps exist", () => {
    const fullSteps = fullClassification();
    const resFull = computeDeterministicScorecard(fullSteps, {
      gateEvaluations: cleanGates(),
      supportHistory: [],
      math: "incorrect",
    });
    expect(resFull.accuracy.score).toBe(11);
    expect(resFull.accuracy.improvementAdvice).toContain("final arithmetic step");

    const partialSteps = fullClassification();
    partialSteps.accuracy.indicators.intermediateSteps = "partial";
    const resPartial = computeDeterministicScorecard(partialSteps, {
      gateEvaluations: cleanGates(),
      supportHistory: [],
      math: "incorrect",
    });
    expect(resPartial.accuracy.score).toBe(8);

    const noSteps = fullClassification();
    noSteps.accuracy.indicators.intermediateSteps = "none";
    const resNone = computeDeterministicScorecard(noSteps, {
      gateEvaluations: cleanGates(),
      supportHistory: [],
      math: "incorrect",
    });
    expect(resNone.accuracy.score).toBe(0);
  });

  it("uses mathematicalExecution indicator for Discrete Math proofs when math is unsupported", () => {
    const fullProof = fullClassification();
    expect(
      computeDeterministicScorecard(fullProof, { gateEvaluations: cleanGates(), supportHistory: [], math: "unsupported" }).accuracy.score,
    ).toBe(25);

    const partialProof = fullClassification();
    partialProof.accuracy.indicators.mathematicalExecution = "partial";
    expect(
      computeDeterministicScorecard(partialProof, { gateEvaluations: cleanGates(), supportHistory: [], math: "unsupported" }).accuracy.score,
    ).toBe(18);

    const failedProof = fullClassification();
    failedProof.accuracy.indicators.mathematicalExecution = "none";
    expect(
      computeDeterministicScorecard(failedProof, { gateEvaluations: cleanGates(), supportHistory: [], math: "unsupported" }).accuracy.score,
    ).toBe(10);
  });

  it("caps logicalValidity at 16 when explicitVerification is none", () => {
    const input = fullClassification();
    input.logicalValidity.indicators.explicitVerification = "none";
    const result = computeDeterministicScorecard(input, {
      gateEvaluations: cleanGates(),
      supportHistory: [],
      math: "correct",
    });

    expect(result.logicalValidity.score).toBe(16);
    expect(result.logicalValidity.improvementAdvice).toContain("verification");
  });

  it("caps methodSelection at 15 when preconditionsLinked is none", () => {
    const input = fullClassification();
    input.methodSelection.indicators.preconditionsLinked = "none";
    const result = computeDeterministicScorecard(input, {
      gateEvaluations: cleanGates(),
      supportHistory: [],
      math: "correct",
    });

    expect(result.methodSelection.score).toBe(15);
    expect(result.methodSelection.improvementAdvice).toContain("required conditions");
  });

  it("caps explanationQuality at 10 when contextualMeaning is none even if other indicators are full", () => {
    const input = fullClassification();
    input.explanationQuality.indicators.contextualMeaning = "none";
    const result = computeDeterministicScorecard(input, {
      gateEvaluations: cleanGates(),
      supportHistory: [],
      math: "correct",
    });

    expect(result.explanationQuality.score).toBe(10);
    expect(result.explanationQuality.improvementAdvice).toContain("real context");
  });

  it("enforces deterministic process ceilings for self-corrections, hints, and stage-1 guidance while ignoring socratic_prompt", () => {
    const gates = cleanGates();
    gates.guided_computation_or_proof = { status: "accepted", attemptCount: 2, correctiveCycleCount: 1, selfCorrected: true };
    const selfCorrected = computeDeterministicScorecard(fullClassification(), {
      gateEvaluations: gates,
      supportHistory: [{ phase: "guided_computation_or_proof", level: "socratic_prompt" }],
      math: "correct",
    });
    expect(selfCorrected.accuracy.score).toBe(20);
    expect(selfCorrected.logicalValidity.score).toBe(21);
    expect(selfCorrected.methodSelection.score).toBe(25);

    const targetedHint = computeDeterministicScorecard(fullClassification(), {
      gateEvaluations: cleanGates(),
      supportHistory: [{ phase: "method_selection", level: "targeted_hint" }],
      math: "correct",
    });
    expect(targetedHint.methodSelection.score).toBe(16);

    const twoHints = computeDeterministicScorecard(fullClassification(), {
      gateEvaluations: cleanGates(),
      supportHistory: [
        { phase: "method_selection", level: "targeted_hint" },
        { phase: "method_selection", level: "targeted_hint" },
      ],
      math: "correct",
    });
    expect(twoHints.methodSelection.score).toBe(12);

    const partialStepHint = computeDeterministicScorecard(fullClassification(), {
      gateEvaluations: cleanGates(),
      supportHistory: [{ phase: "result_interpretation", level: "partial_step" }],
      math: "correct",
    });
    expect(partialStepHint.explanationQuality.score).toBe(8);

    const stage1Heavy = computeDeterministicScorecard(fullClassification(), {
      gateEvaluations: cleanGates(),
      supportHistory: [{ phase: "problem_understanding", level: "stronger_hint" }],
      math: "correct",
    });
    expect(stage1Heavy.explanationQuality.score).toBe(18);
  });

  it("is strictly deterministic across repeated invocations", () => {
    const input = fullClassification();
    input.methodSelection.indicators.domainAwareness = "partial";
    const opts = {
      gateEvaluations: cleanGates(),
      supportHistory: [{ phase: "guided_computation_or_proof" as const, level: "targeted_hint" }],
      math: "correct" as const,
    };
    expect(computeDeterministicScorecard(input, opts)).toEqual(computeDeterministicScorecard(input, opts));
  });
});
