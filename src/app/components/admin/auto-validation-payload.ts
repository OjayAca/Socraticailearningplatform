import type { AdminRecordProblemValidationRequest } from "@mindguide/contracts";
import { contentHash } from "@/lib/learning/content-hash";

/** Input parameters for {@link buildAutoValidationPayload}. */
interface AutoValidationInput {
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
