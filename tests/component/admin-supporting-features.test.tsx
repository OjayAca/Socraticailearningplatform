import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router";
import {
  SecureAdminDashboard,
  SecureAdminLogs,
  SecureAdminMaintenance,
  SecureAdminNotifications,
  SecureAdminProgress,
  SecureAdminProgressDetail,
  SecureAdminReports,
  SecureAdminReview,
  SecureAdminSettings,
  SecureAdminUsers,
} from "@/app/components/SecureAdmin";

const mocks = vi.hoisted(() => ({
  getCountFromServer: vi.fn(),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  signOut: vi.fn(),
  adminDeleteUser: vi.fn(),
  adminExportReport: vi.fn(),
  adminManageUser: vi.fn(),
  adminOverrideSessionSupport: vi.fn(),
  adminPilotRoster: vi.fn(),
  adminPublishAnnouncement: vi.fn(),
  adminQueryReport: vi.fn(),
  adminReviewSession: vi.fn(),
  adminSyncEmailVerification: vi.fn(),
  adminUpsertContent: vi.fn(),
}));

vi.mock("firebase/firestore", () => ({
  collection: vi.fn((_db, ...path) => ({ path })),
  doc: vi.fn((_db, ...path) => ({ path })),
  getDoc: mocks.getDoc,
  getDocs: mocks.getDocs,
  getCountFromServer: mocks.getCountFromServer,
  startAfter: vi.fn(),
  limit: vi.fn(),
  orderBy: vi.fn(),
  query: vi.fn((value) => value),
  where: vi.fn(),
}));

vi.mock("@/lib/firebase", () => ({ db: {} }));

vi.mock("@/lib/secure-api", () => ({
  getPilotStatus: async () => ({ state: "closed", enabledTopicIds: [], admitted: false }),
  adminSetPilot: async () => ({ state: "closed", enabledTopicIds: [] }),
  adminPilotRoster: mocks.adminPilotRoster,
  adminDeleteUser: mocks.adminDeleteUser,
  adminExportReport: mocks.adminExportReport,
  adminManageUser: mocks.adminManageUser,
  adminOverrideSessionSupport: mocks.adminOverrideSessionSupport,
  adminPublishAnnouncement: mocks.adminPublishAnnouncement,
  adminQueryReport: mocks.adminQueryReport,
  adminReviewSession: mocks.adminReviewSession,
  adminSyncEmailVerification: mocks.adminSyncEmailVerification,
  adminUpsertContent: mocks.adminUpsertContent,
}));

vi.mock("@/stores/auth-store", () => ({
  useAuthStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({ signOut: mocks.signOut }),
}));

vi.mock("@/app/components/ManagedContentEditor", () => ({
  CONTENT_COLLECTIONS: ["problems", "topics", "system_settings"],
  ManagedContentEditor: ({ collectionName }: { collectionName: string }) => <p>Editor {collectionName}</p>,
}));

vi.mock("@/app/components/student/NotificationContent", () => ({
  NotificationContent: () => <p>Notification feed</p>,
}));

vi.mock("@/app/components/student/ProfileContent", () => ({
  ProfileContent: () => <p>Administrator profile</p>,
}));

vi.mock("@/app/components/ScorecardDetails", () => ({
  ScorecardDetails: ({ scorecard }: { scorecard: { total: number } }) => <p>Scorecard {scorecard.total}</p>,
}));

function snapshot(records: Array<Record<string, unknown>>) {
  return {
    size: records.length,
    docs: records.map((record) => ({
      id: record.id,
      data: () => {
        const { id: _id, ...value } = record;
        return value;
      },
    })),
  };
}

function renderRoute(element: React.ReactNode, path = "/admin/test", routePattern = path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path={routePattern} element={element} />
        <Route path="/admin/dashboard" element={<p>Administrator dashboard destination</p>} />
        <Route path="/admin/reports/print" element={<p>Prepared print destination</p>} />
        <Route path="/admin/progress" element={<p>Progress destination</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("administrator account safeguards", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.signOut.mockResolvedValue(undefined);
    mocks.adminManageUser.mockResolvedValue({});
    mocks.adminDeleteUser.mockResolvedValue({ retainedLearningRecords: 2 });
  });

  afterEach(cleanup);

  it("loads, searches, and performs an audited reversible account action", async () => {
    mocks.getDocs.mockResolvedValue(
      snapshot([
        { id: "student-1", displayName: "Student One", email: "one@example.com", role: "student", status: "active" },
        { id: "student-2", displayName: "Second Learner", email: "two@example.com", role: "student", status: "suspended" },
      ]),
    );
    renderRoute(<SecureAdminUsers />);

    await screen.findByText("Student One");
    fireEvent.change(screen.getByPlaceholderText(/Search by name, email, role, or status/i), { target: { value: "Second" } });
    expect(screen.queryByText("Student One")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Actions for Second Learner" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Reactivate Account" }));
    await waitFor(() =>
      expect(mocks.adminManageUser).toHaveBeenCalledWith({
        userId: "student-2",
        action: "activate",
        reason: "Account reactivated by educator",
      }),
    );
  });

  it("directs privileged Auth operations to system owner settings", async () => {
    mocks.getDocs.mockResolvedValue(snapshot([{ id: "student-3", displayName: "Deleted Learner", email: "deleted@example.com", role: "student", status: "deactivated" }]));
    renderRoute(<SecureAdminUsers />);
    await screen.findByText("Deleted Learner");
    fireEvent.click(screen.getByRole("button", { name: "Actions for Deleted Learner" }));
    expect(screen.queryByRole("menuitem", { name: "Suspend Account" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /delete/i })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Reactivate Account" }));
    await waitFor(()=>expect(mocks.adminManageUser).toHaveBeenCalledWith(expect.objectContaining({userId:"student-3",action:"activate"})));
    expect(screen.queryByRole("button", {name:"suspend"})).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "delete" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("For permanent account deletion or role changes, contact the system owner."));
    expect(screen.getByRole("link", { name: "system account settings" })).toHaveAttribute("target", "_blank");
    expect(mocks.adminDeleteUser).not.toHaveBeenCalled();
  });

  it("surfaces account-list failures instead of leaving a permanent spinner", async () => {
    mocks.getDocs.mockRejectedValue(new Error("Accounts are temporarily unavailable."));
    renderRoute(<SecureAdminUsers />);

    expect(await screen.findByText("Accounts are temporarily unavailable.")).toBeVisible();
  });
});

describe("administrator reports and announcements", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.signOut.mockResolvedValue(undefined);
  });

  afterEach(cleanup);

  it("previews identified report rows by default, supports toolbar privacy toggle, and opens print view", async () => {
    mocks.adminQueryReport
      .mockResolvedValueOnce({
        rows: [
          {
            learner: "Ada Lovelace",
            sessionsCompleted: 3,
            averageFormativeScore: 84,
            reviewedSessions: 2,
            returnedSessions: 0,
            awaitingReviewSessions: 1,
            excludedUncalibratedSessions: 3,
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            learner: "Learner-1c9793ea85d5",
            sessionsCompleted: 3,
            averageFormativeScore: 84,
            reviewedSessions: 2,
            returnedSessions: 0,
            awaitingReviewSessions: 1,
            excludedUncalibratedSessions: 3,
          },
        ],
      });
    mocks.adminExportReport.mockResolvedValue({
      output: "print",
      kind: "learning_progress",
      rows: [{ learner: "Learner-1c9793ea85d5", sessionsCompleted: 3, averageFormativeScore: 84 }],
      generatedAt: 1,
      pseudonymized: true,
    });
    renderRoute(<SecureAdminReports />);

    fireEvent.click(screen.getByRole("button", { name: "Preview Report" }));
    expect(await screen.findByText("Ada Lovelace")).toBeVisible();
    expect(screen.getAllByText("84/100").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Review Status").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("2 reviewed")).toBeVisible();
    expect(screen.getByText("1 awaiting")).toBeVisible();
    expect(screen.queryByText(/formal rubric calibration is pending/i)).not.toBeInTheDocument();
    expect(mocks.adminQueryReport).toHaveBeenCalledWith({ kind: "learning_progress", includeIdentity: true, limit: 250 });

    const privacySwitch = screen.getByRole("switch", { name: "Show student names" });
    expect(privacySwitch).toHaveAttribute("aria-checked", "true");
    fireEvent.click(privacySwitch);
    expect(await screen.findByText("Learner-1c9793ea85d5")).toBeVisible();
    expect(mocks.adminQueryReport).toHaveBeenLastCalledWith({ kind: "learning_progress", includeIdentity: false, limit: 250 });

    fireEvent.click(screen.getByRole("button", { name: /open print report/i }));
    expect(await screen.findByText(/Include student names \(Identity\)/i)).toBeVisible();
    expect(screen.getByText(/Reason for export \(minimum 8 characters/i)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Open Print View" }));
    expect(await screen.findByText("Prepared print destination")).toBeVisible();
  });

  it("previews Topic performance summary, Executive Summary, and Common mistakes breakdown with filtering", async () => {
    mocks.adminQueryReport
      .mockResolvedValueOnce({
        rows: [
          {
            kind: "topic_performance",
            subject: "Quantitative Methods",
            topic: "Probability",
            sessionsCompleted: 4,
            uniqueLearners: 3,
            averageFormativeScore: 86,
            averageHintsUsed: 0.5,
            independenceRate: 75,
            masteredCount: 2,
            developingCount: 2,
            remediationCount: 0,
            topMisconception: "wrong_formula",
            misconceptionRate: 25,
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          { kind: "misconceptions", subject: "Quantitative Methods", topic: "Probability", category: "wrong_formula", affectedSessions: 4 },
          { kind: "misconceptions", subject: "Discrete Mathematics", topic: "Logic", category: "invalid_logic", affectedSessions: 2 },
        ],
      });
    renderRoute(<SecureAdminReports />);

    fireEvent.click(screen.getByRole("button", { name: /Subject and Topic Performance Report/i }));
    fireEvent.click(screen.getByRole("button", { name: "Preview Report" }));

    expect(await screen.findByText("Executive Summary")).toBeVisible();
    expect(screen.getAllByText("Probability").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("86/100").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("75%")).toBeVisible();
    expect(mocks.adminQueryReport).toHaveBeenCalledWith({ kind: "topic_performance", includeIdentity: true, limit: 250 });

    fireEvent.click(screen.getByRole("button", { name: "Common mistakes breakdown" }));
    fireEvent.click(screen.getByRole("button", { name: "Preview Report" }));

    expect((await screen.findAllByText("Formula Selection Error")).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Logical Error")).toBeVisible();

    fireEvent.change(screen.getByLabelText("Filter previewed rows"), { target: { value: "Formula Selection" } });
    expect(screen.getAllByText("Formula Selection Error").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("Logical Error")).not.toBeInTheDocument();
  });

  it("requires complete announcement input, confirms audit reason in modal, and reports delivery", async () => {
    mocks.adminPublishAnnouncement.mockResolvedValue({ delivered: 4 });
    renderRoute(<SecureAdminNotifications />);

    const publish = screen.getByRole("button", { name: /publish to active students/i });
    expect(publish).toBeDisabled();
    fireEvent.change(screen.getByPlaceholderText("Announcement title"), { target: { value: "Staging notice" } });
    fireEvent.change(screen.getByPlaceholderText("Message for active students"), { target: { value: "Scheduled verification notice." } });
    expect(publish).toBeEnabled();
    fireEvent.click(publish);

    const confirmSend = await screen.findByRole("button", { name: "Confirm & Send" });
    fireEvent.click(confirmSend);

    expect(await screen.findByText(/delivered to 4 active students/i)).toBeVisible();
    expect(mocks.adminPublishAnnouncement).toHaveBeenCalledWith({
      title: "Staging notice",
      message: "Scheduled verification notice.",
      reason: "Class announcement to active students",
    });
  });
  it("keeps a partial announcement available for retry and blocks a second in-flight click", async () => {
    let resolve!: (value: unknown) => void;
    mocks.adminPublishAnnouncement.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    renderRoute(<SecureAdminNotifications />);
    fireEvent.change(screen.getByPlaceholderText("Announcement title"), { target: { value: "Notice" } });
    fireEvent.change(screen.getByPlaceholderText("Message for active students"), { target: { value: "Update" } });
    fireEvent.click(screen.getByRole("button", { name: /publish to active students/i }));
    const confirmSend = await screen.findByRole("button", { name: "Confirm & Send" });
    fireEvent.click(confirmSend);
    fireEvent.click(confirmSend);
    expect(mocks.adminPublishAnnouncement).toHaveBeenCalledTimes(1);
    resolve({ delivered: 400, total: 401, complete: false });
    expect(await screen.findByText(/400 of 401/)).toBeVisible();
    expect(screen.getByPlaceholderText("Announcement title")).toHaveValue("Notice");
    expect(screen.getByRole("button", { name: /publish to active students/i })).toBeEnabled();
  });

});

describe("administrator progress, logs, and settings recovery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.signOut.mockResolvedValue(undefined);
    mocks.adminUpsertContent.mockResolvedValue({});
  });

  afterEach(cleanup);

  it("joins learner profiles with canonical progress and filters the table", async () => {
    mocks.getDocs
      .mockResolvedValueOnce(snapshot([{ id: "student-1", displayName: "Student One", email: "one@example.com", role: "student", status: "active" }]))
      .mockResolvedValueOnce(snapshot([{ id: "student-1", sessionsCompleted: 4, averageCTScore: 81, currentStreak: 2 }]));
    renderRoute(<SecureAdminProgress />);

    const learner = await screen.findByRole("link", { name: "Student One" });
    expect(learner).toHaveAttribute("href", "/admin/progress/student-1");
    expect(screen.getByText("81/100")).toBeVisible();

    fireEvent.change(screen.getByPlaceholderText(/search learner/i), { target: { value: "missing" } });
    expect(screen.queryByText("Student One")).not.toBeInTheDocument();
  });

  it("navigates to learner progress detail when clicking anywhere on an overview row", async () => {
    mocks.getDocs
      .mockResolvedValueOnce(snapshot([{ id: "student-1", displayName: "Student One", email: "one@example.com", role: "student", status: "active" }]))
      .mockResolvedValueOnce(snapshot([{ id: "student-1", sessionsCompleted: 4, averageCTScore: 81, currentStreak: 2 }]))
      .mockResolvedValueOnce(snapshot([]));

    render(
      <MemoryRouter initialEntries={["/admin/progress"]}>
        <Routes>
          <Route path="/admin/progress" element={<SecureAdminProgress />} />
          <Route path="/admin/progress/:userId" element={<p>Learner detail destination</p>} />
        </Routes>
      </MemoryRouter>,
    );

    const emailCell = await screen.findByText("one@example.com");
    fireEvent.click(emailCell);
    expect(await screen.findByText("Learner detail destination")).toBeVisible();
  });

  it("shows progress-detail and log loading failures", async () => {
    mocks.getDoc.mockRejectedValue(new Error("Progress detail is offline."));
    mocks.getDocs.mockRejectedValue(new Error("Progress detail is offline."));
    const progressView = renderRoute(<SecureAdminProgressDetail />, "/admin/progress/student-1", "/admin/progress/:userId");
    expect(await screen.findByText("Progress detail is offline.")).toBeVisible();

    progressView.unmount();
    mocks.getDocs.mockRejectedValue(new Error("Audit logs are offline."));
    renderRoute(<SecureAdminLogs />);
    expect(screen.getByText(/Review recent admin actions, AI tutor activity, and common student learning mistakes./)).toBeVisible();
    expect(screen.queryByText(/does not call a live AI service/)).not.toBeInTheDocument();
    expect(await screen.findByText("Audit logs are offline.")).toBeVisible();
  });

  it("edits everyday privacy settings, houses advanced policies in an accordion, and labels Class Access states plainly", async () => {
    mocks.getDoc.mockResolvedValue({ exists: () => true, data: () => ({ currentConsentVersion: "notice", sessionInactivityHours: 24 }) });
    const settingsView = renderRoute(<SecureAdminSettings />);
    await screen.findByLabelText(/Student Session Timeout/i);
    fireEvent.click(screen.getByText("Advanced System Policies"));
    const editor = await screen.findByLabelText("Active Consent Policy ID");
    await waitFor(() => expect(editor).toHaveValue("notice"));
    fireEvent.change(screen.getByLabelText(/Student Session Timeout/i), { target: { value: "48" } });
    fireEvent.click(screen.getByRole("button", { name: /Save Settings/i }));
    await waitFor(() => expect(mocks.adminUpsertContent).toHaveBeenCalledWith({ collection: "system_settings", id: "privacy", value: { currentConsentVersion: "notice", sessionInactivityHours: 48, studyClosedAt: null } }));
    settingsView.unmount();
    renderRoute(<SecureAdminMaintenance />);
    expect(await screen.findByText("Pause New Sessions")).toBeVisible();
    expect(screen.getByRole("button", { name: "Save Access Settings" })).toBeVisible();
  });
  it("does not permit overwriting settings after a failed load", async () => {
    mocks.getDoc.mockRejectedValue(new Error("Settings unavailable"));
    renderRoute(<SecureAdminSettings />);
    expect(await screen.findByText("Settings unavailable")).toBeVisible();
    expect(screen.getByRole("button", { name: /Save Settings/i })).toBeDisabled();
  });
  it("shows full totals independently of the recent 50 sessions", async () => {
    mocks.getDocs.mockResolvedValueOnce(snapshot([])).mockResolvedValueOnce(snapshot(Array.from({ length: 50 }, (_, i) => ({ id: `session-${i}`, status: "submitted" })))).mockResolvedValueOnce(snapshot([]));
    mocks.getCountFromServer.mockResolvedValueOnce({ data: () => ({ count: 12 }) }).mockResolvedValueOnce({ data: () => ({ count: 123 }) }).mockResolvedValueOnce({ data: () => ({ count: 78 }) });
    renderRoute(<SecureAdminDashboard />);
    expect(await screen.findByText("123")).toBeVisible();
    expect(screen.getByText("78")).toBeVisible();
  });
  it("distinguishes an absent learner profile from a read error", async () => {
    mocks.getDoc.mockResolvedValue({ exists: () => false, data: () => undefined });
    mocks.getDocs.mockResolvedValue(snapshot([]));
    renderRoute(<SecureAdminProgressDetail />, "/admin/progress/missing", "/admin/progress/:userId");
    expect(await screen.findByText(/learner.*not found|profile.*not found/i)).toBeVisible();
  });
  it("loads older logs and clearly labels past AI issues", async () => {
    mocks.getDocs.mockResolvedValueOnce(snapshot(Array.from({ length: 100 }, (_, i) => ({ id: `audit-${i}`, action: `change-${i}` })))).mockResolvedValueOnce(snapshot([])).mockResolvedValueOnce(snapshot([{ id: "older", action: "older-change" }]));
    renderRoute(<SecureAdminLogs />);
    const older = await screen.findByRole("button", { name: "Load older logs" });
    expect(screen.getByText("Past AI Issues")).toBeVisible();
    fireEvent.click(older);
    expect(await screen.findByText(/older-change/)).toBeVisible();
  });
});

describe("administrator review safeguards", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.signOut.mockResolvedValue(undefined);
    mocks.adminReviewSession.mockResolvedValue({});
    mocks.adminOverrideSessionSupport.mockResolvedValue({});
    mocks.getDoc.mockResolvedValue({
      id: "session-1",
      exists: () => true,
      data: () => ({
        studentName: "Student One",
        subject: "Quantitative Methods",
        topic: "Probability",
        status: "submitted",
        originalQuestion: "Find the probability.",
        scorecard: { total: 80 },
        releasedSolution: { method: "Counting", steps: ["Count outcomes"], answer: "1/2" },
      }),
    });
    mocks.getDocs.mockResolvedValue(snapshot([]));
  });

  afterEach(cleanup);

  it("requires meaningful reasons and comments before privileged review actions", async () => {
    renderRoute(<SecureAdminReview />, "/admin/review/session-1", "/admin/review/:sessionId");

    await screen.findByText("Find the probability.");
    const override = screen.getByRole("button", { name: /unlock full solution/i });
    const reviewed = screen.getByRole("button", { name: /mark as reviewed/i });
    expect(override).toBeDisabled();
    expect(reviewed).toBeDisabled();

    fireEvent.change(screen.getByPlaceholderText("Reason for unlocking (minimum 8 characters)"), { target: { value: "Valid audited reason" } });
    expect(override).toBeEnabled();

    fireEvent.change(screen.getByRole("textbox", { name: /teacher feedback/i }), { target: { value: "Good reasoning evidence." } });
    expect(reviewed).toBeEnabled();
    fireEvent.click(reviewed);

    await waitFor(() =>
      expect(mocks.adminReviewSession).toHaveBeenCalledWith({
        sessionId: "session-1",
        outcome: "reviewed",
        comment: "Good reasoning evidence.",
      }),
    );
    expect(await screen.findByText("Administrator dashboard destination")).toBeVisible();
  });

  it("renders Back to dashboard navigation, admin help dialog, Return confirmation dialog, and separated override notice", async () => {
    renderRoute(<SecureAdminReview />, "/admin/review/session-1", "/admin/review/:sessionId");

    await screen.findByText("Find the probability.");
    expect(screen.getByRole("link", { name: /back to dashboard/i })).toHaveAttribute(
      "href",
      "/admin/dashboard",
    );
    expect(screen.getByRole("button", { name: "Open administrator help" })).toBeVisible();
    expect(screen.getByText(/Submitted for review/)).toBeVisible();
    expect(screen.getByText(/Minimum 8 characters required/)).toBeVisible();

    fireEvent.change(screen.getByRole("textbox", { name: /teacher feedback/i }), {
      target: { value: "Clarify your proof." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send Back for Follow-Up" }));
    expect(await screen.findByText("Return session for follow-up?")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(mocks.adminReviewSession).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Send Back for Follow-Up" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirm return" }));
    await waitFor(() =>
      expect(mocks.adminReviewSession).toHaveBeenCalledWith({
        sessionId: "session-1",
        outcome: "returned",
        comment: "Clarify your proof.",
      }),
    );
  });

  it("requires confirmation before suspending or deactivating a user account and displays 4-char audit helper", async () => {
    mocks.getDocs.mockResolvedValue(
      snapshot([
        {
          id: "student-1",
          displayName: "Student One",
          email: "one@example.com",
          role: "student",
          status: "active",
        },
      ]),
    );
    mocks.adminManageUser.mockResolvedValue({});

    renderRoute(<SecureAdminUsers />);
    await screen.findByText("Student One");

    fireEvent.click(screen.getByRole("button", { name: "Actions for Student One" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Suspend Account" }));
    expect(await screen.findByText("Suspend user account?")).toBeVisible();
    expect(screen.getByText(/Reason for action \(minimum 4 characters/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(mocks.adminManageUser).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Actions for Student One" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Suspend Account" }));
    fireEvent.click(await screen.findByRole("button", { name: "Suspend account" }));
    await waitFor(() =>
      expect(mocks.adminManageUser).toHaveBeenCalledWith({
        userId: "student-1",
        action: "suspend",
        reason: "Administrative account update",
      }),
    );
  });

  it("enforces date min/max bounds and attaches topic autocomplete datalist on SecureAdminReports", () => {
    const { container } = renderRoute(<SecureAdminReports />);
    const fromInput = screen.getByLabelText("From Date");
    const toInput = screen.getByLabelText("To Date");
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    const topicInput = screen.getByLabelText(/Exact topic/);

    fireEvent.change(fromInput, { target: { value: "2026-10-01" } });
    fireEvent.change(toInput, { target: { value: "2026-10-31" } });

    expect(fromInput).toHaveAttribute("max", "2026-10-31");
    expect(toInput).toHaveAttribute("min", "2026-10-01");
    expect(topicInput).toHaveAttribute("list", "admin-report-topics");
    expect(container.querySelectorAll("#admin-report-topics option").length).toBeGreaterThan(0);
  });

  it("filters and exports reports for a selected student without requiring date bounds", async () => {
    mocks.getDocs.mockResolvedValueOnce(
      snapshot([
        { id: "student-1", displayName: "Ada Lovelace", email: "ada@example.com", role: "student", status: "active" },
        { id: "student-2", displayName: "Grace Hopper", email: "grace@example.com", role: "student", status: "active" },
      ]),
    );
    mocks.adminQueryReport.mockResolvedValueOnce({
      rows: [
        {
          kind: "scorecards",
          sessionId: "s-1",
          learner: "Ada Lovelace",
          subject: "Quantitative Methods",
          topic: "Probability",
          score: 92,
          accuracy: 24,
          logicalValidity: 23,
          methodSelection: 23,
          explanationQuality: 22,
          status: "reviewed",
          submittedAt: "2026-10-05T10:00:00.000Z",
        },
      ],
    });
    mocks.adminExportReport.mockResolvedValueOnce({
      output: "print",
      kind: "scorecards",
      rows: [
        {
          kind: "scorecards",
          sessionId: "s-1",
          learner: "Ada Lovelace",
          subject: "Quantitative Methods",
          topic: "Probability",
          score: 92,
          status: "reviewed",
        },
      ],
      generatedAt: 1,
      pseudonymized: false,
    });

    renderRoute(<SecureAdminReports />);
    const studentSelect = await screen.findByLabelText("Student filter");
    await waitFor(() =>
      expect(screen.getByRole("option", { name: "Ada Lovelace" })).toBeInTheDocument(),
    );

    fireEvent.change(studentSelect, { target: { value: "student-1" } });
    fireEvent.click(screen.getByRole("button", { name: /Critical Thinking Scorecard Report/i }));
    fireEvent.click(screen.getByRole("button", { name: "Preview Report" }));

    expect(await screen.findByText("Individual Critical Thinking Scorecard Summary")).toBeVisible();
    expect(screen.getByText("Learner: Ada Lovelace")).toBeVisible();
    expect(mocks.adminQueryReport).toHaveBeenCalledWith({
      kind: "scorecards",
      studentId: "student-1",
      includeIdentity: true,
      limit: 250,
    });

    fireEvent.click(screen.getByRole("button", { name: /open print report/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Open Print View" }));
    await waitFor(() =>
      expect(mocks.adminExportReport).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: "scorecards",
          studentId: "student-1",
          includeIdentity: true,
          output: "print",
        }),
      ),
    );
    expect(await screen.findByText("Prepared print destination")).toBeVisible();
  });

  it("auto-previews all-time student scorecards from URL query params and links from learner detail", async () => {
    mocks.getDocs.mockResolvedValueOnce(
      snapshot([
        { id: "student-1", displayName: "Ada Lovelace", email: "ada@example.com", role: "student", status: "active" },
      ]),
    );
    mocks.adminQueryReport.mockResolvedValueOnce({
      rows: [
        {
          kind: "scorecards",
          sessionId: "s-1",
          learner: "Ada Lovelace",
          subject: "Quantitative Methods",
          topic: "Probability",
          score: 90,
          accuracy: 23,
          logicalValidity: 22,
          methodSelection: 23,
          explanationQuality: 22,
          status: "reviewed",
        },
      ],
    });

    const reportsView = renderRoute(
      <SecureAdminReports />,
      "/admin/reports?studentId=student-1&kind=scorecards",
      "/admin/reports",
    );

    await waitFor(() =>
      expect(mocks.adminQueryReport).toHaveBeenCalledWith({
        kind: "scorecards",
        studentId: "student-1",
        includeIdentity: true,
        limit: 250,
      }),
    );
    expect(screen.getByLabelText("From Date")).toHaveValue("");
    expect(screen.getByLabelText("To Date")).toHaveValue("");
    expect(screen.getByLabelText("Student filter")).toHaveValue("student-1");
    expect(await screen.findByText("Individual Critical Thinking Scorecard Summary")).toBeVisible();
    reportsView.unmount();

    mocks.getDoc
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({ displayName: "Ada Lovelace", email: "ada@example.com", role: "student", status: "active" }),
      })
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({ sessionsCompleted: 2, averageCTScore: 90 }),
      });
    mocks.getDocs.mockResolvedValueOnce(snapshot([]));

    renderRoute(
      <SecureAdminProgressDetail />,
      "/admin/progress/student-1",
      "/admin/progress/:userId",
    );

    const generateLink = await screen.findByRole("link", { name: /generate report/i });
    expect(generateLink).toHaveAttribute("href", "/admin/reports?studentId=student-1&kind=scorecards");
  });

  it("triggers bulk verification sync from User Accounts overflow menu and Class Access Student Roster", async () => {
    mocks.adminSyncEmailVerification.mockResolvedValue({
      checked: 2,
      updated: 1,
      alreadySynced: 1,
      verified: 2,
      unverified: 0,
      missingInAuth: 0,
      statuses: { "student-1": true },
    });
    mocks.getDocs
      .mockResolvedValueOnce(
        snapshot([
          { id: "student-1", displayName: "Student One", email: "one@example.com", role: "student", status: "active" },
        ]),
      )
      .mockResolvedValueOnce(
        snapshot([
          { id: "student-1", displayName: "Student One", email: "one@example.com", role: "student", status: "active", emailVerified: true },
        ]),
      );

    const usersView = renderRoute(<SecureAdminUsers />);
    await screen.findByText("Student One");
    fireEvent.click(screen.getByRole("button", { name: "More user actions" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Sync verification" }));
    expect(
      await screen.findByText("Checked 2 accounts (1 updated, 2 verified, 0 unverified)."),
    ).toBeVisible();
    expect(mocks.adminSyncEmailVerification).toHaveBeenCalledTimes(1);
    usersView.unmount();

    mocks.getDocs
      .mockResolvedValueOnce(snapshot([]))
      .mockResolvedValueOnce(
        snapshot([
          { id: "student-1", displayName: "Student One", email: "one@example.com", role: "student", status: "active" },
        ]),
      )
      .mockResolvedValueOnce(snapshot([{ id: "student-1", status: "admitted" }]))
      .mockResolvedValueOnce(
        snapshot([
          { id: "student-1", displayName: "Student One", email: "one@example.com", role: "student", status: "active", emailVerified: true },
        ]),
      )
      .mockResolvedValueOnce(snapshot([{ id: "student-1", status: "admitted" }]));

    renderRoute(<SecureAdminMaintenance />);
    fireEvent.click(await screen.findByRole("button", { name: /student roster/i }));
    await screen.findByText("Student One");
    fireEvent.click(screen.getByRole("button", { name: "Sync verification" }));
    expect(
      await screen.findByText("Synced verification for 2 accounts (1 updated, 2 verified, 0 unverified)."),
    ).toBeVisible();
    expect(mocks.adminSyncEmailVerification).toHaveBeenCalledTimes(2);
  });

  it("shows default-open class access in Student Roster and supports revoking and restoring access", async () => {
    mocks.adminPilotRoster.mockImplementation(async (_uid: string, status: string) => ({ status }));
    mocks.getDocs
      .mockResolvedValueOnce(snapshot([]))
      .mockResolvedValueOnce(
        snapshot([
          { id: "student-default", displayName: "Default Learner", email: "default@example.com", role: "student", status: "active", emailVerified: true },
          { id: "student-revoked", displayName: "Revoked Learner", email: "revoked@example.com", role: "student", status: "active", emailVerified: true },
        ]),
      )
      .mockResolvedValueOnce(snapshot([{ id: "student-revoked", status: "revoked" }]));

    renderRoute(<SecureAdminMaintenance />);
    fireEvent.click(await screen.findByRole("button", { name: /student roster/i }));

    await screen.findByText("Default Learner");
    expect(screen.getAllByText("Active (default)").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Active class access")).toBeVisible();

    const restoreDefault = screen.getByRole("button", { name: "Restore access for Default Learner" });
    const revokeDefault = screen.getByRole("button", { name: "Revoke Default Learner" });
    const restoreRevoked = screen.getByRole("button", { name: "Restore access for Revoked Learner" });
    const revokeRevoked = screen.getByRole("button", { name: "Revoke Revoked Learner" });

    expect(restoreDefault).toBeDisabled();
    expect(revokeDefault).toBeEnabled();
    expect(restoreRevoked).toBeEnabled();
    expect(revokeRevoked).toBeDisabled();

    fireEvent.click(revokeDefault);
    await waitFor(() =>
      expect(mocks.adminPilotRoster).toHaveBeenCalledWith("student-default", "revoked"),
    );
    expect(await screen.findByText("Class access for Default Learner has been revoked.")).toBeVisible();

    fireEvent.click(restoreRevoked);
    await waitFor(() =>
      expect(mocks.adminPilotRoster).toHaveBeenCalledWith("student-revoked", "admitted"),
    );
    expect(await screen.findByText("Class access for Revoked Learner has been restored.")).toBeVisible();
  });
});
