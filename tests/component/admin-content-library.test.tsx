import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SecureAdminContent } from "@/app/components/admin/AdminContentLibrary";
import { SecureAdminContentEditor } from "@/app/components/admin/AdminContentEditor";
import { buildAutoValidationPayload } from "@/app/components/admin/auto-validation-payload";
import { recordProblemValidationSchema } from "@/lib/learning/validation";

const mocks = vi.hoisted(() => ({
  getDocs: vi.fn(),
  getDoc: vi.fn(),
  adminCatalogReadiness: vi.fn(),
  adminUpsertContent: vi.fn(),
  adminArchiveContent: vi.fn(),
  adminDeleteContent: vi.fn(),
  adminSubmitProblemValidation: vi.fn(),
  adminRecordProblemValidation: vi.fn(),
  adminBulkImportProblems: vi.fn(),
  signOut: vi.fn<() => Promise<void>>(),
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({
    resolvedTheme: "light",
    setTheme: vi.fn(),
  }),
}));

vi.mock("@/stores/auth-store", () => ({
  useAuthStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({
      signOut: mocks.signOut,
      userProfile: {
        uid: "admin-1",
        displayName: "Ada Lovelace",
        email: "ada@mindguide.edu",
        role: "admin",
      },
      firebaseUser: { uid: "admin-1" },
    }),
}));

vi.mock("firebase/firestore", () => ({
  collection: vi.fn((_db: unknown, ...path: string[]) => path.join("/")),
  doc: vi.fn((_db: unknown, ...path: string[]) => path.join("/")),
  getDocs: mocks.getDocs,
  getDoc: mocks.getDoc,
  query: vi.fn((value: unknown) => value),
  where: vi.fn(),
  orderBy: vi.fn(),
  limit: vi.fn(),
  onSnapshot: vi.fn(() => () => {}),
}));

vi.mock("@/lib/firebase", () => ({ db: {} }));

vi.mock("@/lib/secure-api", () => ({
  adminCatalogReadiness: mocks.adminCatalogReadiness,
  adminUpsertContent: mocks.adminUpsertContent,
  adminArchiveContent: mocks.adminArchiveContent,
  adminDeleteContent: mocks.adminDeleteContent,
  adminSubmitProblemValidation: mocks.adminSubmitProblemValidation,
  adminRecordProblemValidation: mocks.adminRecordProblemValidation,
  adminBulkImportProblems: mocks.adminBulkImportProblems,
}));

function makeSnapshot(records: Array<Record<string, unknown>>) {
  return {
    size: records.length,
    docs: records.map((record) => {
      const { id, ...rest } = record;
      return {
        id: String(id),
        data: () => rest,
      };
    }),
  };
}

function makeDocSnap(record: Record<string, unknown> | null) {
  if (!record) {
    return {
      exists: () => false,
      data: () => undefined,
      get: () => undefined,
    };
  }
  const { id, ...rest } = record;
  return {
    id: String(id ?? ""),
    exists: () => true,
    data: () => rest,
    get: (key: string) => rest[key],
  };
}

function renderContentRoute(initialPath: string) {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route path="/admin/content/:collection" element={<SecureAdminContent />} />
        <Route path="/admin/content/:collection/new" element={<SecureAdminContentEditor />} />
        <Route
          path="/admin/content/:collection/edit/:recordId"
          element={<SecureAdminContentEditor />}
        />
      </Routes>
    </MemoryRouter>,
  );
}

const SAMPLE_PROBLEMS: Array<Record<string, unknown>> = [
  {
    id: "QM-01-B01",
    title: "Derivative of a polynomial",
    subjectId: "quantitative-methods",
    topicId: "quantitative-methods-functions",
    subject: "Quantitative Methods",
    topic: "Functions",
    difficulty: "Basic",
    variant: 1,
    questionType: "constructed_response",
    problemText: "Find the derivative of $f(x) = x^2 + 3x$.",
    supportedResponseFormats: ["text", "latex"],
    formulaTheoremReferenceIds: ["ref-power-rule"],
    status: "draft",
    version: 1,
  },
  {
    id: "DM-04-I01",
    title: "Truth table equivalence",
    subjectId: "discrete-mathematics",
    topicId: "discrete-mathematics-logic",
    subject: "Discrete Mathematics",
    topic: "Logic",
    difficulty: "Intermediate",
    variant: 1,
    questionType: "multiple_choice",
    choices: ["$p \\lor q$", "$\\neg p \\land \\neg q$"],
    problemText: "Which expression is logically equivalent to $\\neg(p \\land q)$?",
    supportedResponseFormats: ["text", "latex"],
    formulaTheoremReferenceIds: ["ref-demorgan"],
    status: "approved",
    version: 2,
  },
  {
    id: "QM-03-A01",
    title: "Archived Bayes question",
    subjectId: "quantitative-methods",
    topicId: "quantitative-methods-introduction-to-probability",
    subject: "Quantitative Methods",
    topic: "Introduction to Probability",
    difficulty: "Advanced",
    variant: 1,
    questionType: "constructed_response",
    problemText: "Compute posterior probability using Bayes' theorem.",
    supportedResponseFormats: ["text"],
    formulaTheoremReferenceIds: ["ref-bayes"],
    status: "archived",
    version: 1,
  },
];

describe("AdminContentLibrary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.signOut.mockResolvedValue(undefined);
    mocks.adminCatalogReadiness.mockResolvedValue({
      ready: false,
      expectedProblemCount: 36,
      approvedProblemCount: 1,
      cells: [
        {
          topicId: "discrete-mathematics-logic",
          difficulty: "Intermediate",
          approvedVariants: 1,
          ready: true,
        },
        {
          topicId: "quantitative-methods-functions",
          difficulty: "Basic",
          approvedVariants: 0,
          ready: false,
        },
      ],
      issues: ["quantitative-methods-functions / Basic: no available validated question."],
      generatedAt: 1,
    });
    mocks.adminArchiveContent.mockResolvedValue({});
    mocks.adminUpsertContent.mockResolvedValue({ id: "QM-03-A01", version: 2 });
    mocks.adminDeleteContent.mockResolvedValue({ deleted: true });
  });

  afterEach(cleanup);

  it("renders AdminShell active navigation, tabs, readiness summary, and filters problem records", async () => {
    mocks.getDocs.mockImplementation(async (path: string) => {
      if (path === "problems") return makeSnapshot(SAMPLE_PROBLEMS);
      return makeSnapshot([]);
    });

    renderContentRoute("/admin/content/problems");

    const sidebar = screen.getByLabelText("Administrator sidebar");
    expect(within(sidebar).getByRole("link", { name: "Content Library" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    expect(screen.getByRole("link", { name: "Problems" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Subjects & Topics" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Formulas & Theorems" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "AI Hints & Prompts" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /ai & curriculum settings/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /add problem/i })).toHaveAttribute(
      "href",
      "/admin/content/problems/new",
    );

    await screen.findByText("Derivative of a polynomial");
    expect(screen.getByText("Truth table equivalence")).toBeInTheDocument();
    expect(screen.getByText("Archived Bayes question")).toBeInTheDocument();

    // Friendly readiness pill
    expect(screen.getByText("1 Approved Problems Ready")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /1 topic gaps/i }));
    expect(
      screen.getByText("Quantitative Methods · Functions (Basic): Needs an approved problem"),
    ).toBeVisible();

    // Visible Subject + Status filters, and collapsed More Filters popover
    fireEvent.change(screen.getByLabelText("Subject filter"), {
      target: { value: "Discrete Mathematics" },
    });
    expect(screen.queryByText("Derivative of a polynomial")).not.toBeInTheDocument();
    expect(screen.getByText("Truth table equivalence")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /clear filters/i }));
    expect(screen.getByText("Derivative of a polynomial")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /more filters/i }));
    fireEvent.change(screen.getByLabelText("Question Type filter"), {
      target: { value: "multiple_choice" },
    });
    expect(screen.queryByText("Derivative of a polynomial")).not.toBeInTheDocument();
    expect(screen.getByText("Truth table equivalence")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Question Type filter"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Status filter"), { target: { value: "archived" } });
    expect(screen.getByText("Archived Bayes question")).toBeInTheDocument();
    expect(screen.queryByText("Truth table equivalence")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Status filter"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Search content records"), {
      target: { value: "polynomial" },
    });
    expect(screen.getByText("Derivative of a polynomial")).toBeInTheDocument();
    expect(screen.queryByText("Truth table equivalence")).not.toBeInTheDocument();
  });

  it("switches between the 2 primary views and AI & Curriculum Settings dropdown routes cleanly", async () => {
    mocks.getDocs.mockImplementation(async (path: string) => {
      if (path === "problems") return makeSnapshot(SAMPLE_PROBLEMS);
      if (path === "formula_theorem_references") {
        return makeSnapshot([
          {
            id: "ref-bayes",
            kind: "theorem",
            domain: "Quantitative Methods",
            statement: "Bayes' Theorem relates conditional probabilities.",
            supportedTopics: ["Introduction to Probability"],
            status: "approved",
            version: 1,
          },
        ]);
      }
      if (path === "difficulty_policies") {
        return makeSnapshot([
          {
            id: "policy-global",
            subjectId: null,
            topicId: null,
            minimumCompletedSessions: 2,
            increaseScoreThreshold: 80,
            decreaseScoreThreshold: 60,
            maxHintsForIncrease: 1,
            arithmeticErrorAloneLowersDifficulty: false,
            status: "approved",
            version: 1,
          },
        ]);
      }
      return makeSnapshot([]);
    });

    renderContentRoute("/admin/content/problems");
    await screen.findByText("Derivative of a polynomial");

    fireEvent.click(screen.getByRole("button", { name: /ai & curriculum settings/i }));
    const formulaMenuItem = await screen.findByRole("menuitem", { name: "Formulas & Theorems" });
    expect(screen.getByRole("menuitem", { name: "AI Hints & Prompts" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Misconception Categories" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Difficulty Policies" })).toBeInTheDocument();

    fireEvent.click(formulaMenuItem);
    expect(
      await screen.findByText("Bayes' Theorem relates conditional probabilities."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /add formula/i })).toHaveAttribute(
      "href",
      "/admin/content/formula_theorem_references/new",
    );
    expect(screen.getByText(/Formulas & Theorems/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Problems" })).toHaveAttribute(
      "href",
      "/admin/content/problems",
    );

    fireEvent.click(screen.getByRole("button", { name: /ai & curriculum settings/i }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Difficulty Policies" }));
    expect(await screen.findByText("Global Default Policy")).toBeInTheDocument();
    expect(screen.getByText("80 / 60")).toBeInTheDocument();
  });

  it("paginates large record lists using AdminPagination", async () => {
    const twelveProblems = Array.from({ length: 12 }, (_, index) => ({
      id: `QM-01-B${String(index + 1).padStart(2, "0")}`,
      title: `Paginated Question ${index + 1}`,
      subject: "Quantitative Methods",
      topic: "Functions",
      difficulty: "Basic",
      questionType: "constructed_response",
      problemText: `Problem body ${index + 1}`,
      status: "draft",
      version: 1,
    }));
    mocks.getDocs.mockResolvedValue(makeSnapshot(twelveProblems));

    renderContentRoute("/admin/content/problems");
    await screen.findByText("Paginated Question 1");
    expect(screen.getByText("Paginated Question 10")).toBeInTheDocument();
    expect(screen.queryByText("Paginated Question 11")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByText("Paginated Question 11")).toBeInTheDocument();
    expect(screen.getByText("Paginated Question 12")).toBeInTheDocument();
    expect(screen.queryByText("Paginated Question 1")).not.toBeInTheDocument();
  });

  it("opens preview modal and enforces confirmed archive, restore, and typed-ID delete", async () => {
    mocks.getDocs.mockResolvedValue(makeSnapshot(SAMPLE_PROBLEMS));

    renderContentRoute("/admin/content/problems");
    await screen.findByText("Truth table equivalence");

    // Preview modal for Multiple Choice record
    fireEvent.click(screen.getByRole("button", { name: "Preview DM-04-I01" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Truth table equivalence")).toBeVisible();
    expect(within(dialog).getByRole("link", { name: /edit record/i })).toHaveAttribute(
      "href",
      "/admin/content/problems/edit/DM-04-I01",
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Close preview" }));

    // Approved record cannot be permanently deleted
    expect(
      screen.queryByRole("button", { name: "Permanently delete DM-04-I01" }),
    ).not.toBeInTheDocument();

    // Archive draft record with ConfirmDialog
    fireEvent.click(screen.getByRole("button", { name: "Archive QM-01-B01" }));
    expect(await screen.findByText("Archive this record?")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Archive record" }));
    await waitFor(() =>
      expect(mocks.adminArchiveContent).toHaveBeenCalledWith({
        collection: "problems",
        id: "QM-01-B01",
      }),
    );

    // Restore archived record with ConfirmDialog
    fireEvent.click(screen.getByRole("button", { name: "Restore QM-03-A01" }));
    expect(await screen.findByText("Restore this archived record?")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Restore record" }));
    await waitFor(() =>
      expect(mocks.adminUpsertContent).toHaveBeenCalledWith(
        expect.objectContaining({
          collection: "problems",
          id: "QM-03-A01",
          value: expect.objectContaining({ status: "draft" }),
        }),
      ),
    );

    // Delete draft record requires typed ID + >=8 char reason
    fireEvent.click(screen.getByRole("button", { name: "Permanently delete QM-01-B01" }));
    const deleteModal = await screen.findByRole("alertdialog");
    const confirmDeleteBtn = within(deleteModal).getByRole("button", {
      name: "Permanently delete",
    });
    expect(confirmDeleteBtn).toBeDisabled();

    fireEvent.change(within(deleteModal).getByLabelText(/Type QM-01-B01 to confirm/i), {
      target: { value: "QM-01-B01" },
    });
    fireEvent.change(within(deleteModal).getByLabelText(/Reason for deleting/i), {
      target: { value: "short" },
    });
    expect(confirmDeleteBtn).toBeDisabled();

    fireEvent.change(within(deleteModal).getByLabelText(/Reason for deleting/i), {
      target: { value: "Duplicate draft problem removed" },
    });
    expect(confirmDeleteBtn).toBeEnabled();
    fireEvent.click(confirmDeleteBtn);

    await waitFor(() =>
      expect(mocks.adminDeleteContent).toHaveBeenCalledWith({
        collection: "problems",
        id: "QM-01-B01",
        reason: "Duplicate draft problem removed",
      }),
    );
  });

  it("displays permanent delete errors inside the modal and clears them when reopened", async () => {
    mocks.getDocs.mockImplementation(async (path: string) => {
      if (path === "problems") return makeSnapshot(SAMPLE_PROBLEMS);
      return makeSnapshot([]);
    });
    mocks.adminDeleteContent.mockRejectedValueOnce(
      new Error("This content is referenced by historical learning sessions."),
    );

    renderContentRoute("/admin/content/problems");
    await screen.findByText("Derivative of a polynomial");

    fireEvent.click(screen.getByRole("button", { name: "Permanently delete QM-01-B01" }));
    const deleteModal = await screen.findByRole("alertdialog");
    fireEvent.change(within(deleteModal).getByLabelText(/Type QM-01-B01 to confirm/i), {
      target: { value: "QM-01-B01" },
    });
    fireEvent.click(within(deleteModal).getByRole("button", { name: "Permanently delete" }));

    expect(await within(deleteModal).findByRole("alert")).toHaveTextContent(
      "This content is referenced by historical learning sessions.",
    );

    fireEvent.click(within(deleteModal).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "Permanently delete QM-01-B01" }));
    const reopenedModal = await screen.findByRole("alertdialog");
    expect(within(reopenedModal).queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("AdminContentEditor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.signOut.mockResolvedValue(undefined);
    mocks.adminUpsertContent.mockResolvedValue({ id: "DM-02-I02", version: 1 });
    mocks.adminSubmitProblemValidation.mockResolvedValue({ id: "DM-02-I02" });
    mocks.adminRecordProblemValidation.mockResolvedValue({
      status: "approved",
      validationRecordId: "val-1",
    });
  });

  afterEach(cleanup);

  it("walks through the 3-step Problem wizard with lightweight Step 2, auto-IDs, and continuous Submit -> Approve flow", async () => {
    mocks.getDocs.mockImplementation(async (path: string) => {
      if (path === "formula_theorem_references") {
        return makeSnapshot([
          {
            id: "ref-set-ops",
            kind: "formula",
            domain: "Discrete Mathematics",
            statement: "$A \\cap B$ represents set intersection.",
            supportedTopics: ["Set Theory"],
            status: "approved",
          },
        ]);
      }
      if (path === "topics") {
        return makeSnapshot([
          {
            id: "discrete-mathematics-set-theory",
            subjectId: "discrete-mathematics",
            subject: "Discrete Mathematics",
            name: "Set Theory",
          },
        ]);
      }
      if (path === "problems") {
        return makeSnapshot([{ id: "DM-02-I01" }]);
      }
      return makeSnapshot([]);
    });

    renderContentRoute("/admin/content/problems/new");

    // 3-step wizard stepper starts at Step 1: Basic Info
    expect(screen.getByRole("button", { name: /Step 1: Basic Info/i })).toHaveAttribute(
      "aria-current",
      "step",
    );
    expect(screen.getByRole("link", { name: /back to problems/i })).toHaveAttribute(
      "href",
      "/admin/content/problems",
    );

    // Conditional Multiple Choice visibility: hidden initially
    expect(screen.queryByLabelText("Choice 1")).not.toBeInTheDocument();

    // Change Subject, Topic (filtered by Subject), Difficulty -> auto-generates next unused ID (DM-02-I02)
    fireEvent.change(screen.getByLabelText("Subject"), {
      target: { value: "Discrete Mathematics" },
    });
    expect(screen.getByLabelText("Subject ID Override")).toHaveValue("discrete-mathematics");

    const topicSelect = screen.getByLabelText("Topic") as HTMLSelectElement;
    const topicOptionLabels = Array.from(topicSelect.options).map((opt) => opt.value);
    expect(topicOptionLabels).toContain("Set Theory");
    expect(topicOptionLabels).not.toContain("Functions");

    fireEvent.change(topicSelect, { target: { value: "Set Theory" } });
    fireEvent.change(screen.getByLabelText("Difficulty"), { target: { value: "Intermediate" } });

    await waitFor(() =>
      expect(screen.getByLabelText("Stable Record ID")).toHaveValue("DM-02-I02"),
    );

    // Step 1 validation prevents advancing until problem statement >= 8 chars
    fireEvent.click(screen.getByRole("button", { name: /next: answer & hints/i }));
    expect(
      await screen.findByText(/Enter a problem statement of at least 8 characters/i),
    ).toBeVisible();

    // Switch to Multiple Choice -> Answer Choices appear
    fireEvent.change(screen.getByLabelText("Question Type"), {
      target: { value: "multiple_choice" },
    });
    expect(screen.getByLabelText("Choice 1")).toBeInTheDocument();
    expect(screen.getByLabelText("Choice 2")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Question Title"), {
      target: { value: "Set intersection check" },
    });
    fireEvent.change(screen.getByLabelText("Problem Statement"), {
      target: { value: "Find $A \\cap B$ when $A = \\{1, 2\\}$ and $B = \\{2, 3\\}$." },
    });
    fireEvent.change(screen.getByLabelText("Choice 1"), { target: { value: "$\\{2\\}$" } });
    fireEvent.change(screen.getByLabelText("Choice 2"), { target: { value: "$\\{1, 2, 3\\}$" } });

    // Advance to Step 2: Lightweight Answer & Hints
    fireEvent.click(screen.getByRole("button", { name: /next: answer & hints/i }));
    expect(await screen.findByRole("button", { name: /Step 2: Answer & Hints/i })).toHaveAttribute(
      "aria-current",
      "step",
    );

    // Only Expected Answer and Worked Solution Steps are visible by default; optional fields are inside collapsed details
    const expectedAnswerInput = screen.getByLabelText(/Expected Answer/i);
    const workedStepsInput = screen.getByLabelText(/Worked Solution Steps/i);
    expect(expectedAnswerInput).toBeVisible();
    expect(workedStepsInput).toBeVisible();
    const optionalSummary = screen.getByText(/Optional: Hints, Formulas & Advanced Scoring/i);
    expect(optionalSummary.closest("details")).not.toHaveAttribute("open");

    fireEvent.change(expectedAnswerInput, { target: { value: "{2}" } });
    fireEvent.change(workedStepsInput, {
      target: { value: "Identify common elements in A and B.\nConclude {2}." },
    });

    // Advance to Step 3: Review & Save
    fireEvent.click(screen.getByRole("button", { name: /next: review & save/i }));
    expect(await screen.findByRole("button", { name: /Step 3: Review & Save/i })).toHaveAttribute(
      "aria-current",
      "step",
    );

    // Live preview reflects title, problem text, and MC choices
    const preview = screen.getByLabelText("Live question preview");
    expect(within(preview).getByText("Set intersection check")).toBeVisible();
    expect(within(preview).getByText("A.")).toBeVisible();
    expect(within(preview).getByText("B.")).toBeVisible();

    // Check Readiness passes with automatic fallbacks for optional Step 2 fields
    fireEvent.click(screen.getByRole("button", { name: /check readiness/i }));
    expect(
      await screen.findByText(/All required checks passed/i),
    ).toBeVisible();

    // Save as Draft -> auto-populates expectedConcepts, interpretation, answerSpecification, and matching formula
    fireEvent.click(screen.getByRole("button", { name: /save as draft/i }));
    await waitFor(() =>
      expect(mocks.adminUpsertContent).toHaveBeenCalledWith({
        collection: "problems",
        id: "DM-02-I02",
        value: expect.objectContaining({
          subjectId: "discrete-mathematics",
          topicId: "discrete-mathematics-set-theory",
          subject: "Discrete Mathematics",
          topic: "Set Theory",
          difficulty: "Intermediate",
          questionType: "multiple_choice",
          choices: ["$\\{2\\}$", "$\\{1, 2, 3\\}$"],
          formulaTheoremReferenceIds: ["ref-set-ops"],
          status: "draft",
          privateSolution: expect.objectContaining({
            expectedConcepts: ["Set Theory"],
            finalAnswer: "{2}",
            answerSpecification: { kind: "set", values: [2] },
          }),
        }),
      }),
    );

    // Submit for Approval -> stays on Step 3 and immediately reveals one-click Approve Problem card
    fireEvent.click(screen.getByRole("button", { name: /submit for approval/i }));
    await waitFor(() =>
      expect(mocks.adminSubmitProblemValidation).toHaveBeenCalledWith("DM-02-I02"),
    );
    expect(await screen.findByText("Ready for Approval")).toBeVisible();
    expect(screen.getByRole("button", { name: /Step 3: Review & Save/i })).toHaveAttribute(
      "aria-current",
      "step",
    );

    // One-click Approve Problem uses automatic validationDate, evidenceHash, and curriculum references
    fireEvent.click(screen.getByRole("button", { name: /^Approve Problem$/i }));
    await waitFor(() =>
      expect(mocks.adminRecordProblemValidation).toHaveBeenCalledWith(
        expect.objectContaining({
          problemId: "DM-02-I02",
          syllabusReference: "Discrete Mathematics — Set Theory",
          contentMatrixItem: "Set Theory (Intermediate)",
          validatorName: "Ada Lovelace",
          validatorRole: "Faculty Reviewer",
          decision: "approved",
        }),
      ),
    );
    expect(await screen.findByText(/Problem approved and ready for students!/i)).toBeVisible();
  });

  it("produces schema-compliant approval payloads from buildAutoValidationPayload", async () => {
    const payload = await buildAutoValidationPayload({
      problemId: "QM-01-B01",
      subject: "Quantitative Methods",
      topic: "Functions",
      difficulty: "Basic",
      problemText: "Find $f(2)$ for $f(x) = x^2$.",
      finalAnswer: "4",
      decision: "approved",
    });

    const parsed = recordProblemValidationSchema.safeParse({
      ...payload,
      requestId: "00000000-0000-4000-8000-000000000000",
    });
    expect(parsed.success).toBe(true);
    expect(payload.evidenceHash.length).toBeGreaterThanOrEqual(16);
    expect(payload.evidenceHash.length).toBeLessThanOrEqual(256);
    expect(payload.validationDate).toBeGreaterThan(0);
  });

  it("loads existing problem with private solution, supports validation workflow, and guards unsaved changes", async () => {
    mocks.getDocs.mockResolvedValue(makeSnapshot([]));
    mocks.getDoc.mockImplementation(async (path: string) => {
      if (path === "problems/QM-01-B01") {
        return makeDocSnap({
          id: "QM-01-B01",
          subjectId: "quantitative-methods",
          topicId: "quantitative-methods-functions",
          subject: "Quantitative Methods",
          topic: "Functions",
          difficulty: "Basic",
          variant: 1,
          title: "Slope check",
          questionType: "constructed_response",
          problemText: "Find the derivative of $f(x) = 3x$.",
          supportedResponseFormats: ["text", "latex"],
          formulaTheoremReferenceIds: ["ref-1"],
          status: "draft",
        });
      }
      if (path === "problems/QM-01-B01/private/solution") {
        return makeDocSnap({
          expectedConcepts: ["Linear derivative"],
          solutionSteps: ["Apply power rule."],
          finalAnswer: "3",
          interpretation: "Constant rate of change is 3.",
        });
      }
      return makeDocSnap(null);
    });

    renderContentRoute("/admin/content/problems/edit/QM-01-B01");

    expect(await screen.findByDisplayValue("Slope check")).toBeInTheDocument();

    // Jump directly to Step 3 and submit for approval
    fireEvent.click(screen.getByRole("button", { name: /Step 3: Review & Save/i }));
    fireEvent.click(screen.getByRole("button", { name: /submit for approval/i }));
    await waitFor(() =>
      expect(mocks.adminSubmitProblemValidation).toHaveBeenCalledWith("QM-01-B01"),
    );

    // Unsaved changes guard when clicking Back
    fireEvent.click(screen.getByRole("button", { name: /Step 1: Basic Info/i }));
    fireEvent.change(screen.getByLabelText("Question Title"), {
      target: { value: "Edited slope check" },
    });
    fireEvent.click(screen.getByRole("link", { name: /back to problems/i }));
    expect(await screen.findByText("Discard unsaved changes?")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.getByLabelText("Question Title")).toHaveValue("Edited slope check");
  });

  it("supports non-problem collections like formula_theorem_references", async () => {
    mocks.getDocs.mockResolvedValue(makeSnapshot([]));

    renderContentRoute("/admin/content/formula_theorem_references/new");

    fireEvent.change(screen.getByLabelText("Statement"), {
      target: { value: "$P(A|B) = P(A \\cap B) / P(B)$" },
    });
    fireEvent.change(screen.getByLabelText(/Application Conditions/i), {
      target: { value: "P(B) > 0" },
    });

    fireEvent.click(screen.getByRole("button", { name: /check readiness/i }));
    expect(
      await screen.findByText("All checks passed — ready to save."),
    ).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() =>
      expect(mocks.adminUpsertContent).toHaveBeenCalledWith({
        collection: "formula_theorem_references",
        id: expect.stringMatching(/^ref-qm-formula-/),
        value: expect.objectContaining({
          kind: "formula",
          domain: "Quantitative Methods",
          conditions: ["P(B) > 0"],
        }),
      }),
    );
  });

  it("allows creating custom subjects and topics while keeping existing core subjects locked", async () => {
    mocks.getDocs.mockImplementation(async (path: string) => {
      if (path === "subjects") {
        return makeSnapshot([
          { id: "applied-linear-algebra", name: "Applied Linear Algebra", status: "draft" },
        ]);
      }
      return makeSnapshot([]);
    });
    mocks.adminUpsertContent.mockResolvedValue({ id: "saved", version: 1 });

    const subjectView = renderContentRoute("/admin/content/subjects/new");
    const subjectNameInput = screen.getByLabelText("Subject Name");
    expect(subjectNameInput).toHaveValue("");
    fireEvent.change(subjectNameInput, { target: { value: "Applied Linear Algebra" } });
    fireEvent.change(screen.getByLabelText("Subject Description"), {
      target: { value: "Vector spaces and eigenvalues for demo." },
    });
    fireEvent.click(screen.getByRole("button", { name: /check readiness/i }));
    expect(
      await screen.findByText("All checks passed — ready to save."),
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() =>
      expect(mocks.adminUpsertContent).toHaveBeenCalledWith({
        collection: "subjects",
        id: "applied-linear-algebra",
        value: expect.objectContaining({
          name: "Applied Linear Algebra",
          status: "draft",
        }),
      }),
    );
    subjectView.unmount();

    mocks.adminUpsertContent.mockClear();
    const topicView = renderContentRoute("/admin/content/topics/new");
    const subjectSelect = await screen.findByLabelText("Subject");
    await waitFor(() =>
      expect(within(subjectSelect).getByRole("option", { name: "Applied Linear Algebra" })).toBeInTheDocument(),
    );
    fireEvent.change(subjectSelect, { target: { value: "Applied Linear Algebra" } });
    fireEvent.change(screen.getByLabelText("Topic Name"), {
      target: { value: "Eigenvalues" },
    });
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() =>
      expect(mocks.adminUpsertContent).toHaveBeenCalledWith({
        collection: "topics",
        id: "applied-linear-algebra-eigenvalues",
        value: expect.objectContaining({
          subjectId: "applied-linear-algebra",
          subject: "Applied Linear Algebra",
          name: "Eigenvalues",
          status: "draft",
        }),
      }),
    );
    topicView.unmount();

    mocks.getDoc.mockImplementation(async (path: string) => {
      if (path === "subjects/quantitative-methods") {
        return makeDocSnap({
          id: "quantitative-methods",
          name: "Quantitative Methods",
          description: "Core quantitative curriculum.",
          status: "approved",
        });
      }
      return makeDocSnap(null);
    });
    renderContentRoute("/admin/content/subjects/edit/quantitative-methods");
    expect(await screen.findByDisplayValue("Quantitative Methods")).toBeDisabled();
    expect(screen.getByLabelText("Status")).toBeDisabled();
  });
});
