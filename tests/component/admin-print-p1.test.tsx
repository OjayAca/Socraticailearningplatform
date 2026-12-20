import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router";
import { SecureAdminReportPrint } from "@/app/components/admin/SecureAdmin";

vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (selector: (state: Record<string, unknown>) => unknown) => selector({ signOut: vi.fn() }) }));

describe("protected P1 report print view", () => {
  afterEach(cleanup);
  it("renders audited print rows, Dean letterhead, executive summary, sign-off block, and pseudonymization status", () => {
    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: "/admin/reports/print",
            state: {
              report: {
                output: "print",
                kind: "learning_progress",
                rows: [{ learner: "Learner-abcd", sessionsCompleted: 4 }],
                generatedAt: 1,
                pseudonymized: true,
              },
              exportReason: "Department assessment report",
              preparedBy: { name: "Dean Reviewer", email: "dean@example.com" },
            },
          },
        ]}
      >
        <Routes>
          <Route path="/admin/reports/print" element={<SecureAdminReportPrint />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: /learning progress report/i })).toBeVisible();
    expect(screen.getByText("MINDGUIDE · Academic Performance & Analytics Report")).toBeVisible();
    expect(screen.getByText("Executive Summary")).toBeVisible();
    expect(screen.getByText("Student Scope")).toBeVisible();
    expect(screen.getByText("All students")).toBeVisible();
    expect(screen.getByText("Department assessment report")).toBeVisible();
    expect(screen.getByText("Noted / Reviewed by")).toBeVisible();
    expect(screen.getByText(/pseudonymized/i)).toBeVisible();
    expect(screen.getByText("Learner-abcd")).toBeVisible();
    expect(screen.getByRole("button", { name: /print \/ save as pdf/i })).toBeVisible();
    expect(screen.getByRole("columnheader", { name: /learner/i })).toHaveClass("whitespace-nowrap");
  });

  it("displays identified student scope on print letterhead and hides real names when pseudonymized", () => {
    const identified = render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: "/admin/reports/print",
            state: {
              report: {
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
              },
              filters: {
                studentId: "student-1",
                studentName: "Ada Lovelace",
              },
              exportReason: "Dean advising review",
              preparedBy: { name: "Dean Reviewer", email: "dean@example.com" },
            },
          },
        ]}
      >
        <Routes>
          <Route path="/admin/reports/print" element={<SecureAdminReportPrint />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText("Student Scope")).toBeVisible();
    expect(screen.getAllByText("Ada Lovelace").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Individual Critical Thinking Scorecard Summary")).toBeVisible();
    expect(screen.getByText("Learner: Ada Lovelace")).toBeVisible();
    identified.unmount();

    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: "/admin/reports/print",
            state: {
              report: {
                output: "print",
                kind: "scorecards",
                rows: [
                  {
                    kind: "scorecards",
                    sessionId: "Session-1234",
                    learner: "Learner-1c9793ea85d5",
                    subject: "Quantitative Methods",
                    topic: "Probability",
                    score: 92,
                    status: "reviewed",
                  },
                ],
                generatedAt: 1,
                pseudonymized: true,
              },
              filters: {
                studentId: "student-1",
                studentName: "Ada Lovelace",
              },
              exportReason: "Privacy-safe review",
              preparedBy: { name: "Dean Reviewer", email: "dean@example.com" },
            },
          },
        ]}
      >
        <Routes>
          <Route path="/admin/reports/print" element={<SecureAdminReportPrint />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText("Student Scope")).toBeVisible();
    expect(screen.queryByText("Ada Lovelace")).not.toBeInTheDocument();
    expect(screen.getAllByText("Learner-1c9793ea85d5").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Learner: Learner-1c9793ea85d5")).toBeVisible();
  });
});
