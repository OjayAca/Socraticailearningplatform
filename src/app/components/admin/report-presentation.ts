import {
  DIAGNOSIS_CATEGORY_LABELS,
  type DiagnosisCategory,
  type ReportKind,
} from "@mindguide/contracts";
import {
  AlertTriangle,
  Award,
  BarChart3,
  BookOpen,
  BrainCircuit,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  HelpCircle,
  Layers,
  MessageSquare,
  TrendingUp,
  Users,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import {
  displayPhaseLabel,
  displaySessionStatus,
} from "@/lib/learning/display-labels";

/** Supported quick date-range presets for administrator reports. */
export type ReportDatePresetId = "all" | "7d" | "30d" | "month";

/** Sort order applied to report table columns. */
type ReportSortDirection = "asc" | "desc";

/** Active sort state for the report preview table. */
export interface ReportSortState {
  readonly key: string;
  readonly direction: ReportSortDirection;
}

/** Applied filter metadata carried into the print report view. */
export interface ReportAppliedFilters {
  readonly from?: string;
  readonly to?: string;
  readonly subject?: string;
  readonly topic?: string;
  readonly studentId?: string;
  readonly studentName?: string;
}

/** Auto-generated executive summary content displayed above report metrics. */
export interface ReportExecutiveSummaryData {
  readonly headline: string;
  readonly narrative: string;
  readonly highlights: ReadonlyArray<string>;
}

/** Optional filter context passed into {@link buildReportExecutiveSummary}. */
export interface ReportExecutiveSummaryContext {
  readonly filters?: ReportAppliedFilters;
}

/** KPI summary card descriptor rendered above report tables. */
export interface ReportSummaryMetric {
  readonly id: string;
  readonly label: string;
  readonly value: string | number;
  readonly helperText?: string;
  readonly Icon: LucideIcon;
  readonly iconClassName: string;
}

/** Quick date preset configuration shown in the Reports toolbar. */
export interface ReportDatePresetOption {
  readonly id: ReportDatePresetId;
  readonly label: string;
}

/** Predefined date-range presets evaluated in Asia/Manila (`+08:00`). */
export const REPORT_DATE_PRESETS: ReadonlyArray<ReportDatePresetOption> = [
  { id: "all", label: "All time" },
  { id: "7d", label: "Last 7 days" },
  { id: "30d", label: "Last 30 days" },
  { id: "month", label: "This month" },
];

const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function formatManilaDate(epochMs: number): string {
  const shifted = new Date(epochMs + MANILA_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Computes `YYYY-MM-DD` start/end date bounds for a quick preset in Asia/Manila (`+08:00`).
 *
 * @param preset - Selected quick date preset.
 * @param referenceDate - Optional reference instant (defaults to current time).
 * @returns Inclusive `from` and `to` date strings (empty strings for `"all"`).
 */
export function resolveDatePresetBounds(
  preset: ReportDatePresetId,
  referenceDate: Date = new Date(),
): { from: string; to: string } {
  if (preset === "all") {
    return { from: "", to: "" };
  }
  const nowMs = referenceDate.getTime();
  const to = formatManilaDate(nowMs);
  if (preset === "7d") {
    return { from: formatManilaDate(nowMs - 6 * DAY_MS), to };
  }
  if (preset === "30d") {
    return { from: formatManilaDate(nowMs - 29 * DAY_MS), to };
  }
  const shifted = new Date(nowMs + MANILA_OFFSET_MS);
  const monthStart = `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}-01`;
  return { from: monthStart, to };
}

/**
 * Formats an executive print-view heading for any {@link ReportKind}.
 *
 * @param kind - Report category identifier.
 * @returns Human-readable print report title.
 */
export function formatPrintReportTitle(kind: ReportKind): string {
  switch (kind) {
    case "learning_progress":
      return "MINDGUIDE Learning Progress Report";
    case "topic_performance":
      return "MINDGUIDE Subject & Topic Performance Report";
    case "misconceptions":
      return "MINDGUIDE Common Misconceptions Report";
    case "scorecards":
      return "MINDGUIDE Critical Thinking Scorecard Report";
    case "usage":
      return "MINDGUIDE System Usage & Hints Report";
    case "activity":
      return "MINDGUIDE Session Activity Report";
  }
}

/**
 * Formats an inclusive reporting period label from `YYYY-MM-DD` filter bounds.
 *
 * @param from - Optional start date (`YYYY-MM-DD`).
 * @param to - Optional end date (`YYYY-MM-DD`).
 * @returns Human-readable reporting period description.
 */
export function formatReportingPeriod(from?: string, to?: string): string {
  const formatBound = (raw: string): string => {
    const parsed = Date.parse(`${raw}T00:00:00+08:00`);
    if (Number.isNaN(parsed)) return raw;
    return new Date(parsed).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  };
  if (from && to) return `${formatBound(from)} – ${formatBound(to)}`;
  if (from) return `From ${formatBound(from)}`;
  if (to) return `Through ${formatBound(to)}`;
  return "All recorded dates";
}

/**
 * Formats the student scope label for report headers and print letterheads, ensuring
 * real student names are never disclosed when a report is pseudonymized.
 *
 * @param filters - Applied report filters carrying optional student scope.
 * @param pseudonymized - Whether identity disclosure is disabled for the report.
 * @param fallbackLearnerLabel - Optional pseudonymized learner label from report rows.
 * @returns Human-readable student scope string.
 */
export function formatStudentScopeLabel(
  filters?: ReportAppliedFilters,
  pseudonymized = false,
  fallbackLearnerLabel?: string,
): string {
  if (!filters?.studentId) {
    return "All students";
  }
  if (pseudonymized) {
    const trimmedFallback = fallbackLearnerLabel?.trim();
    return trimmedFallback || "Selected student (pseudonymized)";
  }
  const trimmedName = filters.studentName?.trim();
  return trimmedName || "Selected student";
}

/**
 * Maps a raw misconception/diagnosis token to its educator-friendly label.
 *
 * @param category - Stored diagnosis category token.
 * @returns Readable misconception label with safe fallback.
 */
export function formatMisconceptionLabel(category: unknown): string {
  const raw = typeof category === "string" ? category.trim() : "";
  if (!raw) return "Unspecified issue";
  if (raw in DIAGNOSIS_CATEGORY_LABELS) {
    return DIAGNOSIS_CATEGORY_LABELS[raw as DiagnosisCategory];
  }
  return raw
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

/**
 * Extracts a finite numeric value from an unknown report cell, or `null` when unavailable.
 *
 * @param value - Unknown cell value.
 * @returns Finite number or `null`.
 */
export function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Resolves the primary average score for a `learning_progress` row, preferring
 * `averageFormativeScore` and falling back to calibrated `averageCTScore`.
 *
 * @param row - Learner progress report row.
 * @returns Finite average score or `null`.
 */
export function resolveProgressAverageScore(row: Record<string, unknown>): number | null {
  return finiteNumber(row.averageFormativeScore) ?? finiteNumber(row.averageCTScore);
}

/**
 * Formats a numeric report score with at most one decimal place, trimming trailing `.0`.
 *
 * @param value - Raw score value.
 * @returns Formatted score string or `"—"` when unavailable.
 */
export function formatReportScore(value: unknown): string {
  const num = finiteNumber(value);
  if (num === null) return "—";
  const rounded = Math.round(num * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/**
 * Returns semantic Tailwind pill classes for a score relative to its maximum value.
 *
 * @param score - Numeric score or `null`.
 * @param max - Maximum possible score (defaults to `100`).
 * @returns Tailwind class string for badge styling.
 */
export function scoreBadgeClass(score: number | null, max = 100): string {
  if (score === null || max <= 0) {
    return "bg-slate-100 text-slate-600 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700";
  }
  const ratio = score / max;
  if (ratio >= 0.8) {
    return "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30";
  }
  if (ratio >= 0.6) {
    return "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-600/20 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-500/30";
  }
  if (ratio >= 0.4) {
    return "bg-amber-50 text-amber-700 ring-1 ring-amber-600/20 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30";
  }
  return "bg-rose-50 text-rose-700 ring-1 ring-rose-600/20 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/30";
}

/**
 * Formats an ISO timestamp or epoch value into a concise locale date or date-time string.
 *
 * @param value - ISO string, epoch ms, or nullish timestamp.
 * @param includeTime - Whether to include time of day.
 * @returns Formatted date string, or `"—"` when unavailable.
 */
export function formatReportDate(value: unknown, includeTime = false): string {
  if (value === null || value === undefined || value === "") return "—";
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Date.parse(value)
        : Number.NaN;
  if (!Number.isFinite(parsed)) return "—";
  const date = new Date(parsed);
  if (includeTime) {
    return date.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * Checks whether a report row matches the toolbar search query across learner,
 * subject/topic, misconception label, status, phase, and session identifiers.
 *
 * @param row - Aggregated report row.
 * @param query - Raw search string entered by the administrator.
 * @returns `true` if the search query is empty or matches any searchable field.
 */
export function matchesReportSearch(
  row: Record<string, unknown>,
  query: string,
): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;

  const candidates: Array<unknown> = [
    row.learner,
    row.studentName,
    row.studentId,
    row.sessionId,
    row.subject,
    row.topic,
    row.difficulty,
    row.category,
    typeof row.category === "string" ? formatMisconceptionLabel(row.category) : null,
    row.topMisconception,
    typeof row.topMisconception === "string"
      ? formatMisconceptionLabel(row.topMisconception)
      : null,
    row.status,
    typeof row.status === "string" ? displaySessionStatus(row.status) : null,
    row.currentPhase,
    typeof row.currentPhase === "string" ? displayPhaseLabel(row.currentPhase) : null,
    row.calibrationStatus,
  ];

  return candidates.some(
    (value) =>
      value !== undefined &&
      value !== null &&
      String(value).toLowerCase().includes(normalized),
  );
}

/**
 * Builds four tailored KPI summary metrics for the active {@link ReportKind} and visible rows.
 *
 * @param kind - Active report kind.
 * @param rows - Filtered report rows currently displayed.
 * @returns Four KPI metric descriptors for {@link ReportSummaryStrip}.
 */
export function buildReportSummaryMetrics(
  kind: ReportKind,
  rows: ReadonlyArray<Record<string, unknown>>,
): ReportSummaryMetric[] {
  if (kind === "learning_progress") {
    const completedSessions = rows.reduce(
      (sum, row) => sum + (finiteNumber(row.sessionsCompleted) ?? finiteNumber(row.completed) ?? 0),
      0,
    );
    const averageScores = rows
      .map(resolveProgressAverageScore)
      .filter((score): score is number => score !== null);
    const avgScore =
      averageScores.length > 0
        ? `${formatReportScore(averageScores.reduce((a, b) => a + b, 0) / averageScores.length)}/100`
        : "—";
    const hasReviewData = rows.some(
      (row) =>
        finiteNumber(row.reviewedSessions) !== null ||
        finiteNumber(row.returnedSessions) !== null ||
        finiteNumber(row.awaitingReviewSessions) !== null,
    );
    const reviewedTotal = rows.reduce(
      (sum, row) => sum + (finiteNumber(row.reviewedSessions) ?? 0),
      0,
    );
    const returnedTotal = rows.reduce(
      (sum, row) => sum + (finiteNumber(row.returnedSessions) ?? 0),
      0,
    );
    const awaitingTotal = rows.reduce(
      (sum, row) => sum + (finiteNumber(row.awaitingReviewSessions) ?? 0),
      0,
    );

    let reviewValue: string | number = "—";
    let reviewHelper = "Admin review progress";
    let reviewIconClass =
      "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300";

    if (hasReviewData) {
      reviewValue = completedSessions > 0 ? `${reviewedTotal}/${completedSessions}` : 0;
      if (awaitingTotal > 0 && returnedTotal > 0) {
        reviewHelper = `${awaitingTotal} awaiting · ${returnedTotal} returned`;
        reviewIconClass = "bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400";
      } else if (awaitingTotal > 0) {
        reviewHelper = `${awaitingTotal} awaiting review`;
        reviewIconClass = "bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400";
      } else if (returnedTotal > 0) {
        reviewHelper = `${returnedTotal} returned for follow-up`;
        reviewIconClass = "bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-400";
      } else {
        reviewHelper = "All submitted sessions reviewed";
        reviewIconClass = "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400";
      }
    }

    return [
      {
        id: "learners",
        label: "Learners Reported",
        value: rows.length,
        Icon: Users,
        iconClassName: "bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-400",
      },
      {
        id: "sessions",
        label: "Completed Sessions",
        value: completedSessions,
        Icon: CheckCircle2,
        iconClassName: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400",
      },
      {
        id: "avg-score",
        label: "Avg Formative Score",
        value: avgScore,
        helperText: `${averageScores.length} scored ${averageScores.length === 1 ? "learner" : "learners"}`,
        Icon: TrendingUp,
        iconClassName: "bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-400",
      },
      {
        id: "review-status",
        label: "Review Status",
        value: reviewValue,
        helperText: reviewHelper,
        Icon: ClipboardCheck,
        iconClassName: reviewIconClass,
      },
    ];
  }

  if (kind === "topic_performance") {
    const sessionsTotal = rows.reduce(
      (sum, row) => sum + (finiteNumber(row.sessionsCompleted) ?? 0),
      0,
    );
    let weightedSum = 0;
    let weightedCount = 0;
    for (const row of rows) {
      const avg = finiteNumber(row.averageFormativeScore);
      const count = finiteNumber(row.sessionsCompleted) ?? 0;
      if (avg !== null && count > 0) {
        weightedSum += avg * count;
        weightedCount += count;
      }
    }
    const overallAvg =
      weightedCount > 0 ? `${formatReportScore(weightedSum / weightedCount)}/100` : "—";

    const scoredTopics = rows.filter((r) => finiteNumber(r.averageFormativeScore) !== null);
    const lowestTopic = [...scoredTopics].sort(
      (a, b) =>
        (finiteNumber(a.averageFormativeScore) ?? 0) -
        (finiteNumber(b.averageFormativeScore) ?? 0),
    )[0];
    const fallbackFocusTopic =
      lowestTopic ??
      [...rows].sort(
        (a, b) =>
          (finiteNumber(b.misconceptionRate) ?? 0) -
          (finiteNumber(a.misconceptionRate) ?? 0),
      )[0];

    const focusHelper = lowestTopic
      ? `${formatReportScore(lowestTopic.averageFormativeScore)}/100 avg score`
      : fallbackFocusTopic
        ? `${finiteNumber(fallbackFocusTopic.misconceptionRate) ?? 0}% misconception rate`
        : undefined;

    return [
      {
        id: "topics",
        label: "Topics Evaluated",
        value: rows.length,
        Icon: BookOpen,
        iconClassName: "bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-400",
      },
      {
        id: "sessions",
        label: "Completed Sessions",
        value: sessionsTotal,
        Icon: CheckCircle2,
        iconClassName: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400",
      },
      {
        id: "avg-score",
        label: "Overall Avg Score",
        value: overallAvg,
        Icon: TrendingUp,
        iconClassName: "bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-400",
      },
      {
        id: "focus-topic",
        label: "Needs Most Support",
        value:
          fallbackFocusTopic && typeof fallbackFocusTopic.topic === "string"
            ? fallbackFocusTopic.topic
            : "—",
        helperText: focusHelper,
        Icon: AlertTriangle,
        iconClassName: "bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400",
      },
    ];
  }

  if (kind === "misconceptions") {
    const affectedTotal = rows.reduce(
      (sum, row) => sum + (finiteNumber(row.affectedSessions) ?? 0),
      0,
    );
    const topRow = [...rows].sort(
      (a, b) => (finiteNumber(b.affectedSessions) ?? 0) - (finiteNumber(a.affectedSessions) ?? 0),
    )[0];

    const topicTotals = new Map<string, number>();
    for (const row of rows) {
      const topic = typeof row.topic === "string" && row.topic.trim() ? row.topic.trim() : "Unspecified topic";
      topicTotals.set(topic, (topicTotals.get(topic) ?? 0) + (finiteNumber(row.affectedSessions) ?? 0));
    }
    const topTopicEntry = [...topicTotals.entries()].sort((a, b) => b[1] - a[1])[0];

    return [
      {
        id: "types",
        label: "Misconception Entries",
        value: rows.length,
        Icon: BookOpen,
        iconClassName: "bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-400",
      },
      {
        id: "affected",
        label: "Affected Sessions",
        value: affectedTotal,
        Icon: AlertTriangle,
        iconClassName: "bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-400",
      },
      {
        id: "top-misconception",
        label: "Top Misconception",
        value: topRow ? formatMisconceptionLabel(topRow.category) : "—",
        helperText: topRow ? `${finiteNumber(topRow.affectedSessions) ?? 0} sessions` : undefined,
        Icon: BrainCircuit,
        iconClassName: "bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400",
      },
      {
        id: "top-topic",
        label: "Most Affected Topic",
        value: topTopicEntry ? topTopicEntry[0] : "—",
        helperText: topTopicEntry ? `${topTopicEntry[1]} flagged instances` : undefined,
        Icon: Layers,
        iconClassName: "bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-400",
      },
    ];
  }

  if (kind === "scorecards") {
    const scores = rows.map((r) => finiteNumber(r.score)).filter((v): v is number => v !== null);
    const avgTotal =
      scores.length > 0
        ? `${formatReportScore(scores.reduce((a, b) => a + b, 0) / scores.length)}/100`
        : "—";

    const criterionKeys = [
      { key: "accuracy", label: "Accuracy" },
      { key: "logicalValidity", label: "Logical Validity" },
      { key: "methodSelection", label: "Method Selection" },
      { key: "explanationQuality", label: "Explanation" },
    ] as const;

    const criterionAvgs = criterionKeys.flatMap((item) => {
      const vals = rows.map((r) => finiteNumber(r[item.key])).filter((v): v is number => v !== null);
      return vals.length > 0
        ? [{ label: item.label, avg: vals.reduce((a, b) => a + b, 0) / vals.length }]
        : [];
    });

    const strongest = [...criterionAvgs].sort((a, b) => b.avg - a.avg)[0];
    const focus = [...criterionAvgs].sort((a, b) => a.avg - b.avg)[0];

    return [
      {
        id: "scored-sessions",
        label: "Scored Sessions",
        value: rows.length,
        Icon: Layers,
        iconClassName: "bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-400",
      },
      {
        id: "avg-total",
        label: "Average Total Score",
        value: avgTotal,
        Icon: BrainCircuit,
        iconClassName: "bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-400",
      },
      {
        id: "strongest",
        label: "Strongest Criterion",
        value: strongest ? strongest.label : "—",
        helperText: strongest ? `${formatReportScore(strongest.avg)}/25 avg` : undefined,
        Icon: Award,
        iconClassName: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400",
      },
      {
        id: "focus",
        label: "Focus Area",
        value: focus ? focus.label : "—",
        helperText: focus ? `${formatReportScore(focus.avg)}/25 avg` : undefined,
        Icon: AlertTriangle,
        iconClassName: "bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400",
      },
    ];
  }

  if (kind === "usage") {
    const totalResponses = rows.reduce((sum, r) => sum + (finiteNumber(r.responses) ?? 0), 0);
    const totalHints = rows.reduce((sum, r) => sum + (finiteNumber(r.supportRequests) ?? 0), 0);
    const avgHints = rows.length > 0 ? formatReportScore(totalHints / rows.length) : "—";

    return [
      {
        id: "sessions",
        label: "Total Sessions",
        value: rows.length,
        Icon: BarChart3,
        iconClassName: "bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-400",
      },
      {
        id: "responses",
        label: "Total Responses",
        value: totalResponses,
        Icon: MessageSquare,
        iconClassName: "bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-400",
      },
      {
        id: "hints",
        label: "Hints Requested",
        value: totalHints,
        Icon: HelpCircle,
        iconClassName: "bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400",
      },
      {
        id: "avg-hints",
        label: "Avg Hints / Session",
        value: avgHints,
        Icon: TrendingUp,
        iconClassName: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400",
      },
    ];
  }

  const submittedOrReviewed = rows.filter((r) =>
    ["submitted", "reviewed", "returned", "completed"].includes(String(r.status ?? "")),
  ).length;
  const inProgress = rows.filter((r) =>
    ["in_progress", "ready_for_submission"].includes(String(r.status ?? "")),
  ).length;
  const endedEarlyOrExpired = rows.filter((r) =>
    ["abandoned", "expired"].includes(String(r.status ?? "")),
  ).length;

  return [
    {
      id: "total",
      label: "Total Sessions",
      value: rows.length,
      Icon: Layers,
      iconClassName: "bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-400",
    },
    {
      id: "submitted",
      label: "Submitted / Reviewed",
      value: submittedOrReviewed,
      Icon: CheckCircle2,
      iconClassName: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400",
    },
    {
      id: "in-progress",
      label: "In Progress",
      value: inProgress,
      Icon: Clock,
      iconClassName: "bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400",
    },
    {
      id: "ended",
      label: "Ended Early / Expired",
      value: endedEarlyOrExpired,
      Icon: XCircle,
      iconClassName: "bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-400",
    },
  ];
}

/**
 * Deterministically synthesizes a plain-language executive summary and key highlights
 * from the active report rows and filter context for Dean-level review.
 *
 * @param kind - Active report category.
 * @param rows - Visible report rows.
 * @param context - Optional applied filters for reporting period and scope context.
 * @returns Structured headline, 2–3 sentence narrative, and highlight chips, or `null` if empty.
 */
export function buildReportExecutiveSummary(
  kind: ReportKind,
  rows: ReadonlyArray<Record<string, unknown>>,
  context?: ReportExecutiveSummaryContext,
): ReportExecutiveSummaryData | null {
  if (!rows.length) return null;

  const filters = context?.filters;
  const periodLabel = formatReportingPeriod(filters?.from, filters?.to);
  const scopeLabel = [filters?.subject, filters?.topic].filter(Boolean).join(" · ") || "All subjects & topics";
  const periodClause =
    periodLabel === "All recorded dates" ? "across all recorded dates" : `for ${periodLabel}`;
  const hasStudentFilter = Boolean(filters?.studentId);
  const studentLabel = filters?.studentName?.trim() || "the selected learner";
  const studentHighlight = hasStudentFilter ? `Learner: ${studentLabel}` : null;

  if (kind === "learning_progress") {
    const learnerCount = rows.length;
    const completedTotal = rows.reduce(
      (sum, row) => sum + (finiteNumber(row.sessionsCompleted) ?? finiteNumber(row.completed) ?? 0),
      0,
    );
    const avgScores = rows
      .map(resolveProgressAverageScore)
      .filter((score): score is number => score !== null);
    const overallAvg =
      avgScores.length > 0
        ? formatReportScore(avgScores.reduce((a, b) => a + b, 0) / avgScores.length)
        : null;
    const reviewed = rows.reduce((sum, r) => sum + (finiteNumber(r.reviewedSessions) ?? 0), 0);
    const awaiting = rows.reduce((sum, r) => sum + (finiteNumber(r.awaitingReviewSessions) ?? 0), 0);
    const returned = rows.reduce((sum, r) => sum + (finiteNumber(r.returnedSessions) ?? 0), 0);

    const scoreSentence = overallAvg
      ? hasStudentFilter
        ? `${studentLabel} achieved a mean formative Critical Thinking score of ${overallAvg}/100.`
        : `The cohort achieved a mean formative Critical Thinking score of ${overallAvg}/100 across ${avgScores.length} scored ${avgScores.length === 1 ? "learner" : "learners"}.`
      : "Formative rubric scores are not yet recorded for these sessions.";

    const reviewSentence =
      reviewed + awaiting + returned > 0
        ? ` Out of ${completedTotal} completed ${completedTotal === 1 ? "session" : "sessions"}, ${reviewed} ${reviewed === 1 ? "has" : "have"} been reviewed by an instructor and ${awaiting} ${awaiting === 1 ? "remains" : "remain"} awaiting review.`
        : "";

    const subjectCountClause = hasStudentFilter
      ? `${studentLabel} completing ${completedTotal} ${completedTotal === 1 ? "session" : "sessions"}`
      : `${learnerCount} ${learnerCount === 1 ? "learner" : "learners"} completing ${completedTotal} ${completedTotal === 1 ? "session" : "sessions"}`;

    return {
      headline: hasStudentFilter ? "Individual Learner Performance Overview" : "Cohort Performance Overview",
      narrative: `This summary covers ${subjectCountClause} ${periodClause} (${scopeLabel}). ${scoreSentence}${reviewSentence}`,
      highlights: [
        ...(studentHighlight ? [studentHighlight] : []),
        `Scope: ${scopeLabel}`,
        overallAvg ? `Mean Formative Score: ${overallAvg}/100` : "Scores: Pending",
        reviewed + awaiting + returned > 0
          ? `Review Queue: ${reviewed} reviewed · ${awaiting} awaiting`
          : `Completed: ${completedTotal} sessions`,
      ],
    };
  }

  if (kind === "topic_performance") {
    const sessionsTotal = rows.reduce(
      (sum, row) => sum + (finiteNumber(row.sessionsCompleted) ?? 0),
      0,
    );
    let weightedSum = 0;
    let weightedCount = 0;
    let weightedIndep = 0;
    for (const row of rows) {
      const count = finiteNumber(row.sessionsCompleted) ?? 0;
      const avg = finiteNumber(row.averageFormativeScore);
      const indep = finiteNumber(row.independenceRate);
      if (avg !== null && count > 0) {
        weightedSum += avg * count;
        weightedCount += count;
      }
      if (indep !== null && count > 0) {
        weightedIndep += indep * count;
      }
    }
    const overallAvg =
      weightedCount > 0 ? formatReportScore(weightedSum / weightedCount) : null;
    const avgIndep = sessionsTotal > 0 ? Math.round(weightedIndep / sessionsTotal) : 0;

    const scoredTopics = rows.filter((r) => finiteNumber(r.averageFormativeScore) !== null);
    const highestTopic = [...scoredTopics].sort(
      (a, b) =>
        (finiteNumber(b.averageFormativeScore) ?? 0) -
        (finiteNumber(a.averageFormativeScore) ?? 0),
    )[0];
    const lowestTopic = [...scoredTopics].sort(
      (a, b) =>
        (finiteNumber(a.averageFormativeScore) ?? 0) -
        (finiteNumber(b.averageFormativeScore) ?? 0),
    )[0];

    const comparisonSentence =
      highestTopic && lowestTopic && highestTopic.topic !== lowestTopic.topic
        ? ` Highest attainment was observed in ${String(highestTopic.topic)} (${formatReportScore(highestTopic.averageFormativeScore)}/100), whereas ${String(lowestTopic.topic)} (${formatReportScore(lowestTopic.averageFormativeScore)}/100) indicates the greatest need for targeted reinforcement.`
        : lowestTopic
          ? ` ${String(lowestTopic.topic)} recorded an average formative score of ${formatReportScore(lowestTopic.averageFormativeScore)}/100.`
          : "";

    const learnerActor = hasStudentFilter ? studentLabel : "students";

    return {
      headline: hasStudentFilter
        ? "Individual Topic Attainment Summary"
        : "Subject & Topic Attainment Summary",
      narrative: `Across ${rows.length} evaluated ${rows.length === 1 ? "topic" : "topics"} (${sessionsTotal} completed ${sessionsTotal === 1 ? "session" : "sessions"}) ${periodClause}, ${learnerActor} achieved ${overallAvg ? `an overall weighted score of ${overallAvg}/100` : "recorded topic completions"} with ${avgIndep}% independent completion.${comparisonSentence}`,
      highlights: [
        ...(studentHighlight ? [studentHighlight] : []),
        `Topics Evaluated: ${rows.length}`,
        overallAvg ? `Weighted Avg: ${overallAvg}/100` : `Sessions: ${sessionsTotal}`,
        `Independent Completion: ${avgIndep}%`,
      ],
    };
  }

  if (kind === "misconceptions") {
    const affectedTotal = rows.reduce(
      (sum, row) => sum + (finiteNumber(row.affectedSessions) ?? 0),
      0,
    );
    const topRow = [...rows].sort(
      (a, b) => (finiteNumber(b.affectedSessions) ?? 0) - (finiteNumber(a.affectedSessions) ?? 0),
    )[0];
    const topLabel = topRow ? formatMisconceptionLabel(topRow.category) : "None";
    const topTopic = topRow && typeof topRow.topic === "string" ? topRow.topic : "multiple topics";
    const scopeClause = hasStudentFilter ? ` for ${studentLabel}` : "";

    return {
      headline: hasStudentFilter
        ? "Individual Misconceptions Summary"
        : "Confirmed Misconceptions Summary",
      narrative: `This breakdown identifies ${rows.length} distinct topic-level misconception ${rows.length === 1 ? "pattern" : "patterns"}${scopeClause} totaling ${affectedTotal} affected ${affectedTotal === 1 ? "session" : "sessions"} ${periodClause}. The most frequent barrier is ${topLabel} in ${topTopic} (${finiteNumber(topRow?.affectedSessions) ?? 0} sessions), signaling a priority area for guided review.`,
      highlights: [
        ...(studentHighlight ? [studentHighlight] : []),
        `Distinct Patterns: ${rows.length}`,
        `Affected Sessions: ${affectedTotal}`,
        `Top Barrier: ${topLabel}`,
      ],
    };
  }

  if (kind === "scorecards") {
    const scores = rows.map((r) => finiteNumber(r.score)).filter((v): v is number => v !== null);
    const avgTotal =
      scores.length > 0
        ? formatReportScore(scores.reduce((a, b) => a + b, 0) / scores.length)
        : null;
    const criterionKeys = [
      { key: "accuracy", label: "Accuracy" },
      { key: "logicalValidity", label: "Logical Validity" },
      { key: "methodSelection", label: "Method Selection" },
      { key: "explanationQuality", label: "Explanation Quality" },
    ] as const;
    const avgs = criterionKeys.flatMap((item) => {
      const vals = rows.map((r) => finiteNumber(r[item.key])).filter((v): v is number => v !== null);
      return vals.length > 0
        ? [{ label: item.label, avg: vals.reduce((a, b) => a + b, 0) / vals.length }]
        : [];
    });
    const strongest = [...avgs].sort((a, b) => b.avg - a.avg)[0];
    const weakest = [...avgs].sort((a, b) => a.avg - b.avg)[0];

    const performerSubject = hasStudentFilter ? studentLabel : "Learners";
    const criteriaSentence =
      strongest && weakest
        ? ` ${performerSubject} performed strongest in ${strongest.label} (${formatReportScore(strongest.avg)}/25) and showed the most room for growth in ${weakest.label} (${formatReportScore(weakest.avg)}/25).`
        : "";

    const scopeClause = hasStudentFilter ? ` for ${studentLabel}` : "";

    return {
      headline: hasStudentFilter
        ? "Individual Critical Thinking Scorecard Summary"
        : "Critical Thinking Rubric Summary",
      narrative: `This scorecard report evaluates ${rows.length} ${rows.length === 1 ? "session" : "sessions"}${scopeClause} ${periodClause}${avgTotal ? ` with an overall average score of ${avgTotal}/100` : ""}.${criteriaSentence}`,
      highlights: [
        ...(studentHighlight ? [studentHighlight] : []),
        `Scored Sessions: ${rows.length}`,
        strongest ? `Strongest: ${strongest.label} (${formatReportScore(strongest.avg)}/25)` : "Rubric: 4 criteria",
        weakest ? `Focus Area: ${weakest.label} (${formatReportScore(weakest.avg)}/25)` : `Scope: ${scopeLabel}`,
      ],
    };
  }

  if (kind === "usage") {
    const totalResponses = rows.reduce((sum, r) => sum + (finiteNumber(r.responses) ?? 0), 0);
    const totalHints = rows.reduce((sum, r) => sum + (finiteNumber(r.supportRequests) ?? 0), 0);
    const followUps = rows.filter((r) => Boolean(r.assistedFollowUp)).length;
    const avgHints = formatReportScore(totalHints / rows.length);
    const learnerActor = hasStudentFilter ? studentLabel : "students";

    return {
      headline: hasStudentFilter
        ? "Individual Engagement & Support Summary"
        : "Platform Engagement & Support Summary",
      narrative: `Across ${rows.length} recorded ${rows.length === 1 ? "session" : "sessions"} ${periodClause}, ${learnerActor} submitted ${totalResponses} reasoning ${totalResponses === 1 ? "response" : "responses"} and requested ${totalHints} guided ${totalHints === 1 ? "hint" : "hints"} (averaging ${avgHints} hints per session). ${followUps} ${followUps === 1 ? "session represents" : "sessions represent"} an instructor-assigned follow-up.`,
      highlights: [
        ...(studentHighlight ? [studentHighlight] : []),
        `Sessions: ${rows.length}`,
        `Total Responses: ${totalResponses}`,
        `Avg Hints / Session: ${avgHints}`,
      ],
    };
  }

  const submittedOrReviewed = rows.filter((r) =>
    ["submitted", "reviewed", "returned", "completed"].includes(String(r.status ?? "")),
  ).length;
  const inProgress = rows.filter((r) =>
    ["in_progress", "ready_for_submission"].includes(String(r.status ?? "")),
  ).length;
  const endedEarly = rows.filter((r) =>
    ["abandoned", "expired"].includes(String(r.status ?? "")),
  ).length;
  const completionPct = Math.round((submittedOrReviewed / rows.length) * 100);
  const activitySubject = hasStudentFilter
    ? `Session activity for ${studentLabel}`
    : "Platform activity";

  return {
    headline: hasStudentFilter
      ? "Individual Session Lifecycle & Activity Summary"
      : "Session Lifecycle & Activity Summary",
    narrative: `${activitySubject} ${periodClause} includes ${rows.length} ${rows.length === 1 ? "session" : "sessions"}: ${submittedOrReviewed} completed or reviewed (${completionPct}%), ${inProgress} currently in progress, and ${endedEarly} ended early or expired.`,
    highlights: [
      ...(studentHighlight ? [studentHighlight] : []),
      `Completion Rate: ${completionPct}%`,
      `Active / In Progress: ${inProgress}`,
      `Ended Early / Expired: ${endedEarly}`,
    ],
  };
}

function sortComparableValue(row: Record<string, unknown>, key: string): number | string | null {
  if (key === "averageFormativeScore") {
    return resolveProgressAverageScore(row);
  }
  if (key === "sessionsCompleted") {
    return finiteNumber(row.sessionsCompleted) ?? finiteNumber(row.completed);
  }
  const value = row[key];
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "string") {
    if (key.endsWith("At")) {
      const ms = Date.parse(value);
      return Number.isNaN(ms) ? value.toLowerCase() : ms;
    }
    return value.toLowerCase();
  }
  return String(value).toLowerCase();
}

/**
 * Returns a sorted copy of report rows using null-safe numeric, timestamp, or string ordering.
 *
 * @param rows - Report rows to sort.
 * @param sort - Active sort key and direction, or `null` to preserve original order.
 * @returns Sorted array of report rows.
 */
export function sortReportRows(
  rows: ReadonlyArray<Record<string, unknown>>,
  sort: ReportSortState | null,
): Record<string, unknown>[] {
  if (!sort) return [...rows];
  const multiplier = sort.direction === "asc" ? 1 : -1;
  return [...rows].sort((left, right) => {
    const a = sortComparableValue(left, sort.key);
    const b = sortComparableValue(right, sort.key);
    if (a === null && b === null) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    if (typeof a === "number" && typeof b === "number") {
      return (a - b) * multiplier;
    }
    return String(a).localeCompare(String(b)) * multiplier;
  });
}
