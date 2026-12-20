import { VALIDATED_SUBJECTS, VALIDATED_TOPICS } from "@/data/validated-curriculum";
import { clearViews } from "@/lib/view-cache";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { SecureTaskStart } from "@/app/components/student/SecureTaskStart";

const mocks = vi.hoisted(() => ({
  getDoc: vi.fn(),
  getLearningCatalog: vi.fn(),
  getPreparedTopicIds: vi.fn(),
  getCurrentConsentNotice: vi.fn(),
  startLearningSession: vi.fn(),
  previewVerifiedProblem: vi.fn(),
}));

vi.mock("firebase/firestore", () => ({ doc: vi.fn(), getDoc: mocks.getDoc }));
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/secure-api", () => ({
  bootstrapProfile: vi.fn(),
  getLearningCatalog: mocks.getLearningCatalog,
  getPreparedTopicIds: mocks.getPreparedTopicIds,
  getCurrentConsentNotice: mocks.getCurrentConsentNotice,
  startLearningSession: mocks.startLearningSession,
  previewVerifiedProblem: mocks.previewVerifiedProblem,
}));
vi.mock("@/stores/auth-store", () => ({
  useAuthStore: () => ({
    firebaseUser: { uid: "student-1" },
    userProfile: { uid: "student-1", displayName: "Student" },
    reloadProfile: vi.fn(),
  }),
}));
vi.mock("@/app/components/student/StudentShell", () => ({ StudentShell: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

async function choose(mode: "Prepared Problem" | "Own Problem", subject?: RegExp) {
  fireEvent.click(await screen.findByRole("button", { name: mode }));
  if (subject) {
    fireEvent.click(await screen.findByRole("button", { name: subject }));
  }
}

describe("P1 mode-first task start", () => {
  beforeEach(() => {
    clearViews();
    mocks.getPreparedTopicIds.mockImplementation(async id => VALIDATED_TOPICS.filter(t => t.subjectId === id).map(t => t.id));
    mocks.startLearningSession.mockReset();
    mocks.previewVerifiedProblem.mockReset();
    mocks.startLearningSession.mockResolvedValue({ session: { id: "new-session" } });
    mocks.getDoc.mockReset();
    mocks.getLearningCatalog.mockResolvedValue({
      subjects: [
        { id: "quantitative-methods", name: "Quantitative Methods", description: "Practice data and probability.", status: "approved", version: 2 },
        { id: "discrete-mathematics", name: "Discrete Mathematics", description: "Practice logic and proof.", status: "approved", version: 2 },
      ],
      topics: [
        { id: "quantitative-methods-introduction-to-probability", subjectId: "quantitative-methods", subject: "Quantitative Methods", name: "Introduction to Probability", status: "approved", version: 2, ready: true },
        { id: "discrete-mathematics-logic", subjectId: "discrete-mathematics", subject: "Discrete Mathematics", name: "Logic", status: "approved", version: 2, ready: true },
      ],
      generatedAt: 1,
    });
    mocks.getCurrentConsentNotice.mockResolvedValue({ version: "privacy-v1", title: "Notice", summary: "Summary", collectedData: [], purpose: "Study", retention: "Configured" });
    mocks.getDoc
      .mockResolvedValueOnce({ exists: () => true, data: () => ({ subjectProgress: { "Discrete Mathematics": { sessionsCompleted: 2, averageCTScore: 84, recommendedDifficulty: "Intermediate" } }, topicRecommendations: {} }) })
      .mockResolvedValueOnce({ exists: () => true });
  });
  afterEach(cleanup);

  it("shows the exact curriculum and nested subtopics using stable selection IDs", async () => {
    mocks.getLearningCatalog.mockResolvedValue({ subjects: VALIDATED_SUBJECTS.map(item => ({ ...item, status: "approved", version: 1 })), topics: VALIDATED_TOPICS.map(item => ({ ...item, status: "approved", version: 1, ready: true })), generatedAt: 1 });
    render(<MemoryRouter><SecureTaskStart /></MemoryRouter>);
    expect(screen.queryByRole("button", { name: /Quantitative Methods/ })).not.toBeInTheDocument();
    await choose("Prepared Problem", /Quantitative Methods/);
    let select = await screen.findByRole("combobox", { name: "Topic" });
    expect(screen.getAllByRole("option").slice(1).map(item => item.textContent)).toEqual(VALIDATED_TOPICS.slice(0, 6).map(item => item.name));
    fireEvent.change(select, { target: { value: "quantitative-methods-functions" } });
    expect(screen.getByText("Images and Pre-images")).toBeInTheDocument();
    fireEvent.change(select, { target: { value: "quantitative-methods-descriptive-statistics" } });
    expect(screen.getByText("Descriptive Measures")).toBeInTheDocument();
    expect(screen.getByText("Kurtosis")).toBeInTheDocument();
    await choose("Prepared Problem", /Discrete Mathematics/);
    select = await screen.findByRole("combobox", { name: "Topic" });
    expect(select).toHaveValue("");
    expect(screen.getAllByRole("option").slice(1).map(item => item.textContent)).toEqual(VALIDATED_TOPICS.slice(6).map(item => item.name));
  });
  it("reuses setup immediately when returning to the page", async () => {
    const view = render(<MemoryRouter><SecureTaskStart /></MemoryRouter>);
    await screen.findByRole("button", { name: "Prepared Problem" });
    view.unmount();
    render(<MemoryRouter><SecureTaskStart /></MemoryRouter>);
    expect(screen.getByRole("button", { name: "Prepared Problem" })).toBeVisible();
    await waitFor(() => expect(mocks.getDoc).toHaveBeenCalledTimes(2));
    expect(mocks.getLearningCatalog).toHaveBeenCalledOnce();
  });

  it("starts directly from a natural-language question with pure auto-detection and no subject buttons or placeholder", async () => {
    mocks.getLearningCatalog.mockResolvedValue({ subjects: VALIDATED_SUBJECTS, topics: VALIDATED_TOPICS.filter(t => t.id === "quantitative-methods-descriptive-statistics"), generatedAt: 1 });
    const question = "what is the mean for 23, 41,9,56";
    const confirm = vi.spyOn(window, "confirm");
    render(<MemoryRouter><SecureTaskStart /></MemoryRouter>);
    await choose("Own Problem");
    expect(screen.queryByRole("button", { name: "Auto-detect" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Quantitative Methods/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Discrete Mathematics/ })).not.toBeInTheDocument();
    const textbox = screen.getByRole("textbox");
    expect(textbox).not.toHaveAttribute("placeholder", expect.stringMatching(/\S/));
    fireEvent.change(textbox, { target: { value: question } });
    fireEvent.click(screen.getByRole("button", { name: "Start Session" }));
    await waitFor(() => expect(mocks.startLearningSession).toHaveBeenCalledWith({
      mode: "free_form", question,
    }));
    expect(mocks.previewVerifiedProblem).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
  });

  it("allows LaTeX-only custom problem input without plain text", async () => {
    mocks.getLearningCatalog.mockResolvedValue({ subjects: VALIDATED_SUBJECTS, topics: VALIDATED_TOPICS, generatedAt: 1 });
    render(<MemoryRouter><SecureTaskStart /></MemoryRouter>);
    await choose("Own Problem");
    const field = screen.getByLabelText("Mathematical expression editor") as HTMLElement & { value: string };
    field.value = "\\neg(p \\land q)";
    fireEvent.input(field);
    const startButton = screen.getByRole("button", { name: "Start Session" });
    await waitFor(() => expect(startButton).toBeEnabled());
    fireEvent.click(startButton);
    await waitFor(() => expect(mocks.startLearningSession).toHaveBeenCalledWith({
      mode: "free_form",
      question: "",
      questionLatex: "\\neg(p \\land q)",
    }));
  });

  it("shows validation failures beside the start button and allows a retry", async () => {
    mocks.startLearningSession.mockRejectedValueOnce(new Error("Please enter a Quantitative Methods problem."));
    render(<MemoryRouter><SecureTaskStart /></MemoryRouter>);
    await choose("Own Problem");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "unsupported question" } });
    fireEvent.click(screen.getByRole("button", { name: "Start Session" }));
    const alert = await screen.findByRole("alert");
    const button = screen.getByRole("button", { name: "Start Session" });
    expect(alert).toHaveTextContent("Please enter a Quantitative Methods problem.");
    expect(alert.nextElementSibling).toBe(button);
    expect(button).toBeEnabled();
  });

  it("shows a retryable load failure instead of claiming no topics are ready", async () => {
    mocks.getLearningCatalog.mockRejectedValueOnce(new Error("The secure service is unavailable."));
    render(<MemoryRouter><SecureTaskStart /></MemoryRouter>);
    expect(await screen.findByRole("alert")).toHaveTextContent("The secure service is unavailable.");
    expect(screen.queryByText(/No approved topics are available yet/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Prepared Problem" })).not.toBeInTheDocument();

    mocks.getDoc.mockReset();
    mocks.getDoc
      .mockResolvedValueOnce({ exists: () => false })
      .mockResolvedValueOnce({ exists: () => true });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Prepared Problem" })).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the empty catalog notice only after a successful load", async () => {
    mocks.getLearningCatalog.mockResolvedValueOnce({ subjects: [], topics: [], generatedAt: 1 });
    render(<MemoryRouter><SecureTaskStart /></MemoryRouter>);
    expect(await screen.findByText(/No approved topics are available yet/)).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("lets learners without an academic profile start an adaptively assigned prepared session", async () => {
    render(<MemoryRouter><SecureTaskStart /></MemoryRouter>);
    await choose("Prepared Problem", /Quantitative Methods/);
    const start = screen.getByRole("button", { name: "Start Session" });
    expect(start).toBeDisabled();
    fireEvent.change(await screen.findByRole("combobox", {name:"Topic"}), {target:{value:"quantitative-methods-introduction-to-probability"}});
    expect(screen.getByText(/Assigned Difficulty: Basic/i)).toBeVisible();
    expect(screen.queryByRole("combobox", { name: /Difficulty/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Complete your academic profile")).not.toBeInTheDocument();
    fireEvent.click(start);
    expect(mocks.startLearningSession).toHaveBeenCalledWith({ mode: "curated", subjectId:"quantitative-methods", topicId: "quantitative-methods-introduction-to-probability" });
  });

  it("shows descriptions and personalized progress before topic selection", async () => {
    render(<MemoryRouter><SecureTaskStart /></MemoryRouter>);
    await choose("Prepared Problem");
    expect(await screen.findByText("Practice data and probability.")).toBeVisible();
    expect(screen.getByText("Practice logic and proof.")).toBeVisible();
    expect(screen.getByText("84/100")).toBeVisible();
    expect(screen.getByText("Intermediate")).toBeVisible();
    await choose("Prepared Problem", /Discrete Mathematics/);
    expect(await screen.findByRole("option", { name: "Logic" })).toBeVisible();
  });

  it("clears the question and notation when switching modes", async () => {
    render(<MemoryRouter><SecureTaskStart /></MemoryRouter>);
    await choose("Own Problem");
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "mea" } });
    expect(screen.getByText(/Enter at least 1 more character \(3\/4 minimum\)/)).toBeVisible();
    fireEvent.change(screen.getByRole("textbox"), {target:{value:"probability: [math]"}});
    const field = screen.getByLabelText("Mathematical expression editor") as HTMLElement & {value:string};
    field.value = "3, 10"; fireEvent.input(field);
    fireEvent.click(screen.getByRole("button", { name: "Prepared Problem" }));
    expect(await screen.findByText("Clear your typed problem?")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.getByRole("textbox")).toHaveValue("probability: [math]");
    fireEvent.click(screen.getByRole("button", { name: "Prepared Problem" }));
    fireEvent.click(await screen.findByRole("button", { name: "Clear and switch" }));
    fireEvent.click(screen.getByRole("button", { name: "Own Problem" }));
    expect(screen.getByRole("textbox")).toHaveValue("");
    expect(screen.getByLabelText("Mathematical expression editor")).not.toHaveValue("3, 10");
    expect(screen.getByRole("button",{name:"Start Session"})).toBeDisabled();
    await choose("Prepared Problem", /Quantitative Methods/);
    let topic = await screen.findByRole("combobox", {name:"Topic"});
    fireEvent.change(topic, {target:{value:"quantitative-methods-introduction-to-probability"}});
    expect(screen.getByText(/Assigned Difficulty: Basic/i)).toBeVisible();
    await choose("Own Problem");
    await choose("Prepared Problem", /Quantitative Methods/);
    topic = await screen.findByRole("combobox", {name:"Topic"});
    expect(topic).toHaveValue("");
  });

  it("enforces the saved topic adaptive recommendation without a manual override dropdown", async () => {
    mocks.getDoc.mockReset().mockResolvedValueOnce({exists:()=>true,data:()=>({
      topicRecommendations:{logic:{recommendedDifficulty:"Intermediate",masteryStatus:"Mastered",decisionLabel:"Advance",reason:"3/3 Basic sessions completed strongly."}}
    })}).mockResolvedValueOnce({exists:()=>true});
    render(<MemoryRouter><SecureTaskStart /></MemoryRouter>);
    await choose("Prepared Problem", /Discrete Mathematics/);
    fireEvent.change(await screen.findByRole("combobox", {name:"Topic"}), {target:{value:"discrete-mathematics-logic"}});
    expect(screen.getByText(/Assigned Difficulty: Intermediate/i)).toBeVisible();
    expect(screen.getByText(/Mastery: Mastered/i)).toBeVisible();
    expect(screen.getByText(/3\/3 Basic sessions completed strongly\./i)).toBeVisible();
    expect(screen.queryByRole("combobox", { name: /Difficulty/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", {name:"Start Session"}));
    expect(mocks.startLearningSession).toHaveBeenCalledWith({
      mode:"curated",subjectId:"discrete-mathematics",topicId:"discrete-mathematics-logic"
    });
  });

it('passes optional notation unchanged and prevents duplicate in-flight starts', async () => {
  clearViews();
  mocks.getLearningCatalog.mockResolvedValue({subjects:VALIDATED_SUBJECTS,topics:VALIDATED_TOPICS,generatedAt:1});
  mocks.getDoc.mockReset().mockResolvedValueOnce({exists:()=>false}).mockResolvedValueOnce({exists:()=>true});
  let resolve!: (v: {session:{id:string}})=>void;
  mocks.startLearningSession.mockReset().mockImplementation(()=>new Promise(r=>{resolve=r;}));
  render(<MemoryRouter><SecureTaskStart /></MemoryRouter>);
  await choose("Own Problem");
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'Given f(x) = [math], find f(5).'}});
  const field=screen.getByLabelText('Mathematical expression editor') as HTMLElement & {value:string};
  field.value='2x+3'; fireEvent.input(field);
  const button=screen.getByRole('button',{name:'Start Session'});
  fireEvent.click(button);fireEvent.click(button);
  expect(button).toBeDisabled();
  resolve({session:{id:'custom'}});
  await waitFor(()=>expect(mocks.startLearningSession).toHaveBeenCalledOnce());
  expect(mocks.startLearningSession).toHaveBeenCalledWith(expect.objectContaining({questionLatex:'2x+3',question:'Given f(x) = [math], find f(5).'}));
  cleanup();
});

  it("disables Start Session while Own Problem notation has a syntax error until fixed", async () => {
    clearViews();
    mocks.getLearningCatalog.mockResolvedValue({ subjects: VALIDATED_SUBJECTS, topics: VALIDATED_TOPICS, generatedAt: 1 });
    mocks.getDoc.mockReset().mockResolvedValueOnce({ exists: () => false }).mockResolvedValueOnce({ exists: () => true });
    render(<MemoryRouter><SecureTaskStart /></MemoryRouter>);
    await choose("Own Problem");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Evaluate [math] cleanly." } });
    const field = screen.getByLabelText("Mathematical expression editor") as HTMLElement & { value: string };
    field.value = "\\frac{1}{";
    fireEvent.input(field);
    const startButton = screen.getByRole("button", { name: "Start Session" });
    await waitFor(() => expect(startButton).toBeDisabled());
    field.value = "\\frac{1}{2}";
    fireEvent.input(field);
    await waitFor(() => expect(startButton).toBeEnabled());
  });

});
