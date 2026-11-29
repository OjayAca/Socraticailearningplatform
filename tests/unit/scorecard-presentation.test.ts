import { describe, expect, it } from "vitest";
import {
  SCORECARD_CATEGORY_DESCRIPTIONS,
  SCORECARD_CATEGORY_LABELS,
  presentScorecard,
  sanitizeScorecardEvidence,
} from "@/lib/scorecard-presentation";
import { buildNextPracticeRecommendation, buildSupportSummary, hintLevelNumberFor } from "../../server/scorecard-rubric";
import type { ScorecardCategory, ScorecardResult } from "@mindguide/contracts";

describe("scorecard presentation", () => {
  it("uses canonical criterion order for ties and deduplicates improvements", () => {
    const scores: Record<ScorecardCategory, number> = { accuracy: 20, logicalValidity: 24, methodSelection: 20, explanationQuality: 24 };
    const criterion = (category: ScorecardCategory) => ({
      category,
      score: scores[category],
      evidence: [],
      reason: `${category} reason`,
      improvementAdvice: scores[category] === 20 ? "Shared improvement" : `${category} improvement`,
      confidence: "high" as const,
      source: "deterministic" as const,
    });
    const scorecard: ScorecardResult = {
      total: 88,
      feedback: "Session summary",
      nextPracticeRecommendation: "Your Logical Validity is strong (24/25). Practice formula justification next.",
      supportSummary: {
        hintsRequested: 1,
        highestHintLevel: 1,
        solutionUnlocked: true,
        correctiveAttempts: 1,
        selfCorrections: 1,
        completedIndependentlyAfterSupport: true,
      },
      generatedAt: 1,
      criteria: {
        accuracy: criterion("accuracy"),
        logicalValidity: criterion("logicalValidity"),
        methodSelection: criterion("methodSelection"),
        explanationQuality: criterion("explanationQuality"),
      },
    };
    const result = presentScorecard(scorecard);
    expect(result.strength?.category).toBe("logicalValidity");
    expect(result.weakness?.category).toBe("accuracy");
    expect(result.improvements).toEqual(["Shared improvement"]);
    expect(result.sessionSummary).toBe("Session summary");
    expect(result.nextPracticeRecommendation).toContain("Practice formula justification next.");
    expect(result.supportSummary?.highestHintLevel).toBe(1);
    expect(result.supportSummary?.solutionUnlocked).toBe(true);
  });
  it.each([0, 15, 25])("does not invent relative strengths or weaknesses for tied scores of %s", score => {
    const criterion = (category: ScorecardCategory): ScorecardResult["criteria"][ScorecardCategory] => ({category, score, evidence:[], reason:"Saved feedback", improvementAdvice:score === 25 ? "None" : "Explain your reasoning", confidence:"high", source:"ai"});
    const criteria = {accuracy:criterion("accuracy"),logicalValidity:criterion("logicalValidity"),methodSelection:criterion("methodSelection"),explanationQuality:criterion("explanationQuality")};
    const card = {criteria, total:score * 4, feedback:"Summary", generatedAt:1};
    const result = presentScorecard(card);
    expect(result.strength).toBeNull();
    expect(result.weakness).toBeNull();
    expect(result.improvements).toEqual(score === 25 ? [] : ["Explain your reasoning"]);
    expect(card.total).toBe(score * 4);
  });

  it("separates highestHintLevel (0..3) from solutionUnlocked and generates deterministic next-practice recommendations", () => {
    expect(hintLevelNumberFor("socratic_prompt")).toBe(0);
    expect(hintLevelNumberFor("targeted_hint")).toBe(1);
    expect(hintLevelNumberFor("stronger_hint")).toBe(2);
    expect(hintLevelNumberFor("partial_step")).toBe(3);

    const summary = buildSupportSummary(
      [{ level: "socratic_prompt" }, { level: "targeted_hint" }],
      {
        problem_understanding: { status: "accepted", correctiveCycleCount: 0, selfCorrected: false },
        method_selection: { status: "accepted", correctiveCycleCount: 1, selfCorrected: true },
        guided_computation_or_proof: { status: "accepted", correctiveCycleCount: 0, selfCorrected: false },
        result_interpretation: { status: "accepted", correctiveCycleCount: 0, selfCorrected: false },
      },
      false,
    );
    expect(summary).toEqual({
      hintsRequested: 2,
      highestHintLevel: 1,
      solutionUnlocked: false,
      correctiveAttempts: 1,
      selfCorrections: 1,
      completedIndependentlyAfterSupport: true,
    });

    const heavyEarlierStageSummary = buildSupportSummary(
      [
        { phase: "method_selection", level: "targeted_hint" },
        { phase: "method_selection", level: "stronger_hint" },
        { phase: "result_interpretation", level: "socratic_prompt" },
      ],
      {
        problem_understanding: { status: "accepted", correctiveCycleCount: 0, selfCorrected: false },
        method_selection: { status: "accepted", correctiveCycleCount: 2, selfCorrected: false },
        guided_computation_or_proof: { status: "accepted", correctiveCycleCount: 0, selfCorrected: false },
        result_interpretation: { status: "accepted", correctiveCycleCount: 0, selfCorrected: false },
      },
      true,
    );
    expect(heavyEarlierStageSummary).toMatchObject({
      hintsRequested: 3,
      highestHintLevel: 2,
      solutionUnlocked: true,
      completedIndependentlyAfterSupport: false,
    });

    const recommendation = buildNextPracticeRecommendation(
      {
        accuracy: { score: 25, reason: "Correct", improvementAdvice: "None" },
        logicalValidity: { score: 22, reason: "Clear steps", improvementAdvice: "None" },
        methodSelection: { score: 15, reason: "Needed help justifying", improvementAdvice: "Explain preconditions" },
        explanationQuality: { score: 21, reason: "Good context", improvementAdvice: "None" },
      },
      "Quantitative Methods",
      "Descriptive Statistics",
    );
    expect(recommendation).toContain("Your mathematical accuracy is strong (25/25)");
    expect(recommendation).toContain("formula and theorem selection (15/25)");
    expect(recommendation).toContain("Descriptive Statistics");
  });

  it("handles legacy scorecards with missing or partial criteria without inventing scores or evidence", () => {
    const legacyNoCriteria = presentScorecard({
      total: 82,
      feedback: "Historical total score summary.",
      generatedAt: 1,
    });
    expect(legacyNoCriteria.criteria).toEqual([]);
    expect(legacyNoCriteria.hasCriteria).toBe(false);
    expect(legacyNoCriteria.isLegacyPartial).toBe(true);
    expect(legacyNoCriteria.strength).toBeNull();
    expect(legacyNoCriteria.weakness).toBeNull();
    expect(legacyNoCriteria.tied).toBe(false);
    expect(legacyNoCriteria.improvements).toEqual([]);
    expect(legacyNoCriteria.calibrationDisclosure).toBeNull();
    expect(legacyNoCriteria.assistanceCount).toBeNull();
    expect(legacyNoCriteria.sessionSummary).toBe("Historical total score summary.");

    const partial = presentScorecard({
      total: 40,
      feedback: "Partial legacy breakdown",
      criteria: {
        accuracy: {
          category: "accuracy",
          score: 20,
          evidence: [],
          reason: "Partial accuracy note",
          improvementAdvice: "Double check final rounding",
          confidence: "medium",
          source: "deterministic",
        },
      },
    });
    expect(partial.hasCriteria).toBe(true);
    expect(partial.isLegacyPartial).toBe(true);
    expect(partial.criteria).toHaveLength(1);
    expect(partial.strength).toBeNull();
    expect(partial.weakness).toBeNull();
    expect(partial.improvements).toEqual(["Double check final rounding"]);
  });

  it("exposes calibration disclosure and assistanceCount strictly when fields exist on the record", () => {
    expect(
      presentScorecard({ total: 75, calibrationStatus: undefined }).calibrationDisclosure,
    ).toBeNull();

    const pending = presentScorecard({
      total: 75,
      calibrationStatus: "pending",
      assistanceCount: 0,
    });
    expect(pending.calibrationDisclosure).toEqual({
      status: "pending",
      isCalibrated: false,
      message: "Uncalibrated formative indicator — formal rubric calibration is pending.",
    });
    expect(pending.assistanceCount).toBe(0);

    const calibrated = presentScorecard({
      total: 90,
      calibrationStatus: "calibrated",
      assistanceCount: 2,
    });
    expect(calibrated.calibrationDisclosure).toEqual({
      status: "calibrated",
      isCalibrated: true,
      message: "Calibrated formative rubric indicator.",
    });
    expect(calibrated.assistanceCount).toBe(2);

    expect(Object.keys(SCORECARD_CATEGORY_LABELS)).toEqual([
      "accuracy",
      "logicalValidity",
      "methodSelection",
      "explanationQuality",
    ]);
    expect(Object.keys(SCORECARD_CATEGORY_DESCRIPTIONS)).toEqual([
      "accuracy",
      "logicalValidity",
      "methodSelection",
      "explanationQuality",
    ]);
  });

  it("strips internal message-ID prefixes from scorecard evidence while preserving plain system messages", () => {
    expect(
      sanitizeScorecardEvidence(
        "51223c4e-9292-425b-ae40-304e6ebe798d_student: Evaluated f(A) = {2, 3, 4, 5, 6}.",
      ),
    ).toBe("Evaluated f(A) = {2, 3, 4, 5, 6}.");
    expect(sanitizeScorecardEvidence("computation_student:   (4 + 8 + 12) / 3 = 8  ")).toBe(
      "(4 + 8 + 12) / 3 = 8",
    );
    expect(
      sanitizeScorecardEvidence("Final answer verified against the approved mathematical reference."),
    ).toBe("Final answer verified against the approved mathematical reference.");

    const presented = presentScorecard({
      total: 92,
      feedback: "Accurate work.",
      criteria: {
        accuracy: {
          category: "accuracy",
          score: 25,
          evidence: [
            "Final answer verified against the approved mathematical reference.",
            "51223c4e-9292-425b-ae40-304e6ebe798d_student: The image is \\(f(A) = \\{2, 3, 4, 5, 6\\}\\).",
            "method_student: Used substitution for each element of A.",
            "51223c4e-9292-425b-ae40-304e6ebe798d_student:   ",
          ],
          reason: "All values are verified.",
          improvementAdvice: "None",
          confidence: "high",
          source: "hybrid",
        },
      },
    });

    expect(presented.criteria[0].evidence).toEqual([
      "Final answer verified against the approved mathematical reference.",
      "The image is \\(f(A) = \\{2, 3, 4, 5, 6\\}\\).",
      "Used substitution for each element of A.",
    ]);
    expect(presented.criteria[0].indicators).toBeUndefined();
  });

  it("preserves optional indicators on structured-rubric-v3 scorecards without inventing them on legacy records", () => {
    const presented = presentScorecard({
      total: 100,
      rubricVersion: "structured-rubric-v3",
      feedback: "Full mastery.",
      criteria: {
        accuracy: {
          category: "accuracy",
          score: 25,
          indicators: {
            mathematicalExecution: "full",
            intermediateSteps: "full",
            notationAndPrecision: "full",
          },
          evidence: ["4 + 8 + 12 = 24, 24 / 3 = 8"],
          reason: "Accurate.",
          improvementAdvice: "None",
          confidence: "high",
          source: "hybrid",
        },
      },
    });

    expect(presented.criteria[0].indicators).toEqual({
      mathematicalExecution: "full",
      intermediateSteps: "full",
      notationAndPrecision: "full",
    });
  });
});
