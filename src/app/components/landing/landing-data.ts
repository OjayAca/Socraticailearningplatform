import type { SolverStage } from "@mindguide/contracts";
import { STANDARD_SOLVER_STAGES } from "@/lib/learning/display-labels";

/** Identifier for the three interactive workbench scenarios. */
export type WorkbenchScenarioId = "logic" | "bayes" | "combinatorics";

/** Learner interaction mode inside the interactive workbench. */
export type WorkbenchResponseMode = "initial" | "shortcut" | "justified";

/** Single workbench problem scenario grounded in the validated curriculum. */
export interface WorkbenchScenario {
  readonly id: WorkbenchScenarioId;
  readonly topicLabel: string;
  readonly subjectLabel: "Discrete Mathematics" | "Quantitative Methods";
  readonly prompt: string;
  readonly initialTutorNote: string;
  readonly shortcutAttempt: {
    readonly label: string;
    readonly learnerText: string;
    readonly tutorFeedback: string;
    readonly missingCheck: string;
  };
  readonly justifiedAttempt: {
    readonly label: string;
    readonly learnerText: string;
    readonly tutorFeedback: string;
    readonly unlockedSolution: string;
  };
  readonly progressiveHints: readonly [string, string, string];
}

/** Single tier on the interactive support ladder in the benefits section. */
export interface SupportLadderTier {
  readonly id: "nudge" | "concept" | "setup" | "unlock";
  readonly label: string;
  readonly stageNote: string;
  readonly tutorExample: string;
  readonly solutionState: string;
}

/** Editorial process benefit item. */
export interface EditorialBenefitItem {
  readonly id: "reasoning" | "support" | "evidence";
  readonly title: string;
  readonly description: string;
}

/** Classroom exchange specimen tied to a standardized Socratic stage. */
export interface StageSpecimen {
  readonly id: SolverStage;
  readonly number: string;
  readonly title: string;
  readonly description: string;
  readonly learnerTurn: string;
  readonly tutorFollowUp: string;
  readonly gateCheck: string;
}

/** Formative rubric criterion displayed in the learning trust ledger. */
export interface RubricLedgerRow {
  readonly criterion: string;
  readonly score: number;
  readonly maxScore: number;
  readonly evidenceTrace: string;
}

/** Subject column in the curriculum index. */
export interface CurriculumSubjectColumn {
  readonly subject: "Quantitative Methods" | "Discrete Mathematics";
  readonly topics: readonly string[];
}

export const WORKBENCH_SCENARIOS: readonly WorkbenchScenario[] = [
  {
    id: "logic",
    topicLabel: "Propositional Logic",
    subjectLabel: "Discrete Mathematics",
    prompt: "Prove that for any integer n, if n² is even, then n is even.",
    initialTutorNote:
      "Direct substitution from n² = 2k creates a square root. Choose how you want to respond, or ask for a hint first.",
    shortcutAttempt: {
      label: "Try a bare-answer shortcut",
      learnerText: "n is even because an even square always comes from an even number.",
      tutorFeedback:
        "That restates the claim without proving why it holds. Which logically equivalent form of p → q lets you begin from an assumption about n instead of n²?",
      missingCheck: "Gate paused at Stage 2: Proof method not yet justified.",
    },
    justifiedAttempt: {
      label: "Submit justified reasoning",
      learnerText:
        "Use the contrapositive ¬q → ¬p. Assume n is odd, so n = 2k + 1. Then n² = 4k² + 4k + 1 = 2(2k² + 2k) + 1, which is odd (¬p).",
      tutorFeedback:
        "Clear contrapositive setup and algebraic parity check. Because ¬q → ¬p holds for every integer k, the original implication p → q is established.",
      unlockedSolution:
        "Worked proof unlocked: Suppose ¬q (n is odd), write n = 2k + 1 for k ∈ ℤ, expand n² = 2(2k² + 2k) + 1 to establish ¬p, and conclude p → q by contraposition.",
    },
    progressiveHints: [
      "Hint 1 (Gentle nudge): Notice how hard it is to factor n from n² = 2k. What happens if you flip and negate both sides of p → q?",
      "Hint 2 (Conceptual hint): An implication p → q shares the exact same truth table as its contrapositive ¬q → ¬p.",
      "Hint 3 (Partial setup): Start by assuming n is odd, written as n = 2k + 1 for some integer k, and expand n².",
    ],
  },
  {
    id: "bayes",
    topicLabel: "Bayes' Theorem",
    subjectLabel: "Quantitative Methods",
    prompt:
      "A diagnostic screen has 95% sensitivity, 90% specificity, and 2% prevalence. Find P(Condition | Positive).",
    initialTutorNote:
      "Sensitivity conditions on having the condition, while the question asks for the reverse probability after a positive test.",
    shortcutAttempt: {
      label: "Try a bare-answer shortcut",
      learnerText: "95%, because the test catches 95% of true cases.",
      tutorFeedback:
        "95% is P(Positive | Condition), not P(Condition | Positive). What happens when 10% of the healthy 98% also receive a positive result?",
      missingCheck: "Gate paused at Stage 2: Base-rate conditioning missing.",
    },
    justifiedAttempt: {
      label: "Submit justified reasoning",
      learnerText:
        "By Bayes' Theorem, P(+) = (0.02)(0.95) + (0.98)(0.10) = 0.117. So P(Condition | +) = 0.019 / 0.117 ≈ 0.162 (16.2%).",
      tutorFeedback:
        "Accurate total-probability denominator and base-rate inversion. You accounted for false positives across the 98% healthy population.",
      unlockedSolution:
        "Worked solution unlocked: P(C|+) = [P(+|C)P(C)] / [P(+|C)P(C) + P(+|¬C)P(¬C)] = 0.019 / (0.019 + 0.098) ≈ 16.2%.",
    },
    progressiveHints: [
      "Hint 1 (Gentle nudge): Compare the 2% true base rate against the 10% false-positive rate in the healthy group.",
      "Hint 2 (Conceptual hint): Compute total positives P(+) across both branches before dividing the true-positive branch.",
      "Hint 3 (Partial setup): P(+) = (0.02 × 0.95) + (0.98 × 0.10). Use this sum as the Bayes denominator.",
    ],
  },
  {
    id: "combinatorics",
    topicLabel: "Combinatorics",
    subjectLabel: "Discrete Mathematics",
    prompt:
      "From 6 analysts and 4 engineers, form a 4-person review panel with at least 2 engineers.",
    initialTutorNote:
      "Be careful with overlapping selections when a requirement says 'at least 2'. Decide how to count valid panels without double-counting.",
    shortcutAttempt: {
      label: "Try a bare-answer shortcut",
      learnerText: "C(4,2) × C(8,2) = 6 × 28 = 168 panels.",
      tutorFeedback:
        "Choosing 2 engineers first and 2 people from the remaining 8 counts panels with 3 or 4 engineers multiple times. How can you split valid panels into disjoint cases?",
      missingCheck: "Gate paused at Stage 2: Overlapping cases detected.",
    },
    justifiedAttempt: {
      label: "Submit justified reasoning",
      learnerText:
        "Partition by exact engineer count: C(4,2)C(6,2) + C(4,3)C(6,1) + C(4,4)C(6,0) = 6(15) + 4(6) + 1(1) = 115 panels.",
      tutorFeedback:
        "Clean mutually exclusive partition. Checking the complement C(10,4) − C(6,4) − C(4,1)C(6,3) = 210 − 15 − 80 = 115 confirms it.",
      unlockedSolution:
        "Worked solution unlocked: Partition into 2, 3, or 4 engineers: 90 + 24 + 1 = 115 distinct panels.",
    },
    progressiveHints: [
      "Hint 1 (Gentle nudge): List the exact numbers of engineers allowed in a 4-person panel when 'at least 2' are required.",
      "Hint 2 (Conceptual hint): Mutually exclusive cases (exactly 2, exactly 3, or exactly 4 engineers) add cleanly with zero overlap.",
      "Hint 3 (Partial setup): Add C(4,2)C(6,2) + C(4,3)C(6,1) + C(4,4)C(6,0), or subtract fewer-than-2 cases from C(10,4).",
    ],
  },
];

export const SUPPORT_LADDER_TIERS: readonly SupportLadderTier[] = [
  {
    id: "nudge",
    label: "Nudge",
    stageNote: "Tier 1: Gentle nudge",
    tutorExample:
      "Look closely at the direction of conditioning in the question. Which quantity is given, and which one are you solving for?",
    solutionState: "Worked solution remains protected",
  },
  {
    id: "concept",
    label: "Concept",
    stageNote: "Tier 2: Conceptual hint",
    tutorExample:
      "A diagnostic rate conditions on the true state. Total probability sums both true positives and false positives before inverting.",
    solutionState: "Worked solution remains protected",
  },
  {
    id: "setup",
    label: "Setup",
    stageNote: "Tier 3: Partial setup",
    tutorExample:
      "Write the denominator as P(+) = P(+|C)P(C) + P(+|¬C)P(¬C) and substitute the branch weights before simplifying.",
    solutionState: "Worked solution remains protected",
  },
  {
    id: "unlock",
    label: "Unlock",
    stageNote: "After reasoning",
    tutorExample:
      "Once your four reasoning stages are verified, MINDGUIDE releases the complete worked derivation alongside your rubric scorecard.",
    solutionState: "Full solution unlocked with evidence",
  },
];

export const EDITORIAL_BENEFITS: readonly EditorialBenefitItem[] = [
  {
    id: "reasoning",
    title: "Build the reasoning",
    description:
      "Work through each mathematical decision with targeted prompts that ask you to state the relevant facts, choose a valid method, and defend why it applies.",
  },
  {
    id: "support",
    title: "Get support, not spoilers",
    description:
      "Request progressive hints whenever you stall. MINDGUIDE escalates from gentle nudges to partial setups while protecting the worked answer until your reasoning holds.",
  },
  {
    id: "evidence",
    title: "See evidence of your thinking",
    description:
      "Finish with a preserved reasoning transcript and deterministic formative scorecard grounded directly in the exact turns you submitted.",
  },
];

const STAGE_SPECIMEN_DETAILS: Record<
  SolverStage,
  Omit<StageSpecimen, "id" | "number" | "title" | "description">
> = {
  problem_understanding: {
    learnerTurn:
      "The problem gives prevalence 0.02, sensitivity 0.95, and false-positive rate 0.10. I need P(Condition | Positive).",
    tutorFollowUp:
      "Good separation of given probabilities and target event. Next, choose the theorem that reverses conditional direction.",
    gateCheck: "Given quantities and goal verified",
  },
  method_selection: {
    learnerTurn:
      "I will apply Bayes' Theorem with total probability, because the sample space partitions cleanly into Condition and No Condition.",
    tutorFollowUp:
      "Valid justification. Those two events are mutually exclusive and exhaustive, so the Law of Total Probability applies.",
    gateCheck: "Theorem and applicability condition verified",
  },
  computation: {
    learnerTurn:
      "Numerator is 0.02 × 0.95 = 0.019. Denominator is 0.019 + (0.98 × 0.10) = 0.117. Dividing gives 0.1624.",
    tutorFollowUp:
      "Both branch products and the quotient check out. Now verify plausibility and explain what 16.2% means here.",
    gateCheck: "Arithmetic and step derivation verified",
  },
  interpretation: {
    learnerTurn:
      "Even with a 95% sensitive test, most positives are false positives because only 2% of the population has the condition.",
    tutorFollowUp:
      "Clear context check. All four stages are complete; the worked derivation and rubric scorecard are now unlocked.",
    gateCheck: "Plausibility check and interpretation verified",
  },
};

export const STAGE_SPECIMENS: readonly StageSpecimen[] =
  STANDARD_SOLVER_STAGES.map((stage) => ({
    id: stage.id,
    number: stage.number,
    title: stage.label,
    description: stage.description,
    ...STAGE_SPECIMEN_DETAILS[stage.id],
  }));

export const RUBRIC_LEDGER_ROWS: readonly RubricLedgerRow[] = [
  {
    criterion: "Problem understanding",
    score: 24,
    maxScore: 25,
    evidenceTrace: "Turn 1: Separated prior prevalence from test sensitivity.",
  },
  {
    criterion: "Method selection and justification",
    score: 25,
    maxScore: 25,
    evidenceTrace: "Turn 2: Named disjoint partition condition for total probability.",
  },
  {
    criterion: "Computation and logical steps",
    score: 23,
    maxScore: 25,
    evidenceTrace: "Turn 3: Verified branch products cleanly after one nudge.",
  },
  {
    criterion: "Verification and interpretation",
    score: 24,
    maxScore: 25,
    evidenceTrace: "Turn 4: Explained base-rate impact on positive predictive value.",
  },
];

export const CURRICULUM_SUBJECTS: readonly CurriculumSubjectColumn[] = [
  {
    subject: "Quantitative Methods",
    topics: [
      "Functions",
      "Descriptive Statistics",
      "Introduction to Probability",
      "Probability Distributions",
      "Introduction to Decision Making",
      "Decision Analysis",
    ],
  },
  {
    subject: "Discrete Mathematics",
    topics: [
      "Speaking Mathematically",
      "Set Theory",
      "Relations and Functions",
      "Logic",
      "Combinatorics",
      "Discrete Probability",
    ],
  },
];
