"use client";

import type { ReactNode } from "react";
import { useMemo, useState } from "react";
import type { ReportKind } from "@mindguide/contracts";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  FileText,
  Shield,
  User,
} from "lucide-react";
import {
  displayPhaseLabel,
  displaySessionStatus,
} from "@/lib/learning/display-labels";
import { AdminPagination, AdminStat } from "./admin-shared";
import { paginateSlice, statusBadgeClass } from "./admin-utils";
import {
  buildReportExecutiveSummary,
  buildReportSummaryMetrics,
  finiteNumber,
  formatMisconceptionLabel,
  formatReportDate,
  formatReportScore,
  resolveProgressAverageScore,
  scoreBadgeClass,
  sortReportRows,
  type ReportAppliedFilters,
  type ReportSortState,
} from "./report-presentation";

const PAGE_SIZE = 15;

/** Props for {@link ReportExecutiveSummary}. */
export interface ReportExecutiveSummaryProps {
  /** Active report category used to tailor the executive summary. */
  kind: ReportKind;
  /** Report rows summarized by the executive narrative. */
  rows: ReadonlyArray<Record<string, unknown>>;
  /** Optional applied filters providing reporting period and scope context. */
  filters?: ReportAppliedFilters;
  /** Adjusts border/background contrast when rendered inside the print sheet. */
  printable?: boolean;
}

/**
 * Renders an auto-generated, plain-language Executive Summary card above KPI metrics
 * so leadership (e.g., Dean / Department Chair) can scan attainment and key highlights at a glance.
 *
 * @param props - See {@link ReportExecutiveSummaryProps}.
 * @returns The executive summary callout section, or `null` when there are no rows.
 */
export function ReportExecutiveSummary({
  kind,
  rows,
  filters,
  printable = false,
}: ReportExecutiveSummaryProps) {
  const summary = useMemo(
    () => buildReportExecutiveSummary(kind, rows, { filters }),
    [kind, rows, filters],
  );

  if (!summary) return null;

  return (
    <section
      aria-label="Executive Summary"
      className={`report-executive-summary mt-5 rounded-2xl border p-5 shadow-sm ${
        printable
          ? "border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/80 print:border-slate-300 print:bg-slate-50 print:shadow-none"
          : "border-indigo-200/70 bg-gradient-to-br from-indigo-50/60 via-white to-white dark:border-indigo-500/20 dark:from-indigo-950/30 dark:via-slate-900/80 dark:to-slate-900/80"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-white">
            <FileText aria-hidden="true" className="h-3.5 w-3.5" />
          </span>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-indigo-600 dark:text-indigo-400">
              Executive Summary
            </p>
            <h2 className="text-sm font-bold text-slate-950 dark:text-white">
              {summary.headline}
            </h2>
          </div>
        </div>
      </div>

      <p className="mt-3 text-sm leading-6 text-slate-700 dark:text-slate-200">
        {summary.narrative}
      </p>

      {summary.highlights.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {summary.highlights.map((item) => (
            <span
              key={item}
              className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {item}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

/** Props for {@link ReportSummaryStrip}. */
export interface ReportSummaryStripProps {
  /** Active report category used to derive tailored KPI cards. */
  kind: ReportKind;
  /** Filtered report rows summarized across the strip. */
  rows: ReadonlyArray<Record<string, unknown>>;
}

/**
 * Renders a 4-card KPI summary strip tailored to the active report type.
 *
 * @param props - See {@link ReportSummaryStripProps}.
 * @returns Responsive grid of {@link AdminStat} cards, or `null` when empty.
 */
export function ReportSummaryStrip({ kind, rows }: ReportSummaryStripProps) {
  const metrics = useMemo(() => buildReportSummaryMetrics(kind, rows), [kind, rows]);

  if (!rows.length) return null;

  return (
    <section
      aria-label="Report summary metrics"
      className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4 print:grid-cols-4 print:gap-2.5"
    >
      {metrics.map((metric) => (
        <div key={metric.id} className="report-summary-card">
          <AdminStat
            label={metric.label}
            value={metric.value}
            helperText={metric.helperText}
            Icon={metric.Icon}
            iconClassName={metric.iconClassName}
          />
        </div>
      ))}
    </section>
  );
}

interface ReportColumnDef {
  readonly id: string;
  readonly label: string;
  readonly sortKey?: string;
  readonly align?: "left" | "right";
  readonly cellClassName?: string;
  readonly render: (row: Record<string, unknown>) => ReactNode;
}

function LearnerCell({
  value,
  pseudonymized,
}: {
  value: unknown;
  pseudonymized: boolean;
}) {
  const label = typeof value === "string" && value.trim() ? value.trim() : "Learner";
  const isAnon = pseudonymized || /^Learner-[a-f0-9]{6,}$/i.test(label);
  return (
    <div className="flex items-center gap-2 whitespace-nowrap font-semibold text-slate-900 dark:text-slate-100">
      <span
        aria-hidden="true"
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
          isAnon
            ? "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
            : "bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300"
        }`}
      >
        {isAnon ? <Shield className="h-3.5 w-3.5" /> : <User className="h-3.5 w-3.5" />}
      </span>
      <span className={isAnon ? "font-mono text-xs text-slate-700 dark:text-slate-300" : ""}>
        {label}
      </span>
    </div>
  );
}

function SubjectTopicCell({ row }: { row: Record<string, unknown> }) {
  const subject = typeof row.subject === "string" && row.subject.trim() ? row.subject.trim() : "—";
  const topic = typeof row.topic === "string" && row.topic.trim() ? row.topic.trim() : "—";
  const difficulty = typeof row.difficulty === "string" && row.difficulty.trim() ? row.difficulty.trim() : null;

  return (
    <div className="min-w-44">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-semibold text-slate-900 dark:text-slate-100">{topic}</span>
        {difficulty && (
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {difficulty}
          </span>
        )}
      </div>
      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subject}</p>
    </div>
  );
}

function ScorePill({
  score,
  max = 100,
  showBar = false,
}: {
  score: number | null;
  max?: number;
  showBar?: boolean;
}) {
  const formatted = formatReportScore(score);
  const percent =
    score !== null && max > 0 ? Math.min(100, Math.max(0, Math.round((score / max) * 100))) : 0;

  return (
    <div className="flex items-center gap-2.5 whitespace-nowrap">
      <span
        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${scoreBadgeClass(score, max)}`}
      >
        {score !== null ? `${formatted}/${max}` : "—"}
      </span>
      {showBar && score !== null && (
        <div
          aria-hidden="true"
          className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-slate-200 sm:block dark:bg-slate-800"
        >
          <div
            className="h-full rounded-full bg-indigo-600 dark:bg-indigo-400"
            style={{ width: `${percent}%` }}
          />
        </div>
      )}
    </div>
  );
}

function StatusPill({ status }: { status: unknown }) {
  const raw = typeof status === "string" ? status : null;
  return (
    <span
      className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClass(raw ?? undefined)}`}
    >
      {displaySessionStatus(raw)}
    </span>
  );
}

function buildColumns(
  kind: ReportKind,
  rows: ReadonlyArray<Record<string, unknown>>,
  pseudonymized: boolean,
): ReportColumnDef[] {
  if (kind === "learning_progress") {
    const hasPractice = rows.some((row) => (finiteNumber(row.practiceSessions) ?? 0) > 0);
    const hasReviewData = rows.some(
      (row) =>
        finiteNumber(row.reviewedSessions) !== null ||
        finiteNumber(row.returnedSessions) !== null ||
        finiteNumber(row.awaitingReviewSessions) !== null,
    );
    const hasDates = rows.some((row) => Boolean(row.lastSubmittedAt));

    const columns: ReportColumnDef[] = [
      {
        id: "learner",
        label: "Learner",
        sortKey: "learner",
        cellClassName: "whitespace-nowrap",
        render: (row) => <LearnerCell value={row.learner} pseudonymized={pseudonymized} />,
      },
      {
        id: "sessionsCompleted",
        label: "Completed Sessions",
        sortKey: "sessionsCompleted",
        align: "right",
        cellClassName: "whitespace-nowrap font-semibold text-slate-900 dark:text-slate-100",
        render: (row) =>
          finiteNumber(row.sessionsCompleted) ?? finiteNumber(row.completed) ?? 0,
      },
      {
        id: "averageFormativeScore",
        label: "Formative Avg Score",
        sortKey: "averageFormativeScore",
        cellClassName: "whitespace-nowrap",
        render: (row) => (
          <ScorePill score={resolveProgressAverageScore(row)} max={100} showBar />
        ),
      },
    ];

    if (hasReviewData) {
      columns.push({
        id: "reviewStatus",
        label: "Review Status",
        sortKey: "awaitingReviewSessions",
        cellClassName: "whitespace-nowrap",
        render: (row) => {
          const reviewed = finiteNumber(row.reviewedSessions) ?? 0;
          const awaiting = finiteNumber(row.awaitingReviewSessions) ?? 0;
          const returned = finiteNumber(row.returnedSessions) ?? 0;
          return (
            <div className="flex flex-wrap items-center gap-1.5">
              {reviewed > 0 && (
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30">
                  {reviewed} reviewed
                </span>
              )}
              {awaiting > 0 && (
                <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700 ring-1 ring-amber-600/20 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30">
                  {awaiting} awaiting
                </span>
              )}
              {returned > 0 && (
                <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 ring-1 ring-indigo-600/20 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-500/30">
                  {returned} returned
                </span>
              )}
              {reviewed === 0 && awaiting === 0 && returned === 0 && (
                <span className="text-xs text-slate-400">—</span>
              )}
            </div>
          );
        },
      });
    }

    if (hasPractice) {
      columns.push({
        id: "averagePracticeScore",
        label: "Practice Avg",
        sortKey: "averagePracticeScore",
        cellClassName: "whitespace-nowrap",
        render: (row) => (
          <ScorePill score={finiteNumber(row.averagePracticeScore)} max={100} />
        ),
      });
    }

    if (hasDates) {
      columns.push({
        id: "lastSubmittedAt",
        label: "Last Submitted",
        sortKey: "lastSubmittedAt",
        cellClassName: "whitespace-nowrap text-xs text-slate-500 dark:text-slate-400",
        render: (row) => formatReportDate(row.lastSubmittedAt),
      });
    }

    return columns;
  }

  if (kind === "topic_performance") {
    const hasMastery = rows.some(
      (row) =>
        (finiteNumber(row.masteredCount) ?? 0) +
          (finiteNumber(row.developingCount) ?? 0) +
          (finiteNumber(row.remediationCount) ?? 0) >
        0,
    );

    const columns: ReportColumnDef[] = [
      {
        id: "subject",
        label: "Subject",
        sortKey: "subject",
        cellClassName: "whitespace-nowrap font-medium text-slate-700 dark:text-slate-300",
        render: (row) => (typeof row.subject === "string" && row.subject.trim() ? row.subject : "—"),
      },
      {
        id: "topic",
        label: "Topic",
        sortKey: "topic",
        cellClassName: "font-semibold text-slate-900 dark:text-slate-100",
        render: (row) => (typeof row.topic === "string" && row.topic.trim() ? row.topic : "—"),
      },
      {
        id: "sessionsCompleted",
        label: "Sessions",
        sortKey: "sessionsCompleted",
        cellClassName: "whitespace-nowrap",
        render: (row) => {
          const sessions = finiteNumber(row.sessionsCompleted) ?? 0;
          const learners = finiteNumber(row.uniqueLearners) ?? 0;
          return (
            <div>
              <span className="font-bold text-slate-900 dark:text-slate-100">{sessions}</span>
              <span className="ml-1.5 text-xs text-slate-500 dark:text-slate-400">
                ({learners} {learners === 1 ? "learner" : "learners"})
              </span>
            </div>
          );
        },
      },
      {
        id: "averageFormativeScore",
        label: "Avg Formative Score",
        sortKey: "averageFormativeScore",
        cellClassName: "whitespace-nowrap",
        render: (row) => (
          <ScorePill score={finiteNumber(row.averageFormativeScore)} max={100} showBar />
        ),
      },
      {
        id: "independenceRate",
        label: "Independence",
        sortKey: "independenceRate",
        cellClassName: "whitespace-nowrap",
        render: (row) => {
          const rate = finiteNumber(row.independenceRate);
          const avgHints = formatReportScore(row.averageHintsUsed);
          return (
            <div>
              <span
                className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${scoreBadgeClass(rate, 100)}`}
              >
                {rate !== null ? `${rate}%` : "—"}
              </span>
              <span className="ml-1.5 text-xs text-slate-500 dark:text-slate-400">
                · {avgHints} hints avg
              </span>
            </div>
          );
        },
      },
    ];

    if (hasMastery) {
      columns.push({
        id: "mastery",
        label: "Mastery Breakdown",
        cellClassName: "whitespace-nowrap",
        render: (row) => {
          const mastered = finiteNumber(row.masteredCount) ?? 0;
          const developing = finiteNumber(row.developingCount) ?? 0;
          const remediation = finiteNumber(row.remediationCount) ?? 0;
          return (
            <div className="flex flex-wrap items-center gap-1.5">
              {mastered > 0 && (
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  {mastered} mastered
                </span>
              )}
              {developing > 0 && (
                <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                  {developing} developing
                </span>
              )}
              {remediation > 0 && (
                <span className="rounded-full bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
                  {remediation} needs help
                </span>
              )}
              {mastered === 0 && developing === 0 && remediation === 0 && (
                <span className="text-xs text-slate-400">—</span>
              )}
            </div>
          );
        },
      });
    }

    columns.push({
      id: "topMisconception",
      label: "Top Misconception",
      sortKey: "topMisconception",
      render: (row) =>
        typeof row.topMisconception === "string" && row.topMisconception.trim() ? (
          <span className="inline-flex rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-600/20 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/30">
            {formatMisconceptionLabel(row.topMisconception)}
          </span>
        ) : (
          <span className="text-xs text-slate-400">None recorded</span>
        ),
    });

    return columns;
  }

  if (kind === "misconceptions") {
    const maxAffected = Math.max(
      1,
      ...rows.map((row) => finiteNumber(row.affectedSessions) ?? 0),
    );
    return [
      {
        id: "subject",
        label: "Subject",
        sortKey: "subject",
        cellClassName: "whitespace-nowrap font-medium text-slate-700 dark:text-slate-300",
        render: (row) => (typeof row.subject === "string" && row.subject.trim() ? row.subject : "—"),
      },
      {
        id: "topic",
        label: "Topic",
        sortKey: "topic",
        cellClassName: "font-semibold text-slate-900 dark:text-slate-100",
        render: (row) => (typeof row.topic === "string" && row.topic.trim() ? row.topic : "—"),
      },
      {
        id: "category",
        label: "Misconception Category",
        sortKey: "category",
        render: (row) => (
          <span className="inline-flex rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-600/20 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/30">
            {formatMisconceptionLabel(row.category)}
          </span>
        ),
      },
      {
        id: "affectedSessions",
        label: "Affected Sessions",
        sortKey: "affectedSessions",
        cellClassName: "whitespace-nowrap",
        render: (row) => {
          const count = finiteNumber(row.affectedSessions) ?? 0;
          const width = Math.min(100, Math.round((count / maxAffected) * 100));
          return (
            <div className="flex items-center gap-3">
              <span className="w-7 text-right font-bold text-slate-900 dark:text-slate-100">
                {count}
              </span>
              <div
                aria-hidden="true"
                className="h-2 w-24 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
              >
                <div
                  className="h-full rounded-full bg-rose-500 dark:bg-rose-400"
                  style={{ width: `${width}%` }}
                />
              </div>
            </div>
          );
        },
      },
    ];
  }

  if (kind === "scorecards") {
    return [
      {
        id: "learner",
        label: "Learner",
        sortKey: "learner",
        cellClassName: "whitespace-nowrap",
        render: (row) => <LearnerCell value={row.learner} pseudonymized={pseudonymized} />,
      },
      {
        id: "subjectTopic",
        label: "Subject & Topic",
        sortKey: "topic",
        render: (row) => <SubjectTopicCell row={row} />,
      },
      {
        id: "score",
        label: "Total Score",
        sortKey: "score",
        cellClassName: "whitespace-nowrap",
        render: (row) => <ScorePill score={finiteNumber(row.score)} max={100} />,
      },
      {
        id: "accuracy",
        label: "Accuracy",
        sortKey: "accuracy",
        cellClassName: "whitespace-nowrap",
        render: (row) => <ScorePill score={finiteNumber(row.accuracy)} max={25} />,
      },
      {
        id: "logicalValidity",
        label: "Logical Validity",
        sortKey: "logicalValidity",
        cellClassName: "whitespace-nowrap",
        render: (row) => <ScorePill score={finiteNumber(row.logicalValidity)} max={25} />,
      },
      {
        id: "methodSelection",
        label: "Method Selection",
        sortKey: "methodSelection",
        cellClassName: "whitespace-nowrap",
        render: (row) => <ScorePill score={finiteNumber(row.methodSelection)} max={25} />,
      },
      {
        id: "explanationQuality",
        label: "Explanation",
        sortKey: "explanationQuality",
        cellClassName: "whitespace-nowrap",
        render: (row) => <ScorePill score={finiteNumber(row.explanationQuality)} max={25} />,
      },
      {
        id: "status",
        label: "Status",
        sortKey: "status",
        cellClassName: "whitespace-nowrap",
        render: (row) => <StatusPill status={row.status} />,
      },
      {
        id: "submittedAt",
        label: "Submitted",
        sortKey: "submittedAt",
        cellClassName: "whitespace-nowrap text-xs text-slate-500 dark:text-slate-400",
        render: (row) => formatReportDate(row.submittedAt),
      },
    ];
  }

  if (kind === "usage") {
    const hasFallbacks = rows.some((row) => (finiteNumber(row.aiFallbackEvents) ?? 0) > 0);
    const columns: ReportColumnDef[] = [
      {
        id: "learner",
        label: "Learner",
        sortKey: "learner",
        cellClassName: "whitespace-nowrap",
        render: (row) => <LearnerCell value={row.learner} pseudonymized={pseudonymized} />,
      },
      {
        id: "subjectTopic",
        label: "Subject & Topic",
        sortKey: "topic",
        render: (row) => <SubjectTopicCell row={row} />,
      },
      {
        id: "status",
        label: "Status",
        sortKey: "status",
        cellClassName: "whitespace-nowrap",
        render: (row) => <StatusPill status={row.status} />,
      },
      {
        id: "responses",
        label: "Responses",
        sortKey: "responses",
        align: "right",
        cellClassName: "whitespace-nowrap font-semibold text-slate-900 dark:text-slate-100",
        render: (row) => finiteNumber(row.responses) ?? 0,
      },
      {
        id: "supportRequests",
        label: "Hints Used",
        sortKey: "supportRequests",
        align: "right",
        cellClassName: "whitespace-nowrap font-semibold text-slate-900 dark:text-slate-100",
        render: (row) => finiteNumber(row.supportRequests) ?? 0,
      },
      {
        id: "assistedFollowUp",
        label: "Follow-Up",
        sortKey: "assistedFollowUp",
        cellClassName: "whitespace-nowrap",
        render: (row) =>
          row.assistedFollowUp ? (
            <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
              Follow-up
            </span>
          ) : (
            <span className="text-xs text-slate-400">Standard</span>
          ),
      },
    ];

    if (hasFallbacks) {
      columns.push({
        id: "aiFallbackEvents",
        label: "AI Fallbacks",
        sortKey: "aiFallbackEvents",
        align: "right",
        cellClassName: "whitespace-nowrap font-semibold text-amber-700 dark:text-amber-300",
        render: (row) => finiteNumber(row.aiFallbackEvents) ?? 0,
      });
    }

    columns.push({
      id: "createdAt",
      label: "Created",
      sortKey: "createdAt",
      cellClassName: "whitespace-nowrap text-xs text-slate-500 dark:text-slate-400",
      render: (row) => formatReportDate(row.createdAt),
    });

    return columns;
  }

  return [
    {
      id: "learner",
      label: "Learner",
      sortKey: "learner",
      cellClassName: "whitespace-nowrap",
      render: (row) => <LearnerCell value={row.learner} pseudonymized={pseudonymized} />,
    },
    {
      id: "subjectTopic",
      label: "Subject & Topic",
      sortKey: "topic",
      render: (row) => <SubjectTopicCell row={row} />,
    },
    {
      id: "status",
      label: "Status",
      sortKey: "status",
      cellClassName: "whitespace-nowrap",
      render: (row) => <StatusPill status={row.status} />,
    },
    {
      id: "currentPhase",
      label: "Current Stage",
      sortKey: "currentPhase",
      cellClassName: "whitespace-nowrap text-xs font-medium text-slate-700 dark:text-slate-200",
      render: (row) =>
        typeof row.currentPhase === "string" && row.currentPhase.trim()
          ? displayPhaseLabel(row.currentPhase)
          : "—",
    },
    {
      id: "createdAt",
      label: "Created",
      sortKey: "createdAt",
      cellClassName: "whitespace-nowrap text-xs text-slate-500 dark:text-slate-400",
      render: (row) => formatReportDate(row.createdAt),
    },
    {
      id: "submittedAt",
      label: "Submitted",
      sortKey: "submittedAt",
      cellClassName: "whitespace-nowrap text-xs text-slate-500 dark:text-slate-400",
      render: (row) => formatReportDate(row.submittedAt),
    },
    {
      id: "reviewedAt",
      label: "Reviewed",
      sortKey: "reviewedAt",
      cellClassName: "whitespace-nowrap text-xs text-slate-500 dark:text-slate-400",
      render: (row) => formatReportDate(row.reviewedAt),
    },
  ];
}

function SortIcon({
  columnKey,
  sort,
}: {
  columnKey: string;
  sort: ReportSortState | null;
}) {
  if (sort?.key !== columnKey) {
    return <ArrowUpDown aria-hidden="true" className="h-3.5 w-3.5 opacity-50" />;
  }
  return sort.direction === "asc" ? (
    <ArrowUp aria-hidden="true" className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
  ) : (
    <ArrowDown aria-hidden="true" className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
  );
}

/** Props for {@link ReportDataTable}. */
export interface ReportDataTableProps {
  /** Active report category controlling columns and formatting. */
  kind: ReportKind;
  /** Filtered report rows to render. */
  rows: ReadonlyArray<Record<string, unknown>>;
  /** Whether the active dataset is pseudonymized (`Learner-<hash>`). */
  pseudonymized?: boolean;
  /** Renders all rows without interactive sort controls or pagination when `true`. */
  printable?: boolean;
  /** Custom empty-state title when no rows are shown. */
  emptyTitle?: string;
  /** Custom empty-state guidance message. */
  emptyMessage?: string;
  /** Optional primary call-to-action button rendered inside the empty state. */
  emptyAction?: ReactNode;
}

/**
 * Renders a formatted, sortable, paginated report table tailored to each {@link ReportKind},
 * replacing raw key-value dumps with readable headings, status pills, score indicators, and
 * non-wrapping learner/header cells.
 *
 * @param props - See {@link ReportDataTableProps}.
 * @returns Formatted table card or empty-state notice.
 */
export function ReportDataTable({
  kind,
  rows,
  pseudonymized = false,
  printable = false,
  emptyTitle = "No report preview loaded",
  emptyMessage = "Click Preview Report above to view results.",
  emptyAction,
}: ReportDataTableProps) {
  const [sort, setSort] = useState<ReportSortState | null>(null);
  const [page, setPage] = useState(1);

  const columns = useMemo(
    () => buildColumns(kind, rows, pseudonymized),
    [kind, rows, pseudonymized],
  );

  const sortedRows = useMemo(
    () => (printable ? [...rows] : sortReportRows(rows, sort)),
    [printable, rows, sort],
  );

  const pagination = useMemo(
    () =>
      printable
        ? {
            items: sortedRows,
            page: 1,
            totalPages: 1,
            totalItems: sortedRows.length,
            startIndex: sortedRows.length ? 1 : 0,
            endIndex: sortedRows.length,
          }
        : paginateSlice(sortedRows, page, PAGE_SIZE),
    [printable, sortedRows, page],
  );

  function toggleSort(columnKey: string) {
    setPage(1);
    setSort((prev) => {
      if (prev?.key !== columnKey) {
        return { key: columnKey, direction: "asc" };
      }
      if (prev.direction === "asc") {
        return { key: columnKey, direction: "desc" };
      }
      return null;
    });
  }

  if (!rows.length) {
    return (
      <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-10 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900/80">
        <p className="text-base font-bold text-slate-900 dark:text-white">{emptyTitle}</p>
        <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-500 dark:text-slate-400">
          {emptyMessage}
        </p>
        {emptyAction && <div className="mt-4 flex justify-center">{emptyAction}</div>}
      </div>
    );
  }

  return (
    <div className="mt-5">
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900/80 print:overflow-visible print:rounded-lg print:shadow-none">
        <div
          role="region"
          aria-label="Report results table (scroll horizontally)"
          tabIndex={0}
          className="table-scroll max-w-full overflow-x-auto focus-visible:outline-2 focus-visible:outline-indigo-500"
        >
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase tracking-wider text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
              <tr>
                {columns.map((column) => {
                  const sortKey = column.sortKey;
                  const ariaSort =
                    !printable && sortKey && sort?.key === sortKey
                      ? sort.direction === "asc"
                        ? "ascending"
                        : "descending"
                      : undefined;

                  return (
                    <th
                      key={column.id}
                      aria-sort={ariaSort}
                      className={`whitespace-nowrap px-4 py-3.5 ${
                        column.align === "right" ? "text-right" : "text-left"
                      }`}
                    >
                      {!printable && sortKey ? (
                        <button
                          type="button"
                          onClick={() => toggleSort(sortKey)}
                          className={`inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-slate-700 transition hover:text-indigo-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-slate-300 dark:hover:text-indigo-400 ${
                            column.align === "right" ? "ml-auto" : ""
                          }`}
                        >
                          <span>{column.label}</span>
                          <SortIcon columnKey={sortKey} sort={sort} />
                        </button>
                      ) : (
                        column.label
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm dark:divide-slate-800">
              {pagination.items.map((row, index) => (
                <tr
                  key={
                    typeof row.sessionId === "string" && row.sessionId
                      ? row.sessionId
                      : typeof row.learner === "string"
                        ? `${row.learner}-${index}`
                        : index
                  }
                  className="transition hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                >
                  {columns.map((column) => (
                    <td
                      key={column.id}
                      className={`px-4 py-3.5 align-middle text-slate-700 dark:text-slate-200 ${
                        column.align === "right" ? "text-right" : "text-left"
                      } ${column.cellClassName ?? ""}`.trim()}
                    >
                      {column.render(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {!printable && (
        <AdminPagination
          page={pagination.page}
          pageSize={PAGE_SIZE}
          totalItems={pagination.totalItems}
          onPageChange={setPage}
          itemLabel="rows"
        />
      )}

      {(kind === "learning_progress" || kind === "topic_performance" || kind === "scorecards") && (
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
          Scores reflect formative rubric indicators (structured-rubric-v3) and are not official
          course grades.
        </p>
      )}
    </div>
  );
}
