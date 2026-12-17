import { Timestamp } from "firebase/firestore";
import type { ReportKind, ScorecardCategory } from "@mindguide/contracts";

interface ReportInput {
  kind: ReportKind;
  includeIdentity: boolean;
}

/**
 * Minimal typed shape of a Firestore session document consumed by {@link aggregateReport}.
 */
export interface ReportSessionRecord {
  id: string;
  studentId?: string;
  studentName?: string;
  subject?: string | null;
  topic?: string | null;
  difficulty?: string | null;
  status?: string | null;
  scoringSource?: string | null;
  currentPhase?: string | null;
  parentSessionId?: string | null;
  diagnosisSummary?: ReadonlyArray<string>;
  responseCount?: number;
  supportUsage?: number;
  supportSummary?: {
    hintsRequested?: number;
    highestHintLevel?: number;
    completedIndependentlyAfterSupport?: boolean;
    selfCorrections?: number;
  } | null;
  adaptiveRecommendation?: {
    masteryStatus?: string | null;
    decisionLabel?: string | null;
  } | null;
  problemMode?: string | null;
  aiFallbackEvents?: ReadonlyArray<unknown>;
  createdAt?: unknown;
  submittedAt?: unknown;
  reviewedAt?: unknown;
  scorecard?: {
    total?: number | null;
    rubricVersion?: string | null;
    calibrationStatus?: string | null;
    criteria?: Partial<Record<ScorecardCategory, { score?: number | null }>>;
  } | null;
  [key: string]: unknown;
}

interface LearningProgressReportRow {
  kind: "learning_progress";
  learner: string;
  sessionsCompleted: number;
  scoredSessions: number;
  averageFormativeScore: number | null;
  reviewedSessions: number;
  returnedSessions: number;
  awaitingReviewSessions: number;
  scoreTotal: number;
  averageCTScore: number | null;
  calibratedSessions: number;
  excludedUncalibratedSessions: number;
  practiceSessions: number;
  practiceScoreTotal: number;
  averagePracticeScore: number | null;
  lastSubmittedAt: string | null;
  [key: string]: unknown;
}

interface MisconceptionReportRow {
  kind: "misconceptions";
  subject: string | null;
  topic: string | null;
  category: string;
  affectedSessions: number;
  [key: string]: unknown;
}

interface TopicPerformanceReportRow {
  kind: "topic_performance";
  subject: string | null;
  topic: string | null;
  sessionsCompleted: number;
  uniqueLearners: number;
  averageFormativeScore: number | null;
  averageHintsUsed: number;
  independenceRate: number;
  masteredCount: number;
  developingCount: number;
  remediationCount: number;
  topMisconception: string | null;
  misconceptionRate: number;
  [key: string]: unknown;
}

interface SessionReportBaseRow {
  kind: ReportKind;
  sessionId: string;
  learner: string;
  subject: string | null;
  topic: string | null;
  difficulty: string | null;
  status: string | null;
  scoreSource: string;
  createdAt: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  assistedFollowUp: boolean;
  [key: string]: unknown;
}

interface UsageReportRow extends SessionReportBaseRow {
  responses: number;
  supportRequests: number;
  aiFallbackEvents: number;
}

interface ScorecardReportRow extends SessionReportBaseRow {
  score: number | null;
  rubricVersion: string;
  calibrationStatus: string;
  accuracy: number | null;
  logicalValidity: number | null;
  methodSelection: number | null;
  explanationQuality: number | null;
}

interface ActivityReportRow extends SessionReportBaseRow {
  currentPhase: string | null;
}

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

function resolveLearnerLabel(session: ReportSessionRecord, includeIdentity: boolean): string {
  if (!includeIdentity) {
    return pseudonymFor(String(session.studentId ?? ""));
  }
  const candidate = typeof session.studentName === "string" ? session.studentName.trim() : "";
  return candidate || "Learner";
}

function laterIsoTimestamp(current: string | null, candidate: string | null): string | null {
  if (!candidate) return current;
  if (!current) return candidate;
  return Date.parse(candidate) > Date.parse(current) ? candidate : current;
}

/**
 * Aggregates session records into normalized report rows for the requested {@link ReportKind}.
 * Preserves academic calibration provenance while also computing `averageFormativeScore` across
 * all scored Workflow v6 sessions whose formal rubric calibration is pending.
 *
 * @param records - Filtered session records from Firestore.
 * @param data - Report kind and identity disclosure preference.
 * @returns Sorted array of report rows ready for preview or export.
 */
export function aggregateReport(
  records: ReadonlyArray<ReportSessionRecord>,
  data: Pick<ReportInput, "kind" | "includeIdentity">,
): Record<string, unknown>[] {
  if (data.kind === "learning_progress") {
    const groups = new Map<string, { row: LearningProgressReportRow; formativeScoreTotal: number }>();

    for (const session of records) {
      const key = String(session.studentId ?? "");
      const resolvedLabel = resolveLearnerLabel(session, data.includeIdentity);
      const entry = groups.get(key) ?? {
        row: {
          kind: "learning_progress",
          learner: resolvedLabel,
          sessionsCompleted: 0,
          scoredSessions: 0,
          averageFormativeScore: null,
          reviewedSessions: 0,
          returnedSessions: 0,
          awaitingReviewSessions: 0,
          scoreTotal: 0,
          averageCTScore: null,
          calibratedSessions: 0,
          excludedUncalibratedSessions: 0,
          practiceSessions: 0,
          practiceScoreTotal: 0,
          averagePracticeScore: null,
          lastSubmittedAt: null,
        },
        formativeScoreTotal: 0,
      };

      const { row } = entry;
      if (data.includeIdentity && row.learner === "Learner" && resolvedLabel !== "Learner") {
        row.learner = resolvedLabel;
      }

      row.sessionsCompleted += 1;
      if (session.status === "reviewed") {
        row.reviewedSessions += 1;
      } else if (session.status === "returned") {
        row.returnedSessions += 1;
      } else {
        row.awaitingReviewSessions += 1;
      }
      const submittedIso = isoTimestamp(session.submittedAt ?? session.createdAt);
      row.lastSubmittedAt = laterIsoTimestamp(row.lastSubmittedAt, submittedIso);

      const rawTotal = session.scorecard?.total;
      const hasFiniteScore = typeof rawTotal === "number" && Number.isFinite(rawTotal);

      if (hasFiniteScore) {
        row.scoredSessions += 1;
        entry.formativeScoreTotal += rawTotal;
        row.averageFormativeScore = roundOneDecimal(entry.formativeScoreTotal / row.scoredSessions);
      }

      if (session.scorecard?.rubricVersion === "spark-practice-v1" && hasFiniteScore) {
        row.practiceSessions += 1;
        row.practiceScoreTotal += rawTotal;
        row.averagePracticeScore = roundOneDecimal(row.practiceScoreTotal / row.practiceSessions);
      }

      if (session.scorecard?.calibrationStatus === "calibrated" && hasFiniteScore) {
        row.calibratedSessions += 1;
        row.scoreTotal += rawTotal;
        row.averageCTScore = roundOneDecimal(row.scoreTotal / row.calibratedSessions);
      } else {
        row.excludedUncalibratedSessions += 1;
      }

      groups.set(key, entry);
    }

    return [...groups.values()]
      .map((entry) => entry.row)
      .sort((a, b) => a.learner.localeCompare(b.learner));
  }

  if (data.kind === "topic_performance") {
    interface TopicAccumulator {
      row: TopicPerformanceReportRow;
      learnerIds: Set<string>;
      scoredCount: number;
      scoreSum: number;
      hintsSum: number;
      independentCount: number;
      sessionsWithMisconception: number;
      misconceptionCounts: Map<string, number>;
    }

    const groups = new Map<string, TopicAccumulator>();
    for (const session of records) {
      const subject = session.subject ?? null;
      const topic = session.topic ?? null;
      const key = JSON.stringify([subject, topic]);
      const entry = groups.get(key) ?? {
        row: {
          kind: "topic_performance",
          subject,
          topic,
          sessionsCompleted: 0,
          uniqueLearners: 0,
          averageFormativeScore: null,
          averageHintsUsed: 0,
          independenceRate: 0,
          masteredCount: 0,
          developingCount: 0,
          remediationCount: 0,
          topMisconception: null,
          misconceptionRate: 0,
        },
        learnerIds: new Set<string>(),
        scoredCount: 0,
        scoreSum: 0,
        hintsSum: 0,
        independentCount: 0,
        sessionsWithMisconception: 0,
        misconceptionCounts: new Map<string, number>(),
      };

      const { row } = entry;
      row.sessionsCompleted += 1;
      if (session.studentId) {
        entry.learnerIds.add(String(session.studentId));
        row.uniqueLearners = entry.learnerIds.size;
      }

      const rawTotal = session.scorecard?.total;
      if (typeof rawTotal === "number" && Number.isFinite(rawTotal)) {
        entry.scoredCount += 1;
        entry.scoreSum += rawTotal;
        row.averageFormativeScore = roundOneDecimal(entry.scoreSum / entry.scoredCount);
      }

      const hintsRequested =
        typeof session.supportSummary?.hintsRequested === "number" &&
        Number.isFinite(session.supportSummary.hintsRequested)
          ? session.supportSummary.hintsRequested
          : Number(session.supportUsage ?? 0);
      entry.hintsSum += hintsRequested;
      row.averageHintsUsed = roundOneDecimal(entry.hintsSum / row.sessionsCompleted);

      const isIndependent =
        typeof session.supportSummary?.completedIndependentlyAfterSupport === "boolean"
          ? session.supportSummary.completedIndependentlyAfterSupport
          : hintsRequested === 0;
      if (isIndependent) {
        entry.independentCount += 1;
      }
      row.independenceRate = Math.round((entry.independentCount / row.sessionsCompleted) * 100);

      const mastery = session.adaptiveRecommendation?.masteryStatus;
      if (mastery === "Mastered") row.masteredCount += 1;
      else if (mastery === "Developing") row.developingCount += 1;
      else if (mastery === "Needs remediation") row.remediationCount += 1;

      const confirmedCategories = [
        ...new Set<string>(session.diagnosisSummary ?? []),
      ].filter((category) => category !== "none");
      if (confirmedCategories.length > 0) {
        entry.sessionsWithMisconception += 1;
        for (const category of confirmedCategories) {
          entry.misconceptionCounts.set(
            category,
            (entry.misconceptionCounts.get(category) ?? 0) + 1,
          );
        }
      }
      row.misconceptionRate = Math.round(
        (entry.sessionsWithMisconception / row.sessionsCompleted) * 100,
      );

      if (entry.misconceptionCounts.size > 0) {
        const sortedCategories = [...entry.misconceptionCounts.entries()].sort(
          (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
        );
        row.topMisconception = sortedCategories[0][0];
      }

      groups.set(key, entry);
    }

    return [...groups.values()]
      .map((entry) => entry.row)
      .sort(
        (a, b) =>
          (a.subject ?? "").localeCompare(b.subject ?? "") ||
          b.sessionsCompleted - a.sessionsCompleted ||
          (a.topic ?? "").localeCompare(b.topic ?? ""),
      );
  }

  if (data.kind === "misconceptions") {
    const counts = new Map<string, MisconceptionReportRow>();
    for (const session of records) {
      for (const category of new Set<string>(session.diagnosisSummary ?? [])) {
        if (category === "none") continue;
        const subject = session.subject ?? null;
        const topic = session.topic ?? null;
        const key = JSON.stringify([subject, topic, category]);
        const row = counts.get(key) ?? {
          kind: "misconceptions",
          subject,
          topic,
          category,
          affectedSessions: 0,
        };
        row.affectedSessions += 1;
        counts.set(key, row);
      }
    }
    return [...counts.values()].sort(
      (a, b) =>
        b.affectedSessions - a.affectedSessions ||
        (a.subject ?? "").localeCompare(b.subject ?? "") ||
        (a.topic ?? "").localeCompare(b.topic ?? "") ||
        a.category.localeCompare(b.category),
    );
  }

  return records.map((session) => {
    const common: SessionReportBaseRow = {
      kind: data.kind,
      sessionId: session.id,
      learner: resolveLearnerLabel(session, data.includeIdentity),
      subject: session.subject ?? null,
      topic: session.topic ?? null,
      difficulty: session.difficulty ?? null,
      status: session.status ?? null,
      scoreSource: session.scoringSource ?? "legacy",
      createdAt: isoTimestamp(session.createdAt),
      submittedAt: isoTimestamp(session.submittedAt),
      reviewedAt: isoTimestamp(session.reviewedAt),
      assistedFollowUp: Boolean(session.parentSessionId),
    };
    if (data.kind === "usage") {
      const usageRow: UsageReportRow = {
        ...common,
        responses: Number(session.responseCount ?? 0),
        supportRequests: Number(session.supportUsage ?? 0),
        aiFallbackEvents: session.aiFallbackEvents?.length ?? 0,
      };
      return usageRow;
    }
    if (data.kind === "scorecards") {
      const scorecardRow: ScorecardReportRow = {
        ...common,
        score: session.scorecard?.total ?? null,
        rubricVersion: session.scorecard?.rubricVersion ?? "legacy",
        calibrationStatus: session.scorecard?.calibrationStatus ?? "uncalibrated",
        accuracy: session.scorecard?.criteria?.accuracy?.score ?? null,
        logicalValidity: session.scorecard?.criteria?.logicalValidity?.score ?? null,
        methodSelection: session.scorecard?.criteria?.methodSelection?.score ?? null,
        explanationQuality: session.scorecard?.criteria?.explanationQuality?.score ?? null,
      };
      return scorecardRow;
    }
    const activityRow: ActivityReportRow = {
      ...common,
      currentPhase: session.currentPhase ?? null,
    };
    return activityRow;
  });
}

/**
 * Returns the canonical ordered CSV column headers for a given {@link ReportKind}.
 *
 * @param kind - Report category identifier.
 * @returns Ordered list of column keys matching {@link aggregateReport} output.
 */
export function reportHeaders(kind: ReportKind): string[] {
  if (kind === "learning_progress") {
    return [
      "kind",
      "learner",
      "sessionsCompleted",
      "scoredSessions",
      "averageFormativeScore",
      "reviewedSessions",
      "returnedSessions",
      "awaitingReviewSessions",
      "scoreTotal",
      "averageCTScore",
      "calibratedSessions",
      "excludedUncalibratedSessions",
      "practiceSessions",
      "practiceScoreTotal",
      "averagePracticeScore",
      "lastSubmittedAt",
    ];
  }
  if (kind === "topic_performance") {
    return [
      "kind",
      "subject",
      "topic",
      "sessionsCompleted",
      "uniqueLearners",
      "averageFormativeScore",
      "averageHintsUsed",
      "independenceRate",
      "masteredCount",
      "developingCount",
      "remediationCount",
      "topMisconception",
      "misconceptionRate",
    ];
  }
  if (kind === "misconceptions") {
    return ["kind", "subject", "topic", "category", "affectedSessions"];
  }
  return Object.keys(
    aggregateReport([{ id: "", studentId: "" }], { kind, includeIdentity: false })[0],
  );
}

/**
 * Serializes report rows into RFC-4180 CSV with spreadsheet formula-injection neutralization.
 *
 * @param rows - Aggregated report rows.
 * @param headers - Column keys to emit in order.
 * @returns Escaped CSV text with CRLF line endings.
 */
export function toCsv(
  rows: ReadonlyArray<Record<string, unknown>>,
  headers = rows.length ? Object.keys(rows[0]) : [],
): string {
  const escape = (value: unknown) => {
    const text = String(value ?? "");
    const safe = /^(?:[\t\r\n]|\s*[=+\-@])/.test(text) ? `'${text}` : text;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  return [
    headers.map(escape).join(","),
    ...rows.map((row) => headers.map((header) => escape(row[header])).join(",")),
  ].join("\r\n");
}

function pseudonymFor(uid: string): string {
  return `Learner-${uid.slice(0, 12)}`;
}

function isoTimestamp(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? new Date(value).toISOString() : null;
  }
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
  }
  if (typeof value === "object" && "toDate" in value && typeof (value as Timestamp).toDate === "function") {
    const date = (value as Timestamp).toDate();
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  return null;
}
