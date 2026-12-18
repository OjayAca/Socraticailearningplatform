import { z } from "zod";
import { REASONING_PHASES } from "@mindguide/contracts";
import { callableError } from "./errors.js";

if (typeof window !== "undefined") {
  z.config({ jitless: true });
}

function isBoundedJsonValue(value: unknown, maxDepth = 8, maxBytes = 8_000): boolean {
  if (value === undefined) return true;
  const checkDepth = (node: unknown, depth: number): boolean => {
    if (depth > maxDepth) return false;
    if (
      node === null ||
      typeof node === "string" ||
      typeof node === "number" ||
      typeof node === "boolean"
    ) {
      return typeof node !== "number" || Number.isFinite(node);
    }
    if (Array.isArray(node)) {
      if (node.length > 200) return false;
      return node.every((item) => checkDepth(item, depth + 1));
    }
    if (typeof node === "object") {
      const entries = Object.entries(node as Record<string, unknown>);
      if (entries.length > 100) return false;
      return entries.every(([, nested]) => checkDepth(nested, depth + 1));
    }
    return false;
  };
  if (!checkDepth(value, 0)) return false;
  try {
    const serialized = JSON.stringify(value);
    return typeof serialized === "string" && serialized.length <= maxBytes;
  } catch {
    return false;
  }
}

const requestId = z.string().uuid();
const subject = z.enum(["Quantitative Methods", "Discrete Mathematics"]);
const difficulty = z.enum(["Basic", "Intermediate", "Advanced"]);
const mathResponse = z.object({
  plainText: z.string().max(4_000),
  latex: z.string().max(4_000).optional(),
  normalizedLatex: z.string().max(4_000).optional(),
  mathJson: z.unknown().refine((value) => isBoundedJsonValue(value), "Mathematical structure exceeds size or nesting limits.").optional(),
});

const bootstrapProfileSchema = z.object({
  requestId,
  displayName: z.string().trim().min(1).max(120),
  consentVersion: z.string().trim().min(1).max(80).optional(),
});

const subjectId = z.enum(["quantitative-methods", "discrete-mathematics"]);

/**
 * Checks whether plain-text and optional LaTeX problem inputs together form at least 4 characters
 * and contain at most one `[math]` placeholder.
 *
 * @param question - Plain-text problem input.
 * @param questionLatex - Optional LaTeX notation input.
 * @returns True if combined content satisfies minimum length and placeholder rules.
 */
export function hasMinimumOwnProblemContent(question: string, questionLatex?: string): boolean {
  const trimmedLatex = (questionLatex ?? "").trim();
  const placeholderCount = question.split("[math]").length - 1;
  if (placeholderCount > 1) return false;
  const combined =
    placeholderCount === 1
      ? question.replace("[math]", () => trimmedLatex).trim()
      : [question.trim(), trimmedLatex].filter(Boolean).join(" ").trim();
  return combined.length >= 4;
}

const ownProblemBaseSchema = z.object({
  requestId,
  subjectId: subjectId.optional(),
  question: z.string().trim().max(2_000),
  questionLatex: z.string().max(2_000).optional(),
});

const validateOwnProblemContent = (
  value: { question: string; questionLatex?: string },
  ctx: z.RefinementCtx,
) => {
  if (value.question.split("[math]").length - 1 > 1) {
    ctx.addIssue({
      code: "custom",
      path: ["question"],
      message: "Place [math] at most once in your problem where the notation belongs.",
    });
    return;
  }
  if (!hasMinimumOwnProblemContent(value.question, value.questionLatex)) {
    ctx.addIssue({
      code: "custom",
      path: ["question"],
      message: "Enter at least 4 characters in your problem or mathematical notation.",
    });
  }
};

const ownProblemSchema = ownProblemBaseSchema.superRefine(validateOwnProblemContent);
const curatedSessionSchema = z.object({
  requestId,
  mode: z.literal("curated"),
  subjectId,
  topicId: z.string().regex(/^[A-Za-z0-9_-]{1,160}$/),
  requestedDifficulty: difficulty.optional(),
});
const freeFormSessionSchema = ownProblemBaseSchema.extend({
  mode: z.literal("free_form"),
  confirmationHash: z.string().min(1).max(128).optional(),
});
const startSessionSchema = z
  .discriminatedUnion("mode", [curatedSessionSchema, freeFormSessionSchema])
  .superRefine((value, ctx) => {
    if (value.mode === "free_form") {
      validateOwnProblemContent(value, ctx);
    }
  });

const evaluateResponseSchema = z.object({
  intent: z.enum(["answer", "question", "help"]).optional(),
  requestId,
  sessionId: z.string().trim().min(1).max(160),
  expectedPhase: z.enum(REASONING_PHASES),
  revision: z.number().int().min(0),
  response: mathResponse,
});

const supportRequestSchema = z.object({
  requestId,
  sessionId: z.string().trim().min(1).max(160),
  requestedLevel: z.enum([
    "socratic_prompt",
    "targeted_hint",
    "stronger_hint",
    "partial_step",
    "worked_explanation",
    "full_solution",
  ]),
  revision: z.number().int().min(0),
});

const saveDraftSchema = z.object({
  requestId,
  sessionId: z.string().trim().min(1).max(160),
  revision: z.number().int().min(0),
  draft: z.object({
    answer: mathResponse,
    methodology: z.string().trim().min(1).max(4_000),
    reflection: z.string().trim().min(1).max(2_000),
  }),
});

const sessionMutationSchema = z.object({
  requestId,
  sessionId: z.string().trim().min(1).max(160),
});

const revisionedSessionMutationSchema = sessionMutationSchema.extend({
  revision: z.number().int().min(0),
});

const adminSupportOverrideSchema = sessionMutationSchema.extend({
  level: z.enum(["worked_explanation", "full_solution"]),
  reason: z.string().trim().min(8).max(1_000),
});

const adminReviewSchema = sessionMutationSchema.extend({
  outcome: z.enum(["reviewed", "returned"]),
  comment: z.string().trim().min(1).max(2_000),
});

const contentMutationSchema = z.object({
  requestId,
  collection: z.enum([
    "subjects",
    "topics",
    "problems",
    "formula_theorem_references",
    "socratic_prompt_bank",
    "misconception_categories",
    "difficulty_policies",
    "system_settings",
    "policy_documents",
  ]),
  id: z.string().trim().min(1).max(160).regex(/^[A-Za-z0-9_-]+$/),
  value: z.record(z.string(), z.unknown()).optional(),
});

const adminUserSchema = z.object({
  requestId,
  userId: z.string().trim().min(1).max(160),
  action: z.enum(["promote", "demote", "suspend", "activate", "deactivate", "anonymize", "reset_access"]),
  reason: z.string().trim().min(4).max(1_000),
});

const auditReason = z.string().trim().min(8).max(1_000);
const deletableContentCollection = z.enum([
  "subjects",
  "topics",
  "problems",
  "formula_theorem_references",
  "socratic_prompt_bank",
  "misconception_categories",
  "difficulty_policies",
]);

const adminDeleteContentSchema = z.object({
  requestId,
  collection: deletableContentCollection,
  id: z.string().trim().min(1).max(160).regex(/^[A-Za-z0-9_-]+$/),
  reason: auditReason,
});

const adminPublishAnnouncementSchema = z.object({
  requestId,
  title: z.string().trim().min(1).max(120),
  message: z.string().trim().min(1).max(2_000),
  reason: auditReason,
});

const reportQuerySchema = z.object({
  requestId: requestId.optional(),
  kind: z.enum([
    "learning_progress",
    "topic_performance",
    "scorecards",
    "misconceptions",
    "activity",
    "usage",
  ]),
  subject: subject.optional(),
  topic: z.string().trim().max(160).optional(),
  studentId: z
    .string()
    .trim()
    .min(1)
    .max(128)
    .refine((id) => !id.includes("/"), "Invalid student identifier.")
    .optional(),
  from: z.number().int().nonnegative().optional(),
  to: z.number().int().positive().optional(),
  includeIdentity: z.boolean().default(false),
  exportReason: z.string().trim().min(4).max(1_000).optional(),
  limit: z.number().int().min(1).max(1_000).default(100),
  cursor: z.string().max(2000).optional(),
});

const reportExportSchema = reportQuerySchema.extend({
  requestId,
  output: z.enum(["csv", "print"]),
  exportReason: auditReason,
});

const managedStatus = z.enum(["draft", "pending_validation", "approved", "rejected", "archived"]);
const scalarAnswer = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("number"), value: z.number().finite(), tolerance: z.number().finite().nonnegative().optional(), unit: z.string().max(40).optional() }),
  z.object({ kind: z.literal("expression"), expression: z.string().min(1).max(1000) }),
  z.object({ kind: z.literal("truth"), value: z.boolean() }),
  z.object({ kind: z.literal("set"), values: z.array(z.number().finite()).max(100) }),
  z.object({ kind: z.literal("proof"), conclusion: z.string().min(1).max(4000), requirements: z.array(z.string().min(1).max(2000)).min(1).max(30) }),
]);
export const answerSpecification = z.union([scalarAnswer, z.object({ kind: z.literal("parts"), parts: z.record(z.string().min(1).max(40), scalarAnswer) })]);
const privateProblemSolution = z.object({
  answerSpecification: answerSpecification.optional(),
  rubricVersion: z.string().max(80).optional(),
  rubricCalibrationStatus: z.enum(["pending", "calibrated"]).optional(),
  safeHints: z.record(z.enum(REASONING_PHASES), z.record(z.enum(["socratic_prompt", "targeted_hint", "stronger_hint", "partial_step"]), z.array(z.string().min(1).max(1000)).min(1).max(4))).optional(),
  expectedConcepts: z.array(z.string().trim().min(1).max(160)).min(1).max(30),
  requiredFormula: z.string().max(1_000).nullable().optional(),
  requiredTheorem: z.string().max(1_000).nullable().optional(),
  solutionSteps: z.array(z.string().trim().min(1).max(2_000)).min(1).max(30).optional(),
  workedSteps: z.array(z.string().trim().min(1).max(2_000)).min(1).max(30).optional(),
  finalAnswer: z.string().trim().min(1).max(4_000),
  interpretation: z.string().trim().min(1).max(4_000),
  socraticPrompts: z.record(z.string(), z.string().max(1_000)).optional(),
}).superRefine((value, context) => {
  if (!value.solutionSteps && !value.workedSteps) {
    context.addIssue({ code: "custom", path: ["workedSteps"], message: "Protected worked steps are required." });
  }
}).transform((value) => {
  const { workedSteps, ...rest } = value;
  return { ...rest, solutionSteps: value.solutionSteps ?? workedSteps! };
});

const managedSchemas = {
  subjects: z.object({
    name: z.string().trim().min(1).max(160),
    description: z.string().trim().min(1).max(1_000),
    status: managedStatus,
  }),
  topics: z.object({
    subjectId: z.string().trim().min(1).max(160),
    subtopics: z.array(z.object({ id: z.string(), name: z.string(), children: z.array(z.object({ id: z.string(), name: z.string() })).optional() })).optional(),
    subject: z.string().trim().min(1).max(160).optional(),
    name: z.string().trim().min(1).max(160),
    status: managedStatus,
  }),
  problems: z.object({
    title: z.string().max(240).optional(),
    questionType: z.enum(["constructed_response", "multiple_choice"]).optional(),
    choices: z.array(z.string().max(2000)).max(30).optional(),
    importSource: z.string().max(160).optional(),
    sourceProblemId: z.string().max(160).optional(),
    sourceHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
    subjectId: z.string().trim().min(1).max(160),
    topicId: z.string().trim().min(1).max(160),
    subject,
    topic: z.string().trim().min(1).max(160),
    difficulty,
    variant: z.number().int().min(1).max(3),
    problemText: z.string().trim().min(8).max(4_000),
    supportedResponseFormats: z.array(z.enum(["text", "latex"])).min(1),
    formulaTheoremReferenceIds: z.array(z.string().trim().min(1).max(160)).min(1).max(12),
    status: managedStatus,
    privateSolution: privateProblemSolution.optional(),
  }),
  formula_theorem_references: z.object({
    kind: z.enum(["formula", "theorem"]),
    statement: z.string().trim().min(1).max(2_000),
    variables: z.array(z.unknown()).default([]),
    conditions: z.array(z.string().max(1_000)).default([]),
    domain: z.string().trim().min(1).max(160),
    supportedTopics: z.array(z.string().max(160)).default([]),
    equivalentNotation: z.array(z.string().max(1_000)).default([]),
    status: managedStatus,
  }),
  socratic_prompt_bank: z.object({
    problemId: z.string().trim().min(1).max(160),
    phase: z.enum(REASONING_PHASES),
    prompt: z.string().trim().min(1).max(1_000),
    status: managedStatus,
  }),
  misconception_categories: z.object({
    name: z.string().trim().min(1).max(160),
    phases: z.array(z.enum(REASONING_PHASES)).default([]),
    correctivePrompt: z.string().trim().min(1).max(1_000).optional(),
    priority: z.number().int().min(0).max(100).default(0),
    status: managedStatus,
  }),
  difficulty_policies: z.object({
    subjectId: z.string().trim().min(1).max(160).nullable().optional(),
    topicId: z.string().trim().min(1).max(160).nullable().optional(),
    minimumCompletedSessions: z.number().int().min(1).max(100),
    increaseScoreThreshold: z.number().min(0).max(100),
    decreaseScoreThreshold: z.number().min(0).max(100),
    maxHintsForIncrease: z.number().int().min(0).max(100),
    arithmeticErrorAloneLowersDifficulty: z.boolean(),
    status: managedStatus,
  }),
  policy_documents: z.object({
    version: z.string().trim().min(1).max(80).optional(),
    title: z.string().trim().min(1).max(240),
    status: z.enum(["draft", "active", "archived"]),
    summary: z.string().trim().min(1).max(4_000),
    collectedData: z.array(z.string().max(500)).default([]),
    purpose: z.string().trim().min(1).max(2_000),
    retention: z.string().trim().min(1).max(2_000),
  }),
} as const;

const submitProblemValidationSchema = z.object({
  requestId,
  problemId: z.string().trim().min(1).max(160),
});

export const recordProblemValidationSchema = submitProblemValidationSchema.extend({
  syllabusReference: z.string().trim().min(1).max(500),
  contentMatrixItem: z.string().trim().min(1).max(240),
  validatorName: z.string().trim().min(1).max(160),
  validatorRole: z.string().trim().min(1).max(160),
  validationDate: z.number().int().positive(),
  evidenceReference: z.string().trim().min(1).max(1_000),
  evidenceHash: z.string().trim().min(16).max(256),
  decision: z.enum(["approved", "rejected"]),
});

const bulkImportProblemsSchema = z.object({
  requestId,
  dryRun: z.boolean(),
  problems: z.array(z.object({
    id: z.string().trim().min(1).max(160).regex(/^[A-Za-z0-9_-]+$/),
    subjectId: z.string().trim().min(1).max(160),
    topicId: z.string().trim().min(1).max(160),
    subject,
    topic: z.string().trim().min(1).max(160),
    difficulty,
    variant: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    problemText: z.string().trim().min(8).max(4_000),
    supportedResponseFormats: z.array(z.enum(["text", "latex"])).min(1),
    formulaTheoremReferenceIds: z.array(z.string().trim().min(1).max(160)).min(1).max(12),
    privateSolution: privateProblemSolution,
  })).min(1).max(100),
});

export function validateManagedContent(
  collection: string,
  id: string,
  value: Record<string, unknown>
): Record<string, unknown> {
  if (collection === "system_settings") {
    if (id === "pilot" || id === "maintenance") throw callableError("invalid-argument", "use_pilot_controls", "Use the typed pilot release controls for maintenance and participant access.");
    const schema = id === "privacy"
      ? z.object({
          policyEvidenceReference: z.string().min(1).max(1000).optional(),
          currentConsentVersion: z.string().trim().min(1).max(80),
          aiLogRetentionDays: z.number().int().min(1).max(3650).optional(),
          identifiableRetentionMonths: z.number().min(0).max(120).optional(),
          sessionInactivityHours: z.number().min(1).max(720).optional(),
          studyClosedAt: z.unknown().nullable().optional(),
        })
      : z.record(z.string(), z.unknown());
    return parseInput(schema, value) as Record<string, unknown>;
  }
  const schema = managedSchemas[collection as keyof typeof managedSchemas];
  if (!schema) throw callableError("invalid-argument", "unsupported_content_collection", "This content collection is not supported.");
  return parseInput(schema as z.ZodType<unknown>, value) as Record<string, unknown>;
}

const FORBIDDEN_PUBLIC_KEYS = new Set([
  "answerSpecification", "safeHints", "verifiedGivens", "configurationSnapshot", "sourceGuidance",
  "instructor_only", "expected_final_answer", "step_by_step_solution", "expected_reasoning",
  "common_errors", "scoring_references", "expected_evidence", "answerKey", "instructorNotes",
  "finalAnswer",
  "solutionSteps",
  "referenceAnswer",
  "solutionOutline",
  "privateSolution",
  "socraticPrompts",
  "rubric",
  "rawOutput",
  "apiKey",
]);

export function findForbiddenPublicKeys(
  value: unknown,
  allowRootPrivateSolution: boolean
): string[] {
  const failures: string[] = [];
  const scan = (candidate: unknown, path: string, root: boolean): void => {
    if (Array.isArray(candidate)) {
      candidate.forEach((item, index) => scan(item, `${path}[${index}]`, false));
      return;
    }
    if (!isRecord(candidate)) return;
    for (const [key, nested] of Object.entries(candidate)) {
      if (root && key === "privateSolution" && allowRootPrivateSolution) continue;
      if (FORBIDDEN_PUBLIC_KEYS.has(key)) failures.push(`${path}.${key}`);
      scan(nested, `${path}.${key}`, false);
    }
  };
  scan(value, "content", true);
  return failures;
}

export function parseInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    const first = result.error.issues[0];
    throw callableError(
      "invalid-argument",
      "invalid_request",
      first?.message || "Invalid request data."
    );
  }
  return result.data;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

const checkLearningSessionActivitySchema = z.object({
  sessionId: z.string().trim().min(1).max(160),
});

const adminSetPilotSchema = z.object({
  state: z.enum(["closed", "open", "drain", "write-freeze"]),
  enabledTopicIds: z
    .array(z.string().min(1).max(160).regex(/^[A-Za-z0-9_-]+$/))
    .max(100),
  releaseArtifactId: z.string().max(240).optional(),
});

const adminPilotRosterSchema = z.object({
  uid: z.string().trim().min(1).max(160).regex(/^[^/]+$/),
  status: z.enum(["admitted", "revoked"]),
});

const emptyOperationSchema = z.object({}).optional();

// Allocated once per isolate to avoid re-creating the schema map on every request.
const operationSchemas: Record<string, z.ZodType> = {
  getPreparedTopicIds: z.object({ subjectId }),
  previewVerifiedProblem: ownProblemSchema,
  bootstrapProfile: bootstrapProfileSchema,
  startLearningSession: startSessionSchema,
  evaluatePhaseResponse: evaluateResponseSchema,
  requestSessionSupport: supportRequestSchema,
  saveSessionDraft: saveDraftSchema,
  finalizeScorecard: revisionedSessionMutationSchema,
  submitLearningSession: revisionedSessionMutationSchema,
  abandonLearningSession: sessionMutationSchema,
  createFollowUpSession: sessionMutationSchema,
  resumeTutorOpening: revisionedSessionMutationSchema,
  checkLearningSessionActivity: checkLearningSessionActivitySchema,
  getLearningCatalog: emptyOperationSchema,
  getCurrentConsentNotice: emptyOperationSchema,
  getPilotStatus: emptyOperationSchema,
  adminCatalogReadiness: emptyOperationSchema,
  adminSetPilot: adminSetPilotSchema,
  adminPilotRoster: adminPilotRosterSchema,
  adminOverrideSessionSupport: adminSupportOverrideSchema,
  adminReviewSession: adminReviewSchema,
  adminUpsertContent: contentMutationSchema,
  adminArchiveContent: contentMutationSchema,
  adminManageUser: adminUserSchema,
  adminDeleteContent: adminDeleteContentSchema,
  adminPublishAnnouncement: adminPublishAnnouncementSchema,
  adminQueryReport: reportQuerySchema,
  adminExportReport: reportExportSchema,
  adminSubmitProblemValidation: submitProblemValidationSchema,
  adminRecordProblemValidation: recordProblemValidationSchema,
  adminBulkImportProblems: bulkImportProblemsSchema,
};

/** Validate the public operation boundary before any Firestore side effects. */
export function validateOperation(name: string, value: unknown): unknown {
  return operationSchemas[name] ? parseInput(operationSchemas[name], value) : value;
}
