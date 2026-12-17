import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router";
import { SecureAdminReportPrint } from "@/app/components/SecureAdmin";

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
    expect(screen.getByText("Department assessment report")).toBeVisible();
    expect(screen.getByText("Noted / Reviewed by")).toBeVisible();
    expect(screen.getByText(/pseudonymized/i)).toBeVisible();
    expect(screen.getByText("Learner-abcd")).toBeVisible();
    expect(screen.getByRole("button", { name: /print \/ save as pdf/i })).toBeVisible();
    expect(screen.getByRole("columnheader", { name: /learner/i })).toHaveClass("whitespace-nowrap");
  });
});
