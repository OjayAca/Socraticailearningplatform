import type { OwnProblemInput, ProblemAnalysisTopicOption, ReasoningPhase, SolverStage, Subject } from "../../packages/contracts/src/index";
import { CUSTOM_FAMILIES } from "../../src/lib/learning/custom-problem-config";
import { studentOperationResult } from "../../src/lib/learning/student-response";
import { formatStudentMessageText } from "../../src/lib/learning/student-message-format";
import { containsExcludedContent, isValidatedTopic, VALIDATED_TOPICS, type CurriculumSubtopic } from "../../src/data/validated-curriculum";
import "server-only";
import { REASONING_PHASES, SCHEMA_VERSION, SOLVER_STAGE_PHASES, solverStageForPhase } from "../../packages/contracts/src/index";
import { ProblemInputError, combineProblemText, verifyOwnProblem, type VerifiedGivens } from "../../src/lib/learning/verified-problems";
import { answerSpecification, validateOperation } from "../../src/lib/learning/validation";
import { contentHash } from "../../src/lib/learning/content-hash";
import { diagnoseArithmetic, isBareAnswer } from "../mathematical-diagnosis";
import { SCORECARD_RUBRIC, buildNextPracticeRecommendation, buildSupportSummary, computeDeterministicScorecard, hintLevelNumberFor } from "../scorecard-rubric";
import { reserveTutorQuota } from "../tutor-quota";
import { updateMisconceptionProfile, resolveAdaptivePolicy, type ManagedDifficultyPolicyRecord } from "../learning-policy";
import { nextLearningProgress } from "../../src/lib/learning/session-state";
import { AI_WORKFLOW_VERSION, PROMPT_VERSION, RUBRIC_VERSION, allowedSupport, checkMath, correctiveTurn, exposesAnswer, extractTurnQuestion, formatTurnMessage, initialGates, projection, recommendation, scoreSchema, stageQuestions, turnSchema, visualExposesAnswer, type DeterministicChecks, type Score, type Tutor, type TutorContext, type Turn } from "../gemini";
import {
  BASIC_ARITHMETIC_REDIRECT_MESSAGE,
  isStandaloneBasicArithmetic,
  selectAutoDetectedTopic,
  validateAndBuildIntakeReference,
  type IntakeResolutionSource,
} from "../problem-intake";
import { asksForHint, hasExplicitVerification, isBareMethodSelection, responseOutcome, stageHint, validateJustificationBySubject } from "../tutor-dialogue";
import { digest, ensure, ServiceError, type Env, type RecordDoc, type Store } from "../platform";

const INTAKE_CACHE_TTL_MS = 15 * 60_000;

function flattenSubtopics(subtopics: readonly CurriculumSubtopic[] = []): string[] {
  const names: string[] = [];
  for (const item of subtopics) {
    names.push(item.name);
    if (item.children?.length) {
      for (const child of item.children) names.push(child.name);
    }
  }
  return names;
}

const idOf = (doc: RecordDoc) => doc.path.split("/").at(-1)!;
const empty = (path: string): RecordDoc => ({ path, data: null });
const completed = (s: any) => REASONING_PHASES.every(p=>s.gateStates[p]?.status === "accepted");
const mutationNames = new Set(["startLearningSession", "createFollowUpSession", "evaluatePhaseResponse", "requestSessionSupport", "finalizeScorecard", "submitLearningSession", "abandonLearningSession", "saveSessionDraft", "resumeTutorOpening"]);
const stamp = () => new Date();

function nextEscalatingSupportLevel(
  supportHistory: Array<{ phase?: string; level?: string }> = [],
  phase: string,
  allowed: string[],
): string {
  const used = new Set(
    supportHistory
      .filter(entry => !entry.phase || entry.phase === phase)
      .map(entry => entry.level),
  );
  const order = ["targeted_hint", "stronger_hint", "partial_step", "socratic_prompt"];
  return order.find(level => allowed.includes(level) && !used.has(level))
    ?? order.find(level => allowed.includes(level))
    ?? allowed.at(-1)
    ?? "targeted_hint";
}

function responseMatchesPhases(
  response: { phase: string; demonstratedStages?: SolverStage[] },
  phases: readonly string[],
): boolean {
  if (phases.includes(response.phase)) return true;
  return (response.demonstratedStages ?? []).some(stage =>
    SOLVER_STAGE_PHASES[stage].some(phase => phases.includes(phase)),
  );
}

const CONCLUDING_COMPLETION_RE =
  /\b(?:mastered\s+all|completed\s+this\s+problem|worked\s+through\s+this\s+problem|all\s+(?:four\s+)?(?:steps|stages|dimensions)\s+(?:are\s+)?(?:complete|mastered)|view\s+(?:your\s+)?step-by-step\s+solution|review\s+(?:your\s+)?step-by-step\s+solution|critical\s+thinking\s+scorecard|ready\s+to\s+view\s+(?:your\s+)?(?:step-by-step\s+)?solution)\b/i;

const SOLUTION_INVITE_QUESTION_RE =
  /\b(?:view\s+(?:your\s+)?step-by-step\s+solution|review\s+(?:your\s+)?step-by-step\s+solution|scorecard|ready\s+to\s+view|another\s+problem|next\s+problem|new\s+.*challenge)\b/i;

const INTERPRETATION_FOLLOW_UP_RE =
  /\b(?:what\s+does|in\s+plain\s+terms|in\s+context|tell\s+us|mean(?:s|ing)?|interpret|represent(?:s|ing)?|describe(?:s|ing)?|summarize(?:s|ing)?)\b/i;

/**
 * Determines whether an accepted `verification_and_checking` turn is actually asking the learner
 * a genuine follow-up question for `result_interpretation` before unlocking the worked solution.
 *
 * @param turn - Parsed tutor turn returned for the current response.
 * @param currentPhase - Active reasoning gate prior to applying phase acceptance.
 * @param acceptedStages - Solver stages accepted on this turn.
 * @returns `true` only when Stage 4 should pause at `result_interpretation` for a real follow-up question.
 */
function isAwaitingFinalInterpretation(
  turn: Pick<Turn, "message" | "question" | "missingCriterion">,
  currentPhase: ReasoningPhase,
  acceptedStages: readonly SolverStage[],
): boolean {
  if (currentPhase !== "verification_and_checking" || !acceptedStages.includes("interpretation")) {
    return false;
  }

  const displayedText = turn.message?.trim() ? turn.message.trim() : (turn.question?.trim() ?? "");
  if (!displayedText || CONCLUDING_COMPLETION_RE.test(displayedText)) {
    return false;
  }

  const sentences = displayedText
    .split(/(?<=[.!?])\s+|\r?\n+/)
    .map(part => part.trim())
    .filter(Boolean);
  const questionSentences = sentences.filter(part => part.endsWith("?"));
  if (questionSentences.length === 0) {
    return false;
  }

  const lastQuestion = questionSentences[questionSentences.length - 1];
  if (SOLUTION_INVITE_QUESTION_RE.test(lastQuestion)) {
    return false;
  }

  return turn.missingCriterion === "result_interpretation" || INTERPRETATION_FOLLOW_UP_RE.test(lastQuestion);
}

export class LearningService {
  constructor(private db: Store, private tutor: Tutor, private env: Env, private uid: string) {}
  private async resolveOwnProblem(input: OwnProblemInput, pilotData?: Record<string, unknown> | null) {
    if (containsExcludedContent([input.question, input.questionLatex ?? ""])) {
      throw new ServiceError(422, "invalid-problem", "This problem involves a topic outside the approved curriculum scope.");
    }

    const pilotDoc = pilotData !== undefined
      ? { path: "system_settings/pilot", data: pilotData }
      : await this.db.get("system_settings/pilot");
    const enabledTopicIds = Array.isArray(pilotDoc.data?.enabledTopicIds)
      ? (pilotDoc.data.enabledTopicIds as string[])
      : [];

    let resolvedSubjectId = input.subjectId ?? "";
    let topicId = "";
    let reference: ReturnType<typeof verifyOwnProblem>["reference"] | null = null;
    let description = "";
    let givens: VerifiedGivens | null = null;
    let resolutionSource: IntakeResolutionSource = "deterministic";

    let deterministicError: ProblemInputError | null = null;
    try {
      const verified = verifyOwnProblem(input.question, input.questionLatex);
      const familyTopics: readonly string[] = CUSTOM_FAMILIES[verified.family].topics;
      if (input.subjectId) {
        const matches = VALIDATED_TOPICS.filter(
          topic => topic.subjectId === input.subjectId && familyTopics.includes(topic.id),
        );
        if (matches.length !== 1) {
          const otherSubject = input.subjectId === "quantitative-methods" ? "Discrete Mathematics" : "Quantitative Methods";
          throw new ServiceError(
            422,
            "invalid-problem",
            `This problem format does not match the selected subject. Switch to ${otherSubject} or enter a problem for the selected subject.`,
          );
        }
        topicId = matches[0].id;
        resolvedSubjectId = matches[0].subjectId;
      } else {
        const enabledMatches = VALIDATED_TOPICS.filter(
          topic => familyTopics.includes(topic.id) && enabledTopicIds.includes(topic.id),
        );
        const chosen = selectAutoDetectedTopic(
          enabledMatches,
          combineProblemText(input.question, input.questionLatex ?? ""),
        );
        if (!chosen) {
          const anyFamilyTopic = VALIDATED_TOPICS.some(topic => familyTopics.includes(topic.id));
          if (anyFamilyTopic) {
            throw new ServiceError(
              403,
              "practice-not-ready",
              "AI practice is not ready: the matching topic is not enabled for the pilot. Your saved work is unchanged.",
            );
          }
          throw new ServiceError(
            422,
            "invalid-problem",
            "This problem does not match an enabled topic in Quantitative Methods or Discrete Mathematics.",
          );
        }
        topicId = chosen.id;
        resolvedSubjectId = chosen.subjectId;
      }
      reference = verified.reference;
      description = verified.description;
      givens = verified.givens;
      resolutionSource = "deterministic";
    } catch (error) {
      if (error instanceof ProblemInputError) {
        deterministicError = error;
      } else {
        throw error;
      }
    }

    if (deterministicError) {
      if (isStandaloneBasicArithmetic(input.question, input.questionLatex)) {
        throw new ServiceError(422, "invalid-problem", BASIC_ARITHMETIC_REDIRECT_MESSAGE);
      }
      if (!this.tutor.analyzeProblem) {
        throw new ServiceError(422, "invalid-problem", deterministicError.message);
      }

      ensure(
        this.env.AI_ENABLED === "true" && this.env.AI_FREE_TIER_CONFIRMED === "true",
        "AI practice is not enabled yet. Free-tier setup must be verified first.",
        503,
      );

      let selectedSubjectName: Subject | undefined;
      let allowedTopics: ProblemAnalysisTopicOption[];
      if (input.subjectId) {
        const subjectDoc = await this.db.get(`subjects/${input.subjectId}`);
        ensure(subjectDoc.data?.status === "approved", "The selected subject is not approved.", 422);
        selectedSubjectName = subjectDoc.data.name as Subject;
        allowedTopics = VALIDATED_TOPICS
          .filter(topic => topic.subjectId === input.subjectId && enabledTopicIds.includes(topic.id))
          .map(topic => ({
            id: topic.id,
            subjectId: topic.subjectId,
            subjectName: topic.subject as Subject,
            name: topic.name,
            subtopics: flattenSubtopics(topic.subtopics),
          }));
      } else {
        const [qmDoc, dmDoc] = await Promise.all([
          this.db.get("subjects/quantitative-methods"),
          this.db.get("subjects/discrete-mathematics"),
        ]);
        const approvedSubjectIds = new Set(
          [qmDoc, dmDoc].filter(doc => doc.data?.status === "approved").map(doc => idOf(doc)),
        );
        ensure(approvedSubjectIds.size > 0, "No approved subjects are available yet.", 422);
        allowedTopics = VALIDATED_TOPICS
          .filter(topic => approvedSubjectIds.has(topic.subjectId) && enabledTopicIds.includes(topic.id))
          .map(topic => ({
            id: topic.id,
            subjectId: topic.subjectId,
            subjectName: topic.subject as Subject,
            name: topic.name,
            subtopics: flattenSubtopics(topic.subtopics),
          }));
      }

      const allowedTopicIds = allowedTopics.map(topic => topic.id);
      ensure(
        allowedTopicIds.length > 0,
        input.subjectId
          ? "No topics are currently enabled for this subject in the pilot."
          : "No topics are currently enabled in the pilot.",
        403,
      );

      const inputHash = await digest({
        uid: this.uid,
        subjectId: input.subjectId ?? "auto",
        question: input.question.trim(),
        questionLatex: (input.questionLatex ?? "").trim(),
      });
      const cachePath = `ai_problem_intakes/${this.uid}_${inputHash}`;
      const cached = await this.db.get(cachePath);
      const cachedTopicId = String(cached.data?.topicId ?? "");
      const cachedTopicMeta = VALIDATED_TOPICS.find(t => t.id === cachedTopicId);
      const cachedSubjectId = String(cached.data?.subjectId ?? cachedTopicMeta?.subjectId ?? "");
      if (
        cached.data &&
        Number(cached.data.expiresAt ?? 0) > Date.now() &&
        allowedTopicIds.includes(cachedTopicId) &&
        (!input.subjectId || cachedSubjectId === input.subjectId) &&
        cached.data.reference
      ) {
        resolvedSubjectId = cachedSubjectId;
        topicId = cachedTopicId;
        reference = cached.data.reference;
        description = String(cached.data.description ?? "");
        givens = (cached.data.givens as VerifiedGivens | null) ?? null;
        resolutionSource = (cached.data.resolutionSource as IntakeResolutionSource) ?? "ai_analyzed";
      } else {
        const lock = await this.db.get(`ai_locks/${this.uid}`);
        ensure(!lock.data || lock.data.expiresAt < Date.now(), "Another request is still processing. Retry shortly.", 409);
        const intakeLeaseId = crypto.randomUUID();
        const intakeExpiresAt = Date.now() + 150000;
        await this.db.commit([
          { doc: lock, data: { leaseId: intakeLeaseId, expiresAt: intakeExpiresAt } },
          ...(await this.reserveQuota()),
        ]);
        try {
          const analysis = await this.tutor.analyzeProblem({
            ...(input.subjectId ? { subjectId: input.subjectId, subjectName: selectedSubjectName } : {}),
            question: input.question,
            questionLatex: input.questionLatex,
            allowedTopics,
          });
          const validated = validateAndBuildIntakeReference({
            subjectId: input.subjectId,
            question: input.question,
            questionLatex: input.questionLatex,
            allowedTopicIds,
            analysis,
            isSummaryLeaking: (summary, ref) =>
              exposesAnswer({ feedback: summary, question: "", evidence: [], leaksSolution: false }, ref),
            verifyAnswer: (finalAnswer, spec) => checkMath({ plainText: finalAnswer }, spec),
            diagnoseSteps: (stepsText, q) => diagnoseArithmetic({ plainText: stepsText }, q),
          });
          resolvedSubjectId = validated.subjectId;
          topicId = validated.topicId;
          reference = validated.reference;
          description = validated.description;
          givens = validated.givens;
          resolutionSource = validated.resolutionSource;
          await this.db.commit([
            {
              doc: cached,
              data: {
                subjectId: resolvedSubjectId,
                topicId,
                reference,
                description,
                givens,
                resolutionSource,
                expiresAt: Date.now() + INTAKE_CACHE_TTL_MS,
                updatedAt: stamp(),
              },
            },
          ]);
        } finally {
          try {
            const currentLock = await this.db.get(lock.path);
            if (currentLock.data?.leaseId === intakeLeaseId) {
              await this.db.commit([{ doc: currentLock, data: { leaseId: intakeLeaseId, expiresAt: 0 } }]);
            }
          } catch {
            // Lease TTL prevents stuck locks if cleanup transiently fails.
          }
        }
      }
    }

    await this.assertPilot(topicId, "free_form");
    const context = await this.topicContext(topicId, resolvedSubjectId);
    const topicKey = context.topic.data.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    const saved = context.progressData?.topicRecommendations?.[topicKey];
    if (saved && ["Basic", "Intermediate", "Advanced"].includes(saved.recommendedDifficulty)) context.rec = saved;
    const instructionalLevel = context.rec.recommendedDifficulty;
    const confirmationHash = await digest({
      studentId: this.uid,
      subjectId: resolvedSubjectId,
      topicId,
      question: input.question,
      questionLatex: input.questionLatex ?? "",
      givens: givens ?? description,
      difficulty: null,
      instructionalLevel,
    });
    return { subjectId: resolvedSubjectId, topicId, reference: reference!, description, givens, resolutionSource, context, confirmationHash, instructionalLevel };
  }
  private async member() {
    const [profile, privacy, pilot, roster] = await Promise.all([
      this.db.get(`users/${this.uid}`),
      this.db.get("system_settings/privacy"),
      this.db.get("system_settings/pilot"),
      this.db.get(`pilot_roster/${this.uid}`),
    ]);
    ensure(profile.data?.status === "active", "Your account is not active.", 403);
    const version = privacy.data?.currentConsentVersion;
    ensure(typeof version === "string" && !version.includes("/"), "The learning privacy notice is not configured.", 503);
    const [policy, consent] = await Promise.all([
      this.db.get(`policy_documents/${version}`),
      this.db.get(`users/${this.uid}/consents/${version}`),
    ]);
    ensure(policy.data?.status === "active" && policy.data?.aiProcessingVersion === "gemini-free-v1", "The administrator must publish the Gemini learning privacy notice before AI sessions begin.", 503);
    ensure(consent.data?.version === version, "Read and acknowledge the current learning privacy notice before continuing.", 403);
    ensure(pilot.data?.state !== "write-freeze", "Learning is temporarily paused by your administrator. Your saved work remains available.", 503);
    ensure(roster.data?.status !== "revoked", "Your access to AI practice has been revoked by an administrator.", 403);
    return { profile: profile.data, pilot: pilot.data, privacy: privacy.data };
  }
  private isSessionExpired(
    sessionData: Record<string, unknown>,
    privacyData?: Record<string, unknown> | null,
  ): boolean {
    const hours = Number(privacyData?.sessionInactivityHours ?? 24);
    const lastActivityMs = new Date(String(sessionData.lastActivityAt ?? "")).getTime();
    return (
      Number.isFinite(hours) &&
      hours > 0 &&
      Number.isFinite(lastActivityMs) &&
      Date.now() - lastActivityMs > hours * 3600000
    );
  }
  private async session(id: string) {
    ensure(typeof id === "string" && /^[\w:-]{1,180}$/.test(id), "Invalid session identifier.");
    const doc = await this.db.get(`sessions/${id}`);
    ensure(doc.data?.studentId === this.uid, "This learning session is unavailable.", 403);
    ensure(doc.data.workflowVersion === AI_WORKFLOW_VERSION, "This historical session is read-only. Start a new AI session.", 409);
    return doc;
  }
  private async assertPilot(topicId: string, mode: string) {
    const [pilot, roster] = await Promise.all([this.db.get("system_settings/pilot"), this.db.get(`pilot_roster/${this.uid}`)]);
    const blockers: string[] = [];
    if (pilot.data?.state !== "open") blockers.push("new sessions are paused in the pilot settings");
    if (roster.data?.status === "revoked") blockers.push("your access to AI practice has been revoked");
    if (!pilot.data?.enabledTopicIds?.includes(topicId)) blockers.push("the selected topic is not enabled for the pilot");
    const backendDisabled = this.env.AI_ENABLED !== "true" || this.env.AI_FREE_TIER_CONFIRMED !== "true";
    if (backendDisabled) {
      blockers.push("the AI service is disabled pending successful connection and free-tier checks");
      if (mode === "curated") {
        const problems = await this.db.query("problems", "topicId", topicId);
        if (!problems.some(problem => problem.data.status === "approved")) blockers.push("this topic has no approved prepared questions");
      }
    }
    if (blockers.length) throw new ServiceError(backendDisabled ? 503 : 403, "practice-not-ready", `AI practice is not ready: ${blockers.join("; ")}. Your saved work is unchanged.`);
  }
  async operation(name: string, raw: any): Promise<any> {
    if (name === "getLearningOperationResult") {
      await this.member();
      let original: any;
      try { original = validateOperation(raw?.operation, raw?.input); }
      catch { throw new ServiceError(400, "invalid-request", "Invalid recovery request."); }
      ensure(mutationNames.has(raw.operation) && typeof original.requestId === "string", "Invalid recovery request.");
      const saved = await this.db.get(`ai_operations/${this.uid}_${original.requestId}`);
      if (!saved.data) return { status: "missing" };
      ensure(saved.data.fingerprint === await digest({ name: raw.operation, input: original }), "This request does not match the saved operation.", 409);
      return saved.data.status === "complete"
        ? { status: "complete", result: studentOperationResult(saved.data.result) }
        : { status: saved.data.status === "pending" && saved.data.expiresAt > Date.now() ? "pending" : "retryable" };
    }
    let input: any;
    try { input = validateOperation(name, raw); } catch { throw new ServiceError(400,"invalid-request","Check the request fields and try again."); }
    const { profile, pilot, privacy } = await this.member();
    if (name === "getPreparedTopicIds") return this.availablePreparedTopics(input.subjectId, pilot);
    if (name === "previewVerifiedProblem") {
      const { confirmationHash, description, topicId, context, resolutionSource } = await this.resolveOwnProblem(input, pilot);
      return { confirmationHash, description, topicId, topicName: context.topic.data.name, resolutionSource };
    }
    if (name === "checkLearningSessionActivity") {
      const doc = await this.session(input.sessionId);
      if (["in_progress", "ready_for_submission"].includes(doc.data.status)) {
        if (this.isSessionExpired(doc.data, privacy)) {
          const state = await this.db.get(`learning_progress/${this.uid}/assignment_state/${doc.data.topicId}`);
          await this.db.commit([{doc, data:{...doc.data,status:"expired",revision:doc.data.revision+1,updatedAt:stamp()}}, ...(state.data?.activeSessionId === input.sessionId ? [{doc:state,data:{...state.data,activeSessionId:null}}] : [])]);
        }
      }
      return {};
    }
    ensure(mutationNames.has(name), "Unsupported AI learning operation.");
    ensure(typeof input.requestId === "string", "Missing request identifier.");
    const fingerprint = await digest({name,input});
    let op = await this.db.get(`ai_operations/${this.uid}_${input.requestId}`);
    if (op.data) {
      ensure(op.data.fingerprint === fingerprint, "This request identifier belongs to different work.", 409);
      if (op.data.status === "complete") return studentOperationResult(op.data.result);
      ensure(op.data.expiresAt < Date.now(), "Your previous request is still processing. Retry shortly.", 409);
    }
    let session: RecordDoc;
    let reference: any;
    let assignment: RecordDoc | undefined;
    let parentSession: RecordDoc | undefined;
    let expiredExisting: RecordDoc | undefined;
    let starting = name === "startLearningSession" || name === "createFollowUpSession";
    if (starting) {
      if (name === "createFollowUpSession") {
        ensure(/^[\w:-]{1,180}$/.test(input.sessionId), "Invalid session identifier.");
        const parent = await this.db.get(`sessions/${input.sessionId}`);
        ensure(parent.data?.studentId === this.uid,"This learning session is unavailable.",403);
        ensure(parent.data.statsCommittedAt, "Submit the session before starting a follow-up.");
        if (parent.data.followUpSessionId) {
          const existing = await this.session(parent.data.followUpSessionId);
          return {session:projection(idOf(existing),existing.data)};
        }
        parentSession = parent;
        input.subjectId = parent.data.subjectId; input.topicId = parent.data.topicId; input.mode = "curated";
      }
      const own = input.mode === "free_form" ? await this.resolveOwnProblem(input, pilot) : undefined;
      if (own) {
        if (input.confirmationHash) {
          ensure(own.confirmationHash === input.confirmationHash, "Confirm your problem givens again before starting.", 422);
        }
        input.subjectId = own.subjectId;
        input.topicId = own.topicId;
      } else {
        await this.assertPilot(input.topicId, input.mode);
      }
      assignment = await this.db.get(`learning_progress/${this.uid}/assignment_state/${input.topicId}`);
      if (assignment.data?.activeSessionId) {
        const existing = await this.db.get(`sessions/${assignment.data.activeSessionId}`);
        if (existing.data?.workflowVersion === AI_WORKFLOW_VERSION && ["in_progress","ready_for_submission"].includes(existing.data.status)) {
          ensure(existing.data.studentId === this.uid, "This learning session is unavailable.", 403);
          if (this.isSessionExpired(existing.data, privacy)) {
            expiredExisting = existing;
          } else {
            if (own) {
              ensure(existing.data.problemMode === "free_form"
                && (existing.data.originalProblemText ?? existing.data.originalQuestion) === input.question
                && (existing.data.originalProblemLatex ?? "") === (input.questionLatex ?? "")
                && existing.data.subjectId === input.subjectId
                && existing.data.instructionalLevel === own.instructionalLevel,
              "A different problem is already active for this topic. Finish or abandon that session before starting this problem.", 409);
            } else {
              await this.approvedTopic(input.topicId, input.subjectId);
              ensure(existing.data.problemMode === "curated" && existing.data.subjectId === input.subjectId,
                "Another session is active for this topic. Finish or abandon it in Learning History before starting a new problem.", 409);
            }
            if (!existing.data.needsOpening) return {session:projection(idOf(existing),existing.data)};
            session = existing;
            reference = (await this.db.get(`${session.path}/private/reference`)).data;
            starting = false;
          }
        }
      }
      if (!session!) {
        const prepared = await this.prepare(input, profile, own);
        reference = prepared.reference;
        session = empty(`sessions/${this.uid}_${input.requestId}`);
        session.data = prepared.session;
      }
    } else {
      session = await this.session(input.sessionId);
      ensure(["in_progress","ready_for_submission"].includes(session.data.status), "This session is read-only.", 409);
      if (input.revision !== undefined) ensure(input.revision === session.data.revision, "This session changed. Reload before continuing.", 409);
      reference = (await this.db.get(`${session.path}/private/reference`)).data;
    }
    const s = session!.data;
    const explicitHelp = name === "requestSessionSupport" || (name === "evaluatePhaseResponse" &&
      (input.intent === "help" || asksForHint(input.response.plainText, input.response.latex)));
    const aiCall = ["startLearningSession","createFollowUpSession","evaluatePhaseResponse","requestSessionSupport","finalizeScorecard","resumeTutorOpening"].includes(name);
    if (name === "resumeTutorOpening") ensure(s.needsOpening, "The tutor has already started. Reload the session.", 409);
    if (aiCall) {
      ensure(this.env.AI_ENABLED === "true" && this.env.AI_FREE_TIER_CONFIRMED === "true", "AI practice is not enabled yet. Free-tier setup must be verified first.", 503);
      ensure(reference, "Approved learning references are unavailable.", 503);
    }
    if (name === "evaluatePhaseResponse") {
      ensure(!s.needsOpening && REASONING_PHASES.includes(s.currentPhase) && input.expectedPhase === s.currentPhase, "Continue from the current reasoning step.", 409);
      ensure(input.response.plainText.trim() || input.response.latex?.trim(), "Enter your reasoning or question.");
    }
    if (explicitHelp) {
      ensure(reference, "Approved learning references are unavailable.", 503);
      const currentAllowed = s.allowedSupport?.length ? s.allowedSupport : allowedSupport(s.gateStates ?? {});
      const requested = input.requestedLevel ?? nextEscalatingSupportLevel(s.supportHistory, s.currentPhase, currentAllowed);
      ensure(!s.needsOpening && REASONING_PHASES.includes(s.currentPhase) && currentAllowed.includes(requested), "This support level is not available.");
    }
    if (["saveSessionDraft","finalizeScorecard"].includes(name)) ensure(completed(s) && !s.scorecard, "Complete all reasoning steps before finalizing.");
    if (name === "submitLearningSession") ensure(s.status === "ready_for_submission" && s.scorecard && !s.statsCommittedAt, "Generate your scorecard before submitting.");
    const lock = await this.db.get(`ai_locks/${this.uid}`);
    ensure(!lock.data || lock.data.expiresAt < Date.now(), "Another request is still processing. Retry shortly.", 409);
    const leaseId = crypto.randomUUID();
    // Outlive the route's 120-second budget, including provider retries and commits.
    const expiresAt = Date.now()+150000;
    const reservation: Array<{doc:RecordDoc;data:any}> = [{doc:op,data:{fingerprint,status:"pending",expiresAt,leaseId,sessionId:idOf(session!),createdAt:stamp()}}, {doc:lock,data:{leaseId,expiresAt}}];
    if (aiCall) reservation.push(...await this.reserveQuota());
    if (starting) {
      reservation.push({doc:session!,data:s}, {doc:empty(`${session!.path}/private/reference`),data:reference});
      reservation.push({doc:assignment!,data:{...assignment!.data,activeSessionId:idOf(session!),updatedAt:stamp()}});
      if (expiredExisting) {
        reservation.push({
          doc: expiredExisting,
          data: {
            ...expiredExisting.data,
            status: "expired",
            revision: Number(expiredExisting.data.revision ?? 0) + 1,
            updatedAt: stamp(),
          },
        });
      }
      if (parentSession) {
        s.parentSessionId = idOf(parentSession);
        reservation.push({doc:parentSession,data:{...parentSession.data,followUpSessionId:idOf(session!),updatedAt:stamp(),revision:parentSession.data.revision+1}});
      }
    }
    const userMessageId = `${input.requestId}_student`;
    if (name === "evaluatePhaseResponse") {
      const messageDoc = await this.db.get(`${session!.path}/messages/${userMessageId}`);
      if (!messageDoc.data) reservation.push({doc:messageDoc,data:{id:userMessageId,role:"student",phase:s.currentPhase,intent:explicitHelp ? "help" : input.intent ?? "answer",text:formatStudentMessageText(input.response.plainText,input.response.latex),createdAt:stamp()}});
    }
    await this.db.commit(reservation);
    try {
      session = await this.db.get(session!.path);
      ensure(session.data?.revision === s.revision, "This session changed while the request was reserved. Reload before continuing.", 409);
      op = await this.db.get(op.path);
      const messages = aiCall ? (await this.db.query(`${session.path}/messages`)).map(d=>d.data).sort((a,b)=>new Date(a.createdAt).getTime()-new Date(b.createdAt).getTime()) : [];
      const assessedResponses = aiCall && ["finalizeScorecard","evaluatePhaseResponse"].includes(name)
        ? (await this.db.query(`${session.path}/responses`)).map(d=>({messageId:`${idOf(d)}_student`,...d.data})).sort((a,b)=>new Date(a.createdAt).getTime()-new Date(b.createdAt).getTime())
        : [];
      let generated: Turn | Score | undefined;
      let supportLevel: string | undefined;
      const previous = s.gateEvaluations?.[s.currentPhase];
      const hintFor = (level: string, criterion = previous?.missingCriterion, recoveryMode = false) => {
        const stage = solverStageForPhase(s.currentPhase);
        const phase = SOLVER_STAGE_PHASES[stage].includes(criterion) ? criterion : s.currentPhase;
        const hintCtx = {
          subject: s.subject,
          problemText: s.originalQuestion,
          demonstrated: previous?.demonstrated,
          lastDiagnosis: s.lastDiagnosis,
          recoveryMode,
        };
        const hint = stageHint(phase, level, reference, s.currentPrompt, hintCtx);
        return exposesAnswer({...hint,leaksSolution:false,evidence:[]},reference)
          ? stageHint(phase, level, {}, s.currentPrompt, hintCtx) : hint;
      };
      const currentAllowedSupport = s.allowedSupport?.length ? s.allowedSupport : allowedSupport(s.gateStates ?? {});
      if (explicitHelp) {
        supportLevel = input.requestedLevel ?? nextEscalatingSupportLevel(s.supportHistory, s.currentPhase, currentAllowedSupport);
      }
      const answerAttempt = name === "evaluatePhaseResponse" && !explicitHelp && (input.intent ?? "answer") === "answer";
      const arithmetic = answerAttempt ? diagnoseArithmetic(input.response, s.originalQuestion) : null;
      const rawFinalAnswerCheck: "correct" | "incorrect" | "unsupported" = answerAttempt
        ? checkMath(input.response, reference.answerSpecification)
        : "unsupported";
      const mathResult: "correct" | "incorrect" | "unsupported" = arithmetic
        ? "incorrect"
        : solverStageForPhase(s.currentPhase) === "computation"
          ? rawFinalAnswerCheck
          : "unsupported";
      const bareAnswer = answerAttempt ? isBareAnswer(input.response) : false;
      const subjectJustification = answerAttempt
        ? validateJustificationBySubject(input.response, reference, s.subject)
        : { valid: true, contradicted: false };
      const bareMethod = answerAttempt ? isBareMethodSelection(input.response, reference) : false;
      const explicitVerification = answerAttempt ? hasExplicitVerification(input.response) : false;
      const deterministicChecks: DeterministicChecks | undefined = answerAttempt
        ? {
            mathResult,
            arithmeticError: arithmetic
              ? {
                  incorrectStep: arithmetic.incorrectStep,
                  explanation: arithmetic.explanation,
                  correctivePrompt: arithmetic.correctivePrompt,
                  recommendedAction: arithmetic.recommendedAction,
                }
              : null,
            isBareAnswer: bareAnswer,
            conditionContradiction: subjectJustification.contradicted
              ? subjectJustification.contradictionReason ?? "The stated assumption conflicts with this method's requirements."
              : null,
            isBareMethodName: bareMethod,
            hasExplicitVerification: explicitVerification,
          }
        : undefined;

      if (aiCall) {
        const intent = ["startLearningSession","createFollowUpSession","resumeTutorOpening"].includes(name)
          ? "opening"
          : name === "finalizeScorecard"
            ? "score"
            : explicitHelp
              ? "help"
              : input.intent ?? "answer";
        if (name === "finalizeScorecard") ensure(messages.some(m=>m.role === "student" && m.text?.trim()), "Saved student reasoning is unavailable for assessment. Your progress is preserved; reload saved progress and retry.", 422);
        const context: TutorContext = {
          session: s,
          reference,
          messages,
          intent,
          response: input.response,
          supportLevel,
          deterministicChecks,
          assessedResponses: assessedResponses.map(r=>({
            messageId: r.messageId,
            phase: r.phase,
            demonstratedStages: r.demonstratedStages,
            response: r.response,
            status: r.evaluation?.status,
            evidence: r.evaluation?.evidenceSummary,
          })),
        };
        generated = await this.tutor.generate(context);
        if (name === "evaluatePhaseResponse" && intent === "answer") {
          const parsedFirst = turnSchema.parse(generated);
          if (parsedFirst.intent !== "answer" && parsedFirst.accepted) {
            // A model intent label must not silently grant acceptance or discard reasoning.
            await this.db.commit(await this.reserveQuota());
            generated = await this.tutor.generate({ ...context, reassessIntent: true });
          }
        }
        if (name !== "finalizeScorecard") {
          const candidateTurn = turnSchema.parse(generated);
          if (exposesAnswer(candidateTurn, reference, input.response)) {
            if (
              visualExposesAnswer(candidateTurn.visual, reference, input.response) &&
              !exposesAnswer({ ...candidateTurn, visual: undefined }, reference, input.response)
            ) {
              generated = { ...candidateTurn, visual: undefined };
            } else {
              await this.db.commit(await this.reserveQuota());
              generated = await this.tutor.generate({ ...context, avoidAnswerLeak: true });
            }
          }
        }
      }
      const updates: any = {...s,revision:s.revision+1,updatedAt:stamp(),lastActivityAt:stamp()};
      const writes: Array<{doc:RecordDoc;data:any}> = [];
      const extra: any = {};
      if (generated && name !== "finalizeScorecard") {
        let turn = turnSchema.parse(generated);
        if (exposesAnswer(turn, reference, input.response)) {
          if (
            visualExposesAnswer(turn.visual, reference, input.response) &&
            !exposesAnswer({ ...turn, visual: undefined }, reference, input.response)
          ) {
            turn = { ...turn, visual: undefined };
          } else if (explicitHelp) {
            turn = { ...hintFor(supportLevel!, previous?.missingCriterion, Boolean(s.recoveryMode)), accepted: false, intent: "help", confidence: "high", category: "none", evidence: [], leaksSolution: false };
          } else {
            ensure(false, "The tutor response needs revision before it can be shown. Your stage is unchanged; retry later.", 503);
          }
        }
        if (["startLearningSession", "createFollowUpSession", "resumeTutorOpening"].includes(name)) {
          turn = { ...turn, accepted: false, intent: "question" };
        }
        const answer = name === "evaluatePhaseResponse" && !explicitHelp && (input.intent ?? "answer") === "answer" && turn.intent === "answer";
        const stage = solverStageForPhase(s.currentPhase);
        const candidateStages = new Set<SolverStage>(turn.demonstratedStages ?? []);
        if (answer && turn.accepted && turn.confidence === "high" && turn.category === "none") {
          candidateStages.add(stage);
        }
        const computationAlreadyMastered = SOLVER_STAGE_PHASES.computation.every(
          p => s.gateStates?.[p]?.status === "accepted",
        );
        const enforcingComputationMath =
          stage === "computation" || (candidateStages.has("computation") && !computationAlreadyMastered);
        const math: "correct" | "incorrect" | "unsupported" = !answer
          ? "unsupported"
          : arithmetic
            ? "incorrect"
            : enforcingComputationMath
              ? rawFinalAnswerCheck
              : "unsupported";

        const proposedAccepted = turn.accepted;

        if (answer && turn.accepted && turn.confidence === "high" && turn.category === "none"
          && !turn.evidence.some(item => item.trim()) && Boolean(turn.message?.trim())) {
          const fallbackEvidence = [input.response?.plainText?.trim(), input.response?.latex?.trim()].filter(Boolean).join(" ");
          if (Boolean(input.response?.latex?.trim()) || (input.response?.plainText?.trim().length ?? 0) >= 3) {
            turn.evidence = [fallbackEvidence.slice(0, 240)];
          }
        }
        if (answer && turn.outcome && turn.outcome !== "correct_complete") {
          turn.accepted = false;
          if (turn.outcome === "unclear") turn.category = "unsupported_response";
          if (turn.outcome === "incorrect" && ["none","weak_justification","skipped_reasoning"].includes(turn.category)) {
            turn.category = turn.incorrectStep?.trim() && turn.evidence.some(e=>e.trim()) ? "conceptual_error" : "unsupported_response";
          }
        }
        const contradictoryAcceptance = turn.accepted
          && (!turn.evidence.some(item => item.trim()) || math === "incorrect" || turn.confidence !== "high" || turn.category !== "none");
        if (answer && contradictoryAcceptance) {
          turn = correctiveTurn(turn, s.currentPhase, math);
        } else if (answer && !turn.accepted) {
          if (math === "incorrect") {
            turn = { ...turn, accepted: false, category: "computational_error", confidence: "high" };
          } else if (turn.confidence === "low" && turn.category !== "none" && turn.category !== "unrecognized_alternative") {
            turn = { ...turn, category: "none", incorrectStep: undefined, explanation: undefined, recommendedAction: undefined };
          }
        }
        if (arithmetic) {
          candidateStages.delete("computation");
          candidateStages.delete("interpretation");
          turn = {
            ...turn,
            ...(proposedAccepted ? {
              message: undefined,
              feedback: arithmetic.explanation,
              question: arithmetic.correctivePrompt,
            } : {}),
            accepted: false,
            confidence: "high",
            category: arithmetic.category,
            evidence: turn.evidence.some(item => item.trim()) ? turn.evidence : [arithmetic.incorrectStep],
            incorrectStep: turn.incorrectStep ?? arithmetic.incorrectStep,
            explanation: turn.explanation ?? arithmetic.explanation,
            recommendedAction: turn.recommendedAction ?? arithmetic.recommendedAction,
          };
        }
        if (answer && candidateStages.has("interpretation")) {
          const computationMastered = SOLVER_STAGE_PHASES.computation.every(p => s.gateStates?.[p]?.status === "accepted")
            || candidateStages.has("computation");
          if (!computationMastered) {
            candidateStages.delete("interpretation");
          }
        }
        if (!answer) turn = { ...turn, accepted: false };
        if (explicitHelp || (!answer && turn.intent === "help")) {
          supportLevel = supportLevel ?? nextEscalatingSupportLevel(s.supportHistory, s.currentPhase, currentAllowedSupport);
          turn = { ...turn, accepted: false, intent: "help", confidence: "high", category: "none", evidence: [], leaksSolution: false };
        } else if (!answer && name === "evaluatePhaseResponse") {
          if (proposedAccepted) {
            turn = {
              ...correctiveTurn(turn, s.currentPhase, "unsupported"),
              message: undefined,
              feedback: "I could not reliably assess that as an answer. Please state your reasoning for this checkpoint, or use the hint action for help.",
            };
          } else {
            turn = { ...turn, accepted: false, category: "none", leaksSolution: false };
          }
        }

        const acceptedStages = answer && turn.accepted && turn.confidence === "high" && turn.category === "none" && math !== "incorrect"
          ? [...candidateStages]
          : [];
        const accepted = acceptedStages.length > 0;
        const outcome = accepted ? "correct_complete" : responseOutcome(turn);
        const missingCriterion = !accepted && turn.missingCriterion && SOLVER_STAGE_PHASES[stage].includes(turn.missingCriterion)
          ? turn.missingCriterion
          : accepted
            ? null
            : previous?.missingCriterion ?? null;
        if (answer && !accepted) {
          updates.recoveryMode = false;
          if (turn.category === "unsupported_response" || (outcome === "unclear" && turn.category !== "unrecognized_alternative")) {
            turn = {...turn,category:"none",incorrectStep:undefined,explanation:undefined,recommendedAction:undefined};
          }
        }
        ensure(!exposesAnswer(turn,reference,input.response), "The tutor response needs revision before it can be shown. Your stage is unchanged; retry later.", 503);
        let text = formatTurnMessage(turn);
        updates.needsOpening = false;
        updates.currentPrompt = extractTurnQuestion(turn) || stageQuestions[stage];
        if (answer) {
          const gate = s.gateStates[s.currentPhase];
          const phaseSubstantiveHints = (s.supportHistory ?? []).filter(
            (h: any) => h.phase === s.currentPhase && h.level && h.level !== "socratic_prompt",
          );
          const selfCorrected = Boolean(
            accepted && (gate.correctiveCycleCount ?? 0) >= 1 && phaseSubstantiveHints.length === 0,
          );
          const isMistakeTurn = !accepted && (outcome === "incorrect" || (turn.category !== "none" && turn.category !== "unrecognized_alternative"));
          const demonstrated = [...new Set<string>([...(previous?.demonstrated ?? []), ...(["correct_complete","correct_incomplete"].includes(outcome) ? turn.evidence.map(e=>e.slice(0,240)) : [])])].slice(-4);
          const evaluation = {phase:s.currentPhase,status:accepted?"accepted":"needs_revision",outcome,selfCorrected,demonstrated,missingCriterion,attemptCount:gate.attemptCount+1,correctiveCycleCount:gate.correctiveCycleCount+(isMistakeTurn?1:0),evidenceSummary:turn.evidence.join(" "),confidence:turn.confidence,source:math==="unsupported"?"ai":"hybrid",evaluatedAt:Date.now(),acceptedAt:accepted?Date.now():null};

          // Selective checkpoint regression: if a later stage (e.g., computation) exposes a confirmed
          // wrong_formula or theorem_condition_violation and the model explicitly targets method_selection,
          // reopen only method_selection and dependent stages while preserving problem_understanding and prior evidence.
          const regressToMethod = !accepted && stage === "computation"
            && ["wrong_formula", "theorem_condition_violation"].includes(turn.category)
            && turn.questionStage === "method_selection";
          const targetPhase = regressToMethod ? "method_selection" : s.currentPhase;

          const diagnosis = {category:math==="incorrect"?"computational_error":turn.category,evidence:turn.evidence,confidence:turn.confidence,severity:accepted?"minor":"moderate",targetPhase,correctivePrompt:updates.currentPrompt,resolutionStatus:accepted?"resolved":"open",source:evaluation.source,
            incorrectStep:accepted || turn.category === "none" ? null : turn.incorrectStep ?? null,
            explanation:accepted ? "The current stage is supported by the saved learner evidence." : turn.category === "none" ? "More evidence is needed; no specific mistake is confirmed." : turn.explanation ?? turn.evidence.join(" "),
            recommendedAction:accepted ? "Continue to the next reasoning checkpoint." : turn.recommendedAction ?? updates.currentPrompt};
          updates.gateStates = {...s.gateStates,[s.currentPhase]:{...gate,...evaluation}};
          updates.gateEvaluations = {...s.gateEvaluations,[s.currentPhase]:evaluation};
          if (regressToMethod) {
            for (const depPhase of [...SOLVER_STAGE_PHASES.method_selection, ...SOLVER_STAGE_PHASES.computation]) {
              const prevGate = updates.gateStates[depPhase];
              if (depPhase === "method_selection") {
                updates.gateStates[depPhase] = { ...prevGate, status: "needs_revision" };
                if (updates.gateEvaluations[depPhase]) {
                  updates.gateEvaluations[depPhase] = { ...updates.gateEvaluations[depPhase], status: "needs_revision" };
                }
              } else if (prevGate?.status === "accepted" || depPhase === "guided_computation_or_proof") {
                updates.gateStates[depPhase] = { ...prevGate, status: "locked" };
                if (updates.gateEvaluations[depPhase]) {
                  updates.gateEvaluations[depPhase] = { ...updates.gateEvaluations[depPhase], status: "needs_revision" };
                }
              }
            }
            updates.currentPhase = "method_selection";
          }
          updates.responseCount = s.responseCount+1;
          updates.lastDiagnosis = diagnosis;
          const isConfirmedError = outcome === "incorrect" && diagnosis.confidence === "high" && diagnosis.category !== "none";
          const isTentativeError = diagnosis.confidence === "medium" && diagnosis.category !== "none" && diagnosis.category !== "unrecognized_alternative";
          updates.diagnosisSummary = [...new Set([...(s.diagnosisSummary ?? []),...(isConfirmedError ? [diagnosis.category] : [])])];
          updates.tentativeDiagnoses = [...new Set([...(s.tentativeDiagnoses ?? []),...(isTentativeError ? [diagnosis.category] : [])])];
          if (isConfirmedError) {
            updates.stageOpenCategories = [...new Set([...(Array.isArray(s.stageOpenCategories) ? s.stageOpenCategories : []), diagnosis.category])];
          }
          if (selfCorrected) {
            const priorCategories = new Set<string>([
              ...(Array.isArray(s.stageOpenCategories) ? s.stageOpenCategories : []),
              ...(s.lastDiagnosis?.category && s.lastDiagnosis.category !== "none" ? [s.lastDiagnosis.category] : []),
            ]);
            if (priorCategories.size > 0) {
              updates.selfCorrectedCategories = [...new Set([...(s.selfCorrectedCategories ?? []), ...priorCategories])];
              updates.resolvedMisconceptions = [...new Set([...(s.resolvedMisconceptions ?? []), ...priorCategories])];
            }
          }
          updates.promptAdjustment = isMistakeTurn || (!accepted && evaluation.correctiveCycleCount >= 2)
            ? "simplify"
            : accepted && evaluation.attemptCount === 1 && evaluation.correctiveCycleCount === 0 && (s.supportUsage ?? 0) === 0
              ? "deepen"
              : "maintain";
          let recordedStages = acceptedStages;
          if (accepted) {
            updates.recoveryMode = false;
            updates.stageOpenCategories = [];
            const awaitingFinalInterpretation = isAwaitingFinalInterpretation(
              turn,
              s.currentPhase,
              acceptedStages,
            );
            const acceptedPhases = acceptedStages
              .flatMap(st => SOLVER_STAGE_PHASES[st])
              .filter(phase => !(awaitingFinalInterpretation && phase === "result_interpretation"));
            if (awaitingFinalInterpretation) {
              recordedStages = acceptedStages.filter(st => st !== "interpretation");
            }
            for (const phase of acceptedPhases) {
              if (updates.gateStates[phase]?.status === "accepted") continue;
              const previousPhaseGate = s.gateStates[phase];
              const stageEvaluation = {
                ...evaluation,
                phase,
                selfCorrected: phase === s.currentPhase ? selfCorrected : false,
                attemptCount: (previousPhaseGate?.attemptCount ?? 0) + 1,
                correctiveCycleCount: previousPhaseGate?.correctiveCycleCount ?? 0,
              };
              updates.gateStates[phase] = { ...previousPhaseGate, ...stageEvaluation };
              updates.gateEvaluations[phase] = stageEvaluation;
            }
            const maxAcceptedIndex = Math.max(
              REASONING_PHASES.indexOf(s.currentPhase),
              ...acceptedPhases.map(p => REASONING_PHASES.indexOf(p)),
            );
            const nextPendingPhase =
              REASONING_PHASES.slice(maxAcceptedIndex + 1).find(p => updates.gateStates[p]?.status !== "accepted")
              ?? REASONING_PHASES.find(p => updates.gateStates[p]?.status !== "accepted");
            updates.currentPhase = nextPendingPhase ?? "controlled_solution_release";
            if (nextPendingPhase) {
              updates.gateStates[nextPendingPhase] = { ...updates.gateStates[nextPendingPhase], status: "pending" };
              const proposedPrompt = extractTurnQuestion(turn);
              const safePrompt = proposedPrompt && !exposesAnswer({ ...turn, message: undefined, question: proposedPrompt }, reference);
              updates.currentPrompt = safePrompt ? proposedPrompt : stageQuestions[solverStageForPhase(nextPendingPhase)];
            } else {
              updates.currentPrompt = "You've worked through this problem! Select View step-by-step solution to review the worked explanation, then finish the session to view your Critical Thinking Scorecard.";
              text = /view step-by-step solution|scorecard/i.test(text) ? text : `${text}\n\n${updates.currentPrompt}`;
            }
          }
          updates.allowedSupport = allowedSupport(updates.gateStates, s.supportHistory);
          updates.supportSummary = buildSupportSummary(updates.supportHistory ?? s.supportHistory, updates.gateEvaluations, Boolean(updates.releasedSolution));
          Object.assign(extra,{evaluation,diagnosis,learnerMessage:turn.feedback ?? text,nextPrompt:updates.currentPrompt,completion:null});
          writes.push({doc:empty(`${session.path}/responses/${input.requestId}`),data:{phase:s.currentPhase,demonstratedStages:recordedStages,response:input.response,evaluation,diagnosis,studentId:this.uid,createdAt:stamp()}});
        } else {
          extra.nextPrompt = updates.currentPrompt;
          extra.evaluation = {status:"needs_revision",source:"ai",phase:s.currentPhase,attemptCount:s.gateStates[s.currentPhase]?.attemptCount??0,correctiveCycleCount:s.gateStates[s.currentPhase]?.correctiveCycleCount??0,evidenceSummary:"Clarification or assistance only; no reasoning attempt assessed.",confidence:"high",evaluatedAt:Date.now(),acceptedAt:null};
          extra.diagnosis = null; extra.learnerMessage = turn.feedback ?? text; extra.completion = null;
        }
        if (supportLevel) {
          const entry = {phase:s.currentPhase,level:supportLevel,hintLevel:hintLevelNumberFor(supportLevel),title:"Guided hint",content:[text],requestedAt:Date.now()};
          updates.supportHistory = [...s.supportHistory,entry]; updates.supportUsage = s.supportUsage+1;
          updates.allowedSupport = allowedSupport(updates.gateStates, updates.supportHistory);
          updates.supportSummary = buildSupportSummary(updates.supportHistory, updates.gateEvaluations, Boolean(updates.releasedSolution));
          Object.assign(extra,entry);
        }
        const message = {
          id: `${input.requestId}_tutor`,
          role: "assistant",
          phase: s.currentPhase,
          text,
          ...(turn.visual ? { visual: turn.visual } : {}),
          createdAt: stamp(),
          model: aiCall ? this.env.GEMINI_MODEL : "built-in",
          promptVersion: PROMPT_VERSION,
        };
        writes.push({doc:empty(`${session.path}/messages/${message.id}`),data:message});
        extra.tutorMessage = {...message,createdAt:message.createdAt.getTime()};
      }
      if (name === "saveSessionDraft") updates.draft = input.draft;
      if (name === "finalizeScorecard") {
        const score = scoreSchema.parse(generated);
        const evidence = new Map<string,string>(messages.filter(m=>m.role==="student" && m.text?.trim()).map(m=>[m.id,m.text]));
        for (const key of ["accuracy","logicalValidity","methodSelection","explanationQuality"] as const) {
          ensure(score[key].evidenceIds.every(id=>evidence.has(id)), "The scorecard could not link feedback to your saved work. Retry later.", 503);
          const hasPhaseMatch = assessedResponses.some(
            r => r.evaluation?.status === "accepted" && responseMatchesPhases(r, SCORECARD_RUBRIC[key].phases),
          );
          ensure(score[key].evidenceIds.every(id=>assessedResponses.some(r=>r.messageId===id))
            && score[key].evidenceIds.some(id=>assessedResponses.some(r=>r.messageId===id && r.evaluation?.status === "accepted" && (!hasPhaseMatch || responseMatchesPhases(r, SCORECARD_RUBRIC[key].phases)))),
          "The scorecard needs assessed learner evidence from the relevant reasoning stage for each criterion. Your progress is preserved; retry scoring.", 503);
          score[key].evidence = score[key].evidenceIds.map(id => evidence.get(id)!.trim().slice(0, 600));
        }
        ensure(Object.values({a:score.accuracy,l:score.logicalValidity,m:score.methodSelection,e:score.explanationQuality}).every(c=>c.confidence !== "low"), "The tutor could not reliably score the saved conversation. Your accepted stages are preserved; retry generating the solution and scorecard.", 422);
        const acceptedComputation = assessedResponses
          .filter(r=>r.evaluation?.status === "accepted" && evidence.has(r.messageId) && responseMatchesPhases(r, ["guided_computation_or_proof"]))
          .at(-1)
          ?? assessedResponses.filter(r=>r.evaluation?.status === "accepted" && evidence.has(r.messageId) && responseMatchesPhases(r, ["verification_and_checking"])).at(-1);
        const math = acceptedComputation?.response ? checkMath(acceptedComputation.response,reference.answerSpecification) : "unsupported";
        ensure(checkMath({plainText:score.solution.answer},reference.answerSpecification) !== "incorrect", "The worked explanation failed mathematical verification. Retry later.", 503);
        const criteria = computeDeterministicScorecard(score, {
          gateEvaluations: s.gateEvaluations,
          supportHistory: s.supportHistory,
          math,
        });
        if (math !== "unsupported") {
          criteria.accuracy.evidence.unshift(
            math === "correct"
              ? "Final answer verified against the approved mathematical reference."
              : "Final answer does not match the approved mathematical reference.",
          );
        }
        const supportSummary = buildSupportSummary(s.supportHistory, s.gateEvaluations, true);
        const nextPracticeRecommendation = buildNextPracticeRecommendation(criteria, s.subject, s.topic);
        updates.supportSummary = supportSummary;
        updates.scorecard = {criteria,total:Object.values(criteria).reduce((n, c) => n + c.score, 0),feedback:score.feedback,nextPracticeRecommendation,supportSummary,rubricVersion:RUBRIC_VERSION,calibrationStatus:"pending",assistanceCount:s.supportUsage,generatedAt:Date.now()};
        updates.releasedSolution = {...score.solution,steps:reference.solutionSteps,answer:reference.finalAnswer,interpretation:reference.interpretation,releasedAt:Date.now()};
        Object.assign(updates,{status:"ready_for_submission",currentPhase:"critical_thinking_scorecard",currentStep:"scorecard",learningCompletedAt:stamp(),allowedSupport:[]});
        writes.push({doc:empty(`${session.path}/scorecards/${input.requestId}`),data:{...updates.scorecard,studentId:this.uid,createdAt:stamp()}});
        updates.solutionUnlock = {eventId:input.requestId,studentId:this.uid,sessionId:idOf(session),problemId:s.problemId,checkpoints:[...REASONING_PHASES],releasedAt:stamp(),policyVersion:"all-reasoning-gates-v1"};
        extra.completion = {scorecard:updates.scorecard,releasedSolution:updates.releasedSolution};
      }
      if (name === "submitLearningSession") {
        const [progress, policy] = await Promise.all([
          this.db.get(`learning_progress/${this.uid}`),
          this.loadAdaptivePolicy(s.subjectId, s.topicId),
        ]);
        const current = progress.data ?? {};
        const history = (await this.db.query("sessions","studentId",this.uid)).filter(d=>d.path!==session.path).map(d=>({...d.data,id:idOf(d)})).filter(h=>h.topicId===s.topicId);
        const submittedSnapshot = {...updates,id:idOf(session),status:"submitted",statsCommittedAt:stamp(),submittedAt:stamp()};
        const now = Date.now();
        const misconceptionProfile = updateMisconceptionProfile(current.misconceptionProfile, submittedSnapshot, now);
        const rec = recommendation(s.instructionalLevel ?? s.difficulty,[...history,submittedSnapshot],s.topicId,misconceptionProfile,policy);
        const updatedTopicRecommendations = {
          ...(current.topicRecommendations ?? {}),
          [s.topic.toLowerCase().replace(/[^a-z0-9]+/g,"_").replace(/^_|_$/g,"")]: rec,
        };
        const next = nextLearningProgress(this.uid,{...current,topicRecommendations:updatedTopicRecommendations},s.scorecard.total,{toDate:()=>new Date(now),toMillis:()=>now},{id:idOf(session),subject:s.subject,topic:s.topic,scorecardSummary:s.scorecard.feedback,scorecardGeneratedAt:s.scorecard.generatedAt,recommendation:rec as any});
        writes.push({doc:progress,data:{...current,...next,misconceptionProfile,topicRecommendations:updatedTopicRecommendations,updatedAt:stamp()}});
        for (const [key,award] of Object.entries(next.achievements)) {
          if (!award || current.achievements?.[key]) continue;
          const notification = await this.db.get(`notifications/achievement_${this.uid}_${key}`);
          if (!notification.data) writes.push({doc:notification,data:{recipientId:this.uid,eventType:"achievement_awarded",title:award.title,message:award.description,actionUrl:"/student/profile",read:false,createdAt:stamp()}});
        }
        Object.assign(updates,{status:"submitted",currentStep:"confirmation",submittedAt:stamp(),statsCommittedAt:stamp(),difficultyRecommendation:rec,ctScore:s.scorecard.total});
      }
      if (name === "abandonLearningSession") updates.status = "abandoned";
      if (["submitLearningSession","abandonLearningSession"].includes(name)) {
        const state = await this.db.get(`learning_progress/${this.uid}/assignment_state/${s.topicId}`);
        if (state.data?.activeSessionId === idOf(session)) writes.push({doc:state,data:{...state.data,activeSessionId:null,updatedAt:stamp()}});
      }
      const currentLock = await this.db.get(lock.path);
      ensure(currentLock.data?.leaseId === leaseId && currentLock.data.expiresAt > Date.now(), "The request expired safely. Retry it.", 409);
      const result = studentOperationResult({session:projection(idOf(session),updates),...extra});
      writes.push({doc:session,data:updates},{doc:op,data:{...op.data,status:"complete",result,expiresAt:0}},{doc:currentLock,data:{leaseId,expiresAt:0}});
      await this.db.commit(writes);
      return result;
    } catch (error) {
      // A failed model call never changes gates or scores. Persisted student messages are retained.
      try {
        const [failed, activeLock] = await Promise.all([this.db.get(op.path),this.db.get(lock.path)]);
        if (failed.data?.leaseId===leaseId && failed.data.status !== "complete" && activeLock.data?.leaseId===leaseId) await this.db.commit([{doc:failed,data:{...failed.data,status:"retryable",expiresAt:0}},{doc:activeLock,data:{leaseId,expiresAt:0}}]);
      } catch { /* Lease expiry allows recovery without unsafe rollback. */ }
      throw error;
    }
  }
  private async reserveQuota(): Promise<Array<{doc:RecordDoc;data:any}>> {
    return reserveTutorQuota(this.db, this.env, this.uid);
  }
  private async approvedTopic(topicId: string, subjectId: string) {
    const [topic, subject] = await Promise.all([this.db.get(`topics/${topicId}`), this.db.get(`subjects/${subjectId}`)]);
    ensure(isValidatedTopic(topicId, topic.data) && topic.data.status === "approved" && topic.data.subjectId === subjectId,
      "The selected topic is not approved for this subject.", 422);
    ensure(subject.data?.status === "approved" && subject.data.name === topic.data.subject, "The selected subject is not approved.", 422);
    return { topic, subject };
  }

  private async loadAdaptivePolicy(subjectId: string, topicId: string) {
    const records = (await this.db.query("difficulty_policies")).map(
      doc => ({ ...(doc.data as ManagedDifficultyPolicyRecord), id: idOf(doc) }),
    );
    return resolveAdaptivePolicy(records, subjectId, topicId);
  }

  private async topicContext(topicId: string, subjectId: string) {
    const [{ topic, subject }, progress, policy] = await Promise.all([
      this.approvedTopic(topicId, subjectId),
      this.db.get(`learning_progress/${this.uid}`),
      this.loadAdaptivePolicy(subjectId, topicId),
    ]);
    const history = (await this.db.query("sessions", "studentId", this.uid)).filter(d => d.data.topicId === topicId);
    const sorted = history.map(d => ({ ...d.data, id: idOf(d) }))
      .filter(s => s.workflowVersion === AI_WORKFLOW_VERSION && s.status === "submitted" && s.statsCommittedAt && s.scorecard)
      .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
    const misconceptionProfile = progress.data?.misconceptionProfile;
    const rec = recommendation(sorted[0]?.instructionalLevel ?? sorted[0]?.difficulty ?? "Basic", sorted, topicId, misconceptionProfile, policy);
    const activeTopicMisconceptions = Object.values(misconceptionProfile ?? {})
      .filter((r: any) => r?.status === "confirmed" && (!r.topicId || r.topicId === topicId))
      .map((r: any) => r.category);
    return { topic, subject, history, rec, activeTopicMisconceptions, progressData: progress.data };
  }

  private async prepare(input: any, profile: any, own?: Awaited<ReturnType<LearningService["resolveOwnProblem"]>>) {
    const { topic, subject, history, rec, activeTopicMisconceptions } = own?.context ?? await this.topicContext(input.topicId, input.subjectId);
    let reference: any, problem: RecordDoc | undefined;
    if (input.mode === "curated") {
      const excluded = new Set<string>();
      for (const old of history) {
        const assessed = typeof old.data.responseCount === "number" ? old.data.responseCount > 0 : (await this.db.query(`${old.path}/responses`)).length > 0;
        const attempted = !assessed && (await this.db.query(`${old.path}/messages`)).some(message=>message.data.role==="student" && (message.data.intent ?? "answer")==="answer");
        if (old.data.statsCommittedAt || assessed || attempted) excluded.add(old.data.problemId);
      }
      // Enforced adaptive assignment: curated sessions always assign the policy recommendation for the topic.
      const level = rec.recommendedDifficulty;
      const candidates = (await this.db.query("problems", "topicId", input.topicId))
        .filter(d => d.data.difficulty === level && !excluded.has(idOf(d)))
        .sort((a, b) => idOf(a).localeCompare(idOf(b)));
      for (const candidate of candidates) {
        reference = await this.preparedReference(candidate, subject);
        if (reference) { problem = candidate; break; }
      }
      if (!problem) throw new ServiceError(422, "question-bank-exhausted",
        `No unanswered, approved question with a verified reference is available at your current ${level} level for this topic. Choose another topic or enter your own problem.`);
    } else {
      ensure(own, "Validate your problem before starting.", 422);
      reference = own.reference;
    }
    const now = stamp();
    return {reference,session:{schemaVersion:SCHEMA_VERSION,workflowVersion:AI_WORKFLOW_VERSION,revision:0,scoringSource:"ai_formative",studentId:this.uid,studentName:profile.displayName ?? "Learner",
      subjectId:topic.data.subjectId,topicId:input.topicId,subject:subject.data.name,topic:topic.data.name,difficulty:problem?.data.difficulty ?? null,
      problemId:problem ? idOf(problem) : null,problemMode:input.mode,originalQuestion:problem?.data.problemText ?? combineProblemText(input.question, input.questionLatex ?? ""),
      ...(own ? {instructionalLevel:own.instructionalLevel,originalProblemText:input.question,originalProblemLatex:input.questionLatex ?? ""} : {}),
      ...(activeTopicMisconceptions?.length ? {activeTopicMisconceptions} : {}),
      status:"in_progress",currentPhase:REASONING_PHASES[0],currentStep:"questioning",
      currentPrompt:"",needsOpening:true,gateStates:initialGates(),gateEvaluations:{},diagnosisSummary:[],lastDiagnosis:null,allowedSupport:allowedSupport(initialGates(),[]),supportHistory:[],supportUsage:0,responseCount:0,
      draft:null,scorecard:null,releasedSolution:null,adaptiveRecommendation:rec,promptAdjustment:"maintain",configurationVersions:null,model:this.env.GEMINI_MODEL,promptVersion:PROMPT_VERSION,rubricVersion:RUBRIC_VERSION,
      createdAt:now,updatedAt:now,lastActivityAt:now,learningCompletedAt:null,submittedAt:null,statsCommittedAt:null}};
  }

  private async preparedReference(candidate: RecordDoc, subject: RecordDoc) {
    if (candidate.data.status !== "approved" || !candidate.data.validationRecordId
      || (candidate.data.subjectId && candidate.data.subjectId !== idOf(subject))) return null;
    if (containsExcludedContent([candidate.data.title, candidate.data.problemText])) return null;
    const [approval, ref, imported] = await Promise.all([
      this.db.get(`content_validation_records/${candidate.data.validationRecordId}`),
      this.db.get(`problem_scoring/${idOf(candidate)}`),
      candidate.data.sourceHash
        ? this.db.get(`${candidate.path}/private/import_source`)
        : Promise.resolve(null),
    ]);
    if (approval.data?.decision !== "approved" || approval.data.problemId !== idOf(candidate) || approval.data.problemVersion !== candidate.data.version || ref.data?.problemVersion !== candidate.data.version || ref.data?.validationRecordId !== candidate.data.validationRecordId) return null;
    if (approval.data.scoringSnapshotHash && await contentHash(ref.data) !== approval.data.scoringSnapshotHash) return null;
    if (!answerSpecification.safeParse(ref.data.answerSpecification).success || !ref.data.expectedConcepts?.length
      || !ref.data.solutionSteps?.length || !ref.data.finalAnswer || !ref.data.interpretation) return null;
    if (containsExcludedContent(ref.data)) return null;
    let reference = ref.data;
    if (candidate.data.sourceHash) {
      const source = imported?.data?.source;
      if (!source || await contentHash(source) !== candidate.data.sourceHash || source.problem_id !== idOf(candidate)) return null;
      reference = {...reference,sourceGuidance:{sourceHash:candidate.data.sourceHash,
        assumptions:source.student_facing.given_information_and_assumptions,
        approvedStatements:source.instructor_only.formulas_definitions_theorems,
        alternativeMethods:source.instructor_only.alternative_methods ?? null,
        commonMisconceptions:source.instructor_only.common_errors ?? [],
        stageExpectations:source.instructor_only.socratic_stages,
        expectedReasoning:source.instructor_only.expected_reasoning}};
    }
    return reference;
  }

  private async availablePreparedTopics(subjectId: string, pilotData?: any) {
    const [pilot, subject, topics] = await Promise.all([
      pilotData !== undefined ? Promise.resolve({ path: "system_settings/pilot", data: pilotData }) : this.db.get("system_settings/pilot"),
      this.db.get(`subjects/${subjectId}`),
      this.db.query("topics", "subjectId", subjectId),
    ]);
    if (subject.data?.status !== "approved" || pilot.data?.state !== "open") return [];
    const enabled = topics.filter(t => isValidatedTopic(idOf(t), t.data) && t.data.status === "approved"
      && t.data.subject === subject.data.name && pilot.data.enabledTopicIds?.includes(idOf(t)));
    const topicProblems = await Promise.all(
      enabled.map(topic => this.db.query("problems", "topicId", idOf(topic))),
    );
    const available = await Promise.all(enabled.map(async (topic, index) => {
      const candidates = topicProblems[index]
        .filter(candidate => ["Basic", "Intermediate", "Advanced"].includes(candidate.data.difficulty))
        .sort((a, b) => idOf(a).localeCompare(idOf(b)));
      for (const candidate of candidates) {
        if (await this.preparedReference(candidate, subject)) return idOf(topic);
      }
      return null;
    }));
    return available.filter(id => id !== null);
  }
}
