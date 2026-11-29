import {
  type AccuracyRubricIndicators,
  type Confidence,
  type ExplanationQualityRubricIndicators,
  type HintLevelNumber,
  type LogicalValidityRubricIndicators,
  type MethodSelectionRubricIndicators,
  type ReasoningPhase,
  type RubricIndicatorLevel,
  type ScorecardCategory,
  type ScorecardCriterionResult,
  type Subject,
  type SupportSummary,
} from "../packages/contracts/src/index";

/** Four equal criteria; score demonstrated learner mastery against observable process and outcome evidence. */
export const SCORECARD_RUBRIC = {
  accuracy: {
    phases: ["guided_computation_or_proof", "verification_and_checking"] as readonly ReasoningPhase[],
    strong: "21–25: Complete, accurate computations or proof conclusion matching the mathematical reference without repeated errors or heavy hints.",
    adequate: "16–20: Substantially correct mathematical work with a single corrected slip, light hint, or minor notation omission.",
    weak: "6–15: Partial credit for valid intermediate calculation or proof steps despite an incorrect result, multiple errors, or strategic hint support.",
    incorrect: "0–5: Incorrect result with no valid intermediate steps, or no usable mathematical evidence.",
    indicators: {
      mathematicalExecution: "Final result or proof conclusion is mathematically valid (server math-check takes precedence when supported).",
      intermediateSteps: "Explicit intermediate calculation or proof steps connect the givens to the conclusion.",
      notationAndPrecision: "Mathematical symbols, signs, and rounding or precision are accurate.",
    },
  },
  logicalValidity: {
    phases: ["guided_computation_or_proof", "verification_and_checking"] as readonly ReasoningPhase[],
    strong: "21–25: Every material implication is supported; assumptions and independent verification are explicit.",
    adequate: "16–20: Sound argument or calculation with a minor unstated link or verification omission.",
    weak: "6–15: Some valid steps but substantial gaps, missing verification, repeated errors, or heavy hint reliance.",
    incorrect: "0–5: Circular, contradictory or invalid argument; no usable chain of reasoning.",
    indicators: {
      stepSoundness: "Each inference or algebraic step follows validly without logical gaps or contradictions.",
      assumptionsSupported: "Implicit or explicit assumptions and constraints are valid for the problem.",
      explicitVerification: "Learner performs an explicit mathematical verification (e.g., inverse check, substitution, or case/truth check).",
    },
  },
  methodSelection: {
    phases: ["method_selection", "formula_theorem_justification"] as readonly ReasoningPhase[],
    strong: "21–25: Appropriate method with conditions explicitly linked to the actual givens on initial reasoning; valid alternatives receive equal credit.",
    adequate: "16–20: Appropriate method with a concise justification, single corrected slip, or minor omission in applicability reasoning.",
    weak: "6–15: Relevant method named after wrong-formula attempts, weak justification, or strategic/procedural hint reliance.",
    incorrect: "0–5: Inapplicable method or no usable method evidence.",
    indicators: {
      methodAppropriateness: "Selected formula, theorem, or valid alternative strategy fits the problem.",
      preconditionsLinked: "Method preconditions are explicitly linked to the problem's given quantities or structure.",
      domainAwareness: "Distinguishes the chosen method from invalid alternatives (e.g., population vs. sample, order/replacement, inclusive vs. exclusive OR).",
    },
  },
  explanationQuality: {
    phases: ["verification_and_checking", "result_interpretation"] as readonly ReasoningPhase[],
    strong: "21–25: Thorough learner explanation of the result in context, including relevant units, scope and limitations.",
    adequate: "16–20: Understandable contextual explanation with a minor omission in scope, units, or limitations.",
    weak: "6–15: Brief, surface-level, or partial explanation with an unsupported, heavily hinted, or unclear contextual interpretation.",
    incorrect: "0–5: No contextual interpretation or interpretation contradicts the problem.",
    indicators: {
      contextualMeaning: "Explains what the result means in context rather than merely restating the value.",
      unitsAndScope: "Includes relevant units and/or accurate mathematical scope (for abstract problems, states scope per observation or domain).",
      limitationsOrNuance: "Notes assumptions, scope boundaries, or what the result does or does not guarantee.",
    },
  },
} as const;

type IndicatorWeights = Record<RubricIndicatorLevel, number>;

/** Deterministic point weights (sum to 25 per criterion) for each observable rubric indicator. */
export const INDICATOR_POINT_TABLES = {
  accuracy: {
    mathematicalExecution: { full: 15, partial: 8, none: 0 },
    intermediateSteps: { full: 7, partial: 3, none: 0 },
    notationAndPrecision: { full: 3, partial: 2, none: 0 },
  } satisfies Record<keyof AccuracyRubricIndicators, IndicatorWeights>,
  logicalValidity: {
    stepSoundness: { full: 10, partial: 5, none: 0 },
    assumptionsSupported: { full: 6, partial: 3, none: 0 },
    explicitVerification: { full: 9, partial: 4, none: 0 },
  } satisfies Record<keyof LogicalValidityRubricIndicators, IndicatorWeights>,
  methodSelection: {
    methodAppropriateness: { full: 10, partial: 5, none: 0 },
    preconditionsLinked: { full: 10, partial: 5, none: 0 },
    domainAwareness: { full: 5, partial: 3, none: 0 },
  } satisfies Record<keyof MethodSelectionRubricIndicators, IndicatorWeights>,
  explanationQuality: {
    contextualMeaning: { full: 12, partial: 6, none: 0 },
    unitsAndScope: { full: 8, partial: 4, none: 0 },
    limitationsOrNuance: { full: 5, partial: 3, none: 0 },
  } satisfies Record<keyof ExplanationQualityRubricIndicators, IndicatorWeights>,
} as const;

interface CriterionClassificationInput<TIndicators> {
  indicators: TIndicators;
  evidence: string[];
  evidenceIds: string[];
  reason: string;
  improvementAdvice: string;
  confidence: Confidence;
}

export interface ScorecardClassificationInput {
  accuracy: CriterionClassificationInput<AccuracyRubricIndicators>;
  logicalValidity: CriterionClassificationInput<LogicalValidityRubricIndicators>;
  methodSelection: CriterionClassificationInput<MethodSelectionRubricIndicators>;
  explanationQuality: CriterionClassificationInput<ExplanationQualityRubricIndicators>;
}

export interface DeterministicScorecardInput {
  gateEvaluations?: Partial<Record<ReasoningPhase, { attemptCount?: number; correctiveCycleCount?: number; outcome?: string; status?: string; selfCorrected?: boolean }>>;
  supportHistory?: Array<{ phase?: ReasoningPhase; level?: string }>;
  math: "correct" | "incorrect" | "unsupported";
}

interface ComputedScorecardCriterion extends ScorecardCriterionResult {
  evidenceIds: string[];
}

export type ComputedScorecardCriteria = Record<ScorecardCategory, ComputedScorecardCriterion>;

const EMPTY_OR_NONE_ADVICE_RE = /^(none|n\/?a|no improvement(?:s)?(?: needed)?)[.!]?$/i;

function isBlankAdvice(advice: string): boolean {
  const trimmed = advice.trim();
  return !trimmed || EMPTY_OR_NONE_ADVICE_RE.test(trimmed);
}

function clampCriterionScore(value: number): number {
  return Math.max(0, Math.min(25, Math.round(value)));
}

/**
 * Maps an internal support level to its numerical hint tier (0..3).
 * Complete solution release is tracked separately via `solutionUnlocked`.
 *
 * @param level - Support level string.
 * @returns Numerical hint tier from 0 to 3.
 */
export function hintLevelNumberFor(level?: string): HintLevelNumber {
  if (level === "partial_step") return 3;
  if (level === "stronger_hint") return 2;
  if (level === "targeted_hint") return 1;
  return 0;
}

/**
 * Builds a structured support summary separating hint tiers (0..3) from solution unlock status,
 * counting corrective attempts, self-corrections, and whether the learner finished independently afterward.
 *
 * @param supportHistory - Recorded session support events.
 * @param gateEvaluations - Recorded gate evaluations for the session.
 * @param solutionUnlocked - Whether the complete solution has been unlocked.
 * @returns Structured `SupportSummary` object.
 */
export function buildSupportSummary(
  supportHistory: Array<{ phase?: ReasoningPhase; level?: string }> = [],
  gateEvaluations: Partial<Record<ReasoningPhase, { attemptCount?: number; correctiveCycleCount?: number; status?: string; selfCorrected?: boolean }>> = {},
  solutionUnlocked = false,
): SupportSummary {
  const hintsRequested = supportHistory.length;
  let highestHintLevel: HintLevelNumber = 0;
  for (const item of supportHistory) {
    const levelNum = hintLevelNumberFor(item.level);
    if (levelNum > highestHintLevel) highestHintLevel = levelNum;
  }
  const evaluations = Object.values(gateEvaluations);
  const correctiveAttempts = evaluations.reduce((sum, g) => sum + Number(g?.correctiveCycleCount ?? 0), 0);
  const selfCorrections = evaluations.filter(g => Boolean(g?.selfCorrected)).length;
  const allAccepted = evaluations.length > 0 && evaluations.every(g => g?.status === "accepted");
  // Completed independently if all stages were accepted without Level 2/3 hints or multiple substantive hints across any stage.
  const substantiveHints = supportHistory.filter(h => h.level && h.level !== "socratic_prompt");
  const anyHeavyHint = substantiveHints.some(h => h.level === "stronger_hint" || h.level === "partial_step") || substantiveHints.length >= 2;
  const completedIndependentlyAfterSupport = allAccepted && !anyHeavyHint;

  return {
    hintsRequested,
    highestHintLevel,
    solutionUnlocked,
    correctiveAttempts,
    selfCorrections,
    completedIndependentlyAfterSupport,
  };
}

/**
 * Deterministically selects the learner's strongest criterion and primary growth area
 * to synthesize an actionable next-practice recommendation.
 *
 * @param criteria - Computed criterion scores and feedback.
 * @param subject - Learner's current subject.
 * @param topic - Learner's current topic.
 * @param aiSuggestion - Optional AI-phrased recommendation to validate or refine.
 * @returns Actionable next-practice recommendation string.
 */
export function buildNextPracticeRecommendation(
  criteria: Record<ScorecardCategory, { score: number; reason: string; improvementAdvice: string }>,
  subject?: Subject | string,
  topic?: string,
  aiSuggestion?: string,
): string {
  const order: ScorecardCategory[] = ["accuracy", "logicalValidity", "methodSelection", "explanationQuality"];
  const labels: Record<ScorecardCategory, string> = {
    accuracy: "mathematical accuracy",
    logicalValidity: "logical validity and step verification",
    methodSelection: "formula and theorem selection",
    explanationQuality: "contextual explanation",
  };
  const practiceTargets: Record<ScorecardCategory, string> = {
    accuracy: `Try another ${topic || "practice"} problem focusing on step-by-step arithmetic and intermediate value checks.`,
    logicalValidity: `Try another ${topic || "practice"} problem where you justify each intermediate implication and write an explicit verification check.`,
    methodSelection: subject === "Discrete Mathematics"
      ? `Try another ${topic || "Discrete Mathematics"} problem that requires verifying theorem preconditions before starting the proof.`
      : `Try another ${topic || "Quantitative Methods"} problem that requires matching dataset assumptions to the governing formula.`,
    explanationQuality: subject === "Discrete Mathematics"
      ? `Try another ${topic || "Discrete Mathematics"} problem that requires explaining what your logical conclusion or set result means in context.`
      : `Try another ${topic || "Quantitative Methods"} problem that requires interpreting the meaning, units, and scope of a statistical result.`,
  };

  const sortedBest = [...order].sort((a, b) => criteria[b].score - criteria[a].score || order.indexOf(a) - order.indexOf(b));
  const sortedWeak = [...order].sort((a, b) => criteria[a].score - criteria[b].score || order.indexOf(a) - order.indexOf(b));
  const best = sortedBest[0];
  const weakest = sortedWeak[0];

  if (criteria[weakest].score >= 23) {
    return aiSuggestion?.trim()
      || `Your performance across ${labels[best]} and all reasoning criteria is strong. Advance to a more challenging ${topic || subject || "mathematics"} problem to deepen mastery.`;
  }

  const strengthClause = criteria[best].score >= 20 && best !== weakest
    ? `Your ${labels[best]} is strong (${criteria[best].score}/25). However, your ${labels[weakest]} (${criteria[weakest].score}/25) needs further development.`
    : `Focus next on strengthening your ${labels[weakest]} (${criteria[weakest].score}/25).`;

  return `${strengthClause} ${practiceTargets[weakest]}`;
}

/**
 * Deterministically computes the four-part Critical Thinking Scorecard (`0..25` per criterion)
 * from Gemini's structured rubric indicator classifications, authoritative mathematical verification
 * (`checkMath`), corrective cycle telemetry, and support history.
 *
 * @param classification - Structured indicator classifications and qualitative feedback produced by Gemini.
 * @param input - Session gate diagnostics, support history, and server math-verification result.
 * @returns Deterministic `ComputedScorecardCriteria` record tagged with `source: "hybrid"`.
 */
export function computeDeterministicScorecard(
  classification: ScorecardClassificationInput,
  input: DeterministicScorecardInput,
): ComputedScorecardCriteria {
  const stageCorrections = (phases: readonly ReasoningPhase[]): number =>
    phases.reduce((sum, p) => sum + Number(input.gateEvaluations?.[p]?.correctiveCycleCount ?? 0), 0);

  const stageSubstantiveHints = (phases: readonly ReasoningPhase[]) =>
    (input.supportHistory ?? []).filter(
      h => h.phase && phases.includes(h.phase) && h.level && h.level !== "socratic_prompt",
    );

  const highestStageHint = (phases: readonly ReasoningPhase[]): number =>
    stageSubstantiveHints(phases).reduce<number>((max, h) => Math.max(max, hintLevelNumberFor(h.level)), 0);

  const processCap = (
    phases: readonly ReasoningPhase[],
    cleanSelfCorrectionCeiling = 21,
  ): { ceiling: number; note: string; advice: string } | null => {
    const corrections = stageCorrections(phases);
    const hints = stageSubstantiveHints(phases);
    const maxHint = highestStageHint(phases);
    const cleanSelfCorrection = corrections === 1
      && hints.length === 0
      && phases.some(p => Boolean(input.gateEvaluations?.[p]?.selfCorrected));

    if (corrections >= 3 || maxHint >= 3) {
      return {
        ceiling: 8,
        note: "required repeated corrective attempts or procedural hint support",
        advice: "Practice completing this reasoning stage independently before advancing.",
      };
    }
    if (corrections >= 2 || maxHint >= 2 || hints.length >= 2) {
      return {
        ceiling: 12,
        note: "required multiple corrections or strategic hint guidance",
        advice: "Review the underlying rules and work through similar steps without hints.",
      };
    }
    if (cleanSelfCorrection) {
      return {
        ceiling: cleanSelfCorrectionCeiling,
        note: "corrected an earlier mistake independently",
        advice: "Double-check your initial reasoning before submitting to catch slips on the first try.",
      };
    }
    if (corrections === 1 || maxHint === 1) {
      return {
        ceiling: 16,
        note: "required correction or hint assistance",
        advice: "Verify each condition and step carefully before submitting.",
      };
    }
    return null;
  };

  const applyCeiling = (
    state: { score: number; reason: string; improvementAdvice: string },
    ceiling: number,
    adviceIfCapped: string,
    reasonNoteIfAssisted?: string,
  ): void => {
    if (state.score > ceiling) {
      state.score = ceiling;
      if (isBlankAdvice(state.improvementAdvice)) {
        state.improvementAdvice = adviceIfCapped;
      }
      if (reasonNoteIfAssisted && !/assist|hint|guidance|correction|corrected/i.test(state.reason)) {
        state.reason = `${state.reason.replace(/[.]+$/, "")}; ${reasonNoteIfAssisted}`;
      }
    }
  };

  // 1. Accuracy (outcome from checkMath when supported + intermediateSteps + notationAndPrecision)
  const accInput = classification.accuracy;
  const accInd: AccuracyRubricIndicators = { ...accInput.indicators };
  const accTables = INDICATOR_POINT_TABLES.accuracy;
  let accBaseScore: number;
  let accAdvice = accInput.improvementAdvice;
  let accReason = accInput.reason;

  if (input.math === "incorrect") {
    const notationPts = accTables.notationAndPrecision[accInd.notationAndPrecision];
    if (accInd.intermediateSteps === "full") {
      accBaseScore = Math.min(12, 8 + notationPts);
      if (isBlankAdvice(accAdvice)) {
        accAdvice = "Check the final arithmetic step against your intermediate setup and givens.";
      }
    } else if (accInd.intermediateSteps === "partial") {
      accBaseScore = Math.min(10, 6 + Math.min(2, notationPts));
      if (isBlankAdvice(accAdvice)) {
        accAdvice = "Check the final arithmetic step against your intermediate setup and givens.";
      }
    } else {
      accBaseScore = 0;
      if (isBlankAdvice(accAdvice)) {
        accAdvice = "Show valid intermediate calculation or proof steps and recheck your final answer.";
      }
    }
  } else {
    const outcomePts = input.math === "correct"
      ? accTables.mathematicalExecution.full
      : accTables.mathematicalExecution[accInd.mathematicalExecution];
    const stepsPts = accTables.intermediateSteps[accInd.intermediateSteps];
    const notationPts = accTables.notationAndPrecision[accInd.notationAndPrecision];
    accBaseScore = outcomePts + stepsPts + notationPts;
    if (accInd.intermediateSteps === "none" && isBlankAdvice(accAdvice)) {
      accAdvice = "Write out intermediate calculation or proof steps leading to your result.";
    }
  }

  const accState = { score: accBaseScore, reason: accReason, improvementAdvice: accAdvice };
  const accuracyProcess = processCap(["guided_computation_or_proof"], 20);
  if (accuracyProcess) {
    applyCeiling(
      accState,
      accuracyProcess.ceiling,
      "Check each intermediate arithmetic or algebraic step carefully before submitting.",
      `${accuracyProcess.note} during computation.`,
    );
  }
  accReason = accState.reason;
  accAdvice = accState.improvementAdvice;

  // 2. Logical Validity (stepSoundness + assumptionsSupported + explicitVerification)
  const logicInput = classification.logicalValidity;
  const logicInd: LogicalValidityRubricIndicators = { ...logicInput.indicators };
  const logicTables = INDICATOR_POINT_TABLES.logicalValidity;
  const logicState = {
    score:
      logicTables.stepSoundness[logicInd.stepSoundness] +
      logicTables.assumptionsSupported[logicInd.assumptionsSupported] +
      logicTables.explicitVerification[logicInd.explicitVerification],
    reason: logicInput.reason,
    improvementAdvice: logicInput.improvementAdvice,
  };
  if (logicInd.explicitVerification === "none" && isBlankAdvice(logicState.improvementAdvice)) {
    logicState.improvementAdvice =
      "Include an explicit verification step (such as an inverse check, substitution check, or case check) alongside your derivation.";
  }
  const logicProcess = processCap(SCORECARD_RUBRIC.logicalValidity.phases, 21);
  if (logicProcess) {
    applyCeiling(
      logicState,
      logicProcess.ceiling,
      logicProcess.advice,
      `${logicProcess.note} completing or verifying the computation steps.`,
    );
  }

  // 3. Method Selection (methodAppropriateness + preconditionsLinked + domainAwareness)
  const methodInput = classification.methodSelection;
  const methodInd: MethodSelectionRubricIndicators = { ...methodInput.indicators };
  const methodTables = INDICATOR_POINT_TABLES.methodSelection;
  const methodState = {
    score:
      methodTables.methodAppropriateness[methodInd.methodAppropriateness] +
      methodTables.preconditionsLinked[methodInd.preconditionsLinked] +
      methodTables.domainAwareness[methodInd.domainAwareness],
    reason: methodInput.reason,
    improvementAdvice: methodInput.improvementAdvice,
  };
  if (methodInd.preconditionsLinked === "none" && isBlankAdvice(methodState.improvementAdvice)) {
    methodState.improvementAdvice =
      "Justify why your selected formula or theorem applies by explicitly connecting its required conditions to the problem's givens.";
  }
  const methodProcess = processCap(SCORECARD_RUBRIC.methodSelection.phases, 21);
  if (methodProcess) {
    applyCeiling(
      methodState,
      methodProcess.ceiling,
      methodProcess.advice,
      `${methodProcess.note} justifying why the method conditions apply.`,
    );
  }

  // 4. Explanation Quality (contextualMeaning + unitsAndScope + limitationsOrNuance)
  const interpInput = classification.explanationQuality;
  const interpInd: ExplanationQualityRubricIndicators = { ...interpInput.indicators };
  const interpTables = INDICATOR_POINT_TABLES.explanationQuality;
  const interpState = {
    score:
      interpTables.contextualMeaning[interpInd.contextualMeaning] +
      interpTables.unitsAndScope[interpInd.unitsAndScope] +
      interpTables.limitationsOrNuance[interpInd.limitationsOrNuance],
    reason: interpInput.reason,
    improvementAdvice: interpInput.improvementAdvice,
  };
  if (interpInd.contextualMeaning === "none") {
    applyCeiling(
      interpState,
      10,
      "Explain what the computed result means in the real context of the problem, including relevant units and limitations, rather than only restating the value.",
    );
  }
  const interpProcess = processCap(SCORECARD_RUBRIC.explanationQuality.phases, 21);
  if (interpProcess) {
    applyCeiling(
      interpState,
      interpProcess.ceiling,
      interpProcess.advice,
      `${interpProcess.note} in the final stage.`,
    );
  }
  const stage1Phases: readonly ReasoningPhase[] = [
    "problem_understanding",
    "relevant_information_identification",
  ];
  if (stageCorrections(stage1Phases) >= 2 || highestStageHint(stage1Phases) >= 2) {
    applyCeiling(
      interpState,
      18,
      "Identify the problem goal and givens clearly before interpreting the result.",
      "needed guidance clarifying the initial problem givens.",
    );
  }

  return {
    accuracy: {
      category: "accuracy",
      score: clampCriterionScore(accState.score),
      indicators: accInd,
      evidence: [...accInput.evidence],
      evidenceIds: [...accInput.evidenceIds],
      reason: accReason,
      improvementAdvice: accAdvice,
      confidence: accInput.confidence,
      source: "hybrid",
    },
    logicalValidity: {
      category: "logicalValidity",
      score: clampCriterionScore(logicState.score),
      indicators: logicInd,
      evidence: [...logicInput.evidence],
      evidenceIds: [...logicInput.evidenceIds],
      reason: logicState.reason,
      improvementAdvice: logicState.improvementAdvice,
      confidence: logicInput.confidence,
      source: "hybrid",
    },
    methodSelection: {
      category: "methodSelection",
      score: clampCriterionScore(methodState.score),
      indicators: methodInd,
      evidence: [...methodInput.evidence],
      evidenceIds: [...methodInput.evidenceIds],
      reason: methodState.reason,
      improvementAdvice: methodState.improvementAdvice,
      confidence: methodInput.confidence,
      source: "hybrid",
    },
    explanationQuality: {
      category: "explanationQuality",
      score: clampCriterionScore(interpState.score),
      indicators: interpInd,
      evidence: [...interpInput.evidence],
      evidenceIds: [...interpInput.evidenceIds],
      reason: interpState.reason,
      improvementAdvice: interpState.improvementAdvice,
      confidence: interpInput.confidence,
      source: "hybrid",
    },
  };
}
