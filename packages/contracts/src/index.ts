export const SCHEMA_VERSION = 5 as const;
export const WORKFLOW_VERSION = 6 as const;

export type UserRole = "student" | "admin";
export type AccountStatus = "active" | "suspended" | "deactivated" | "anonymized";
export type Subject = "Quantitative Methods" | "Discrete Mathematics";
export type Difficulty = "Basic" | "Intermediate" | "Advanced";
export type Confidence = "low" | "medium" | "high";
export type EvaluationSource = "deterministic" | "ai" | "hybrid";
export const RESPONSE_OUTCOMES = ["correct_complete", "correct_incomplete", "incorrect", "unclear"] as const;
export type ResponseOutcome = (typeof RESPONSE_OUTCOMES)[number];
export type ManagedContentStatus =
  | "draft"
  | "pending_validation"
  | "approved"
  | "rejected"
  | "archived";

export interface CatalogSubject {
  id: string;
  name: Subject;
  description: string;
  status: "approved";
  version: number;
}

export interface CatalogSubtopic { id: string; name: string; children?: CatalogSubtopic[] }

export interface CatalogTopic {
  subtopics?: CatalogSubtopic[];
  id: string;
  subjectId: string;
  subject: Subject;
  name: string;
  status: "approved";
  version: number;
  ready: boolean;
}

export interface LearningCatalog {
  subjects: CatalogSubject[];
  topics: CatalogTopic[];
  generatedAt: number;
}

export interface ManagedReferenceVersion {
  id: string;
  version: number;
}

export interface SessionConfigurationVersions {
  topic: ManagedReferenceVersion;
  problem: ManagedReferenceVersion;
  formulaTheoremReferences: ManagedReferenceVersion[];
  prompts: ManagedReferenceVersion[];
  misconceptionPolicies: ManagedReferenceVersion[];
  difficultyPolicy: ManagedReferenceVersion;
}

export const REASONING_PHASES = [
  "problem_understanding",
  "relevant_information_identification",
  "method_selection",
  "formula_theorem_justification",
  "guided_computation_or_proof",
  "verification_and_checking",
  "result_interpretation",
] as const;

export const WORKFLOW_PHASES = [
  ...REASONING_PHASES,
  "controlled_solution_release",
  "critical_thinking_scorecard",
] as const;

export type ReasoningPhase = (typeof REASONING_PHASES)[number];
export type WorkflowPhase = (typeof WORKFLOW_PHASES)[number];

export const SOLVER_STAGES = [
  "problem_understanding",
  "method_selection",
  "computation",
  "interpretation",
] as const;

export type SolverStage = (typeof SOLVER_STAGES)[number];

export const SOLVER_STAGE_PHASES: Record<SolverStage, readonly ReasoningPhase[]> = {
  problem_understanding: [
    "problem_understanding",
    "relevant_information_identification",
  ],
  method_selection: ["method_selection", "formula_theorem_justification"],
  computation: ["guided_computation_or_proof"],
  interpretation: ["verification_and_checking", "result_interpretation"],
};

export const STAGE_ACCEPTANCE_CRITERIA: Record<SolverStage, string> = {
  problem_understanding: "Identifies relevant information and what needs to be determined.",
  method_selection: "Identifies an appropriate formula, method, or theorem and justifies why its conditions apply.",
  computation: "Demonstrates valid step-by-step mathematical computation or proof.",
  interpretation: "Verifies the result independently and explains what it means in the context of the problem.",
};

export type GateStatus = "locked" | "pending" | "needs_revision" | "accepted";
export type SupportLevel =
  | "socratic_prompt"
  | "targeted_hint"
  | "stronger_hint"
  | "partial_step"
  | "worked_explanation"
  | "full_solution";

export type SessionStatus =
  | "in_progress"
  | "ready_for_submission"
  | "submitted"
  | "reviewed"
  | "returned"
  | "abandoned"
  | "expired";

export type DiagnosisCategory =
  | "conceptual_error"
  | "procedural_error"
  | "wrong_formula"
  | "theorem_condition_violation"
  | "invalid_logic"
  | "misinterpreted_variable"
  | "computational_error"
  | "incorrect_interpretation"
  | "weak_justification"
  | "skipped_reasoning"
  | "unsupported_response"
  | "unrecognized_alternative"
  | "none";

export const DIAGNOSIS_CATEGORY_LABELS: Record<DiagnosisCategory, string> = {
  conceptual_error: "Conceptual Error",
  wrong_formula: "Formula Selection Error",
  theorem_condition_violation: "Theorem Application Error",
  procedural_error: "Procedural Error",
  computational_error: "Computational Error",
  invalid_logic: "Logical Error",
  incorrect_interpretation: "Interpretation Error",
  misinterpreted_variable: "Conceptual Error (Variable Identification)",
  weak_justification: "Justification Needed",
  skipped_reasoning: "Missing Reasoning Step",
  unsupported_response: "Clarification Needed",
  unrecognized_alternative: "Alternative Method Check",
  none: "Reasoning Checkpoint",
};

export type TopicMasteryStatus = "Mastered" | "Developing" | "Needs remediation";
export type AdaptiveDecisionLabel = "Advance" | "Maintain" | "Remediate";
export type HintLevelNumber = 0 | 1 | 2 | 3;

export interface SupportSummary {
  hintsRequested: number;
  highestHintLevel: HintLevelNumber;
  solutionUnlocked: boolean;
  correctiveAttempts: number;
  selfCorrections: number;
  completedIndependentlyAfterSupport: boolean;
}

export interface PersistentMisconceptionRecord {
  category: DiagnosisCategory;
  topicId: string;
  subject: Subject;
  status: "tentative" | "confirmed" | "resolved";
  confidence: Confidence;
  occurrences: number;
  distinctSessionIds: string[];
  lastSeenAt: number;
  lastResolvedAt: number | null;
  consecutiveResolvedSessions: number;
}

export type DiagnosisSeverity = "minor" | "moderate" | "major";
export type DiagnosisResolution = "open" | "resolved" | "superseded";
export type ScorecardCategory =
  | "accuracy"
  | "logicalValidity"
  | "methodSelection"
  | "explanationQuality";

export interface MathResponse {
  plainText: string;
  latex?: string;
  normalizedLatex?: string;
  mathJson?: unknown;
}

export interface GateEvaluation {
  outcome?: ResponseOutcome;
  selfCorrected?: boolean;
  demonstrated?: string[];
  missingCriterion?: ReasoningPhase | null;
  phase: ReasoningPhase;
  status: Exclude<GateStatus, "locked" | "pending">;
  attemptCount: number;
  correctiveCycleCount: number;
  evidenceSummary: string;
  confidence: Confidence;
  source: EvaluationSource;
  evaluatedAt: number;
  acceptedAt: number | null;
}

export interface DiagnosisResult {
  incorrectStep?: string | null;
  explanation?: string;
  recommendedAction?: string;
  category: DiagnosisCategory;
  evidence: string[];
  confidence: Confidence;
  severity: DiagnosisSeverity;
  targetPhase: ReasoningPhase;
  correctivePrompt: string;
  resolutionStatus: DiagnosisResolution;
  source: EvaluationSource;
}

export const RUBRIC_INDICATOR_LEVELS = ["full", "partial", "none"] as const;
export type RubricIndicatorLevel = (typeof RUBRIC_INDICATOR_LEVELS)[number];

export interface AccuracyRubricIndicators {
  intermediateSteps: RubricIndicatorLevel;
  mathematicalExecution: RubricIndicatorLevel;
  notationAndPrecision: RubricIndicatorLevel;
}

export interface LogicalValidityRubricIndicators {
  stepSoundness: RubricIndicatorLevel;
  assumptionsSupported: RubricIndicatorLevel;
  explicitVerification: RubricIndicatorLevel;
}

export interface MethodSelectionRubricIndicators {
  methodAppropriateness: RubricIndicatorLevel;
  preconditionsLinked: RubricIndicatorLevel;
  domainAwareness: RubricIndicatorLevel;
}

export interface ExplanationQualityRubricIndicators {
  contextualMeaning: RubricIndicatorLevel;
  unitsAndScope: RubricIndicatorLevel;
  limitationsOrNuance: RubricIndicatorLevel;
}

export type ScorecardRubricIndicators =
  | AccuracyRubricIndicators
  | LogicalValidityRubricIndicators
  | MethodSelectionRubricIndicators
  | ExplanationQualityRubricIndicators;

export interface ScorecardCriterionResult {
  category: ScorecardCategory;
  score: number;
  indicators?: ScorecardRubricIndicators;
  evidence: string[];
  reason: string;
  improvementAdvice: string;
  confidence: Confidence;
  source: EvaluationSource;
}

export interface ScorecardResult {
  rubricVersion?: string;
  calibrationStatus?: "pending" | "calibrated";
  assistanceCount?: number;
  supportSummary?: SupportSummary;
  nextPracticeRecommendation?: string;
  criteria: Record<ScorecardCategory, ScorecardCriterionResult>;
  total: number;
  feedback: string;
  generatedAt: number;
}

export interface ReleasedSolution {
  method: string;
  justification: string;
  steps: string[];
  answer: string;
  verification: string;
  interpretation: string;
  releasedAt: number;
}

export interface AdaptiveRecommendation {
  recommendedDifficulty: Difficulty;
  reason: string;
  confidence: Confidence;
  decision?: string;
  decisionLabel?: AdaptiveDecisionLabel;
  masteryStatus?: TopicMasteryStatus;
  cooldownSessionsRemaining?: number;
}

export interface SessionCompletion {
  scorecard: ScorecardResult;
  releasedSolution: ReleasedSolution;
}

export type SolverStageStatus = "locked" | "active" | "completed";

export interface SolverStageProgress {
  stage: SolverStage;
  status: SolverStageStatus;
  acceptedGates: number;
  totalGates: number;
}

export interface SessionProjection {
  needsOpening?: boolean;
  scoringSource?: "client_practice" | "ai_formative";
  lastDiagnosis?: DiagnosisResult | null;
  supportHistory?: Array<{ phase: ReasoningPhase; level: SupportLevel; title: string; content: string[]; requestedAt?: number; hintLevel?: HintLevelNumber }>;
  supportSummary?: SupportSummary;
  recoveryMode?: boolean;
  responseCount?: number;
  id: string;
  schemaVersion: typeof SCHEMA_VERSION;
  workflowVersion: typeof WORKFLOW_VERSION;
  revision: number;
  studentId: string;
  subjectId: string;
  topicId: string;
  subject: Subject;
  topic: string;
  /** Intrinsic problem rating. Learner-authored problems can be unrated. */
  difficulty: Difficulty | null;
  problemId: string | null;
  originalQuestion: string;
  originalProblemText?: string;
  originalProblemLatex?: string;
  status: SessionStatus;
  currentPhase: WorkflowPhase;
  currentStage: SolverStage;
  currentInternalGate: ReasoningPhase | null;
  currentPrompt: string;
  stageProgress: Record<SolverStage, SolverStageProgress>;
  gates: Partial<Record<ReasoningPhase, GateEvaluation>>;
  allowedSupport: SupportLevel[];
  draft: SessionDraft | null;
  scorecard: ScorecardResult | null;
  releasedSolution: ReleasedSolution | null;
  adaptiveRecommendation: AdaptiveRecommendation | null;
  configurationVersions: SessionConfigurationVersions | null;
  promptAdjustment: "simplify" | "maintain" | "deepen";
  createdAt: number;
  updatedAt: number;
  learningCompletedAt: number | null;
}

export interface SessionDraft {
  answer: MathResponse;
  methodology: string;
  reflection: string;
}

export interface MutationRequest {
  requestId: string;
}

export interface BootstrapProfileRequest extends MutationRequest {
  displayName: string;
  consentVersion?: string;
}

export interface CuratedLearningSessionInput {
  mode: "curated";
  subjectId: string;
  topicId: string;
  requestedDifficulty?: Difficulty;
}

export interface OwnProblemInput {
  subjectId?: string;
  question: string;
  questionLatex?: string;
}

export interface FreeFormLearningSessionInput extends OwnProblemInput {
  mode: "free_form";
  confirmationHash?: string;
}

export type ProblemAnalysisStatus =
  | "valid"
  | "off_topic"
  | "wrong_subject"
  | "incomplete"
  | "not_a_problem"
  | "unsafe";

export interface ProblemAnalysisTopicOption {
  id: string;
  subjectId: string;
  subjectName: Subject;
  name: string;
  subtopics: string[];
}

export interface ProblemAnalysisInput {
  subjectId?: string;
  subjectName?: Subject;
  question: string;
  questionLatex?: string;
  allowedTopics: ProblemAnalysisTopicOption[];
}

export interface ProblemIntakeAnswerSpec {
  kind: "number" | "expression" | "truth" | "set" | "proof";
  numericValue?: number;
  tolerance?: number;
  unit?: string;
  expression?: string;
  booleanValue?: boolean;
  setValues?: number[];
  proofConclusion?: string;
  proofRequirements?: string[];
}

export interface ProblemIntakeReference {
  expectedConcepts: string[];
  requiredFormula?: string | null;
  requiredTheorem?: string | null;
  formulaTheoremConditions: string[];
  solutionSteps: string[];
  finalAnswer: string;
  answerSpec: ProblemIntakeAnswerSpec;
  interpretation: string;
  socraticPrompts?: {
    problem_understanding?: string;
    method_selection?: string;
    guided_computation_or_proof?: string;
    result_interpretation?: string;
  };
}

export interface ProblemAnalysisResult {
  status: ProblemAnalysisStatus;
  rejectionReason?: string;
  suggestedSubject?: Subject;
  topicId?: string;
  canonicalQuestion?: string;
  problemSummary?: string;
  reference?: ProblemIntakeReference;
}

export type StartLearningSessionInput =
  | CuratedLearningSessionInput
  | FreeFormLearningSessionInput;

export interface EvaluatePhaseResponseRequest extends MutationRequest {
  intent?: TutorIntent;
  sessionId: string;
  expectedPhase: ReasoningPhase;
  revision: number;
  response: MathResponse;
}

export interface EvaluatePhaseResponseResponse {
  tutorMessage?: TutorMessage;
  session: SessionProjection;
  evaluation: GateEvaluation;
  diagnosis: DiagnosisResult | null;
  learnerMessage: string;
  nextPrompt: string;
  completion: SessionCompletion | null;
}

export type TutorIntent = "answer" | "question" | "help";

export const TUTOR_VISUAL_KINDS = [
  "venn_diagram",
  "probability_tree",
  "distribution_plot",
  "function_graph",
  "truth_table",
  "concept_map",
] as const;

export type TutorVisualKind = (typeof TUTOR_VISUAL_KINDS)[number];
export type TutorVisualAccent = "violet" | "indigo" | "emerald" | "amber" | "sky" | "rose";

export interface TutorVisualPart {
  id: string;
  label: string;
  explanation: string;
  formula?: string;
  accent?: TutorVisualAccent;
}

export type VennSetId = "A" | "B" | "C";
export type VennRegionId =
  | "onlyA"
  | "onlyB"
  | "both"
  | "onlyC"
  | "abOnly"
  | "acOnly"
  | "bcOnly"
  | "allThree"
  | "outside";

export interface VennDiagramSet {
  id: VennSetId;
  label: string;
}

export interface VennDiagramRegion {
  id: VennRegionId;
  label?: string;
  partId?: string;
  highlighted?: boolean;
}

export interface VennDiagramData {
  sets: VennDiagramSet[];
  regions: VennDiagramRegion[];
  showSetOperations?: boolean;
}

export interface ProbabilityTreeNode {
  id: string;
  parentId: string | null;
  label: string;
  branchLabel?: string;
  nodeType?: "chance" | "decision" | "outcome";
  partId?: string;
}

export interface ProbabilityTreeData {
  rootLabel: string;
  nodes: ProbabilityTreeNode[];
}

export interface DistributionInterval {
  from: number;
  to: number;
  label?: string;
  partId?: string;
  accent?: TutorVisualAccent;
}

export interface DistributionBar {
  x: string;
  value: number;
  highlighted?: boolean;
  partId?: string;
}

export interface DistributionMarker {
  value: number;
  label: string;
  partId?: string;
  accent?: TutorVisualAccent;
}

export interface DistributionPlotData {
  variant: "normal" | "discrete_bars" | "number_line";
  xLabel?: string;
  yLabel?: string;
  mean?: number;
  stdDev?: number;
  shadedIntervals?: DistributionInterval[];
  bars?: DistributionBar[];
  markers?: DistributionMarker[];
  min?: number;
  max?: number;
}

export interface FunctionGraphPoint {
  x: number;
  y: number;
}

export interface FunctionGraphSeries {
  id: string;
  label: string;
  points: FunctionGraphPoint[];
  dashed?: boolean;
  accent?: TutorVisualAccent;
}

export interface FunctionGraphVerticalLine {
  x: number;
  label: string;
  dashed?: boolean;
  partId?: string;
}

export interface FunctionGraphHorizontalLine {
  y: number;
  label: string;
  dashed?: boolean;
  partId?: string;
}

export interface FunctionGraphHighlight {
  x: number;
  y: number;
  label: string;
  hollow?: boolean;
  partId?: string;
}

export interface FunctionGraphData {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  xLabel?: string;
  yLabel?: string;
  series: FunctionGraphSeries[];
  verticalLines?: FunctionGraphVerticalLine[];
  horizontalLines?: FunctionGraphHorizontalLine[];
  highlights?: FunctionGraphHighlight[];
  interactiveScrubber?: boolean;
}

export interface TruthTableColumn {
  id: string;
  label: string;
  isTarget?: boolean;
  partId?: string;
}

export interface TruthTableRow {
  id: string;
  cells: string[];
  partId?: string;
  highlighted?: boolean;
}

export interface TruthTableData {
  columns: TruthTableColumn[];
  rows: TruthTableRow[];
  revealStepByStep?: boolean;
}

export interface ConceptMapNode {
  id: string;
  label: string;
  group?: "left" | "right" | "center";
  partId?: string;
  accent?: TutorVisualAccent;
}

export interface ConceptMapEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  directed?: boolean;
  partId?: string;
}

export interface ConceptMapData {
  layout?: "flow" | "bipartite" | "radial";
  leftGroupLabel?: string;
  rightGroupLabel?: string;
  nodes: ConceptMapNode[];
  edges: ConceptMapEdge[];
}

export interface TutorVisual {
  kind: TutorVisualKind;
  title: string;
  caption?: string;
  interactiveHint?: string;
  parts: TutorVisualPart[];
  venn?: VennDiagramData;
  tree?: ProbabilityTreeData;
  distribution?: DistributionPlotData;
  graph?: FunctionGraphData;
  truthTable?: TruthTableData;
  conceptMap?: ConceptMapData;
}

export interface TutorMessage {
  id: string;
  role: "student" | "assistant";
  phase: ReasoningPhase;
  text: string;
  createdAt: number;
  intent?: TutorIntent;
  model?: string;
  promptVersion?: string;
  visual?: TutorVisual;
}

export interface RequestSupportRequest extends MutationRequest {
  sessionId: string;
  requestedLevel: SupportLevel;
  revision: number;
}

export interface RequestSupportResponse {
  session: SessionProjection;
  level: SupportLevel;
  title: string;
  content: string[];
}

export interface SessionMutationResponse {
  session: SessionProjection;
  completion?: SessionCompletion | null;
}

export interface RevisionedSessionMutationRequest extends MutationRequest {
  sessionId: string;
  revision: number;
}

export interface GetCurrentConsentNoticeResponse {
  version: string;
  title: string;
  summary: string;
  collectedData: string[];
  purpose: string;
  retention: string;
}

export interface LearningProgress {
  userId: string;
  sessionsCompleted: number;
  scoreTotal: number;
  averageCTScore: number;
  currentStreak: number;
  lastSessionAt: number | null;
  lastSessionDate: string | null;
  lastActivityAt: number | null;
  achievements: Partial<Record<AchievementId, AchievementAward>>;
  latestScorecard: LatestScorecardMetadata | null;
  subjectProgress: Partial<Record<Subject, SubjectProgress>>;
  topicRecommendations: Record<string, unknown>;
  misconceptionProfile?: Record<string, PersistentMisconceptionRecord>;
}

export const ACHIEVEMENT_IDS = [
  "first_step",
  "dedicated_learner",
  "three_day_streak",
  "strong_reasoner",
] as const;

export type AchievementId = (typeof ACHIEVEMENT_IDS)[number];

export interface AchievementAward {
  id: AchievementId;
  title: string;
  description: string;
  sourceSessionId: string;
  awardedAt: number;
}

export interface LatestScorecardMetadata {
  sessionId: string;
  total: number;
  subject: Subject;
  topic: string;
  summary: string;
  generatedAt: number;
}

export interface SubjectProgress {
  sessionsCompleted: number;
  scoreTotal: number;
  averageCTScore: number;
  lastActivityAt: number;
  recommendedDifficulty: Difficulty;
  recommendationReason: string;
}

export type NotificationEventType =
  | "session_submitted"
  | "session_reviewed"
  | "session_returned"
  | "follow_up_started"
  | "scorecard_ready"
  | "achievement_awarded"
  | "session_inactivity_reminder"
  | "announcement";

export type ReportKind =
  | "learning_progress"
  | "topic_performance"
  | "scorecards"
  | "misconceptions"
  | "activity"
  | "usage";

export interface ReportQueryRequest {
  cursor?: string;
  kind: ReportKind;
  subject?: Subject;
  topic?: string;
  studentId?: string;
  from?: number;
  to?: number;
  includeIdentity?: boolean;
  exportReason?: string;
  limit?: number;
}

export interface ReportRow {
  kind: ReportKind;
  [key: string]: unknown;
}

export interface ReportPageMetadata {
  nextCursor?: string | null;
  complete?: boolean;
  totalRows?: number;
  populationCount?: number;
  eventField?: string;
  asOf?: number;
}

export interface ReportQueryResponse extends ReportPageMetadata {
  kind: ReportKind;
  rows: ReportRow[];
  generatedAt: number;
  pseudonymized: boolean;
}

export type ReportOutputFormat = "csv" | "print";

export interface ReportExportRequest extends ReportQueryRequest, MutationRequest {
  output: ReportOutputFormat;
  exportReason: string;
}

export type ReportExportResponse = ReportPageMetadata & (
  | {
      output: "csv";
      kind: ReportKind;
      csv: string;
      filename: string;
      generatedAt: number;
      pseudonymized: boolean;
    }
  | {
      output: "print";
      kind: ReportKind;
      rows: ReportRow[];
      generatedAt: number;
      pseudonymized: boolean;
    });

export interface AdminReviewSessionRequest extends MutationRequest {
  sessionId: string;
  outcome: "reviewed" | "returned";
  comment: string;
}

export interface ContentMutationRequest extends MutationRequest {
  collection:
    | "subjects"
    | "topics"
    | "problems"
    | "formula_theorem_references"
    | "socratic_prompt_bank"
    | "misconception_categories"
    | "difficulty_policies"
    | "system_settings"
    | "policy_documents";
  id: string;
  value?: Record<string, unknown>;
}

export type DeletableContentCollection = Exclude<
  ContentMutationRequest["collection"],
  "system_settings" | "policy_documents"
>;

export interface AdminDeleteContentRequest extends MutationRequest {
  collection: DeletableContentCollection;
  id: string;
  reason: string;
}

export interface AdminPublishAnnouncementRequest extends MutationRequest {
  title: string;
  message: string;
  reason: string;
}

export interface AdminRecordProblemValidationRequest extends MutationRequest {
  problemId: string;
  syllabusReference: string;
  contentMatrixItem: string;
  validatorName: string;
  validatorRole: string;
  validationDate: number;
  evidenceReference: string;
  evidenceHash: string;
  decision: "approved" | "rejected";
}

export interface AdminImportProblemDraft {
  id: string;
  subjectId: string;
  topicId: string;
  subject: Subject;
  topic: string;
  difficulty: Difficulty;
  variant: 1 | 2 | 3;
  problemText: string;
  supportedResponseFormats: Array<"text" | "latex">;
  formulaTheoremReferenceIds: string[];
  privateSolution: Record<string, unknown>;
}

export interface AdminBulkImportProblemsRequest extends MutationRequest {
  problems: AdminImportProblemDraft[];
  dryRun: boolean;
}

export interface CatalogReadinessResponse {
  ready: boolean;
  expectedProblemCount: number;
  approvedProblemCount: number;
  cells: Array<{
    topicId: string;
    difficulty: Difficulty;
    approvedVariants: number;
    ready: boolean;
  }>;
  issues: string[];
  generatedAt: number;
}

export function isReasoningPhase(value: unknown): value is ReasoningPhase {
  return REASONING_PHASES.includes(value as ReasoningPhase);
}

export function solverStageForPhase(phase: WorkflowPhase): SolverStage {
  if (phase === "controlled_solution_release" || phase === "critical_thinking_scorecard") {
    return "interpretation";
  }
  return SOLVER_STAGES.find((stage) =>
    SOLVER_STAGE_PHASES[stage].includes(phase as ReasoningPhase)
  ) ?? "problem_understanding";
}
