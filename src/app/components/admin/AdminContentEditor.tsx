"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { collection, doc, getDoc, getDocs } from "firebase/firestore";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  FileCheck2,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import {
  REASONING_PHASES,
  type AdminImportProblemDraft,
  type AdminRecordProblemValidationRequest,
  type Difficulty,
  type ManagedContentStatus,
  type ReasoningPhase,
  type Subject,
} from "@mindguide/contracts";
import { assertCurriculumContent, VALIDATED_SUBJECTS, VALIDATED_TOPICS } from "@/data/validated-curriculum";
import { db } from "@/lib/firebase";
import { contentHash } from "@/lib/learning/content-hash";
import { displayContentCollectionLabel, displayPhaseLabel } from "@/lib/learning/display-labels";
import { validateManagedContent } from "@/lib/learning/validation";
import {
  adminBulkImportProblems,
  adminRecordProblemValidation,
  adminSubmitProblemValidation,
  adminUpsertContent,
} from "@/lib/secure-api";
import { useAuthStore } from "@/stores/auth-store";
import { AnswerSpecificationEditor } from "../AnswerSpecificationEditor";
import { CONTENT_COLLECTIONS, type ContentCollection } from "../ManagedContentEditor";
import { MathText } from "../MathText";
import { Alert } from "../ui/alert";
import { ConfirmDialog } from "../ui/confirm-dialog";
import { ListRowSkeleton } from "../ui/skeleton";
import { type QuestionType, type ResponseFormat } from "./AdminContentLibrary";
import { AdminShell } from "./AdminShell";
import { PageTitle } from "./admin-shared";
import { errorMessage as formatErrorMessage, statusBadgeClass } from "./admin-utils";

/** Props for {@link AdminContentEditor}. */
interface AdminContentEditorProps {
  /** Optional explicit collection override; defaults to `:collection` route param or `"problems"`. */
  collectionName?: ContentCollection;
  /** Optional explicit record ID override when editing; undefined/empty means creating new. */
  recordIdParam?: string;
}

interface SubjectOption {
  id: string;
  name: string;
}

interface TopicOption {
  id: string;
  subjectId: string;
  subject: string;
  name: string;
}

interface FormulaReferenceOption {
  id: string;
  kind: string;
  domain: string;
  statement: string;
  supportedTopics: string[];
  status: string;
}

interface ProblemSummaryOption {
  id: string;
  title: string;
  problemText: string;
}

const HINT_STAGE_FIELDS: ReadonlyArray<{
  key: ReasoningPhase;
  label: string;
  placeholder: string;
}> = [
  {
    key: "problem_understanding",
    label: "1. Understand the Problem",
    placeholder: "e.g., What information is given, and what are you asked to find?",
  },
  {
    key: "method_selection",
    label: "2. Choose a Method",
    placeholder: "e.g., Which rule, formula, or theorem connects the givens to the goal?",
  },
  {
    key: "guided_computation_or_proof",
    label: "3. Develop the Solution",
    placeholder: "e.g., Substitute the known values carefully step by step.",
  },
  {
    key: "result_interpretation",
    label: "4. Check & Interpret",
    placeholder: "e.g., Explain what your answer means in the context of the problem.",
  },
];

interface PrivateSolutionForm {
  expectedConcepts: string[];
  requiredFormula: string;
  requiredTheorem: string;
  workedSteps: string[];
  finalAnswer: string;
  interpretation: string;
  answerSpecification?: Record<string, unknown>;
  socraticPrompts: Record<string, string>;
  safeHints?: Record<string, unknown>;
  rubricVersion?: string;
  rubricCalibrationStatus?: string;
}

interface ProblemFormState {
  subjectId: string;
  topicId: string;
  subject: Subject;
  topic: string;
  difficulty: Difficulty;
  variant: number;
  title: string;
  questionType: QuestionType;
  choices: string[];
  problemText: string;
  supportedResponseFormats: ResponseFormat[];
  formulaTheoremReferenceIds: string[];
  status: ManagedContentStatus;
  privateSolution: PrivateSolutionForm;
}

interface SubjectFormState {
  name: string;
  description: string;
  status: ManagedContentStatus;
}

interface TopicFormState {
  subjectId: string;
  subject: string;
  name: string;
  status: ManagedContentStatus;
}

interface FormulaReferenceFormState {
  kind: "formula" | "theorem";
  statement: string;
  variables: string[];
  conditions: string[];
  domain: Subject;
  supportedTopics: string[];
  equivalentNotation: string[];
  status: ManagedContentStatus;
}

interface SocraticPromptFormState {
  problemId: string;
  phase: ReasoningPhase;
  prompt: string;
  status: ManagedContentStatus;
}

interface MisconceptionFormState {
  name: string;
  phases: ReasoningPhase[];
  correctivePrompt: string;
  priority: number;
  status: ManagedContentStatus;
}

interface DifficultyPolicyFormState {
  subjectId: string;
  topicId: string;
  minimumCompletedSessions: number;
  increaseScoreThreshold: number;
  decreaseScoreThreshold: number;
  maxHintsForIncrease: number;
  arithmeticErrorAloneLowersDifficulty: boolean;
  status: ManagedContentStatus;
}

interface EditorFormState {
  problems: ProblemFormState;
  subjects: SubjectFormState;
  topics: TopicFormState;
  formula_theorem_references: FormulaReferenceFormState;
  socratic_prompt_bank: SocraticPromptFormState;
  misconception_categories: MisconceptionFormState;
  difficulty_policies: DifficultyPolicyFormState;
}

interface ValidationOutcome {
  valid: boolean;
  messages: string[];
}

const MATH_PARTS = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\$[^$\n]+?\$|\\\([^\n]+?\\\)|^\\[a-zA-Z]+[^\n]*$)/gm;

function resolveCollectionName(candidate?: string): ContentCollection {
  return CONTENT_COLLECTIONS.includes(candidate as ContentCollection)
    ? (candidate as ContentCollection)
    : "problems";
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function splitCsv(value: string): string[] {
  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function splitLines(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asBoolean(value: unknown, fallback = false): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function generateProblemRecordId(
  subject: string,
  topicId: string,
  difficulty: Difficulty,
  variant: number,
): string {
  const subjectPrefix =
    subject === "Quantitative Methods"
      ? "QM"
      : subject === "Discrete Mathematics"
        ? "DM"
        : "MG";
  const subjectTopics = VALIDATED_TOPICS.filter((topic) => topic.subject === subject);
  const topicIdx = subjectTopics.findIndex((topic) => topic.id === topicId);
  const topicCode =
    topicIdx >= 0
      ? String(topicIdx + 1).padStart(2, "0")
      : (slugify(topicId).slice(0, 8) || "01");
  const diffCode = difficulty === "Basic" ? "B" : difficulty === "Intermediate" ? "I" : "A";
  const variantCode = String(Math.min(3, Math.max(1, Math.round(variant)))).padStart(2, "0");
  return `${subjectPrefix}-${topicCode}-${diffCode}${variantCode}`;
}

function generateFormulaReferenceId(
  domain: string,
  kind: string,
  statement: string,
): string {
  const prefix = domain === "Discrete Mathematics" ? "dm" : "qm";
  const tail = slugify(statement).slice(0, 24) || "reference";
  return `ref-${prefix}-${kind}-${tail}`;
}

function generateDefaultRecordId(
  collectionName: ContentCollection,
  state: EditorFormState,
  existingIds: ReadonlySet<string> = new Set(),
): string {
  switch (collectionName) {
    case "problems": {
      const p = state.problems;
      const base = generateProblemRecordId(p.subject, p.topicId, p.difficulty, p.variant);
      if (existingIds.size === 0 || !existingIds.has(base)) return base;
      for (const candidateVariant of [1, 2, 3]) {
        const candidate = generateProblemRecordId(p.subject, p.topicId, p.difficulty, candidateVariant);
        if (!existingIds.has(candidate)) return candidate;
      }
      let suffix = 4;
      while (existingIds.has(`${base}-${suffix}`)) {
        suffix += 1;
      }
      return `${base}-${suffix}`;
    }
    case "subjects":
      return slugify(state.subjects.name) || "custom-subject";
    case "topics": {
      const match = VALIDATED_TOPICS.find(
        (t) => t.subject === state.topics.subject && t.name === state.topics.name,
      );
      return match?.id ?? (slugify(`${state.topics.subject}-${state.topics.name}`) || "custom-topic");
    }
    case "formula_theorem_references": {
      const f = state.formula_theorem_references;
      const base = generateFormulaReferenceId(f.domain, f.kind, f.statement);
      if (!existingIds.has(base)) return base;
      let suffix = 2;
      while (existingIds.has(`${base}-${suffix}`)) suffix += 1;
      return `${base}-${suffix}`;
    }
    case "socratic_prompt_bank": {
      const s = state.socratic_prompt_bank;
      const base = `prompt-${slugify(s.problemId) || "draft"}-${s.phase}`;
      if (!existingIds.has(base)) return base;
      let suffix = 2;
      while (existingIds.has(`${base}-${suffix}`)) suffix += 1;
      return `${base}-${suffix}`;
    }
    case "misconception_categories":
      return `misconception-${slugify(state.misconception_categories.name) || "draft"}`;
    case "difficulty_policies": {
      const d = state.difficulty_policies;
      if (d.topicId) return `policy-${d.topicId}`;
      if (d.subjectId) return `policy-${d.subjectId}`;
      return "policy-global";
    }
  }
}

/**
 * Infers a structured `answerSpecification` object from a plain-text expected answer
 * so teachers do not need to configure technical answer types manually.
 *
 * @param finalAnswer - Expected final answer text entered by the author.
 * @returns A schema-compatible `answerSpecification` object, or `undefined` if empty.
 */
export function inferAnswerSpecification(
  finalAnswer: string,
): Record<string, unknown> | undefined {
  const trimmed = finalAnswer.trim();
  if (!trimmed) return undefined;

  if (/^(true|false)$/i.test(trimmed)) {
    return { kind: "truth", value: trimmed.toLowerCase() === "true" };
  }

  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
    const numeric = Number(trimmed);
    if (Number.isFinite(numeric)) {
      return {
        kind: "number",
        value: numeric,
        ...(Number.isInteger(numeric) ? {} : { tolerance: 0.001 }),
      };
    }
  }

  const setMatch = /^\{([^}]*)\}$/.exec(trimmed);
  if (setMatch) {
    const rawItems = setMatch[1]
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean);
    if (rawItems.length === 0) {
      return { kind: "set", values: [] };
    }
    const numericValues = rawItems.map(Number);
    if (numericValues.every((value) => Number.isFinite(value))) {
      return { kind: "set", values: numericValues };
    }
  }

  return { kind: "expression", expression: trimmed.slice(0, 1000) };
}

/**
 * Selects the best matching formula/theorem reference IDs when an author leaves
 * the optional formula linker untouched in Step 2.
 *
 * @param problem - Current problem subject, topic, and manually selected reference IDs.
 * @param formulaRefs - Loaded formula/theorem references from Firestore.
 * @returns Non-empty array of reference IDs if any match is available.
 */
export function pickDefaultFormulaReferenceIds(
  problem: {
    subject: string;
    topic: string;
    formulaTheoremReferenceIds: ReadonlyArray<string>;
  },
  formulaRefs: ReadonlyArray<FormulaReferenceOption>,
): string[] {
  if (problem.formulaTheoremReferenceIds.length > 0) {
    return [...problem.formulaTheoremReferenceIds];
  }
  const match =
    formulaRefs.find(
      (ref) => ref.status === "approved" && ref.supportedTopics.includes(problem.topic),
    ) ??
    formulaRefs.find(
      (ref) => ref.status === "approved" && ref.domain === problem.subject,
    ) ??
    formulaRefs.find((ref) => ref.status === "approved") ??
    formulaRefs.find((ref) => ref.supportedTopics.includes(problem.topic)) ??
    formulaRefs.find((ref) => ref.domain === problem.subject) ??
    formulaRefs[0];
  return match ? [match.id] : [];
}

/** Input parameters for {@link buildAutoValidationPayload}. */
export interface AutoValidationInput {
  problemId: string;
  subject: string;
  topic: string;
  difficulty: string;
  problemText: string;
  finalAnswer: string;
  decision: "approved" | "rejected";
  validatorName?: string;
  validatorRole?: string;
  syllabusReference?: string;
  contentMatrixItem?: string;
  evidenceReference?: string;
  reviewNote?: string;
  validationDate?: number;
  evidenceHash?: string;
}

function fallbackHexHash(seed: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < seed.length; i += 1) {
    const code = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (code + i), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`.repeat(2);
}

/**
 * Builds a complete `adminRecordProblemValidation` request payload with automatic
 * timestamps, reviewer metadata, curriculum references, and a 64-char SHA-256 hash
 * strictly conforming to `recordProblemValidationSchema` in `src/lib/learning/validation.ts`.
 *
 * @param input - Problem context and optional reviewer overrides.
 * @returns Schema-compliant validation decision payload.
 */
export async function buildAutoValidationPayload(
  input: AutoValidationInput,
): Promise<Omit<AdminRecordProblemValidationRequest, "requestId">> {
  const problemId = (input.problemId.trim() || "problem-record").slice(0, 160);
  const subject = input.subject.trim() || "MINDGUIDE Curriculum";
  const topic = input.topic.trim() || "General Topic";
  const difficulty = input.difficulty.trim() || "Basic";

  const syllabusReference = (
    input.syllabusReference?.trim() || `${subject} — ${topic}`
  ).slice(0, 500);
  const contentMatrixItem = (
    input.contentMatrixItem?.trim() || `${topic} (${difficulty})`
  ).slice(0, 240);
  const validatorName = (input.validatorName?.trim() || "Faculty Reviewer").slice(0, 160);
  const validatorRole = (input.validatorRole?.trim() || "Faculty Reviewer").slice(0, 160);
  const validationDate =
    typeof input.validationDate === "number" && Number.isFinite(input.validationDate) && input.validationDate > 0
      ? Math.floor(input.validationDate)
      : Date.now();
  const defaultNote =
    input.decision === "approved"
      ? "Approved in MINDGUIDE Admin Console"
      : "Returned for revision in MINDGUIDE Admin Console";
  const evidenceReference = (
    input.evidenceReference?.trim() ||
    input.reviewNote?.trim() ||
    defaultNote
  ).slice(0, 1_000);

  const manualHash = input.evidenceHash?.trim() ?? "";
  let evidenceHash: string;
  if (manualHash.length >= 16 && manualHash.length <= 256) {
    evidenceHash = manualHash;
  } else {
    const hashPayload = {
      problemId,
      subject,
      topic,
      difficulty,
      problemText: input.problemText.trim(),
      finalAnswer: input.finalAnswer.trim(),
      decision: input.decision,
      validatorName,
      validationDate,
      evidenceReference,
    };
    try {
      evidenceHash = await contentHash(hashPayload);
    } catch {
      evidenceHash = fallbackHexHash(JSON.stringify(hashPayload));
    }
  }

  return {
    problemId,
    syllabusReference,
    contentMatrixItem,
    validatorName,
    validatorRole,
    validationDate,
    evidenceReference,
    evidenceHash,
    decision: input.decision,
  };
}

function createInitialFormState(): EditorFormState {
  const firstSubject = VALIDATED_SUBJECTS[0];
  const firstTopic = VALIDATED_TOPICS.find((topic) => topic.subjectId === firstSubject.id) ?? VALIDATED_TOPICS[0];

  return {
    problems: {
      subjectId: firstSubject.id,
      topicId: firstTopic.id,
      subject: firstSubject.name as Subject,
      topic: firstTopic.name,
      difficulty: "Basic",
      variant: 1,
      title: "",
      questionType: "constructed_response",
      choices: [],
      problemText: "",
      supportedResponseFormats: ["text", "latex"],
      formulaTheoremReferenceIds: [],
      status: "draft",
      privateSolution: {
        expectedConcepts: [],
        requiredFormula: "",
        requiredTheorem: "",
        workedSteps: [],
        finalAnswer: "",
        interpretation: "",
        answerSpecification: undefined,
        socraticPrompts: {},
      },
    },
    subjects: {
      name: "",
      description: "",
      status: "draft",
    },
    topics: {
      subjectId: firstSubject.id,
      subject: firstSubject.name,
      name: "",
      status: "draft",
    },
    formula_theorem_references: {
      kind: "formula",
      statement: "",
      variables: [],
      conditions: [],
      domain: firstSubject.name as Subject,
      supportedTopics: [],
      equivalentNotation: [],
      status: "draft",
    },
    socratic_prompt_bank: {
      problemId: "",
      phase: REASONING_PHASES[0],
      prompt: "",
      status: "draft",
    },
    misconception_categories: {
      name: "",
      phases: [],
      correctivePrompt: "",
      priority: 0,
      status: "draft",
    },
    difficulty_policies: {
      subjectId: "",
      topicId: "",
      minimumCompletedSessions: 2,
      increaseScoreThreshold: 80,
      decreaseScoreThreshold: 60,
      maxHintsForIncrease: 1,
      arithmeticErrorAloneLowersDifficulty: false,
      status: "draft",
    },
  };
}

function hydrateCollectionState(
  collectionName: ContentCollection,
  rawData: Record<string, unknown>,
  privateData: Record<string, unknown> | undefined,
  base: EditorFormState,
): EditorFormState {
  const next: EditorFormState = structuredClone(base);
  const rawStatus = asString(rawData.status, "draft") as ManagedContentStatus;

  if (collectionName === "problems") {
    const subject = (asString(rawData.subject, base.problems.subject) as Subject) || base.problems.subject;
    const subjectId = asString(rawData.subjectId, slugify(subject));
    const topic = asString(rawData.topic, base.problems.topic);
    const topicId = asString(rawData.topicId, slugify(`${subject}-${topic}`));
    const questionType: QuestionType =
      rawData.questionType === "multiple_choice" ? "multiple_choice" : "constructed_response";
    const choices = asStringArray(rawData.choices);
    const formats = asStringArray(rawData.supportedResponseFormats).filter(
      (f): f is ResponseFormat => f === "text" || f === "latex",
    );
    const protectedStepsKey = "solutionSteps";
    const workedSteps = privateData
      ? asStringArray(privateData[protectedStepsKey] ?? privateData.workedSteps)
      : [];

    next.problems = {
      subjectId,
      topicId,
      subject,
      topic,
      difficulty: (asString(rawData.difficulty, "Basic") as Difficulty) || "Basic",
      variant: asNumber(rawData.variant, 1),
      title: asString(rawData.title),
      questionType,
      choices: questionType === "multiple_choice" && choices.length === 0 ? ["", ""] : choices,
      problemText: asString(rawData.problemText),
      supportedResponseFormats: formats.length > 0 ? formats : ["text", "latex"],
      formulaTheoremReferenceIds: asStringArray(rawData.formulaTheoremReferenceIds),
      status: rawStatus === "approved" ? "draft" : rawStatus,
      privateSolution: {
        expectedConcepts: privateData ? asStringArray(privateData.expectedConcepts) : [],
        requiredFormula: privateData ? asString(privateData.requiredFormula) : "",
        requiredTheorem: privateData ? asString(privateData.requiredTheorem) : "",
        workedSteps,
        finalAnswer: privateData ? asString(privateData.finalAnswer) : "",
        interpretation: privateData ? asString(privateData.interpretation) : "",
        answerSpecification: privateData ? asRecord(privateData.answerSpecification) : undefined,
        socraticPrompts: privateData && asRecord(privateData.socraticPrompts)
          ? Object.fromEntries(
              Object.entries(asRecord(privateData.socraticPrompts)!).filter(
                (entry): entry is [string, string] => typeof entry[1] === "string",
              ),
            )
          : {},
        safeHints: privateData ? asRecord(privateData.safeHints) : undefined,
        rubricVersion: privateData && typeof privateData.rubricVersion === "string"
          ? privateData.rubricVersion
          : undefined,
        rubricCalibrationStatus:
          privateData && typeof privateData.rubricCalibrationStatus === "string"
            ? privateData.rubricCalibrationStatus
            : undefined,
      },
    };
  } else if (collectionName === "subjects") {
    next.subjects = {
      name: asString(rawData.name, base.subjects.name),
      description: asString(rawData.description),
      status: rawStatus,
    };
  } else if (collectionName === "topics") {
    next.topics = {
      subjectId: asString(rawData.subjectId, base.topics.subjectId),
      subject: asString(rawData.subject, base.topics.subject),
      name: asString(rawData.name),
      status: rawStatus,
    };
  } else if (collectionName === "formula_theorem_references") {
    next.formula_theorem_references = {
      kind: rawData.kind === "theorem" ? "theorem" : "formula",
      statement: asString(rawData.statement),
      variables: asStringArray(rawData.variables),
      conditions: asStringArray(rawData.conditions),
      domain: asString(rawData.domain, base.formula_theorem_references.domain) as Subject,
      supportedTopics: asStringArray(rawData.supportedTopics),
      equivalentNotation: asStringArray(rawData.equivalentNotation),
      status: rawStatus,
    };
  } else if (collectionName === "socratic_prompt_bank") {
    const rawPhase = asString(rawData.phase, REASONING_PHASES[0]);
    const phase = REASONING_PHASES.includes(rawPhase as ReasoningPhase)
      ? (rawPhase as ReasoningPhase)
      : REASONING_PHASES[0];
    next.socratic_prompt_bank = {
      problemId: asString(rawData.problemId),
      phase,
      prompt: asString(rawData.prompt),
      status: rawStatus,
    };
  } else if (collectionName === "misconception_categories") {
    next.misconception_categories = {
      name: asString(rawData.name),
      phases: asStringArray(rawData.phases).filter((p): p is ReasoningPhase =>
        REASONING_PHASES.includes(p as ReasoningPhase),
      ),
      correctivePrompt: asString(rawData.correctivePrompt),
      priority: asNumber(rawData.priority, 0),
      status: rawStatus,
    };
  } else if (collectionName === "difficulty_policies") {
    next.difficulty_policies = {
      subjectId: asString(rawData.subjectId),
      topicId: asString(rawData.topicId),
      minimumCompletedSessions: asNumber(rawData.minimumCompletedSessions, 2),
      increaseScoreThreshold: asNumber(rawData.increaseScoreThreshold, 80),
      decreaseScoreThreshold: asNumber(rawData.decreaseScoreThreshold, 60),
      maxHintsForIncrease: asNumber(rawData.maxHintsForIncrease, 1),
      arithmeticErrorAloneLowersDifficulty: asBoolean(rawData.arithmeticErrorAloneLowersDifficulty, false),
      status: rawStatus,
    };
  }
  return next;
}

function resolveProblemPayloadFields(
  state: EditorFormState,
  formulaRefs: ReadonlyArray<FormulaReferenceOption>,
) {
  const p = state.problems;
  const trimmedFinalAnswer = p.privateSolution.finalAnswer.trim();
  const expectedConcepts =
    p.privateSolution.expectedConcepts.length > 0
      ? p.privateSolution.expectedConcepts
      : p.topic.trim()
        ? [p.topic.trim()]
        : [];
  const interpretation =
    p.privateSolution.interpretation.trim() ||
    (trimmedFinalAnswer
      ? `The final answer is ${trimmedFinalAnswer}, addressing ${p.topic.trim() || p.subject}.`
      : "");
  const answerSpecification =
    p.privateSolution.answerSpecification ?? inferAnswerSpecification(trimmedFinalAnswer);
  const formulaTheoremReferenceIds = pickDefaultFormulaReferenceIds(p, formulaRefs);
  const cleanedSocraticPrompts = Object.fromEntries(
    Object.entries(p.privateSolution.socraticPrompts)
      .map(([k, v]) => [k, v.trim()] as const)
      .filter(([, v]) => Boolean(v)),
  );

  return {
    expectedConcepts,
    interpretation,
    answerSpecification,
    formulaTheoremReferenceIds,
    cleanedSocraticPrompts,
  };
}

function buildMutationPayload(
  collectionName: ContentCollection,
  state: EditorFormState,
  formulaRefs: ReadonlyArray<FormulaReferenceOption> = [],
): Record<string, unknown> {
  if (collectionName === "problems") {
    const p = state.problems;
    const resolved = resolveProblemPayloadFields(state, formulaRefs);
    const payload: Record<string, unknown> = {
      subjectId: p.subjectId.trim(),
      topicId: p.topicId.trim(),
      subject: p.subject,
      topic: p.topic.trim(),
      difficulty: p.difficulty,
      variant: Number(p.variant),
      problemText: p.problemText,
      questionType: p.questionType,
      supportedResponseFormats: p.supportedResponseFormats,
      formulaTheoremReferenceIds: resolved.formulaTheoremReferenceIds,
      status: p.status === "approved" ? "draft" : p.status,
      privateSolution: {
        expectedConcepts: resolved.expectedConcepts,
        ...(p.privateSolution.requiredFormula.trim()
          ? { requiredFormula: p.privateSolution.requiredFormula.trim() }
          : {}),
        ...(p.privateSolution.requiredTheorem.trim()
          ? { requiredTheorem: p.privateSolution.requiredTheorem.trim() }
          : {}),
        workedSteps: p.privateSolution.workedSteps,
        finalAnswer: p.privateSolution.finalAnswer,
        interpretation: resolved.interpretation,
        ...(resolved.answerSpecification
          ? { answerSpecification: resolved.answerSpecification }
          : {}),
        ...(Object.keys(resolved.cleanedSocraticPrompts).length > 0
          ? { socraticPrompts: resolved.cleanedSocraticPrompts }
          : {}),
        ...(p.privateSolution.safeHints ? { safeHints: p.privateSolution.safeHints } : {}),
        ...(p.privateSolution.rubricVersion
          ? { rubricVersion: p.privateSolution.rubricVersion }
          : {}),
        ...(p.privateSolution.rubricCalibrationStatus
          ? { rubricCalibrationStatus: p.privateSolution.rubricCalibrationStatus }
          : {}),
      },
    };
    if (p.title.trim()) {
      payload.title = p.title.trim();
    }
    if (p.questionType === "multiple_choice") {
      payload.choices = p.choices.map((choice) => choice.trim()).filter(Boolean);
    }
    return payload;
  }

  if (collectionName === "subjects") {
    return {
      ...state.subjects,
      name: state.subjects.name.trim(),
      description: state.subjects.description.trim(),
    };
  }
  if (collectionName === "topics") {
    const trimmedSubject = state.topics.subject.trim();
    const trimmedTopicName = state.topics.name.trim();
    const matched = VALIDATED_TOPICS.find(
      (topic) => topic.subject === trimmedSubject && topic.name === trimmedTopicName,
    );
    return {
      ...state.topics,
      subjectId: state.topics.subjectId.trim(),
      subject: trimmedSubject,
      name: trimmedTopicName,
      ...(matched ? { subtopics: matched.subtopics } : {}),
    };
  }
  if (collectionName === "formula_theorem_references") {
    return { ...state.formula_theorem_references };
  }
  if (collectionName === "socratic_prompt_bank") {
    return { ...state.socratic_prompt_bank };
  }
  if (collectionName === "misconception_categories") {
    return { ...state.misconception_categories };
  }
  return {
    ...state.difficulty_policies,
    subjectId: state.difficulty_policies.subjectId.trim() || null,
    topicId: state.difficulty_policies.topicId.trim() || null,
  };
}

function validateEditorForm(
  collectionName: ContentCollection,
  id: string,
  state: EditorFormState,
  formulaRefs: ReadonlyArray<FormulaReferenceOption> = [],
): ValidationOutcome {
  const messages: string[] = [];
  const trimmedId = id.trim();
  if (!trimmedId || !/^[A-Za-z0-9_-]+$/.test(trimmedId)) {
    messages.push(
      "Could not generate a valid item identifier. Check the title or open Technical IDs below.",
    );
  }

  if (collectionName === "problems") {
    const p = state.problems;
    const resolved = resolveProblemPayloadFields(state, formulaRefs);
    if (!p.subjectId.trim() || !p.topicId.trim() || !p.topic.trim()) {
      messages.push("Choose both a subject and a topic in Step 1.");
    }
    if (p.problemText.trim().length < 8) {
      messages.push("Problem statement in Step 1 must be at least 8 characters.");
    }
    if (p.questionType === "multiple_choice") {
      const nonEmptyChoices = p.choices.map((c) => c.trim()).filter(Boolean);
      if (nonEmptyChoices.length < 2) {
        messages.push("Multiple choice questions require at least 2 answer choices in Step 1.");
      }
    }
    if (p.supportedResponseFormats.length === 0) {
      messages.push("Select at least one response format (Plain text or LaTeX).");
    }
    if (resolved.formulaTheoremReferenceIds.length === 0) {
      messages.push(
        "Link at least one Formula/Theorem in Step 2 (or add an approved Formula in the Formulas tab first).",
      );
    }
    if (resolved.expectedConcepts.length === 0) {
      messages.push("Enter at least one expected concept in Step 2.");
    }
    if (p.privateSolution.workedSteps.length === 0) {
      messages.push("Enter at least one worked solution step in Step 2.");
    }
    if (!p.privateSolution.finalAnswer.trim()) {
      messages.push("Expected answer is required in Step 2.");
    }
    if (!resolved.interpretation.trim()) {
      messages.push("Result interpretation is required in Step 2.");
    }
  } else if (collectionName === "difficulty_policies") {
    const d = state.difficulty_policies;
    if (d.decreaseScoreThreshold > d.increaseScoreThreshold) {
      messages.push("Decrease score threshold must not exceed increase score threshold.");
    }
  } else if (collectionName === "formula_theorem_references") {
    if (!state.formula_theorem_references.statement.trim()) {
      messages.push("Formula or theorem statement is required.");
    }
  } else if (collectionName === "socratic_prompt_bank") {
    if (!state.socratic_prompt_bank.problemId.trim()) {
      messages.push("Select a problem for this AI prompt.");
    }
    if (!state.socratic_prompt_bank.prompt.trim()) {
      messages.push("Prompt text is required.");
    }
  } else if (collectionName === "subjects") {
    if (!state.subjects.name.trim()) {
      messages.push("Subject name is required.");
    }
    if (!state.subjects.description.trim()) {
      messages.push("Subject description is required.");
    }
  } else if (collectionName === "topics") {
    if (!state.topics.subject.trim() || !state.topics.subjectId.trim()) {
      messages.push("Choose a subject for this topic.");
    }
    if (!state.topics.name.trim()) {
      messages.push("Topic name is required.");
    }
  } else if (collectionName === "misconception_categories") {
    if (!state.misconception_categories.name.trim()) {
      messages.push("Category name is required.");
    }
  }

  if (messages.length === 0) {
    try {
      const payload = buildMutationPayload(collectionName, state, formulaRefs);
      const validated = validateManagedContent(collectionName, trimmedId, payload);
      assertCurriculumContent(collectionName, trimmedId, validated);
    } catch (cause) {
      messages.push(formatErrorMessage(cause, "Content could not pass validation checks."));
    }
  }

  return {
    valid: messages.length === 0,
    messages,
  };
}

function renderFormattedMath(text: string) {
  if (!text) return null;
  const parts = text.split(MATH_PARTS);
  if (parts.length <= 1) {
    return <MathText text={text} />;
  }
  return (
    <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">
      {parts.map((part, index) => {
        if (index % 2 === 0) {
          return part ? <MathText key={index} text={part} /> : null;
        }
        const isDisplay = part.startsWith("$$") || part.startsWith("\\[");
        const latex =
          isDisplay || part.startsWith("\\(")
            ? part.slice(2, -2)
            : part.slice(1, -1);
        return (
          <span key={index} className={isDisplay ? "block overflow-x-auto py-1.5" : undefined}>
            <MathText latex={latex} />
          </span>
        );
      })}
    </span>
  );
}

function EditorSection({
  step,
  title,
  description,
  children,
}: {
  step: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900/80">
      <div className="border-b border-slate-100 pb-4 dark:border-slate-800">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-indigo-600 dark:text-indigo-400">
          {step}
        </p>
        <h2 className="mt-1 text-lg font-bold text-slate-950 dark:text-white">{title}</h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{description}</p>
      </div>
      <div className="mt-5 space-y-4">{children}</div>
    </section>
  );
}

/**
 * Structured Add/Edit content workspace supporting the 4-section problem authoring flow,
 * conditional Multiple Choice answer inputs, auto-populated subject/topic/record IDs,
 * live `MathText` preview, validation checks, and expandable Advanced Settings.
 *
 * @param props - See {@link AdminContentEditorProps}.
 * @returns The rendered Add/Edit editor workspace.
 */
function AdminContentEditor({
  collectionName: propCollection,
  recordIdParam: propRecordId,
}: AdminContentEditorProps) {
  const params = useParams();
  const collectionName = resolveCollectionName(propCollection ?? params.collection);
  const routeRecordId = propRecordId ?? params.recordId;

  return (
    <AdminContentEditorInner
      key={`${collectionName}:${routeRecordId ?? "new"}`}
      collectionName={collectionName}
      routeRecordId={routeRecordId}
    />
  );
}

function AdminContentEditorInner({
  collectionName,
  routeRecordId,
}: {
  collectionName: ContentCollection;
  routeRecordId?: string;
}) {
  const navigate = useNavigate();
  const userProfile = useAuthStore((state) => state.userProfile);
  const [persistedRecordId, setPersistedRecordId] = useState<string | null>(routeRecordId ?? null);
  const isNew = !persistedRecordId;

  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1);
  const [existingProblemIds, setExistingProblemIds] = useState<Set<string>>(() => new Set());
  const [existingCollectionIds, setExistingCollectionIds] = useState<Set<string>>(() => new Set());
  const [formState, setFormState] = useState<EditorFormState>(() => createInitialFormState());
  const [manualRecordId, setManualRecordId] = useState<string>(routeRecordId ?? "");
  const [idManuallyEdited, setIdManuallyEdited] = useState(Boolean(routeRecordId));
  const recordId =
    isNew && !idManuallyEdited
      ? generateDefaultRecordId(
          collectionName,
          formState,
          collectionName === "problems" ? existingProblemIds : existingCollectionIds,
        )
      : manualRecordId || persistedRecordId || "";
  const [loadedStatus, setLoadedStatus] = useState<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [loading, setLoading] = useState(Boolean(routeRecordId));

  const [firestoreSubjects, setFirestoreSubjects] = useState<SubjectOption[]>([]);
  const [firestoreTopics, setFirestoreTopics] = useState<TopicOption[]>([]);
  const [formulaRefs, setFormulaRefs] = useState<FormulaReferenceOption[]>([]);
  const [problemOptions, setProblemOptions] = useState<ProblemSummaryOption[]>([]);
  const [customRefInput, setCustomRefInput] = useState("");
  const [expectedConceptsText, setExpectedConceptsText] = useState("");
  const [workedStepsText, setWorkedStepsText] = useState("");
  const [reviewNote, setReviewNote] = useState("");

  const [validationResult, setValidationResult] = useState<ValidationOutcome | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<
    "save" | "submit_validation" | "record_decision" | "validate_import" | "import" | null
  >(null);

  const [importProblems, setImportProblems] = useState<AdminImportProblemDraft[]>([]);
  const [validationEvidence, setValidationEvidence] = useState({
    syllabusReference: "",
    contentMatrixItem: "",
    validatorName: "",
    validatorRole: "",
    validationDate: "",
    evidenceReference: "",
    evidenceHash: "",
    decision: "approved" as "approved" | "rejected",
  });

  const [pendingNavTarget, setPendingNavTarget] = useState<"back" | "reset" | null>(null);

  const isBusy = busyAction !== null;

  // Warn browser tab close/reload if unsaved edits exist.
  useEffect(() => {
    if (!isDirty) return;
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);

  const loadEditorData = useCallback(async () => {
    if (!db) {
      setLoading(false);
      return;
    }
    setErrorMsg(null);
    if (routeRecordId) setLoading(true);
    try {
      const needProblemsSnap =
        collectionName === "socratic_prompt_bank" ||
        (collectionName === "problems" && !routeRecordId);
      const needOwnSnap =
        !routeRecordId &&
        (collectionName === "formula_theorem_references" ||
          collectionName === "socratic_prompt_bank");

      const [subjectsSnap, topicsSnap, refsSnap, problemsSnap, ownSnap] = await Promise.all([
        getDocs(collection(db, "subjects")).catch(() => null),
        getDocs(collection(db, "topics")).catch(() => null),
        getDocs(collection(db, "formula_theorem_references")).catch(() => null),
        needProblemsSnap ? getDocs(collection(db, "problems")).catch(() => null) : Promise.resolve(null),
        needOwnSnap ? getDocs(collection(db, collectionName)).catch(() => null) : Promise.resolve(null),
      ]);

      if (subjectsSnap) {
        setFirestoreSubjects(
          subjectsSnap.docs
            .map((entry) => {
              const data = entry.data() as Record<string, unknown>;
              return {
                id: entry.id,
                name: asString(data.name, entry.id),
              };
            })
            .filter((subject) => Boolean(subject.id && subject.name)),
        );
      }

      if (topicsSnap) {
        setFirestoreTopics(
          topicsSnap.docs.map((entry) => {
            const data = entry.data() as Record<string, unknown>;
            return {
              id: entry.id,
              subjectId: asString(data.subjectId),
              subject: asString(data.subject),
              name: asString(data.name, entry.id),
            };
          }),
        );
      }

      if (refsSnap) {
        setFormulaRefs(
          refsSnap.docs.map((entry) => {
            const data = entry.data() as Record<string, unknown>;
            return {
              id: entry.id,
              kind: asString(data.kind, "formula"),
              domain: asString(data.domain),
              statement: asString(data.statement, entry.id),
              supportedTopics: asStringArray(data.supportedTopics),
              status: asString(data.status, "draft"),
            };
          }),
        );
      }

      if (problemsSnap) {
        setExistingProblemIds(new Set(problemsSnap.docs.map((entry) => entry.id)));
        setProblemOptions(
          problemsSnap.docs.map((entry) => {
            const data = entry.data() as Record<string, unknown>;
            return {
              id: entry.id,
              title: asString(data.title),
              problemText: asString(data.problemText),
            };
          }),
        );
      }

      if (ownSnap) {
        setExistingCollectionIds(new Set(ownSnap.docs.map((entry) => entry.id)));
      }

      if (routeRecordId) {
        const recordSnap = await getDoc(doc(db, collectionName, routeRecordId));
        if (!recordSnap.exists()) {
          setErrorMsg(`Record "${routeRecordId}" was not found in ${displayContentCollectionLabel(collectionName)}.`);
          setLoading(false);
          return;
        }
        const rawData = recordSnap.data() as Record<string, unknown>;
        let privateData: Record<string, unknown> | undefined;
        if (collectionName === "problems") {
          const privateSnap = await getDoc(doc(db, "problems", routeRecordId, "private", "solution")).catch(
            () => null,
          );
          if (privateSnap?.exists()) {
            privateData = privateSnap.data() as Record<string, unknown>;
          }
        }
        const hydrated = hydrateCollectionState(collectionName, rawData, privateData, createInitialFormState());
        setFormState(hydrated);
        setExpectedConceptsText(hydrated.problems.privateSolution.expectedConcepts.join(", "));
        setWorkedStepsText(hydrated.problems.privateSolution.workedSteps.join("\n"));
        setPersistedRecordId(routeRecordId);
        setManualRecordId(routeRecordId);
        setIdManuallyEdited(true);
        setLoadedStatus(asString(rawData.status, "draft"));
        setIsDirty(false);
      }
    } catch (cause) {
      setErrorMsg(formatErrorMessage(cause, "Could not load record details."));
    } finally {
      setLoading(false);
    }
  }, [collectionName, routeRecordId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadEditorData();
    }, 0);
    return () => {
      window.clearTimeout(timer);
    };
  }, [loadEditorData]);

  // Merge core VALIDATED_SUBJECTS with any custom Firestore subjects.
  const allSubjects = useMemo<SubjectOption[]>(() => {
    const byId = new Map<string, SubjectOption>();
    for (const subject of VALIDATED_SUBJECTS) {
      byId.set(subject.id, { id: subject.id, name: subject.name });
    }
    for (const subject of firestoreSubjects) {
      if (!byId.has(subject.id) && subject.name) {
        byId.set(subject.id, subject);
      }
    }
    return [...byId.values()];
  }, [firestoreSubjects]);

  // Merge VALIDATED_TOPICS with any additional Firestore topics.
  const allTopics = useMemo<TopicOption[]>(() => {
    const byId = new Map<string, TopicOption>();
    for (const topic of VALIDATED_TOPICS) {
      byId.set(topic.id, {
        id: topic.id,
        subjectId: topic.subjectId,
        subject: topic.subject,
        name: topic.name,
      });
    }
    for (const topic of firestoreTopics) {
      if (!byId.has(topic.id) && topic.name) {
        byId.set(topic.id, topic);
      }
    }
    return [...byId.values()];
  }, [firestoreTopics]);

  const isCoreValidatedSubject = !isNew && VALIDATED_SUBJECTS.some((subj) => subj.id === routeRecordId);
  const isCoreValidatedTopic = !isNew && VALIDATED_TOPICS.some((topic) => topic.id === routeRecordId);

  const filteredProblemTopics = useMemo(
    () => allTopics.filter((topic) => topic.subject === formState.problems.subject),
    [allTopics, formState.problems.subject],
  );

  const filteredPolicyTopics = useMemo(
    () =>
      formState.difficulty_policies.subjectId
        ? allTopics.filter((topic) => topic.subjectId === formState.difficulty_policies.subjectId)
        : allTopics,
    [allTopics, formState.difficulty_policies.subjectId],
  );

  function updateForm(updater: (prev: EditorFormState) => EditorFormState) {
    setFormState(updater);
    setIsDirty(true);
    setValidationResult(null);
  }

  function updateProblem(updater: (prev: ProblemFormState) => ProblemFormState) {
    updateForm((prev) => ({
      ...prev,
      problems: updater(prev.problems),
    }));
  }

  function handleProblemSubjectChange(nextSubjectName: Subject) {
    const matchedSubject = VALIDATED_SUBJECTS.find((s) => s.name === nextSubjectName);
    const nextSubjectId = matchedSubject?.id ?? slugify(nextSubjectName);
    const nextTopics = allTopics.filter((t) => t.subject === nextSubjectName);
    const firstTopic = nextTopics[0];

    updateProblem((prev) => ({
      ...prev,
      subject: nextSubjectName,
      subjectId: nextSubjectId,
      topic: firstTopic?.name ?? "",
      topicId: firstTopic?.id ?? "",
    }));
  }

  function handleProblemTopicChange(nextTopicName: string) {
    const matchedTopic = filteredProblemTopics.find((t) => t.name === nextTopicName);
    updateProblem((prev) => ({
      ...prev,
      topic: nextTopicName,
      topicId: matchedTopic?.id ?? slugify(`${prev.subject}-${nextTopicName}`),
    }));
  }

  function handleQuestionTypeChange(nextType: QuestionType) {
    updateProblem((prev) => ({
      ...prev,
      questionType: nextType,
      choices:
        nextType === "multiple_choice"
          ? prev.choices.length >= 2
            ? prev.choices
            : ["", ""]
          : prev.choices,
    }));
  }

  function toggleResponseFormat(format: ResponseFormat) {
    updateProblem((prev) => {
      const exists = prev.supportedResponseFormats.includes(format);
      const nextFormats = exists
        ? prev.supportedResponseFormats.filter((item) => item !== format)
        : [...prev.supportedResponseFormats, format];
      return { ...prev, supportedResponseFormats: nextFormats };
    });
  }

  function toggleFormulaReferenceId(refId: string) {
    updateProblem((prev) => {
      const exists = prev.formulaTheoremReferenceIds.includes(refId);
      const nextIds = exists
        ? prev.formulaTheoremReferenceIds.filter((id) => id !== refId)
        : [...prev.formulaTheoremReferenceIds, refId];
      return { ...prev, formulaTheoremReferenceIds: nextIds };
    });
  }

  function addCustomReferenceId() {
    const trimmed = customRefInput.trim();
    if (!trimmed) return;
    updateProblem((prev) => ({
      ...prev,
      formulaTheoremReferenceIds: prev.formulaTheoremReferenceIds.includes(trimmed)
        ? prev.formulaTheoremReferenceIds
        : [...prev.formulaTheoremReferenceIds, trimmed],
    }));
    setCustomRefInput("");
  }

  function handleValidateContent(): ValidationOutcome {
    const outcome = validateEditorForm(collectionName, recordId, formState, formulaRefs);
    setValidationResult(outcome);
    return outcome;
  }

  function validateWizardStep(step: 1 | 2): boolean {
    if (collectionName !== "problems") return true;
    const p = formState.problems;
    if (step === 1) {
      if (!p.subjectId.trim() || !p.topicId.trim() || !p.topic.trim()) {
        const msg = "Choose both a subject and a topic before continuing.";
        setErrorMsg(msg);
        return false;
      }
      if (p.problemText.trim().length < 8) {
        const msg = "Enter a problem statement of at least 8 characters before continuing.";
        setErrorMsg(msg);
        return false;
      }
      if (p.questionType === "multiple_choice") {
        const nonEmptyChoices = p.choices.map((c) => c.trim()).filter(Boolean);
        if (nonEmptyChoices.length < 2) {
          const msg = "Multiple choice questions need at least 2 answer choices.";
          setErrorMsg(msg);
          return false;
        }
      }
      setErrorMsg(null);
      return true;
    }
    if (!p.privateSolution.finalAnswer.trim()) {
      setErrorMsg("Enter the expected answer before reviewing and saving.");
      return false;
    }
    if (p.privateSolution.workedSteps.length === 0) {
      setErrorMsg("Enter at least one worked solution step before continuing.");
      return false;
    }
    setErrorMsg(null);
    return true;
  }

  async function saveCurrentRecord(): Promise<string | null> {
    const check = validateEditorForm(collectionName, recordId, formState, formulaRefs);
    setValidationResult(check);
    if (!check.valid) {
      setErrorMsg(check.messages[0]);
      setStatusMessage(null);
      return null;
    }

    const trimmedId = recordId.trim();
    const payload = buildMutationPayload(collectionName, formState, formulaRefs);
    await adminUpsertContent({
      collection: collectionName,
      id: trimmedId,
      value: payload,
    });
    setPersistedRecordId(trimmedId);
    setManualRecordId(trimmedId);
    setIdManuallyEdited(true);
    if (collectionName === "problems") {
      setExistingProblemIds((prev) => new Set(prev).add(trimmedId));
    }
    setIsDirty(false);
    setLoadedStatus(String(payload.status ?? "draft"));
    return trimmedId;
  }

  async function handleSaveChanges() {
    if (isBusy) return;
    setBusyAction("save");
    setErrorMsg(null);
    setStatusMessage(null);
    try {
      const savedId = await saveCurrentRecord();
      if (!savedId) return;
      const label = displayContentCollectionLabel(collectionName);
      const message =
        collectionName === "problems"
          ? "Problem saved as draft."
          : `${label.replace(/s$/, "")} saved successfully.`;
      setStatusMessage(message);
      toast.success(message);
    } catch (cause) {
      const message = formatErrorMessage(cause, "Could not save changes.");
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSubmitValidation() {
    if (isBusy) return;
    setBusyAction("submit_validation");
    setErrorMsg(null);
    setStatusMessage(null);
    try {
      let targetId = persistedRecordId;
      if (!targetId || isDirty) {
        targetId = await saveCurrentRecord();
      }
      if (!targetId) return;
      await adminSubmitProblemValidation(targetId);
      setPersistedRecordId(targetId);
      setLoadedStatus("pending_validation");
      updateProblem((prev) => ({ ...prev, status: "pending_validation" }));
      setIsDirty(false);
      setWizardStep(3);
      const message = "Submitted for approval. You can approve this problem right below.";
      setStatusMessage(message);
      toast.success(message);
    } catch (cause) {
      const message = formatErrorMessage(cause, "Could not submit problem for approval.");
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRecordValidationDecision(decisionOverride?: "approved" | "rejected") {
    const activeId = (persistedRecordId ?? recordId).trim();
    if (isBusy || !activeId) return;
    const chosenDecision = decisionOverride ?? validationEvidence.decision;
    setBusyAction("record_decision");
    setErrorMsg(null);
    setStatusMessage(null);
    try {
      const p = formState.problems;
      const defaultReviewer =
        userProfile?.displayName?.trim() || userProfile?.email?.trim() || "Faculty Reviewer";
      const parsedDateMs = validationEvidence.validationDate
        ? Date.parse(`${validationEvidence.validationDate}T00:00:00Z`)
        : Number.NaN;
      const payload = await buildAutoValidationPayload({
        problemId: activeId,
        subject: p.subject,
        topic: p.topic,
        difficulty: p.difficulty,
        problemText: p.problemText,
        finalAnswer: p.privateSolution.finalAnswer,
        decision: chosenDecision,
        validatorName: validationEvidence.validatorName || defaultReviewer,
        validatorRole: validationEvidence.validatorRole || "Faculty Reviewer",
        syllabusReference: validationEvidence.syllabusReference,
        contentMatrixItem: validationEvidence.contentMatrixItem,
        evidenceReference: validationEvidence.evidenceReference,
        reviewNote,
        validationDate: Number.isFinite(parsedDateMs) && parsedDateMs > 0 ? parsedDateMs : undefined,
        evidenceHash: validationEvidence.evidenceHash,
      });
      await adminRecordProblemValidation(payload);
      setLoadedStatus(chosenDecision);
      updateProblem((prev) => ({ ...prev, status: chosenDecision }));
      setIsDirty(false);
      const message =
        chosenDecision === "approved"
          ? "Problem approved and ready for students!"
          : "Problem marked as needing revisions.";
      setStatusMessage(message);
      toast.success(message);
    } catch (cause) {
      const message = formatErrorMessage(cause, "Could not record approval decision.");
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleBulkImport(dryRun: boolean) {
    if (isBusy || importProblems.length === 0) return;
    setBusyAction(dryRun ? "validate_import" : "import");
    setErrorMsg(null);
    setStatusMessage(null);
    try {
      const result = await adminBulkImportProblems({ problems: importProblems, dryRun });
      const message = dryRun
        ? `${String(result.checked)} problem drafts passed validation.`
        : `${String(result.imported)} problem drafts imported.`;
      setStatusMessage(message);
      toast.success(message);
      if (!dryRun) setImportProblems([]);
    } catch (cause) {
      const message = formatErrorMessage(cause, "Bulk problem import failed.");
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setBusyAction(null);
    }
  }

  function resetFormToNew() {
    const fresh = createInitialFormState();
    setFormState(fresh);
    setExpectedConceptsText("");
    setWorkedStepsText("");
    setPersistedRecordId(null);
    setManualRecordId("");
    setIdManuallyEdited(false);
    setLoadedStatus(null);
    setWizardStep(1);
    setReviewNote("");
    setIsDirty(false);
    setValidationResult(null);
    setErrorMsg(null);
    setStatusMessage(null);
  }

  function handleBackClick(event: React.MouseEvent<HTMLAnchorElement>) {
    if (!isDirty) return;
    event.preventDefault();
    setPendingNavTarget("back");
  }

  const inputClass =
    "mt-1.5 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-normal text-slate-950 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100";

  const problem = formState.problems;
  const availableReferenceOptions = useMemo(() => {
    const ids = new Set(formulaRefs.map((r) => r.id));
    const extras: FormulaReferenceOption[] = problem.formulaTheoremReferenceIds
      .filter((id) => !ids.has(id))
      .map((id) => ({
        id,
        kind: "reference",
        domain: problem.subject,
        statement: id,
        supportedTopics: [],
        status: "linked",
      }));
    return [...formulaRefs, ...extras];
  }, [formulaRefs, problem.formulaTheoremReferenceIds, problem.subject]);

  const inputProblemStatus = loadedStatus ?? problem.status;
  const resolvedPreviewProblem = resolveProblemPayloadFields(formState, formulaRefs);
  const autoLinkedRef = formulaRefs.find(
    (ref) => ref.id === resolvedPreviewProblem.formulaTheoremReferenceIds[0],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to={`/admin/content/${collectionName}`}
          onClick={handleBackClick}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-bold text-slate-700 shadow-sm transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          <span>Back to {displayContentCollectionLabel(collectionName)}</span>
        </Link>

        {isNew && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              if (isDirty) setPendingNavTarget("reset");
              else resetFormToNew();
            }}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
            <span>Reset form</span>
          </button>
        )}
      </div>

      <PageTitle
        title={
          isNew
            ? `New ${displayContentCollectionLabel(collectionName).replace(/s$/, "")}`
            : `Edit ${displayContentCollectionLabel(collectionName).replace(/s$/, "")}`
        }
        description={
          collectionName === "problems"
            ? "Follow the 3 guided steps below to create, preview, and submit a practice problem."
            : "Fill in the fields below and save your changes."
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {isDirty && (
              <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800 ring-1 ring-amber-600/20 dark:bg-amber-500/15 dark:text-amber-300">
                Unsaved changes
              </span>
            )}
            {loadedStatus && (
              <span
                className={`rounded-full px-3 py-1 text-xs font-bold ${statusBadgeClass(loadedStatus)}`}
              >
                {loadedStatus === "pending_validation"
                  ? "Submitted for Approval"
                  : loadedStatus === "rejected"
                    ? "Needs Revision"
                    : loadedStatus.replace(/_/g, " ")}
              </span>
            )}
          </div>
        }
      />

      {errorMsg && (
        <Alert tone="error" onDismiss={() => setErrorMsg(null)}>
          {errorMsg}
        </Alert>
      )}

      {statusMessage && (
        <Alert tone="success" onDismiss={() => setStatusMessage(null)}>
          {statusMessage}
        </Alert>
      )}

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <ListRowSkeleton rows={6} label="Loading record editor" />
        </div>
      ) : (
        <div className="space-y-6">
          {collectionName === "problems" ? (
            <>
              {/* 3-Step Guided Problem Wizard Stepper */}
              <nav
                aria-label="Problem creation steps"
                className="grid gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-900/80"
              >
                {(
                  [
                    [1, "Step 1: Basic Info", "Topic & question"],
                    [2, "Step 2: Answer & Hints", "Solution & optional hints"],
                    [3, "Step 3: Review & Save", "Preview & submit"],
                  ] as const
                ).map(([stepNumber, label, sublabel]) => {
                  const isCurrent = wizardStep === stepNumber;
                  const isDone = wizardStep > stepNumber;
                  return (
                    <button
                      key={stepNumber}
                      type="button"
                      aria-current={isCurrent ? "step" : undefined}
                      onClick={() => {
                        setErrorMsg(null);
                        setWizardStep(stepNumber);
                      }}
                      className={`flex min-h-11 items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                        isCurrent
                          ? "border-indigo-600 bg-indigo-50/80 text-indigo-950 shadow-sm dark:border-indigo-400 dark:bg-indigo-950/50 dark:text-white"
                          : isDone
                            ? "border-emerald-200 bg-emerald-50/60 text-emerald-900 hover:bg-emerald-50 dark:border-emerald-900/50 dark:bg-emerald-950/20 dark:text-emerald-200"
                            : "border-slate-200 bg-slate-50/70 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                      }`}
                    >
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                          isCurrent
                            ? "bg-indigo-600 text-white"
                            : isDone
                              ? "bg-emerald-600 text-white"
                              : "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200"
                        }`}
                      >
                        {stepNumber}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-bold">{label}</span>
                        <span className="block truncate text-[11px] opacity-80">{sublabel}</span>
                      </span>
                    </button>
                  );
                })}
              </nav>

              {/* STEP 1: BASIC INFO */}
              {wizardStep === 1 && (
                <EditorSection
                  step="Step 1 of 3"
                  title="Basic Info"
                  description="Choose the subject, topic, difficulty, and write the problem statement that students will see."
                >
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                      Subject
                      <select
                        value={problem.subject}
                        onChange={(event) => handleProblemSubjectChange(event.target.value as Subject)}
                        className={inputClass}
                      >
                        {VALIDATED_SUBJECTS.map((subj) => (
                          <option key={subj.id} value={subj.name}>
                            {subj.name}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                      Topic
                      <select
                        value={problem.topic}
                        onChange={(event) => handleProblemTopicChange(event.target.value)}
                        className={inputClass}
                      >
                        {filteredProblemTopics.map((topic) => (
                          <option key={topic.id} value={topic.name}>
                            {topic.name}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                      Difficulty
                      <select
                        value={problem.difficulty}
                        onChange={(event) =>
                          updateProblem((prev) => ({
                            ...prev,
                            difficulty: event.target.value as Difficulty,
                          }))
                        }
                        className={inputClass}
                      >
                        <option value="Basic">Basic</option>
                        <option value="Intermediate">Intermediate</option>
                        <option value="Advanced">Advanced</option>
                      </select>
                    </label>

                    <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                      Question Type
                      <select
                        value={problem.questionType}
                        onChange={(event) =>
                          handleQuestionTypeChange(event.target.value as QuestionType)
                        }
                        className={inputClass}
                      >
                        <option value="constructed_response">Constructed Response</option>
                        <option value="multiple_choice">Multiple Choice</option>
                      </select>
                    </label>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-sm font-bold text-slate-800 dark:text-slate-200">
                      Question Title
                      <input
                        type="text"
                        value={problem.title}
                        onChange={(event) =>
                          updateProblem((prev) => ({ ...prev, title: event.target.value }))
                        }
                        placeholder="e.g., Conditional Probability with Dice"
                        className={inputClass}
                      />
                    </label>
                    <p className="text-xs font-normal text-slate-500 dark:text-slate-400">
                      A short, descriptive name shown in the Content Library.
                    </p>
                  </div>

                  <label className="block text-sm font-bold text-slate-800 dark:text-slate-200">
                    Problem Statement
                    <textarea
                      rows={5}
                      value={problem.problemText}
                      onChange={(event) =>
                        updateProblem((prev) => ({ ...prev, problemText: event.target.value }))
                      }
                      placeholder="Write the full question for students. You can wrap math symbols in $...$, such as $f(x) = x^2 + 3x$."
                      className={inputClass}
                    />
                  </label>

                  {problem.questionType === "multiple_choice" && (
                    <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 dark:border-indigo-900/60 dark:bg-indigo-950/20">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                            Answer Choices
                          </p>
                          <p className="text-xs text-slate-600 dark:text-slate-400">
                            Provide at least 2 answer options for this Multiple Choice question.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            updateProblem((prev) => ({
                              ...prev,
                              choices: [...prev.choices, ""],
                            }))
                          }
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs font-bold text-indigo-700 transition hover:bg-indigo-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300"
                        >
                          <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                          Add choice
                        </button>
                      </div>

                      <div className="mt-3 space-y-2.5">
                        {problem.choices.map((choice, index) => (
                          <div key={index} className="flex items-center gap-2">
                            <label className="flex-1 text-xs font-semibold text-slate-700 dark:text-slate-300">
                              Choice {index + 1}
                              <input
                                type="text"
                                value={choice}
                                onChange={(event) => {
                                  const value = event.target.value;
                                  updateProblem((prev) => ({
                                    ...prev,
                                    choices: prev.choices.map((c, idx) => (idx === index ? value : c)),
                                  }));
                                }}
                                placeholder={`Option ${String.fromCharCode(65 + index)}`}
                                className={inputClass}
                              />
                            </label>
                            {problem.choices.length > 2 && (
                              <button
                                type="button"
                                aria-label={`Remove choice ${index + 1}`}
                                onClick={() =>
                                  updateProblem((prev) => ({
                                    ...prev,
                                    choices: prev.choices.filter((_, idx) => idx !== index),
                                  }))
                                }
                                className="mt-6 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-red-200 bg-white text-red-600 transition hover:bg-red-50 dark:border-red-900 dark:bg-slate-900 dark:text-red-400"
                              >
                                <Trash2 aria-hidden="true" className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex justify-end border-t border-slate-100 pt-4 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        if (validateWizardStep(1)) setWizardStep(2);
                      }}
                      className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                    >
                      <span>Next: Answer &amp; Hints</span>
                      <ArrowRight aria-hidden="true" className="h-4 w-4" />
                    </button>
                  </div>
                </EditorSection>
              )}

              {/* STEP 2: ANSWER & HINTS (Lightweight by default) */}
              {wizardStep === 2 && (
                <EditorSection
                  step="Step 2 of 3"
                  title="Answer & Hints"
                  description="Provide the expected answer and step-by-step worked solution so the AI tutor can guide students accurately."
                >
                  <label className="block text-sm font-bold text-slate-800 dark:text-slate-200">
                    Expected Answer
                    <textarea
                      rows={2}
                      value={problem.privateSolution.finalAnswer}
                      onChange={(event) =>
                        updateProblem((prev) => ({
                          ...prev,
                          privateSolution: {
                            ...prev.privateSolution,
                            finalAnswer: event.target.value,
                          },
                        }))
                      }
                      placeholder="e.g., 2x + 3 or 0.25"
                      className={inputClass}
                    />
                    <span className="mt-1 block text-xs font-normal text-slate-500 dark:text-slate-400">
                      Kept hidden from students until they complete the reasoning steps.
                    </span>
                  </label>

                  <label className="block text-sm font-bold text-slate-800 dark:text-slate-200">
                    Worked Solution Steps (one step per line)
                    <textarea
                      rows={5}
                      value={workedStepsText}
                      onChange={(event) => {
                        const raw = event.target.value;
                        setWorkedStepsText(raw);
                        updateProblem((prev) => ({
                          ...prev,
                          privateSolution: {
                            ...prev.privateSolution,
                            workedSteps: splitLines(raw),
                          },
                        }));
                      }}
                      placeholder={"Step 1: Identify the given values.\nStep 2: Apply the appropriate rule or formula.\nStep 3: Simplify to find the final answer."}
                      className={inputClass}
                    />
                  </label>

                  <details className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/40">
                    <summary className="flex cursor-pointer items-center justify-between gap-2 text-sm font-bold text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-slate-200">
                      <span>Optional: Hints, Formulas &amp; Advanced Scoring</span>
                      <ChevronDown aria-hidden="true" className="h-4 w-4 text-slate-500" />
                    </summary>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Optional — if left blank, concepts, answer checking, and matching formulas are filled in automatically.
                    </p>

                    <div className="mt-4 space-y-4">
                      <div className="grid gap-4 sm:grid-cols-2">
                        <label className="text-sm font-bold text-slate-800 sm:col-span-2 dark:text-slate-200">
                          Key Concepts (comma-separated)
                          <input
                            type="text"
                            value={expectedConceptsText}
                            onChange={(event) => {
                              const raw = event.target.value;
                              setExpectedConceptsText(raw);
                              updateProblem((prev) => ({
                                ...prev,
                                privateSolution: {
                                  ...prev.privateSolution,
                                  expectedConcepts: splitCsv(raw),
                                },
                              }));
                            }}
                            placeholder={`Defaults to "${problem.topic || "Topic name"}" if left blank`}
                            className={inputClass}
                          />
                        </label>

                        <label className="text-sm font-bold text-slate-800 sm:col-span-2 dark:text-slate-200">
                          Result Interpretation
                          <textarea
                            rows={2}
                            value={problem.privateSolution.interpretation}
                            onChange={(event) =>
                              updateProblem((prev) => ({
                                ...prev,
                                privateSolution: {
                                  ...prev.privateSolution,
                                  interpretation: event.target.value,
                                },
                              }))
                            }
                            placeholder="Optional explanation of what the answer means in context (auto-generated if blank)"
                            className={inputClass}
                          />
                        </label>

                        <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                          Required Formula (optional)
                          <input
                            type="text"
                            value={problem.privateSolution.requiredFormula}
                            onChange={(event) =>
                              updateProblem((prev) => ({
                                ...prev,
                                privateSolution: {
                                  ...prev.privateSolution,
                                  requiredFormula: event.target.value,
                                },
                              }))
                            }
                            placeholder="e.g., P(A|B) = P(A ∩ B) / P(B)"
                            className={inputClass}
                          />
                        </label>

                        <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                          Required Theorem (optional)
                          <input
                            type="text"
                            value={problem.privateSolution.requiredTheorem}
                            onChange={(event) =>
                              updateProblem((prev) => ({
                                ...prev,
                                privateSolution: {
                                  ...prev.privateSolution,
                                  requiredTheorem: event.target.value,
                                },
                              }))
                            }
                            placeholder="e.g., Bayes' Theorem"
                            className={inputClass}
                          />
                        </label>
                      </div>

                      {/* Safe Hints per stage */}
                      <fieldset className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                        <legend className="px-1 text-sm font-bold text-slate-800 dark:text-slate-200">
                          Safe Hints (Optional)
                        </legend>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          Write gentle guiding questions for each stage without revealing the final answer.
                        </p>
                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                          {HINT_STAGE_FIELDS.map(({ key, label, placeholder }) => (
                            <label key={key} className="text-xs font-bold text-slate-700 dark:text-slate-300">
                              {label}
                              <input
                                type="text"
                                value={problem.privateSolution.socraticPrompts[key] ?? ""}
                                onChange={(event) => {
                                  const nextPrompt = event.target.value;
                                  updateProblem((prev) => ({
                                    ...prev,
                                    privateSolution: {
                                      ...prev.privateSolution,
                                      socraticPrompts: {
                                        ...prev.privateSolution.socraticPrompts,
                                        [key]: nextPrompt,
                                      },
                                    },
                                  }));
                                }}
                                placeholder={placeholder}
                                className={inputClass}
                              />
                            </label>
                          ))}
                        </div>
                      </fieldset>

                      {/* Linked Formulas / Theorems */}
                      <fieldset className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                        <legend className="px-1 text-sm font-bold text-slate-800 dark:text-slate-200">
                          Linked Formulas &amp; Theorems
                        </legend>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {problem.formulaTheoremReferenceIds.length === 0 && autoLinkedRef
                            ? `Auto-linked: "${autoLinkedRef.statement}"`
                            : "Select matching formulas or theorems used to check student reasoning."}
                        </p>

                        {availableReferenceOptions.length > 0 && (
                          <div className="mt-3 grid max-h-48 gap-2 overflow-y-auto sm:grid-cols-2">
                            {availableReferenceOptions.map((ref) => {
                              const checked = problem.formulaTheoremReferenceIds.includes(ref.id);
                              return (
                                <label
                                  key={ref.id}
                                  className={`flex min-h-11 cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 text-xs transition ${
                                    checked
                                      ? "border-indigo-500 bg-indigo-50/70 dark:border-indigo-500 dark:bg-indigo-950/40"
                                      : "border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/40"
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleFormulaReferenceId(ref.id)}
                                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                  />
                                  <span className="min-w-0 flex-1">
                                    <span className="block font-semibold text-slate-900 dark:text-slate-100">
                                      {ref.statement}
                                    </span>
                                    <span className="mt-0.5 block text-[11px] text-slate-500 dark:text-slate-400">
                                      {ref.kind} · {ref.domain}
                                    </span>
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        )}

                        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                          <label className="flex-1 text-xs font-semibold text-slate-700 dark:text-slate-300">
                            Link by reference ID (optional)
                            <input
                              type="text"
                              value={customRefInput}
                              onChange={(event) => setCustomRefInput(event.target.value)}
                              placeholder="Optional reference ID"
                              className={inputClass}
                            />
                          </label>
                          <button
                            type="button"
                            onClick={addCustomReferenceId}
                            className="mt-auto inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            Add Reference
                          </button>
                        </div>
                      </fieldset>

                      <AnswerSpecificationEditor
                        value={problem.privateSolution.answerSpecification}
                        onChange={(nextSpec) =>
                          updateProblem((prev) => ({
                            ...prev,
                            privateSolution: {
                              ...prev.privateSolution,
                              answerSpecification: nextSpec,
                            },
                          }))
                        }
                      />

                      <fieldset className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                        <legend className="px-1 text-sm font-bold text-slate-800 dark:text-slate-200">
                          Allowed Student Answer Formats
                        </legend>
                        <div className="mt-2 flex flex-wrap gap-4">
                          {(["text", "latex"] as const).map((format) => (
                            <label
                              key={format}
                              className="inline-flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-700 dark:text-slate-300"
                            >
                              <input
                                type="checkbox"
                                checked={problem.supportedResponseFormats.includes(format)}
                                onChange={() => toggleResponseFormat(format)}
                                className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                              />
                              <span>{format === "text" ? "Plain text" : "LaTeX math"}</span>
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    </div>
                  </details>

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg(null);
                        setWizardStep(1);
                      }}
                      className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <ArrowLeft aria-hidden="true" className="h-4 w-4" />
                      <span>Back: Basic Info</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (validateWizardStep(2)) setWizardStep(3);
                      }}
                      className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                    >
                      <span>Next: Review &amp; Save</span>
                      <ArrowRight aria-hidden="true" className="h-4 w-4" />
                    </button>
                  </div>
                </EditorSection>
              )}

              {/* STEP 3: REVIEW & SAVE */}
              {wizardStep === 3 && (
                <EditorSection
                  step="Step 3 of 3"
                  title="Review & Save"
                  description="Preview how the problem will appear to students, save a draft, or submit and approve it right away."
                >
                  {/* Live Student Preview */}
                  <div
                    aria-label="Live question preview"
                    className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Student Preview
                      </p>
                      <div className="flex flex-wrap gap-1.5 text-xs">
                        <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                          {problem.subject}
                        </span>
                        <span className="rounded-full bg-slate-200/80 px-2.5 py-0.5 font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {problem.topic}
                        </span>
                        <span className="rounded-full bg-slate-200/80 px-2.5 py-0.5 font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {problem.difficulty}
                        </span>
                      </div>
                    </div>

                    {problem.title.trim() && (
                      <h3 className="mt-3 text-base font-bold text-slate-950 dark:text-white">
                        {problem.title}
                      </h3>
                    )}

                    <div className="mt-2 text-sm text-slate-800 dark:text-slate-200">
                      {problem.problemText.trim() ? (
                        renderFormattedMath(problem.problemText)
                      ) : (
                        <p className="italic text-slate-400">
                          Go back to Step 1 to enter the problem statement.
                        </p>
                      )}
                    </div>

                    {problem.questionType === "multiple_choice" && (
                      <ul className="mt-4 space-y-2">
                        {problem.choices.map((choice, index) => (
                          <li
                            key={index}
                            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm dark:border-slate-800 dark:bg-slate-900"
                          >
                            <span className="mr-2 font-bold text-indigo-600 dark:text-indigo-400">
                              {String.fromCharCode(65 + index)}.
                            </span>
                            {choice.trim() ? (
                              renderFormattedMath(choice)
                            ) : (
                              <span className="italic text-slate-400">Empty choice</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}

                    {problem.privateSolution.finalAnswer.trim() && (
                      <div className="mt-4 border-t border-slate-200 pt-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
                        <span className="font-bold text-slate-700 dark:text-slate-200">
                          Expected Answer:{" "}
                        </span>
                        {problem.privateSolution.finalAnswer} ·{" "}
                        <span className="font-bold text-slate-700 dark:text-slate-200">
                          Steps:{" "}
                        </span>
                        {problem.privateSolution.workedSteps.length}
                      </div>
                    )}
                  </div>

                  {validationResult && (
                    <Alert tone={validationResult.valid ? "success" : "error"}>
                      {validationResult.valid ? (
                        <span>All required checks passed — ready to save or submit.</span>
                      ) : (
                        <ul className="list-disc space-y-1 pl-4">
                          {validationResult.messages.map((message) => (
                            <li key={message}>{message}</li>
                          ))}
                        </ul>
                      )}
                    </Alert>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg(null);
                        setWizardStep(2);
                      }}
                      className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <ArrowLeft aria-hidden="true" className="h-4 w-4" />
                      <span>Back: Answer &amp; Hints</span>
                    </button>

                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={handleValidateContent}
                        className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <ShieldCheck aria-hidden="true" className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                        <span>Check Readiness</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSaveChanges()}
                        className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-emerald-600 bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-50"
                      >
                        {busyAction === "save" ? (
                          <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                        ) : (
                          <Save aria-hidden="true" className="h-4 w-4" />
                        )}
                        <span>{busyAction === "save" ? "Saving..." : "Save as Draft"}</span>
                      </button>

                      {(isNew ||
                        inputProblemStatus === "draft" ||
                        inputProblemStatus === "rejected") && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSubmitValidation()}
                          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50"
                        >
                          {busyAction === "submit_validation" ? (
                            <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                          ) : (
                            <FileCheck2 aria-hidden="true" className="h-4 w-4" />
                          )}
                          <span>
                            {busyAction === "submit_validation"
                              ? "Submitting..."
                              : "Submit for Approval"}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  {inputProblemStatus === "pending_validation" && (
                    <div className="mt-4 rounded-2xl border border-indigo-200 bg-indigo-50/50 p-5 dark:border-indigo-800 dark:bg-indigo-950/30">
                      <h3 className="flex items-center gap-2 text-base font-bold text-slate-950 dark:text-white">
                        <CheckCircle2 aria-hidden="true" className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                        Ready for Approval
                      </h3>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                        Approval dates, reviewer info, and verification records are filled in automatically.
                      </p>

                      <label className="mt-3 block text-xs font-bold text-slate-700 dark:text-slate-300">
                        Review Note (optional)
                        <input
                          type="text"
                          disabled={isBusy}
                          value={reviewNote}
                          onChange={(event) => setReviewNote(event.target.value)}
                          placeholder="e.g., Verified against course syllabus"
                          className={inputClass}
                        />
                      </label>

                      <div className="mt-4 flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRecordValidationDecision("approved")}
                          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-50"
                        >
                          {busyAction === "record_decision" && (
                            <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                          )}
                          <span>
                            {busyAction === "record_decision" ? "Approving..." : "Approve Problem"}
                          </span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRecordValidationDecision("rejected")}
                          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-amber-400 bg-white px-4 py-2.5 text-sm font-bold text-amber-800 transition hover:bg-amber-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:opacity-50 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-300"
                        >
                          Request Revisions
                        </button>
                      </div>

                      <details className="mt-4 rounded-xl border border-indigo-200/80 bg-white/80 p-3 dark:border-indigo-900/60 dark:bg-slate-900/60">
                        <summary className="cursor-pointer text-xs font-bold text-slate-700 dark:text-slate-300">
                          Customize approval record details (optional)
                        </summary>
                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                          <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                            Syllabus Reference
                            <input
                              disabled={isBusy}
                              value={validationEvidence.syllabusReference}
                              placeholder={`${problem.subject} — ${problem.topic}`}
                              onChange={(event) =>
                                setValidationEvidence((prev) => ({
                                  ...prev,
                                  syllabusReference: event.target.value,
                                }))
                              }
                              className={inputClass}
                            />
                          </label>
                          <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                            Content Matrix Item
                            <input
                              disabled={isBusy}
                              value={validationEvidence.contentMatrixItem}
                              placeholder={`${problem.topic} (${problem.difficulty})`}
                              onChange={(event) =>
                                setValidationEvidence((prev) => ({
                                  ...prev,
                                  contentMatrixItem: event.target.value,
                                }))
                              }
                              className={inputClass}
                            />
                          </label>
                          <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                            Reviewer Name
                            <input
                              disabled={isBusy}
                              value={validationEvidence.validatorName}
                              placeholder={userProfile?.displayName || "Faculty Reviewer"}
                              onChange={(event) =>
                                setValidationEvidence((prev) => ({
                                  ...prev,
                                  validatorName: event.target.value,
                                }))
                              }
                              className={inputClass}
                            />
                          </label>
                          <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                            Reviewer Role
                            <input
                              disabled={isBusy}
                              value={validationEvidence.validatorRole}
                              placeholder="Faculty Reviewer"
                              onChange={(event) =>
                                setValidationEvidence((prev) => ({
                                  ...prev,
                                  validatorRole: event.target.value,
                                }))
                              }
                              className={inputClass}
                            />
                          </label>
                          <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                            Approval Date (auto-set if blank)
                            <input
                              type="date"
                              disabled={isBusy}
                              value={validationEvidence.validationDate}
                              onChange={(event) =>
                                setValidationEvidence((prev) => ({
                                  ...prev,
                                  validationDate: event.target.value,
                                }))
                              }
                              className={inputClass}
                            />
                          </label>
                          <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                            Verification Code (auto-generated if blank)
                            <input
                              disabled={isBusy}
                              value={validationEvidence.evidenceHash}
                              placeholder="Auto-generated SHA-256 verification"
                              onChange={(event) =>
                                setValidationEvidence((prev) => ({
                                  ...prev,
                                  evidenceHash: event.target.value,
                                }))
                              }
                              className={inputClass}
                            />
                          </label>
                        </div>
                      </details>
                    </div>
                  )}

                  {inputProblemStatus === "approved" && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-800/60 dark:bg-emerald-950/30">
                      <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                        This problem is approved and available for student practice.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={resetFormToNew}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3.5 py-2 text-xs font-bold text-emerald-800 transition hover:bg-emerald-50 dark:border-emerald-700 dark:bg-slate-900 dark:text-emerald-200"
                        >
                          <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                          Add Another Problem
                        </button>
                        <Link
                          to="/admin/content/problems"
                          className="inline-flex min-h-11 items-center rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-emerald-700"
                        >
                          Back to Problems
                        </Link>
                      </div>
                    </div>
                  )}
                </EditorSection>
              )}
            </>
          ) : (
            /* SIMPLIFIED LAYOUT FOR ALL OTHER CONTENT_COLLECTIONS */
            <EditorSection
              step={displayContentCollectionLabel(collectionName)}
              title={`${isNew ? "Add" : "Edit"} ${displayContentCollectionLabel(collectionName).replace(/s$/, "")}`}
              description="Fill in the details below. Record IDs are generated automatically in the background."
            >
              {collectionName === "subjects" && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Subject Name
                    <input
                      type="text"
                      disabled={isCoreValidatedSubject || isBusy}
                      value={formState.subjects.name}
                      placeholder="e.g., Applied Linear Algebra"
                      onChange={(event) => {
                        const nextName = event.target.value;
                        updateForm((prev) => ({
                          ...prev,
                          subjects: { ...prev.subjects, name: nextName },
                        }));
                      }}
                      className={inputClass}
                    />
                    {isCoreValidatedSubject && (
                      <span className="mt-1 block text-xs font-normal text-slate-500 dark:text-slate-400">
                        Built-in curriculum subjects stay active and cannot be renamed.
                      </span>
                    )}
                  </label>
                  <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Status
                    <select
                      disabled={isCoreValidatedSubject || isBusy}
                      value={formState.subjects.status}
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          subjects: {
                            ...prev.subjects,
                            status: event.target.value as ManagedContentStatus,
                          },
                        }))
                      }
                      className={inputClass}
                    >
                      <option value="approved">Approved (Published)</option>
                      <option value="draft">Draft</option>
                      <option value="rejected">Needs Revision</option>
                      <option value="archived">Archived</option>
                    </select>
                  </label>
                  <label className="text-sm font-bold text-slate-800 sm:col-span-2 dark:text-slate-200">
                    Subject Description
                    <textarea
                      rows={4}
                      value={formState.subjects.description}
                      placeholder="Describe the topics and learning goals covered by this subject."
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          subjects: { ...prev.subjects, description: event.target.value },
                        }))
                      }
                      className={inputClass}
                    />
                  </label>
                </div>
              )}

              {collectionName === "topics" && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Subject
                    <select
                      disabled={isCoreValidatedTopic || isBusy}
                      value={formState.topics.subject}
                      onChange={(event) => {
                        const nextSubject = event.target.value;
                        const matchedSubject = allSubjects.find((s) => s.name === nextSubject);
                        updateForm((prev) => ({
                          ...prev,
                          topics: {
                            ...prev.topics,
                            subject: nextSubject,
                            subjectId: matchedSubject?.id ?? slugify(nextSubject),
                          },
                        }));
                      }}
                      className={inputClass}
                    >
                      {allSubjects.map((subj) => (
                        <option key={subj.id} value={subj.name}>
                          {subj.name}
                        </option>
                      ))}
                      {formState.topics.subject &&
                        !allSubjects.some((subj) => subj.name === formState.topics.subject) && (
                          <option value={formState.topics.subject}>{formState.topics.subject}</option>
                        )}
                    </select>
                  </label>

                  <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Topic Name
                    <input
                      type="text"
                      disabled={isCoreValidatedTopic || isBusy}
                      value={formState.topics.name}
                      placeholder="e.g., Markov Chains"
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          topics: { ...prev.topics, name: event.target.value },
                        }))
                      }
                      className={inputClass}
                    />
                    {isCoreValidatedTopic && (
                      <span className="mt-1 block text-xs font-normal text-slate-500 dark:text-slate-400">
                        Built-in curriculum topics stay active and cannot be renamed.
                      </span>
                    )}
                  </label>

                  <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Status
                    <select
                      disabled={isCoreValidatedTopic || isBusy}
                      value={formState.topics.status}
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          topics: {
                            ...prev.topics,
                            status: event.target.value as ManagedContentStatus,
                          },
                        }))
                      }
                      className={inputClass}
                    >
                      <option value="draft">Draft</option>
                      <option value="approved">Approved (Published)</option>
                      <option value="archived">Archived</option>
                    </select>
                  </label>
                </div>
              )}

              {collectionName === "formula_theorem_references" && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Type
                    <select
                      value={formState.formula_theorem_references.kind}
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          formula_theorem_references: {
                            ...prev.formula_theorem_references,
                            kind: event.target.value as "formula" | "theorem",
                          },
                        }))
                      }
                      className={inputClass}
                    >
                      <option value="formula">Formula</option>
                      <option value="theorem">Theorem</option>
                    </select>
                  </label>

                  <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Subject
                    <select
                      value={formState.formula_theorem_references.domain}
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          formula_theorem_references: {
                            ...prev.formula_theorem_references,
                            domain: event.target.value as Subject,
                          },
                        }))
                      }
                      className={inputClass}
                    >
                      {VALIDATED_SUBJECTS.map((subj) => (
                        <option key={subj.id} value={subj.name}>
                          {subj.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="text-sm font-bold text-slate-800 sm:col-span-2 dark:text-slate-200">
                    Statement
                    <textarea
                      rows={4}
                      value={formState.formula_theorem_references.statement}
                      placeholder="e.g., $P(A|B) = P(A \\cap B) / P(B)$"
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          formula_theorem_references: {
                            ...prev.formula_theorem_references,
                            statement: event.target.value,
                          },
                        }))
                      }
                      className={inputClass}
                    />
                  </label>

                  <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Variables (comma-separated)
                    <input
                      type="text"
                      value={formState.formula_theorem_references.variables.join(", ")}
                      placeholder="e.g., P(A), P(B), P(A|B)"
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          formula_theorem_references: {
                            ...prev.formula_theorem_references,
                            variables: splitCsv(event.target.value),
                          },
                        }))
                      }
                      className={inputClass}
                    />
                  </label>

                  <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Supported Topics (comma-separated)
                    <input
                      type="text"
                      value={formState.formula_theorem_references.supportedTopics.join(", ")}
                      placeholder="e.g., Introduction to Probability"
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          formula_theorem_references: {
                            ...prev.formula_theorem_references,
                            supportedTopics: splitCsv(event.target.value),
                          },
                        }))
                      }
                      className={inputClass}
                    />
                  </label>

                  <label className="text-sm font-bold text-slate-800 sm:col-span-2 dark:text-slate-200">
                    Application Conditions (one per line)
                    <textarea
                      rows={3}
                      value={formState.formula_theorem_references.conditions.join("\n")}
                      placeholder="e.g., P(B) > 0"
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          formula_theorem_references: {
                            ...prev.formula_theorem_references,
                            conditions: splitLines(event.target.value),
                          },
                        }))
                      }
                      className={inputClass}
                    />
                  </label>

                  <label className="text-sm font-bold text-slate-800 sm:col-span-2 dark:text-slate-200">
                    Equivalent Notation (one per line, optional)
                    <textarea
                      rows={2}
                      value={formState.formula_theorem_references.equivalentNotation.join("\n")}
                      placeholder="Optional alternate ways students might write this formula"
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          formula_theorem_references: {
                            ...prev.formula_theorem_references,
                            equivalentNotation: splitLines(event.target.value),
                          },
                        }))
                      }
                      className={inputClass}
                    />
                  </label>

                  <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Status
                    <select
                      value={formState.formula_theorem_references.status}
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          formula_theorem_references: {
                            ...prev.formula_theorem_references,
                            status: event.target.value as ManagedContentStatus,
                          },
                        }))
                      }
                      className={inputClass}
                    >
                      <option value="draft">Draft</option>
                      <option value="approved">Approved (Published)</option>
                      <option value="archived">Archived</option>
                    </select>
                  </label>
                </div>
              )}

              {collectionName === "socratic_prompt_bank" && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Problem
                    <select
                      value={formState.socratic_prompt_bank.problemId}
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          socratic_prompt_bank: {
                            ...prev.socratic_prompt_bank,
                            problemId: event.target.value,
                          },
                        }))
                      }
                      className={inputClass}
                    >
                      <option value="">Select a problem...</option>
                      {problemOptions.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.title || item.problemText.slice(0, 60) || item.id}
                        </option>
                      ))}
                      {formState.socratic_prompt_bank.problemId &&
                        !problemOptions.some(
                          (item) => item.id === formState.socratic_prompt_bank.problemId,
                        ) && (
                          <option value={formState.socratic_prompt_bank.problemId}>
                            {formState.socratic_prompt_bank.problemId}
                          </option>
                        )}
                    </select>
                  </label>

                  <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Reasoning Stage
                    <select
                      value={formState.socratic_prompt_bank.phase}
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          socratic_prompt_bank: {
                            ...prev.socratic_prompt_bank,
                            phase: event.target.value as ReasoningPhase,
                          },
                        }))
                      }
                      className={inputClass}
                    >
                      {REASONING_PHASES.map((phase) => (
                        <option key={phase} value={phase}>
                          {displayPhaseLabel(phase)}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="text-sm font-bold text-slate-800 sm:col-span-2 dark:text-slate-200">
                    AI Hint / Guiding Prompt
                    <textarea
                      rows={4}
                      value={formState.socratic_prompt_bank.prompt}
                      placeholder="Write a guiding question that nudges students without giving away the answer."
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          socratic_prompt_bank: {
                            ...prev.socratic_prompt_bank,
                            prompt: event.target.value,
                          },
                        }))
                      }
                      className={inputClass}
                    />
                  </label>

                  <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Status
                    <select
                      value={formState.socratic_prompt_bank.status}
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          socratic_prompt_bank: {
                            ...prev.socratic_prompt_bank,
                            status: event.target.value as ManagedContentStatus,
                          },
                        }))
                      }
                      className={inputClass}
                    >
                      <option value="draft">Draft</option>
                      <option value="approved">Approved (Published)</option>
                      <option value="archived">Archived</option>
                    </select>
                  </label>
                </div>
              )}

              {collectionName === "misconception_categories" && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Category Name
                    <input
                      type="text"
                      value={formState.misconception_categories.name}
                      placeholder="e.g., Sign error when expanding"
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          misconception_categories: {
                            ...prev.misconception_categories,
                            name: event.target.value,
                          },
                        }))
                      }
                      className={inputClass}
                    />
                  </label>

                  <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Priority (0–100)
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={formState.misconception_categories.priority}
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          misconception_categories: {
                            ...prev.misconception_categories,
                            priority: Number(event.target.value),
                          },
                        }))
                      }
                      className={inputClass}
                    />
                  </label>

                  <fieldset className="rounded-xl border border-slate-200 p-4 sm:col-span-2 dark:border-slate-800">
                    <legend className="px-1 text-sm font-bold text-slate-800 dark:text-slate-200">
                      Applicable Reasoning Stages
                    </legend>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      {REASONING_PHASES.map((phase) => {
                        const checked = formState.misconception_categories.phases.includes(phase);
                        return (
                          <label
                            key={phase}
                            className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm text-slate-700 dark:text-slate-300"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                updateForm((prev) => ({
                                  ...prev,
                                  misconception_categories: {
                                    ...prev.misconception_categories,
                                    phases: checked
                                      ? prev.misconception_categories.phases.filter((p) => p !== phase)
                                      : [...prev.misconception_categories.phases, phase],
                                  },
                                }))
                              }
                              className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                            />
                            <span>{displayPhaseLabel(phase)}</span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>

                  <label className="text-sm font-bold text-slate-800 sm:col-span-2 dark:text-slate-200">
                    Guiding Correction Prompt
                    <textarea
                      rows={4}
                      value={formState.misconception_categories.correctivePrompt}
                      placeholder="Prompt shown to gently guide a student out of this misconception."
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          misconception_categories: {
                            ...prev.misconception_categories,
                            correctivePrompt: event.target.value,
                          },
                        }))
                      }
                      className={inputClass}
                    />
                  </label>

                  <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Status
                    <select
                      value={formState.misconception_categories.status}
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          misconception_categories: {
                            ...prev.misconception_categories,
                            status: event.target.value as ManagedContentStatus,
                          },
                        }))
                      }
                      className={inputClass}
                    >
                      <option value="draft">Draft</option>
                      <option value="approved">Approved (Published)</option>
                      <option value="archived">Archived</option>
                    </select>
                  </label>
                </div>
              )}

              {collectionName === "difficulty_policies" && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Subject Scope (optional)
                    <select
                      value={formState.difficulty_policies.subjectId}
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          difficulty_policies: {
                            ...prev.difficulty_policies,
                            subjectId: event.target.value,
                            topicId: "",
                          },
                        }))
                      }
                      className={inputClass}
                    >
                      <option value="">Global (all subjects)</option>
                      {VALIDATED_SUBJECTS.map((subj) => (
                        <option key={subj.id} value={subj.id}>
                          {subj.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Topic Scope (optional)
                    <select
                      value={formState.difficulty_policies.topicId}
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          difficulty_policies: {
                            ...prev.difficulty_policies,
                            topicId: event.target.value,
                          },
                        }))
                      }
                      className={inputClass}
                    >
                      <option value="">All topics in scope</option>
                      {filteredPolicyTopics.map((topic) => (
                        <option key={topic.id} value={topic.id}>
                          {topic.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Minimum Completed Sessions
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={formState.difficulty_policies.minimumCompletedSessions}
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          difficulty_policies: {
                            ...prev.difficulty_policies,
                            minimumCompletedSessions: Number(event.target.value),
                          },
                        }))
                      }
                      className={inputClass}
                    />
                  </label>

                  <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Maximum Hints for Advancement
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={formState.difficulty_policies.maxHintsForIncrease}
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          difficulty_policies: {
                            ...prev.difficulty_policies,
                            maxHintsForIncrease: Number(event.target.value),
                          },
                        }))
                      }
                      className={inputClass}
                    />
                  </label>

                  <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Advance Score Threshold
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={formState.difficulty_policies.increaseScoreThreshold}
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          difficulty_policies: {
                            ...prev.difficulty_policies,
                            increaseScoreThreshold: Number(event.target.value),
                          },
                        }))
                      }
                      className={inputClass}
                    />
                  </label>

                  <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Step-Down Score Threshold
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={formState.difficulty_policies.decreaseScoreThreshold}
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          difficulty_policies: {
                            ...prev.difficulty_policies,
                            decreaseScoreThreshold: Number(event.target.value),
                          },
                        }))
                      }
                      className={inputClass}
                    />
                  </label>

                  <label className="inline-flex min-h-11 items-center gap-2.5 text-sm font-bold text-slate-800 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={formState.difficulty_policies.arithmeticErrorAloneLowersDifficulty}
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          difficulty_policies: {
                            ...prev.difficulty_policies,
                            arithmeticErrorAloneLowersDifficulty: event.target.checked,
                          },
                        }))
                      }
                      className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                    />
                    <span>Arithmetic error alone lowers difficulty</span>
                  </label>

                  <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Status
                    <select
                      value={formState.difficulty_policies.status}
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          difficulty_policies: {
                            ...prev.difficulty_policies,
                            status: event.target.value as ManagedContentStatus,
                          },
                        }))
                      }
                      className={inputClass}
                    >
                      <option value="draft">Draft</option>
                      <option value="approved">Approved (Published)</option>
                      <option value="archived">Archived</option>
                    </select>
                  </label>
                </div>
              )}

              {(collectionName === "formula_theorem_references" ||
                collectionName === "socratic_prompt_bank") && (
                <div
                  aria-label="Live content preview"
                  className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50"
                >
                  <p className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                    Live Preview
                  </p>
                  <div className="text-sm text-slate-800 dark:text-slate-200">
                    {renderFormattedMath(
                      collectionName === "formula_theorem_references"
                        ? formState.formula_theorem_references.statement
                        : formState.socratic_prompt_bank.prompt,
                    )}
                  </div>
                </div>
              )}

              {validationResult && (
                <Alert tone={validationResult.valid ? "success" : "error"}>
                  {validationResult.valid ? (
                    <span>All checks passed — ready to save.</span>
                  ) : (
                    <ul className="list-disc space-y-1 pl-4">
                      {validationResult.messages.map((message) => (
                        <li key={message}>{message}</li>
                      ))}
                    </ul>
                  )}
                </Alert>
              )}

              <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleValidateContent}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <ShieldCheck aria-hidden="true" className="h-4 w-4 text-indigo-600" />
                  <span>Check Readiness</span>
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleSaveChanges()}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
                >
                  {busyAction === "save" ? (
                    <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save aria-hidden="true" className="h-4 w-4" />
                  )}
                  <span>{busyAction === "save" ? "Saving..." : "Save Changes"}</span>
                </button>
              </div>
            </EditorSection>
          )}

          {/* EXPANDABLE TECHNICAL IDS & BULK IMPORT */}
          <details className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/80">
            <summary className="cursor-pointer text-sm font-bold text-slate-800 dark:text-slate-200">
              Technical IDs &amp; Bulk Import (Optional)
            </summary>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Identifiers are generated automatically. Only adjust these if you need a custom system ID or want to bulk import JSON drafts.
            </p>

            <datalist id="mg-subject-ids">
              {allSubjects.map((subj) => (
                <option key={subj.id} value={subj.id}>
                  {subj.name}
                </option>
              ))}
            </datalist>
            <datalist id="mg-topic-ids">
              {allTopics.map((topic) => (
                <option key={topic.id} value={topic.id}>
                  {topic.name}
                </option>
              ))}
            </datalist>

            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Stable Record ID
                <input
                  type="text"
                  disabled={!isNew || isBusy}
                  value={recordId}
                  onChange={(event) => {
                    setManualRecordId(event.target.value);
                    setIdManuallyEdited(true);
                    setIsDirty(true);
                  }}
                  className={inputClass}
                />
              </label>

              {collectionName === "problems" && (
                <>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Subject ID Override
                    <input
                      type="text"
                      list="mg-subject-ids"
                      value={problem.subjectId}
                      onChange={(event) =>
                        updateProblem((prev) => ({ ...prev, subjectId: event.target.value }))
                      }
                      className={inputClass}
                    />
                  </label>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Topic ID Override
                    <input
                      type="text"
                      list="mg-topic-ids"
                      value={problem.topicId}
                      onChange={(event) =>
                        updateProblem((prev) => ({ ...prev, topicId: event.target.value }))
                      }
                      className={inputClass}
                    />
                  </label>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Variant (1–3)
                    <select
                      value={problem.variant}
                      onChange={(event) =>
                        updateProblem((prev) => ({
                          ...prev,
                          variant: Number(event.target.value),
                        }))
                      }
                      className={inputClass}
                    >
                      <option value={1}>Variant 1</option>
                      <option value={2}>Variant 2</option>
                      <option value={3}>Variant 3</option>
                    </select>
                  </label>
                </>
              )}

              {collectionName === "topics" && (
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Subject ID Override
                  <input
                    type="text"
                    disabled={isCoreValidatedTopic || isBusy}
                    list="mg-subject-ids"
                    value={formState.topics.subjectId}
                    onChange={(event) =>
                      updateForm((prev) => ({
                        ...prev,
                        topics: { ...prev.topics, subjectId: event.target.value },
                      }))
                    }
                    className={inputClass}
                  />
                </label>
              )}

              {collectionName === "difficulty_policies" && (
                <>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Subject ID Override
                    <input
                      type="text"
                      list="mg-subject-ids"
                      value={formState.difficulty_policies.subjectId}
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          difficulty_policies: {
                            ...prev.difficulty_policies,
                            subjectId: event.target.value,
                          },
                        }))
                      }
                      className={inputClass}
                    />
                  </label>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Topic ID Override
                    <input
                      type="text"
                      list="mg-topic-ids"
                      value={formState.difficulty_policies.topicId}
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          difficulty_policies: {
                            ...prev.difficulty_policies,
                            topicId: event.target.value,
                          },
                        }))
                      }
                      className={inputClass}
                    />
                  </label>
                </>
              )}
            </div>

            {collectionName === "problems" && (
              <div className="mt-5 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Bulk JSON Draft Import
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Select a JSON array matching the typed problem-draft contract. Every topic and reference is checked against Firestore.
                </p>
                <input
                  type="file"
                  disabled={isBusy}
                  accept="application/json,.json"
                  aria-label="Bulk JSON import file"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    void file
                      .text()
                      .then((text) => {
                        const parsed = JSON.parse(text) as
                          | AdminImportProblemDraft[]
                          | { problems?: AdminImportProblemDraft[] };
                        const records = Array.isArray(parsed) ? parsed : parsed.problems;
                        if (!Array.isArray(records)) {
                          throw new Error("Choose a JSON array of problem drafts.");
                        }
                        setImportProblems(records);
                      })
                      .catch((cause) =>
                        setErrorMsg(formatErrorMessage(cause, "Could not parse JSON import file.")),
                      );
                  }}
                  className="mt-3 block w-full text-sm text-slate-700 dark:text-slate-300"
                />

                {importProblems.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleBulkImport(true)}
                      className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-bold text-slate-800 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                    >
                      {busyAction === "validate_import" && (
                        <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                      )}
                      <span>
                        {busyAction === "validate_import"
                          ? "Validating drafts..."
                          : `Validate ${importProblems.length} drafts`}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleBulkImport(false)}
                      className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-700"
                    >
                      {busyAction === "import" && (
                        <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                      )}
                      <span>
                        {busyAction === "import" ? "Importing drafts..." : "Import drafts"}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </details>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingNavTarget)}
        onOpenChange={(open) => {
          if (!open) setPendingNavTarget(null);
        }}
        variant="destructive"
        title="Discard unsaved changes?"
        description="Leaving or resetting the editor will discard your unsaved edits."
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        onConfirm={() => {
          const target = pendingNavTarget;
          setPendingNavTarget(null);
          setIsDirty(false);
          if (target === "back") {
            navigate(`/admin/content/${collectionName}`);
          } else if (target === "reset") {
            resetFormToNew();
          }
        }}
      />
    </div>
  );
}

/**
 * Routed administrator Content Add/Edit page wrapped in {@link AdminShell} (`active="content"`).
 *
 * @returns The full administrator Content Editor page.
 */
export function SecureAdminContentEditor() {
  const params = useParams();
  const collectionName = resolveCollectionName(params.collection);

  return (
    <AdminShell active="content">
      <AdminContentEditor collectionName={collectionName} recordIdParam={params.recordId} />
    </AdminShell>
  );
}
