import { db } from "@/lib/firebase";
import { displayPhaseLabel, displaySessionStatus } from "@/lib/learning/display-labels";
import {
  adminOverrideSessionSupport,
  adminPublishAnnouncement,
  adminReviewSession,
} from "@/lib/secure-api";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { ArrowLeft, Loader2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { collection, doc, getDoc, getDocs, orderBy, query } from "firebase/firestore";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import type { PresentableScorecardInput } from "@/lib/scorecard-presentation";
import { AdminShell } from "./admin/AdminShell";
import { PageTitle, SolutionDetails } from "./admin/admin-shared";
import { errorMessage } from "./admin/admin-utils";
import { AdminPrivacySettings } from "./AdminPrivacySettings";
import { ProblemStatementText } from "./MathText";
import { ScorecardDetails } from "./ScorecardDetails";
import { NotificationContent } from "./student/NotificationContent";
import { ProfileContent } from "./student/ProfileContent";
import { Alert } from "./ui/alert";
import { ConfirmDialog } from "./ui/confirm-dialog";
import { ListRowSkeleton } from "./ui/skeleton";

export { SecureAdminDashboard } from "./admin/AdminDashboard";
export { SecureAdminUsers } from "./admin/AdminUsers";
export { SecureAdminContent } from "./admin/AdminContentLibrary";
export { SecureAdminContentEditor } from "./admin/AdminContentEditor";
export { SecureAdminProgress, SecureAdminProgressDetail } from "./admin/AdminProgress";
export { SecureAdminReports, SecureAdminReportPrint } from "./admin/AdminReports";
export { SecureAdminMaintenance } from "./admin/AdminCohortAccess";
export { SecureAdminLogs } from "./admin/AdminLogs";

const DEFAULT_ANNOUNCEMENT_REASON = "Class announcement to active students";
const ANNOUNCEMENT_REASON_CHIPS = [
  "Schedule reminder",
  "Assignment update",
  "System maintenance notice",
] as const;

const OVERRIDE_REASON_CHIPS = [
  "Student requested review",
  "Remediation guidance",
  "Instructor follow-up support",
] as const;

/**
 * Administrator notification feed and active-student announcement broadcaster.
 */
export function SecureAdminNotifications() {
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [reason, setReason] = useState(DEFAULT_ANNOUNCEMENT_REASON);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const publishing = useRef(false);

  async function publish() {
    if (publishing.current) return;
    publishing.current = true;
    setBusy(true);
    setSuccessNotice(null);
    setErrorNotice(null);
    try {
      const response = await adminPublishAnnouncement({ title, message, reason: reason.trim() });
      setConfirmOpen(false);
      if (response.complete === false) {
        const msg = `Delivery interrupted: ${response.delivered} of ${response.total} recipients confirmed. Retry without changing the message to resume. ${response.error ?? ""}`.trim();
        setErrorNotice(msg);
        toast.error(msg);
        return;
      }
      const msg = `Announcement delivered to ${response.delivered} active students.`;
      setSuccessNotice(msg);
      toast.success(msg);
      setTitle("");
      setMessage("");
    } catch (cause) {
      setConfirmOpen(false);
      const msg = errorMessage(
        cause,
        "Announcement failed. Retry the same message to resume any confirmed delivery.",
      );
      setErrorNotice(msg);
      toast.error(msg);
    } finally {
      publishing.current = false;
      setBusy(false);
    }
  }

  return (
    <AdminShell active="notifications">
      <PageTitle
        title="Notifications & Announcements"
        description="Review updates and send announcements to all active students."
      />
      <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/80">
        <h2 className="font-bold text-slate-950 dark:text-white">Send announcement</h2>
        <div className="mt-4 grid gap-3">
          <input
            value={title}
            aria-label="Announcement title"
            onChange={(event) => setTitle(event.target.value)}
            maxLength={120}
            placeholder="Announcement title"
            className="min-h-11 rounded-xl border border-slate-200 bg-white p-3 text-base text-slate-950 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <textarea
            value={message}
            aria-label="Message for active students"
            onChange={(event) => setMessage(event.target.value)}
            maxLength={2000}
            rows={4}
            placeholder="Message for active students"
            className="rounded-xl border border-slate-200 bg-white p-3 text-base text-slate-950 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <button
            type="button"
            disabled={busy || !title.trim() || !message.trim()}
            onClick={() => {
              setReason(DEFAULT_ANNOUNCEMENT_REASON);
              setConfirmOpen(true);
            }}
            className="inline-flex min-h-11 w-fit items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 font-bold text-white shadow-sm transition hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50"
          >
            {busy && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
            <span>{busy ? "Publishing..." : "Publish to active students"}</span>
          </button>
        </div>
        {errorNotice && (
          <Alert tone="error" className="mt-4" onDismiss={() => setErrorNotice(null)}>
            {errorNotice}
          </Alert>
        )}
        {successNotice && (
          <Alert tone="success" className="mt-4" onDismiss={() => setSuccessNotice(null)}>
            {successNotice}
          </Alert>
        )}
      </div>
      <div className="mt-8">
        <NotificationContent />
      </div>

      <DialogPrimitive.Root
        open={confirmOpen}
        onOpenChange={(open) => {
          if (busy && !open) return;
          setConfirmOpen(open);
        }}
      >
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50" />
          <DialogPrimitive.Content className="fixed top-1/2 left-1/2 z-50 w-[min(30rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-slate-200 bg-white p-6 text-slate-950 shadow-xl dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100">
            <div className="flex items-start justify-between gap-3">
              <div>
                <DialogPrimitive.Title className="text-lg font-bold text-slate-950 dark:text-white">
                  Send announcement to active students?
                </DialogPrimitive.Title>
                <DialogPrimitive.Description className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  This sends &ldquo;{title.trim()}&rdquo; to all active student accounts.
                </DialogPrimitive.Description>
              </div>
              <DialogPrimitive.Close asChild>
                <button
                  type="button"
                  aria-label="Close confirmation"
                  disabled={busy}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                >
                  <X aria-hidden="true" className="h-4 w-4" />
                </button>
              </DialogPrimitive.Close>
            </div>

            <div className="mt-4 space-y-2.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Reason for announcement (minimum 8 characters · {reason.trim().length}/8)
                <input
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Brief reason for sending"
                  className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>
              <div className="flex flex-wrap gap-1.5">
                {ANNOUNCEMENT_REASON_CHIPS.map((chip) => (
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

            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <DialogPrimitive.Close asChild>
                <button
                  type="button"
                  disabled={busy}
                  className="min-h-11 rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
              </DialogPrimitive.Close>
              <button
                type="button"
                disabled={busy || reason.trim().length < 8}
                onClick={() => void publish()}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {busy && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
                <span>{busy ? "Publishing..." : "Confirm & Send"}</span>
              </button>
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </AdminShell>
  );
}

/**
 * Administrator account profile page.
 */
export function SecureAdminProfile() {
  return (
    <AdminShell active="profile">
      <ProfileContent />
    </AdminShell>
  );
}

/**
 * Administrator privacy, consent policy, and inactivity settings route.
 */
export function SecureAdminSettings() {
  return (
    <AdminShell active="settings">
      <PageTitle
        title="Settings"
        description="Manage student session timeouts and system privacy policies."
      />
      <AdminPrivacySettings />
    </AdminShell>
  );
}

interface AdminReviewSession {
  id: string;
  studentName?: string;
  subject?: string;
  topic?: string;
  status?: string;
  originalQuestion?: string;
  scorecard?: PresentableScorecardInput;
  releasedSolution?: {
    method?: string;
    steps?: ReadonlyArray<string>;
    answer?: string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

interface AdminReviewResponse {
  id: string;
  phase?: string;
  response?: { plainText?: string };
  evaluation?: { evidenceSummary?: string };
  [key: string]: unknown;
}

/**
 * Administrator formative session review, override authorization, and return-for-follow-up screen.
 */
export function SecureAdminReview() {
  const { sessionId } = useParams();
  const navigate = useNavigate();
  const [session, setSession] = useState<AdminReviewSession | null>(null);
  const [responses, setResponses] = useState<AdminReviewResponse[]>([]);
  const [comment, setComment] = useState("");
  const [overrideReason, setOverrideReason] = useState("");
  const [overrideNotice, setOverrideNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reviewBusy, setReviewBusy] = useState<"reviewed" | "returned" | null>(null);
  const [overrideBusy, setOverrideBusy] = useState<
    "worked_explanation" | "full_solution" | null
  >(null);
  const [confirmReturnOpen, setConfirmReturnOpen] = useState(false);

  useEffect(() => {
    if (!db || !sessionId) return;
    Promise.all([
      getDoc(doc(db, "sessions", sessionId)),
      getDocs(
        query(collection(db, "sessions", sessionId, "responses"), orderBy("createdAt", "asc")),
      ),
    ])
      .then(([snapshot, responseSnapshot]) => {
        setSession(
          snapshot.exists() ? ({ id: snapshot.id, ...snapshot.data() } as AdminReviewSession) : null,
        );
        setResponses(
          responseSnapshot.docs.map((item) => ({ id: item.id, ...item.data() }) as AdminReviewResponse),
        );
      })
      .catch((cause) => setError(errorMessage(cause, "Session review could not be loaded.")))
      .finally(() => setLoading(false));
  }, [sessionId]);

  async function review(outcome: "reviewed" | "returned") {
    if (!sessionId || reviewBusy) return;
    setReviewBusy(outcome);
    setError(null);
    try {
      await adminReviewSession({ sessionId, outcome, comment });
      setConfirmReturnOpen(false);
      toast.success(
        outcome === "reviewed"
          ? "Session marked as reviewed."
          : "Session sent back for follow-up.",
      );
      navigate("/admin/dashboard");
    } catch (cause) {
      setConfirmReturnOpen(false);
      const msg = errorMessage(cause, "Review failed.");
      setError(msg);
      toast.error(msg);
    } finally {
      setReviewBusy(null);
    }
  }

  async function overrideSupport(level: "worked_explanation" | "full_solution") {
    if (!sessionId || overrideBusy) return;
    setOverrideBusy(level);
    setError(null);
    setOverrideNotice(null);
    try {
      await adminOverrideSessionSupport({ sessionId, level, reason: overrideReason });
      const msg = `${level === "full_solution" ? "Full solution" : "Worked explanation"} unlocked. Ask the student to refresh their session.`;
      setOverrideNotice(msg);
      toast.success(msg);
    } catch (cause) {
      const msg = errorMessage(cause, "Could not unlock solution.");
      setError(msg);
      toast.error(msg);
    } finally {
      setOverrideBusy(null);
    }
  }

  if (!sessionId) return <Navigate to="/admin/dashboard" />;
  if (loading) {
    return (
      <AdminShell active="dashboard">
        <ListRowSkeleton rows={4} label="Loading administrator data" />
      </AdminShell>
    );
  }
  if (!session) {
    return (
      <AdminShell active="dashboard">
        <Alert tone="error">{error ?? "The learner session was not found."}</Alert>
        <Link
          to="/admin/dashboard"
          className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white transition hover:bg-indigo-700"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          Back to dashboard
        </Link>
      </AdminShell>
    );
  }

  const canOverride = Boolean(session.scorecard && session.releasedSolution);

  return (
    <AdminShell active="dashboard">
      <div className="space-y-6">
        <Link
          to="/admin/dashboard"
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          Back to dashboard
        </Link>

        {error && (
          <Alert tone="error" onDismiss={() => setError(null)}>
            {error}
          </Alert>
        )}
        {overrideNotice && (
          <Alert tone="success" onDismiss={() => setOverrideNotice(null)}>
            {overrideNotice}
          </Alert>
        )}

        <PageTitle
          title={`Review: ${session.studentName ?? "Learner"}`}
          description={`${session.subject} · ${session.topic} · ${displaySessionStatus(session.status)}`}
        />

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/80">
          <h2 className="font-bold text-slate-950 dark:text-white">Problem</h2>
          <div className="mt-2 text-slate-700 dark:text-slate-300">
            <ProblemStatementText
              question={String(session.originalQuestion ?? "")}
              problemText={typeof session.originalProblemText === "string" ? session.originalProblemText : undefined}
              problemLatex={typeof session.originalProblemLatex === "string" ? session.originalProblemLatex : undefined}
            />
          </div>
          {session.scorecard && <ScorecardDetails scorecard={session.scorecard} />}
        </div>

        <div className="space-y-3">
          {responses.map((response) => (
            <div
              key={response.id}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/80"
            >
              <p className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                {response.phase
                  ? displayPhaseLabel(String(response.phase))
                  : "Reasoning checkpoint"}
              </p>
              <p className="mt-2 text-slate-800 dark:text-slate-200">
                {response.response?.plainText}
              </p>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                {response.evaluation?.evidenceSummary}
              </p>
            </div>
          ))}
        </div>

        {session.releasedSolution && <SolutionDetails solution={session.releasedSolution} />}

        {canOverride && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 dark:border-amber-900/50 dark:bg-amber-950/30">
            <h2 className="font-bold text-amber-950 dark:text-amber-200">
              Unlock Solution for Student
            </h2>
            <p className="mt-1 text-xs text-amber-900/80 dark:text-amber-200/80">
              Grant early access to the worked explanation or full solution for this session.
            </p>
            <textarea
              value={overrideReason}
              aria-label="Reason for unlocking solution"
              onChange={(event) => setOverrideReason(event.target.value)}
              rows={2}
              placeholder="Reason for unlocking (minimum 8 characters)"
              className="mt-3 w-full rounded-xl border border-amber-300 bg-white p-3 text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:border-amber-800 dark:bg-slate-900 dark:text-slate-100"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {OVERRIDE_REASON_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setOverrideReason(chip)}
                  className="rounded-full border border-amber-300 bg-white/80 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-white dark:border-amber-800 dark:bg-slate-900 dark:text-amber-200"
                >
                  {chip}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-amber-900/80 dark:text-amber-200/80">
              Minimum 8 characters required ({overrideReason.trim().length}/8).
            </p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              <button
                type="button"
                disabled={overrideBusy !== null || overrideReason.trim().length < 8}
                onClick={() => void overrideSupport("worked_explanation")}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-amber-500 bg-white px-4 py-2 font-bold text-amber-800 shadow-sm transition hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:opacity-50 dark:bg-slate-900 dark:text-amber-300"
              >
                {overrideBusy === "worked_explanation" && (
                  <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                )}
                <span>Unlock worked explanation</span>
              </button>
              <button
                type="button"
                disabled={overrideBusy !== null || overrideReason.trim().length < 8}
                onClick={() => void overrideSupport("full_solution")}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-amber-700 px-4 py-2 font-bold text-white shadow-sm transition hover:bg-amber-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:opacity-50"
              >
                {overrideBusy === "full_solution" && (
                  <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                )}
                <span>Unlock full solution</span>
              </button>
            </div>
          </div>
        )}

        {session.status === "submitted" && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/80">
            <label className="block text-sm font-bold text-slate-950 dark:text-white">
              Teacher Feedback
              <textarea
                value={comment}
                placeholder="Write constructive feedback for the student..."
                onChange={(event) => setComment(event.target.value)}
                rows={5}
                className="mt-2 w-full rounded-xl border border-slate-200 bg-white p-3 font-normal text-slate-950 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </label>
            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <button
                type="button"
                disabled={reviewBusy !== null || !comment.trim()}
                onClick={() => setConfirmReturnOpen(true)}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-amber-400 bg-white px-4 py-2.5 font-bold text-amber-800 shadow-sm transition hover:bg-amber-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:opacity-50 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-300"
              >
                Send Back for Follow-Up
              </button>
              <button
                type="button"
                disabled={reviewBusy !== null || !comment.trim()}
                onClick={() => void review("reviewed")}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 font-bold text-white shadow-sm transition hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50"
              >
                {reviewBusy === "reviewed" && (
                  <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                )}
                <span>{reviewBusy === "reviewed" ? "Saving review..." : "Mark as Reviewed"}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmReturnOpen}
        onOpenChange={setConfirmReturnOpen}
        title="Return session for follow-up?"
        description="Returning this session sends your comment back to the learner and permits them to start one linked follow-up session."
        confirmLabel="Confirm return"
        cancelLabel="Cancel"
        isLoading={reviewBusy === "returned"}
        onConfirm={() => void review("returned")}
      />
    </AdminShell>
  );
}
