"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { collection, getDocs, query, where } from "firebase/firestore";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import { VALIDATED_SUBJECTS, VALIDATED_TOPICS } from "@/data/validated-curriculum";
import { db } from "@/lib/firebase";
import { adminExportReport, adminQueryReport } from "@/lib/secure-api";
import { useAuthStore } from "@/stores/auth-store";
import type {
  ReportExportResponse,
  ReportKind,
  ReportQueryRequest,
  Subject,
} from "@mindguide/contracts";
import {
  Activity,
  BarChart3,
  BookOpen,
  BrainCircuit,
  Calendar,
  Download,
  Eye,
  Loader2,
  Printer,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { Alert } from "../ui/alert";
import { Tooltip } from "../ui/tooltip";
import { AdminShell } from "./AdminShell";
import {
  ReportDataTable,
  ReportExecutiveSummary,
  ReportSummaryStrip,
} from "./AdminReportView";
import {
  AdminFilterPill,
  AdminSearchInput,
  PageTitle,
} from "./admin-shared";
import { errorMessage } from "./admin-utils";
import {
  formatPrintReportTitle,
  formatReportDate,
  formatReportingPeriod,
  formatStudentScopeLabel,
  matchesReportSearch,
  REPORT_DATE_PRESETS,
  resolveDatePresetBounds,
  type ReportAppliedFilters,
  type ReportDatePresetId,
} from "./report-presentation";

type ReportCategoryId = "learner_performance" | "subject_topic" | "scorecards" | "system_usage";

interface ReportCategoryConfig {
  readonly id: ReportCategoryId;
  readonly title: string;
  readonly description: string;
  readonly defaultKind: ReportKind;
  readonly kinds: ReadonlyArray<ReportKind>;
  readonly Icon: LucideIcon;
}

const DEFAULT_EXPORT_REASON = "Class progress review report";

const EXPORT_REASON_CHIPS = [
  "End-of-term review report",
  "Department assessment report",
  "Capstone evaluation report",
] as const;

const REPORT_CATEGORIES: ReadonlyArray<ReportCategoryConfig> = [
  {
    id: "learner_performance",
    title: "Learner Performance Report",
    description: "Completed sessions, average formative scores, and admin review status per student.",
    defaultKind: "learning_progress",
    kinds: ["learning_progress"],
    Icon: Users,
  },
  {
    id: "subject_topic",
    title: "Subject and Topic Performance Report",
    description: "Topic-level scores, learner independence, mastery breakdown, and common mistakes.",
    defaultKind: "topic_performance",
    kinds: ["topic_performance", "misconceptions"],
    Icon: BookOpen,
  },
  {
    id: "scorecards",
    title: "Critical Thinking Scorecard Report",
    description: "Per-session accuracy, logical validity, method selection, and explanation scores.",
    defaultKind: "scorecards",
    kinds: ["scorecards"],
    Icon: BrainCircuit,
  },
  {
    id: "system_usage",
    title: "System Usage Report",
    description: "Session volume, hint usage, and activity events across the platform.",
    defaultKind: "usage",
    kinds: ["usage", "activity"],
    Icon: BarChart3,
  },
];

interface ReportStudentOption {
  readonly id: string;
  readonly displayName: string;
  readonly email: string;
}

const VALID_REPORT_KINDS = new Set<ReportKind>([
  "learning_progress",
  "topic_performance",
  "scorecards",
  "misconceptions",
  "activity",
  "usage",
]);

function isReportKind(value: string | null): value is ReportKind {
  return value !== null && VALID_REPORT_KINDS.has(value as ReportKind);
}

function formatStudentOptionLabel(
  option: ReportStudentOption,
  duplicateDisplayNames: ReadonlySet<string>,
): string {
  const name = option.displayName.trim();
  const email = option.email.trim();
  if (name) {
    if (duplicateDisplayNames.has(name.toLowerCase()) && email) {
      return `${name} (${email})`;
    }
    return name;
  }
  return email || option.id;
}

async function fetchAllReportRows(
  queryInput: Omit<ReportQueryRequest, "cursor" | "limit">,
): Promise<Record<string, unknown>[]> {
  const combined: Record<string, unknown>[] = [];
  let cursor: string | undefined;
  do {
    const result = await adminQueryReport({
      ...queryInput,
      limit: 250,
      ...(cursor ? { cursor } : {}),
    });
    combined.push(...result.rows);
    cursor = result.nextCursor ?? undefined;
  } while (cursor);
  return combined;
}

function categoryForKind(kind: ReportKind): ReportCategoryId {
  return (
    REPORT_CATEGORIES.find((category) => category.kinds.includes(kind))?.id ??
    "learner_performance"
  );
}

/**
 * Administrator report builder organized into four report categories,
 * supporting Manila date bounds, quick presets, toolbar student-name privacy toggle,
 * student/subject/topic/row filtering, KPI summaries, formatted preview, CSV download, and print export.
 */
export function SecureAdminReports() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const userProfile = useAuthStore((state) => state.userProfile);
  const initialStudentId = searchParams.get("studentId")?.trim() ?? "";
  const routeKindParam = searchParams.get("kind");
  const initialKind: ReportKind = isReportKind(routeKindParam)
    ? routeKindParam
    : initialStudentId
      ? "scorecards"
      : "learning_progress";
  const routeState = location.state as { studentName?: unknown } | null;
  const routeStudentName =
    typeof routeState?.studentName === "string" ? routeState.studentName.trim() : "";

  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState<string>("");
  const [topic, setTopic] = useState("");
  const [studentId, setStudentId] = useState(initialStudentId);
  const [studentOptions, setStudentOptions] = useState<ReportStudentOption[]>([]);
  const [learnerFilter, setLearnerFilter] = useState("");
  const [total, setTotal] = useState<number | null>(null);
  const [kind, setKind] = useState<ReportKind>(initialKind);
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [includeIdentity, setIncludeIdentity] = useState(true);
  const [previewPseudonymized, setPreviewPseudonymized] = useState(false);
  const [reason, setReason] = useState(DEFAULT_EXPORT_REASON);
  const [exportModalFormat, setExportModalFormat] = useState<"csv" | "print" | null>(null);
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reportBusy, setReportBusy] = useState(false);
  const [busyAction, setBusyAction] = useState<"preview" | "csv" | "print" | null>(null);
  const reportPending = useRef(false);
  const autoPreviewedStudentRef = useRef(false);

  const activeCategory = categoryForKind(kind);

  useEffect(() => {
    if (!db) return;
    let active = true;
    Promise.resolve(getDocs(query(collection(db, "users"), where("role", "==", "student"))))
      .then((snapshot) => {
        if (!active || !snapshot?.docs) return;
        const nextOptions: ReportStudentOption[] = snapshot.docs.map((item) => {
          const data =
            typeof item.data === "function" ? (item.data() as Record<string, unknown>) : {};
          return {
            id: item.id,
            displayName: typeof data.displayName === "string" ? data.displayName.trim() : "",
            email: typeof data.email === "string" ? data.email.trim() : "",
          };
        });
        nextOptions.sort((left, right) => {
          const leftLabel = (left.displayName || left.email || left.id).toLowerCase();
          const rightLabel = (right.displayName || right.email || right.id).toLowerCase();
          return leftLabel.localeCompare(rightLabel);
        });
        setStudentOptions(nextOptions);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!initialStudentId || autoPreviewedStudentRef.current) return;
    let cancelled = false;
    void Promise.resolve().then(async () => {
      if (cancelled || autoPreviewedStudentRef.current || reportPending.current) return;
      autoPreviewedStudentRef.current = true;
      reportPending.current = true;
      setReportBusy(true);
      setBusyAction("preview");
      setError(null);
      try {
        const combined = await fetchAllReportRows({
          kind: initialKind,
          studentId: initialStudentId,
          includeIdentity: true,
        });
        if (cancelled) return;
        setRows(combined);
        setTotal(combined.length);
        setPreviewPseudonymized(false);
      } catch (cause) {
        if (cancelled) return;
        setRows([]);
        setTotal(null);
        setError(errorMessage(cause, "Report failed."));
      } finally {
        reportPending.current = false;
        if (!cancelled) {
          setReportBusy(false);
          setBusyAction(null);
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [initialKind, initialStudentId]);

  const filters = {
    ...(from ? { from: Date.parse(`${from}T00:00:00+08:00`) } : {}),
    ...(to ? { to: Date.parse(`${to}T23:59:59.999+08:00`) } : {}),
    ...(subject ? { subject: subject as Subject } : {}),
    ...(topic.trim() ? { topic: topic.trim() } : {}),
    ...(studentId ? { studentId } : {}),
  };

  const hasActiveFilters = Boolean(from || to || subject || topic.trim() || studentId);

  const duplicateStudentNames = useMemo(() => {
    const counts = new Map<string, number>();
    for (const option of studentOptions) {
      const key = option.displayName.trim().toLowerCase();
      if (!key) continue;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return new Set(
      [...counts.entries()].filter(([, count]) => count > 1).map(([key]) => key),
    );
  }, [studentOptions]);

  const studentLabelById = useMemo(() => {
    const map = new Map<string, string>();
    for (const option of studentOptions) {
      map.set(option.id, formatStudentOptionLabel(option, duplicateStudentNames));
    }
    return map;
  }, [studentOptions, duplicateStudentNames]);

  const selectedStudentLabel = useMemo(() => {
    if (!studentId) return "";
    return studentLabelById.get(studentId) || routeStudentName || "Selected student";
  }, [studentId, studentLabelById, routeStudentName]);

  const activeDatePreset = useMemo<ReportDatePresetId | null>(() => {
    if (!from && !to) return "all";
    for (const preset of REPORT_DATE_PRESETS) {
      if (preset.id === "all") continue;
      const bounds = resolveDatePresetBounds(preset.id);
      if (bounds.from === from && bounds.to === to) {
        return preset.id;
      }
    }
    return null;
  }, [from, to]);

  const topicSuggestions = useMemo(() => {
    if (!subject) return VALIDATED_TOPICS;
    return VALIDATED_TOPICS.filter((item) => item.subject === subject);
  }, [subject]);

  const visibleRows = useMemo(
    () => rows.filter((row) => matchesReportSearch(row, learnerFilter)),
    [rows, learnerFilter],
  );

  const previewSummaryFilters = useMemo<ReportAppliedFilters>(() => {
    const base: ReportAppliedFilters = {
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
      ...(subject ? { subject } : {}),
      ...(topic.trim() ? { topic: topic.trim() } : {}),
    };
    if (!studentId) return base;
    const firstLearner =
      typeof visibleRows[0]?.learner === "string" ? visibleRows[0].learner : undefined;
    return {
      ...base,
      studentId,
      studentName: previewPseudonymized
        ? firstLearner || "Selected student (pseudonymized)"
        : selectedStudentLabel,
    };
  }, [from, to, subject, topic, studentId, previewPseudonymized, visibleRows, selectedStudentLabel]);

  function clearReport() {
    setRows([]);
    setTotal(null);
    setError(null);
  }

  function selectKind(nextKind: ReportKind) {
    clearReport();
    setLearnerFilter("");
    setKind(nextKind);
  }

  function applyDatePreset(preset: ReportDatePresetId) {
    clearReport();
    const bounds = resolveDatePresetBounds(preset);
    setFrom(bounds.from);
    setTo(bounds.to);
  }

  function handleStudentChange(nextStudentId: string) {
    clearReport();
    setStudentId(nextStudentId);
    if (searchParams.has("studentId") || searchParams.has("kind")) {
      const nextParams = new URLSearchParams(searchParams);
      if (nextStudentId) {
        nextParams.set("studentId", nextStudentId);
      } else {
        nextParams.delete("studentId");
        nextParams.delete("kind");
      }
      setSearchParams(nextParams, { replace: true });
    }
  }

  function resetAllFilters() {
    clearReport();
    setFrom("");
    setTo("");
    setSubject("");
    setTopic("");
    setStudentId("");
    setLearnerFilter("");
    if (searchParams.has("studentId") || searchParams.has("kind")) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("studentId");
      nextParams.delete("kind");
      setSearchParams(nextParams, { replace: true });
    }
  }

  async function run(identityOverride?: boolean) {
    if (reportPending.current) return;
    const effectiveIdentity = identityOverride ?? includeIdentity;
    reportPending.current = true;
    setReportBusy(true);
    setBusyAction("preview");
    setError(null);
    try {
      if (from && to && from > to) {
        throw new Error("The report start date must not follow its end date.");
      }
      const combined = await fetchAllReportRows({
        kind,
        ...filters,
        includeIdentity: effectiveIdentity,
      });
      setRows(combined);
      setTotal(combined.length);
      setPreviewPseudonymized(!effectiveIdentity);
    } catch (cause) {
      setRows([]);
      setTotal(null);
      setError(errorMessage(cause, "Report failed."));
    } finally {
      reportPending.current = false;
      setReportBusy(false);
      setBusyAction(null);
    }
  }

  function handleToolbarIdentityToggle() {
    if (reportBusy) return;
    const nextIdentity = !includeIdentity;
    setIncludeIdentity(nextIdentity);
    if (total !== null) {
      void run(nextIdentity);
    }
  }

  async function output(format: "csv" | "print") {
    if (reportPending.current) return;
    reportPending.current = true;
    setReportBusy(true);
    setBusyAction(format);
    setError(null);
    try {
      if (from && to && from > to) {
        throw new Error("The report start date must not follow its end date.");
      }
      const result = await adminExportReport({
        kind,
        ...filters,
        includeIdentity,
        exportReason: reason.trim(),
        limit: 1000,
        output: format,
      });
      setExportModalFormat(null);
      if (result.output === "csv") {
        const url = URL.createObjectURL(
          new Blob([result.csv], { type: "text/csv;charset=utf-8" }),
        );
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = result.filename;
        document.body.append(anchor);
        try {
          anchor.click();
        } finally {
          anchor.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
        }
        toast.success("Report CSV downloaded.");
      } else {
        const appliedFilters: ReportAppliedFilters = {
          ...(from ? { from } : {}),
          ...(to ? { to } : {}),
          ...(subject ? { subject } : {}),
          ...(topic.trim() ? { topic: topic.trim() } : {}),
          ...(studentId ? { studentId } : {}),
          ...(studentId && includeIdentity && selectedStudentLabel
            ? { studentName: selectedStudentLabel }
            : {}),
        };
        navigate("/admin/reports/print", {
          state: {
            report: result,
            filters: appliedFilters,
            exportReason: reason.trim(),
            preparedBy: {
              name: userProfile?.displayName?.trim() || "System Administrator",
              email: userProfile?.email?.trim() || "",
            },
          },
        });
      }
    } catch (cause) {
      const message = errorMessage(cause, "Export failed.");
      setError(message);
      toast.error(message);
    } finally {
      reportPending.current = false;
      setReportBusy(false);
      setBusyAction(null);
    }
  }

  function openExportModal(format: "csv" | "print") {
    if (from && to && from > to) {
      setError("The report start date must not follow its end date.");
      return;
    }
    setError(null);
    setExportModalFormat(format);
  }

  const searchPlaceholder =
    kind === "topic_performance" || kind === "misconceptions"
      ? "Filter by topic, subject, or misconception"
      : "Filter by student, topic, or status";

  const emptyState = useMemo(() => {
    if (total === null) {
      return {
        title: "Ready to preview",
        message: "Select filters above and click Preview Report to inspect formatted metrics and rows.",
      };
    }
    if (rows.length > 0) {
      return {
        title: "No rows match your search",
        message: "Clear or adjust the search box above to view all previewed records.",
      };
    }
    return {
      title: "No matching records found",
      message: "Try widening your date range or clearing the subject/topic filters.",
    };
  }, [total, rows.length]);

  return (
    <AdminShell active="reports">
      <PageTitle
        title="Reports and Exports"
        description="Preview class performance and export reports. Real student names are shown by default — switch to pseudonymized IDs anytime for privacy-safe sharing."
      />

      {error && (
        <Alert tone="error" className="mb-4" onDismiss={() => setError(null)}>
          {error}
        </Alert>
      )}

      <section aria-label="Report categories" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {REPORT_CATEGORIES.map(({ id, title, description, defaultKind, Icon }) => {
          const isSelected = activeCategory === id;
          return (
            <button
              key={id}
              type="button"
              disabled={reportBusy}
              aria-pressed={isSelected}
              onClick={() => {
                if (!isSelected) selectKind(defaultKind);
              }}
              className={`flex flex-col items-start rounded-2xl border p-4 text-left shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-60 ${
                isSelected
                  ? "border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-600/20 dark:border-indigo-400 dark:bg-indigo-950/40 dark:ring-indigo-400/20"
                  : "border-slate-200 bg-white hover:border-indigo-200 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900/80 dark:hover:border-slate-700 dark:hover:bg-slate-800/60"
              }`}
            >
              <span
                className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                  isSelected
                    ? "bg-indigo-600 text-white"
                    : "bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-400"
                }`}
              >
                <Icon aria-hidden="true" className="h-4.5 w-4.5" />
              </span>
              <span className="mt-3 text-sm font-bold text-slate-950 dark:text-white">
                {title}
              </span>
              <span className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-400">
                {description}
              </span>
            </button>
          );
        })}
      </section>

      {activeCategory === "subject_topic" && (
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm dark:border-slate-800 dark:bg-slate-900/80">
          <span className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
            <BookOpen aria-hidden="true" className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            Topic view:
          </span>
          <AdminFilterPill
            active={kind === "topic_performance"}
            onClick={() => selectKind("topic_performance")}
            variant="muted"
          >
            Topic performance summary
          </AdminFilterPill>
          <AdminFilterPill
            active={kind === "misconceptions"}
            onClick={() => selectKind("misconceptions")}
            variant="muted"
          >
            Common mistakes breakdown
          </AdminFilterPill>
        </div>
      )}

      {activeCategory === "system_usage" && (
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm dark:border-slate-800 dark:bg-slate-900/80">
          <span className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
            <Activity aria-hidden="true" className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            Usage view:
          </span>
          <AdminFilterPill
            active={kind === "usage"}
            onClick={() => selectKind("usage")}
            variant="muted"
          >
            Engagement & hint usage
          </AdminFilterPill>
          <AdminFilterPill
            active={kind === "activity"}
            onClick={() => selectKind("activity")}
            variant="muted"
          >
            Session activity log
          </AdminFilterPill>
        </div>
      )}

      <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/80">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
              <Calendar aria-hidden="true" className="h-3.5 w-3.5" />
              Quick range:
            </span>
            {REPORT_DATE_PRESETS.map((preset) => {
              const isPresetActive = activeDatePreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={reportBusy}
                  aria-pressed={isPresetActive}
                  onClick={() => applyDatePreset(preset.id)}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50 ${
                    isPresetActive
                      ? "border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/50 dark:text-indigo-200"
                      : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
            {hasActiveFilters && (
              <button
                type="button"
                disabled={reportBusy}
                onClick={resetAllFilters}
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <RotateCcw aria-hidden="true" className="h-3 w-3" />
                Clear filters
              </button>
            )}
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={includeIdentity}
            aria-label="Show student names"
            disabled={reportBusy}
            onClick={handleToolbarIdentityToggle}
            className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50 ${
              includeIdentity
                ? "border-indigo-200 bg-indigo-50/70 text-indigo-800 hover:bg-indigo-100/70 dark:border-indigo-500/30 dark:bg-indigo-950/40 dark:text-indigo-200"
                : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            }`}
          >
            {includeIdentity ? (
              <Eye aria-hidden="true" className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
            ) : (
              <Shield aria-hidden="true" className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            )}
            <span>{includeIdentity ? "Real student names" : "Pseudonymized IDs"}</span>
            <span
              aria-hidden="true"
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                includeIdentity ? "bg-indigo-600" : "bg-slate-300 dark:bg-slate-600"
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
                  includeIdentity ? "translate-x-4.5" : "translate-x-1"
                }`}
              />
            </span>
          </button>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-[1fr_1fr_1.1fr_1.2fr_auto] lg:items-end">
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700 dark:text-slate-300">
            <span>From Date</span>
            <input
              disabled={reportBusy}
              type="date"
              max={to || undefined}
              value={from}
              onChange={(event) => {
                clearReport();
                setFrom(event.target.value);
              }}
              className="min-h-11 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700 dark:text-slate-300">
            <span>To Date</span>
            <input
              disabled={reportBusy}
              type="date"
              min={from || undefined}
              value={to}
              onChange={(event) => {
                clearReport();
                setTo(event.target.value);
              }}
              className="min-h-11 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700 dark:text-slate-300">
            <span>Subject</span>
            <select
              disabled={reportBusy}
              aria-label="Subject filter"
              value={subject}
              onChange={(event) => {
                clearReport();
                setSubject(event.target.value);
              }}
              className="min-h-11 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-950 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="">All subjects</option>
              {VALIDATED_SUBJECTS.map((item) => (
                <option key={item.id} value={item.name}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700 dark:text-slate-300">
            <span>Student</span>
            <select
              disabled={reportBusy}
              aria-label="Student filter"
              value={studentId}
              onChange={(event) => handleStudentChange(event.target.value)}
              className="min-h-11 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-950 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="">All students</option>
              {studentId && !studentLabelById.has(studentId) && (
                <option value={studentId}>{routeStudentName || studentId}</option>
              )}
              {studentOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {formatStudentOptionLabel(option, duplicateStudentNames)}
                </option>
              ))}
            </select>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={reportBusy}
              onClick={() => void run()}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50"
            >
              {busyAction === "preview" && (
                <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
              )}
              <span>{busyAction === "preview" ? "Loading..." : "Preview Report"}</span>
            </button>

            <button
              type="button"
              aria-expanded={moreFiltersOpen}
              onClick={() => setMoreFiltersOpen((prev) => !prev)}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                topic.trim() || moreFiltersOpen
                  ? "border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/40 dark:text-indigo-200"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              }`}
            >
              <SlidersHorizontal aria-hidden="true" className="h-3.5 w-3.5" />
              <span>{topic.trim() ? "Topic (1)" : "More"}</span>
            </button>

            <Tooltip label="Export CSV">
              <button
                type="button"
                disabled={reportBusy}
                onClick={() => openExportModal("csv")}
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-sm transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                aria-label="Export CSV"
              >
                {busyAction === "csv" ? (
                  <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                ) : (
                  <Download aria-hidden="true" className="h-5 w-5" />
                )}
              </button>
            </Tooltip>

            <Tooltip label="Print or Save as PDF">
              <button
                type="button"
                disabled={reportBusy}
                onClick={() => openExportModal("print")}
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-sm transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                aria-label="Open print report"
              >
                {busyAction === "print" ? (
                  <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                ) : (
                  <Printer aria-hidden="true" className="h-5 w-5" />
                )}
              </button>
            </Tooltip>
          </div>
        </div>

        {moreFiltersOpen && (
          <div className="mt-4 grid gap-3 border-t border-slate-200 pt-4 sm:grid-cols-2 dark:border-slate-800">
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700 dark:text-slate-300">
              <span>Exact topic (optional)</span>
              <input
                disabled={reportBusy}
                list="admin-report-topics"
                value={topic}
                onChange={(event) => {
                  clearReport();
                  setTopic(event.target.value);
                }}
                placeholder="Filter by topic name"
                className="min-h-11 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </label>
          </div>
        )}

        <datalist id="admin-report-topics">
          {topicSuggestions.map((item) => (
            <option key={item.id} value={item.name} />
          ))}
        </datalist>

        {total !== null && (
          <div className="mt-4 flex flex-col gap-3 border-t border-slate-200 pt-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
            <AdminSearchInput
              value={learnerFilter}
              onChange={setLearnerFilter}
              placeholder={searchPlaceholder}
              ariaLabel="Filter previewed rows"
              clearAriaLabel="Clear report filter"
              className="sm:max-w-sm"
            />
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Showing {visibleRows.length} of {total} rows
              {learnerFilter.trim() ? ` matching "${learnerFilter.trim()}"` : ""}.
            </p>
          </div>
        )}
      </div>

      {total !== null && visibleRows.length > 0 && (
        <>
          <ReportExecutiveSummary
            kind={kind}
            rows={visibleRows}
            filters={previewSummaryFilters}
          />
          <ReportSummaryStrip kind={kind} rows={visibleRows} />
        </>
      )}

      <ReportDataTable
        key={`${kind}-${previewPseudonymized ? "anon" : "id"}-${total ?? "empty"}`}
        kind={kind}
        rows={visibleRows}
        pseudonymized={previewPseudonymized}
        emptyTitle={emptyState.title}
        emptyMessage={emptyState.message}
      />

      {/* Export / Print Options Modal */}
      <DialogPrimitive.Root
        open={Boolean(exportModalFormat)}
        onOpenChange={(open) => {
          if (reportBusy && !open) return;
          if (!open) setExportModalFormat(null);
        }}
      >
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50" />
          <DialogPrimitive.Content className="fixed top-1/2 left-1/2 z-50 w-[min(30rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-slate-200 bg-white p-6 text-slate-950 shadow-xl dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100">
            <div className="flex items-start justify-between gap-3">
              <div>
                <DialogPrimitive.Title className="text-lg font-bold text-slate-950 dark:text-white">
                  {exportModalFormat === "csv" ? "Export CSV Report" : "Print / Save as PDF"}
                </DialogPrimitive.Title>
                <DialogPrimitive.Description className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Choose privacy options and confirm why this report is being exported.
                </DialogPrimitive.Description>
              </div>
              <DialogPrimitive.Close asChild>
                <button
                  type="button"
                  aria-label="Close export options"
                  disabled={reportBusy}
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                >
                  <X aria-hidden="true" className="h-4 w-4" />
                </button>
              </DialogPrimitive.Close>
            </div>

            <div className="mt-5 space-y-4">
              <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-sm font-semibold text-slate-800 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-200">
                <input
                  disabled={reportBusy}
                  type="checkbox"
                  checked={includeIdentity}
                  onChange={(event) => {
                    clearReport();
                    setIncludeIdentity(event.target.checked);
                  }}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>
                  <span className="block">Include student names (Identity)</span>
                  <span className="mt-0.5 block text-xs font-normal text-slate-500 dark:text-slate-400">
                    Uncheck to replace student names with anonymous IDs for external sharing.
                  </span>
                </span>
              </label>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Reason for export (minimum 8 characters · {reason.trim().length}/8)
                  <input
                    disabled={reportBusy}
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    placeholder="Brief reason for exporting this report"
                    className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </label>

                <div className="flex flex-wrap gap-1.5">
                  {EXPORT_REASON_CHIPS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setReason(chip)}
                      className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition ${
                        reason === chip
                          ? "border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/50 dark:text-indigo-200"
                          : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      }`}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <DialogPrimitive.Close asChild>
                <button
                  type="button"
                  disabled={reportBusy}
                  className="min-h-11 rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
              </DialogPrimitive.Close>
              <button
                type="button"
                disabled={reportBusy || reason.trim().length < 8}
                onClick={() => {
                  if (exportModalFormat) void output(exportModalFormat);
                }}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50"
              >
                {reportBusy && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
                <span>
                  {exportModalFormat === "csv" ? "Download CSV" : "Open Print View"}
                </span>
              </button>
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </AdminShell>
  );
}

/**
 * Audited print-ready view for generated administrator reports.
 */
export function SecureAdminReportPrint() {
  const location = useLocation();
  const userProfile = useAuthStore((state) => state.userProfile);
  const state = location.state as {
    report?: ReportExportResponse;
    filters?: ReportAppliedFilters;
    exportReason?: string;
    preparedBy?: { name?: string; email?: string };
  } | null;
  const report = state?.report;
  const appliedFilters = state?.filters;
  const exportReason = state?.exportReason?.trim() || "Academic performance review";
  const preparedByName =
    state?.preparedBy?.name?.trim() ||
    userProfile?.displayName?.trim() ||
    "System Administrator";
  const preparedByEmail =
    state?.preparedBy?.email?.trim() ||
    userProfile?.email?.trim() ||
    "";

  if (!report || report.output !== "print") {
    return (
      <AdminShell active="reports">
        <Alert tone="error">
          This protected print view has no prepared report. Return to Reports and generate one.
        </Alert>
        <Link
          to="/admin/reports"
          className="mt-5 inline-flex min-h-11 items-center rounded-xl bg-indigo-600 px-4 py-2.5 font-bold text-white shadow-sm transition hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          Return to reports
        </Link>
      </AdminShell>
    );
  }

  const firstRowLearner =
    typeof report.rows[0]?.learner === "string" ? report.rows[0].learner : undefined;
  const studentScopeLabel = formatStudentScopeLabel(
    appliedFilters,
    report.pseudonymized,
    firstRowLearner,
  );
  const summaryFilters = appliedFilters?.studentId
    ? { ...appliedFilters, studentName: studentScopeLabel }
    : appliedFilters;

  return (
    <AdminShell active="reports">
      <div className="print-report">
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row print:hidden">
          <Link
            to="/admin/reports"
            className="inline-flex min-h-11 items-center rounded-xl border border-slate-200 bg-white px-4 py-2 font-bold text-slate-700 shadow-sm transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            Back
          </Link>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 font-bold text-white shadow-sm transition hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <Printer aria-hidden="true" className="h-4 w-4" />
            Print / Save as PDF
          </button>
        </div>

        <header className="report-letterhead mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900/80 print:mt-0 print:rounded-none print:border-0 print:border-b-2 print:border-slate-900 print:p-0 print:pb-5 print:shadow-none">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <img
                src="/mindguide-logo.png"
                alt=""
                aria-hidden="true"
                className="h-12 w-12 shrink-0 rounded-xl border border-slate-200 bg-white object-contain p-1 shadow-xs"
              />
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.12em] text-indigo-600 dark:text-indigo-400">
                  MINDGUIDE · Academic Performance & Analytics Report
                </p>
                <h1 className="mt-1 text-2xl font-bold text-slate-950 sm:text-3xl dark:text-white">
                  {formatPrintReportTitle(report.kind)}
                </h1>
              </div>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
                report.pseudonymized
                  ? "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  : "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
              }`}
            >
              {report.pseudonymized ? (
                <Shield aria-hidden="true" className="h-3.5 w-3.5" />
              ) : (
                <Eye aria-hidden="true" className="h-3.5 w-3.5" />
              )}
              {report.pseudonymized ? "Pseudonymized" : "Identity included"}
            </span>
          </div>

          <dl className="mt-5 grid gap-3 border-t border-slate-200 pt-4 text-xs sm:grid-cols-2 lg:grid-cols-3 dark:border-slate-800 print:grid-cols-3">
            <div>
              <dt className="font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Reporting Period
              </dt>
              <dd className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                {formatReportingPeriod(appliedFilters?.from, appliedFilters?.to)}
              </dd>
            </div>
            <div>
              <dt className="font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Student Scope
              </dt>
              <dd className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                {studentScopeLabel}
              </dd>
            </div>
            <div>
              <dt className="font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Subject Scope
              </dt>
              <dd className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                {appliedFilters?.subject || "All subjects"}
              </dd>
            </div>
            <div>
              <dt className="font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Topic Scope
              </dt>
              <dd className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                {appliedFilters?.topic || "All topics"}
              </dd>
            </div>
            <div>
              <dt className="font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Prepared By
              </dt>
              <dd className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                {preparedByName}
                {preparedByEmail && (
                  <span className="ml-1 font-normal text-slate-500 dark:text-slate-400">
                    ({preparedByEmail})
                  </span>
                )}
              </dd>
            </div>
            <div>
              <dt className="font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Purpose
              </dt>
              <dd className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                {exportReason}
              </dd>
            </div>
            <div>
              <dt className="font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Generated
              </dt>
              <dd className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                {new Date(report.generatedAt).toLocaleString()} · {report.rows.length}{" "}
                {report.rows.length === 1 ? "row" : "rows"}
              </dd>
            </div>
          </dl>
        </header>

        <ReportExecutiveSummary
          kind={report.kind}
          rows={report.rows}
          filters={summaryFilters}
          printable
        />

        <ReportSummaryStrip kind={report.kind} rows={report.rows} />

        <ReportDataTable
          kind={report.kind}
          rows={report.rows}
          pseudonymized={report.pseudonymized}
          printable
          emptyTitle="No rows in this report"
          emptyMessage="The exported report matched 0 rows."
        />

        <footer className="report-signoff mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900/80 print:rounded-none print:border-0 print:border-t print:border-slate-300 print:px-0 print:pt-6 print:shadow-none">
          <div className="grid gap-8 sm:grid-cols-2 print:grid-cols-2">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Prepared by
              </p>
              <p className="mt-6 border-b border-slate-300 pb-1 text-sm font-bold text-slate-900 dark:border-slate-700 dark:text-white">
                {preparedByName}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                System Administrator / Faculty · {formatReportDate(report.generatedAt)}
              </p>
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Noted / Reviewed by
              </p>
              <p className="mt-6 border-b border-slate-300 pb-1 text-sm font-bold text-slate-900 dark:border-slate-700 dark:text-white">
                &nbsp;
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Dean / Department Chair · Date: _______________
              </p>
            </div>
          </div>
          <p className="mt-6 border-t border-slate-100 pt-3 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
            Generated by MINDGUIDE — Formative Socratic Learning Platform
          </p>
        </footer>
      </div>
    </AdminShell>
  );
}
