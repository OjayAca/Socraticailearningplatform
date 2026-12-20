import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router";
import { SecureSession } from "@/app/components/session/SecureSession";

const mocks = vi.hoisted(() => ({
  firebaseUser: { uid: "student-1" },
  userProfile: {
    uid: "student-1",
    preferences: {
      mathKeyboardDefaultOpen: false,
      confirmBeforeLeavingSession: true,
    },
  } as {
    uid: string;
    preferences?: {
      mathKeyboardDefaultOpen?: boolean;
      confirmBeforeLeavingSession?: boolean;
    };
  },
  getDoc: vi.fn(),
  finalizeScorecard: vi.fn(),
  submitLearningSession: vi.fn(),
  evaluatePhaseResponse: vi.fn(),
  getDocs: vi.fn(),
  requestSessionSupport: vi.fn(),
  resumeTutorOpening: vi.fn(),
  abandonLearningSession: vi.fn(),
}));

vi.mock("firebase/firestore", () => ({
  doc: vi.fn((_database, ...segments: string[]) => ({ path: segments.join("/") })),
  getDoc: mocks.getDoc,
  collection: vi.fn((_db, ...segments: string[]) => ({ path: segments.join("/") })),
  getDocs: mocks.getDocs,
}));

vi.mock("@/lib/firebase", () => ({
  db: {},
}));

vi.mock("@/lib/secure-api", () => ({
  checkLearningSessionActivity: vi.fn().mockResolvedValue(undefined),
  abandonLearningSession: mocks.abandonLearningSession,
  evaluatePhaseResponse: mocks.evaluatePhaseResponse,
  finalizeScorecard: mocks.finalizeScorecard,
  requestSessionSupport: mocks.requestSessionSupport,
  resumeTutorOpening: mocks.resumeTutorOpening,
  submitLearningSession: mocks.submitLearningSession,
}));

vi.mock("@/stores/auth-store", () => ({
  useAuthStore: (selector: (state: Record<string, unknown>) => unknown) => selector({
    firebaseUser: mocks.firebaseUser,
    userProfile: mocks.userProfile,
  }),
}));

vi.mock("@/app/components/shared/MathInput", () => ({
  MathInput: ({ label = "Your reasoning", value, onChange, notationOnly, disabled }: { label?: string; value: {plainText:string; latex?:string}; onChange: (value:{plainText:string; latex?:string})=>void; notationOnly?: boolean; disabled?: boolean }) => notationOnly
    ? <input aria-label="Mathematical expression editor" disabled={disabled} value={value.latex ?? ""} onChange={event=>onChange({...value,latex:event.target.value})} />
    : <label>{label}<textarea aria-label={label} value={value.plainText} onChange={event=>onChange({...value,plainText:event.target.value})} /></label>,
}));

function sessionSnapshot(id: string, overrides: Record<string, unknown> = {}) {
  const data = {
    schemaVersion: 5,
    workflowVersion: 6,
    revision: 0,
    studentId: "student-1",
    subjectId: "quantitative-methods",
    topicId: "probability",
    subject: "Quantitative Methods",
    topic: "Probability",
    difficulty: "Basic",
    problemId: "probability-basic-1",
    originalQuestion: "What is the probability of rolling an even number?",
    status: "in_progress",
    currentPhase: "problem_understanding",
    currentPrompt: "Restate the probability problem in your own words.",
    gateStates: {
      problem_understanding: { status: "pending", attemptCount: 0, correctiveCycleCount: 0 },
      relevant_information_identification: { status: "locked", attemptCount: 0, correctiveCycleCount: 0 },
      method_selection: { status: "locked", attemptCount: 0, correctiveCycleCount: 0 },
      formula_theorem_justification: { status: "locked", attemptCount: 0, correctiveCycleCount: 0 },
      guided_computation_or_proof: { status: "locked", attemptCount: 0, correctiveCycleCount: 0 },
      verification_and_checking: { status: "locked", attemptCount: 0, correctiveCycleCount: 0 },
      result_interpretation: { status: "locked", attemptCount: 0, correctiveCycleCount: 0 },
    },
    gateEvaluations: {},
    allowedSupport: ["socratic_prompt"],
    draft: null,
    scorecard: null,
    releasedSolution: null,
    promptAdjustment: "maintain",
    ...overrides,
  };

  return {
    id,
    exists: () => true,
    data: () => data,
  };
}

function projectedSession(overrides: Record<string, unknown> = {}) {
  return {
    ...sessionSnapshot("new-session").data(),
    id: "new-session", currentStage: "problem_understanding", needsOpening: false,
    stageProgress: Object.fromEntries(["problem_understanding", "method_selection", "computation", "interpretation"].map(stage => [stage, { stage, status: stage === "problem_understanding" ? "active" : "locked", acceptedGates: 0, totalGates: stage === "interpretation" ? 1 : 2 }])),
    ...overrides,
  };
}

function messageSnapshot(text: string) {
  return { docs: [{ id: "reply", data: () => ({ role: "assistant", phase: "problem_understanding", text }), get: () => ({ toMillis: () => 2 }) }] };
}

function renderSession(id = "new-session") {
  return render(
    <MemoryRouter initialEntries={[`/session/${id}/learn`]}>
      <Routes>
        <Route path="/session/:sessionId/learn" element={<SecureSession />} />
        <Route path="/student/history" element={<h1>Learning history</h1>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("SecureSession AI workflow v6 workflow", () => {
  beforeEach(() => {
    mocks.userProfile = {
      uid: "student-1",
      preferences: {
        mathKeyboardDefaultOpen: false,
        confirmBeforeLeavingSession: true,
      },
    };
    mocks.getDoc.mockReset();
    mocks.finalizeScorecard.mockReset();
    mocks.submitLearningSession.mockReset();
    mocks.evaluatePhaseResponse.mockReset();
    mocks.getDocs.mockReset().mockResolvedValue({docs:[]});
    mocks.requestSessionSupport.mockReset();
    mocks.resumeTutorOpening.mockReset();
    mocks.abandonLearningSession.mockReset();
    sessionStorage.clear();
  });

  afterEach(cleanup);

  it.each(["expired","abandoned","returned","submitted","reviewed"])("does not invent a saved scorecard for %s", async status => {
    mocks.getDoc.mockResolvedValue(sessionSnapshot("new-session",{status,scorecard:null}));
    renderSession();
    expect(await screen.findByText(/No saved scorecard is available/)).toBeVisible();
    expect(screen.queryByText(/Your saved scorecard is available/)).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Critical Thinking Scorecard" })).not.toBeInTheDocument();
  });

  it("reports the scorecard persisted with an expired session", async () => {
    mocks.getDoc.mockResolvedValue(sessionSnapshot("new-session",{status:"expired",scorecard:{total:80,criteria:{},generatedAt:1}}));
    renderSession();
    expect(await screen.findByText(/Your saved scorecard is available/)).toBeVisible();
  });

  it("replaces the repeated form and retains the reveal request across retries and remounts", async () => {
    mocks.getDoc.mockResolvedValue(sessionSnapshot("new-session", { currentPhase:"controlled_solution_release", revision:4, draft:{answer:{plainText:"legacy answer"},methodology:"saved",reflection:"saved"} }));
    mocks.finalizeScorecard.mockRejectedValue(new Error("Please retry generation."));
    const view = renderSession();
    const reveal = await screen.findByRole("button", {name:"View step-by-step solution"});
    expect(screen.queryByLabelText("Final answer")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Methodology")).not.toBeInTheDocument();
    fireEvent.click(reveal);
    await screen.findByText("Please retry generation.");
    const first = mocks.finalizeScorecard.mock.calls[0];
    expect(first).toEqual(["new-session",4,expect.any(String)]);
    view.unmount();
    renderSession();
    fireEvent.click(await screen.findByRole("button", {name:"View step-by-step solution"}));
    await waitFor(()=>expect(mocks.finalizeScorecard).toHaveBeenCalledTimes(2));
    expect(mocks.finalizeScorecard.mock.calls[1]).toEqual(first);
    expect(mocks.submitLearningSession).not.toHaveBeenCalled();
  });

  it("disables the reveal button while generating", async () => {
    mocks.getDoc.mockResolvedValue(sessionSnapshot("new-session", {currentPhase:"controlled_solution_release"}));
    let reject!: (error: Error) => void;
    mocks.finalizeScorecard.mockImplementation(()=>new Promise((_resolve, fail)=>{reject=fail;}));
    renderSession();
    fireEvent.click(await screen.findByRole("button", {name:"View step-by-step solution"}));
    const pending = screen.getByRole("button", {name:"Preparing solution..."});
    expect(pending).toBeDisabled();
    fireEvent.click(pending);
    expect(mocks.finalizeScorecard).toHaveBeenCalledTimes(1);
    await act(async()=>reject(new Error("Retry later.")));
  });

  it("reloads saved conversation and sends a natural question without a message selector",async()=>{
    mocks.getDoc.mockResolvedValue(sessionSnapshot("new-session"));
    mocks.getDocs.mockResolvedValue({docs:[{id:"opening",data:()=>({role:"assistant",phase:"problem_understanding",text:"Which quantity are you finding?"}),get:()=>({toMillis:()=>1})}]});
    mocks.evaluatePhaseResponse.mockRejectedValue(new Error("Free allowance paused; your work is saved."));
    renderSession();
    expect(await screen.findByText("Which quantity are you finding?")).toBeVisible();
    fireEvent.change(screen.getByLabelText("Message your tutor"),{target:{value:"What does equally likely mean?"}});
    expect(screen.queryByLabelText("Message type")).not.toBeInTheDocument();
    expect(screen.queryByText("Restate the probability problem in your own words.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Send message"}));
    await waitFor(()=>expect(mocks.evaluatePhaseResponse).toHaveBeenCalledWith(expect.objectContaining({intent:"answer",revision:0,response:expect.objectContaining({plainText:"What does equally likely mean?"})})));
    expect(await screen.findByRole("alert")).toHaveTextContent("Free allowance paused");
    expect(screen.getByLabelText("Message your tutor")).toHaveValue("What does equally likely mean?");
    expect(JSON.parse(sessionStorage.getItem("mindguide.draft.student-1.new-session")!).response.plainText).toBe("What does equally likely mean?");
  });

  it.each(["new-session", "follow-up-session"])(
    "opens the current AI workflow v6 learner workflow for %s",
    async (sessionId) => {
      mocks.getDoc.mockResolvedValue(sessionSnapshot(sessionId, {
        parentSessionId: sessionId === "follow-up-session" ? "returned-session" : null,
      }));

      renderSession(sessionId);

      await screen.findByRole("heading", { name: "Guided Learning: Quantitative Methods" });
      expect(screen.getByText("What is the probability of rolling an even number?")).toBeVisible();
      expect(screen.getByText("Restate the probability problem in your own words.")).toBeVisible();
      expect(screen.getByRole("button", { name: /send message/i })).toBeDisabled();
    },
  );

  it("handles keyboard input and blocks duplicate sends while a reply is pending", async () => {
    mocks.getDoc.mockResolvedValue(sessionSnapshot("new-session"));
    let reject!: (cause: Error) => void;
    mocks.evaluatePhaseResponse.mockImplementation(() => new Promise((_resolve, rejectPromise) => { reject = rejectPromise; }));
    renderSession();
    const composer = await screen.findByLabelText("Message your tutor");
    fireEvent.keyDown(composer, { key: "Enter" });
    expect(mocks.evaluatePhaseResponse).not.toHaveBeenCalled();
    fireEvent.change(composer, { target: { value: "I need help understanding the problem." } });
    fireEvent.keyDown(composer, { key: "Enter", shiftKey: true });
    fireEvent.keyDown(composer, { key: "Enter", isComposing: true });
    expect(mocks.evaluatePhaseResponse).not.toHaveBeenCalled();
    fireEvent.keyDown(composer, { key: "Enter" });
    fireEvent.keyDown(composer, { key: "Enter" });
    expect(mocks.evaluatePhaseResponse).toHaveBeenCalledTimes(1);
    expect(composer).toHaveValue("");
    expect(screen.getByText("I need help understanding the problem.")).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent("Your tutor is thinking");
    expect(screen.getByRole("button", { name: "Send message" })).toBeDisabled();
    await act(async () => reject(new Error("Try again shortly.")));
    expect(composer).toHaveValue("I need help understanding the problem.");
    expect(composer).toHaveFocus();
    fireEvent.keyDown(composer, { key: "Enter" });
    expect(mocks.evaluatePhaseResponse.mock.calls[1][0].requestId).toBe(mocks.evaluatePhaseResponse.mock.calls[0][0].requestId);
    await act(async () => reject(new Error("Try again shortly.")));
  });

  it("restores a saved equation draft and sends it from the single composer", async () => {
    mocks.getDoc.mockResolvedValue(sessionSnapshot("new-session"));
    sessionStorage.setItem("mindguide.draft.student-1.new-session", JSON.stringify({ revision: 0, draft: { answer: { plainText: "" }, methodology: "", reflection: "" }, response: { plainText: "", latex: "x^2" } }));
    mocks.evaluatePhaseResponse.mockRejectedValue(new Error("Offline"));
    renderSession();
    await screen.findByLabelText("Message your tutor");
    expect(screen.queryByLabelText("Mathematical expression editor")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Edit equation/ }));
    expect(screen.getByLabelText("Mathematical expression editor")).toHaveValue("x^2");
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    await screen.findByRole("alert");
    expect(mocks.evaluatePhaseResponse).toHaveBeenCalledWith(expect.objectContaining({ response: { plainText: "", latex: "x^2" } }));
  });

  it("requests the strongest allowed hint and shows the saved reply once", async () => {
    const session = projectedSession({ allowedSupport: ["socratic_prompt", "targeted_hint"] });
    mocks.getDoc.mockResolvedValue(sessionSnapshot("new-session", { allowedSupport: session.allowedSupport }));
    mocks.requestSessionSupport.mockResolvedValue({ session: { ...session, revision: 1 }, level: "targeted_hint", title: "Hint", content: ["Look at the possible outcomes."] });
    renderSession();
    await screen.findByLabelText("Message your tutor");
    mocks.getDocs.mockResolvedValue(messageSnapshot("Look at the possible outcomes."));
    fireEvent.click(screen.getByRole("button", { name: "I need a hint" }));
    await waitFor(() => expect(mocks.requestSessionSupport).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "new-session", revision: 0, requestedLevel: "targeted_hint", requestId: expect.any(String) })));
    expect(await screen.findByText("Look at the possible outcomes.")).toBeVisible();
    expect(screen.getAllByText("Look at the possible outcomes.")).toHaveLength(1);
    expect(mocks.evaluatePhaseResponse).not.toHaveBeenCalled();
  });

  it("retries the tutor opening before enabling the composer", async () => {
    mocks.getDoc.mockResolvedValue(sessionSnapshot("new-session", { needsOpening: true }));
    mocks.resumeTutorOpening.mockResolvedValue({ session: projectedSession({ needsOpening: false }) });
    renderSession();
    expect(await screen.findByLabelText("Message your tutor")).toBeDisabled();
    expect(screen.getByRole("button", { name: "I need a hint" })).toBeDisabled();
    mocks.getDocs.mockResolvedValue(messageSnapshot("What do you notice first?"));
    fireEvent.click(screen.getByRole("button", { name: "Start AI conversation" }));
    expect(await screen.findByText("What do you notice first?")).toBeVisible();
    expect(screen.getByLabelText("Message your tutor")).toBeEnabled();
    expect(mocks.resumeTutorOpening).toHaveBeenCalledWith("new-session", 0);
  });

  it("keeps a confirmed reply when the history refresh fails and does not resend it", async () => {
    mocks.getDoc.mockResolvedValue(sessionSnapshot("new-session"));
    mocks.evaluatePhaseResponse.mockResolvedValue({ session: projectedSession({ revision: 1 }), nextPrompt: "Which outcomes count?", tutorMessage: { id: "reply", role: "assistant", text: "Which outcomes count?", phase: "problem_understanding", createdAt: 2 } });
    renderSession();
    const composer = await screen.findByLabelText("Message your tutor");
    mocks.getDocs.mockRejectedValue(new Error("History is temporarily unavailable."));
    fireEvent.change(composer, { target: { value: "I am finding the chance of an even result." } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("History is temporarily unavailable");
    expect(screen.getByText("Which outcomes count?")).toBeVisible();
    expect(screen.getByText("I am finding the chance of an even result.")).toBeVisible();
    expect(composer).toHaveValue("");
    expect(screen.getByRole("button", { name: "Send message" })).toBeDisabled();
  });

  it("preserves the reading position and provides a jump to the latest message", async () => {
    mocks.getDoc.mockResolvedValue(sessionSnapshot("new-session"));
    mocks.requestSessionSupport.mockResolvedValue({ session: projectedSession({ revision: 1 }), level: "socratic_prompt", title: "Hint", content: ["Which outcomes count?"] });
    renderSession();
    await screen.findByLabelText("Message your tutor");
    const viewport = screen.getByRole("log").parentElement!.parentElement!;
    Object.defineProperties(viewport, { scrollHeight: { configurable: true, value: 2000 }, clientHeight: { configurable: true, value: 400 } });
    viewport.scrollTop = 100;
    fireEvent.scroll(viewport);
    mocks.getDocs.mockResolvedValue(messageSnapshot("Which outcomes count?"));
    fireEvent.click(screen.getByRole("button", { name: "I need a hint" }));
    await screen.findByText("Which outcomes count?");
    expect(viewport.scrollTop).toBe(100);
    fireEvent.click(screen.getByRole("button", { name: "Jump to latest" }));
    expect(viewport.scrollTop).toBe(2000);
    expect(screen.queryByRole("button", { name: "Jump to latest" })).not.toBeInTheDocument();
  });

  it("closes to history without abandoning and disables unavailable hints", async () => {
    mocks.userProfile = {
      uid: "student-1",
      preferences: {
        mathKeyboardDefaultOpen: false,
        confirmBeforeLeavingSession: false,
      },
    };
    mocks.getDoc.mockResolvedValue(sessionSnapshot("new-session", { allowedSupport: [] }));
    renderSession();
    await screen.findByLabelText("Message your tutor");
    expect(screen.getByRole("button", { name: "I need a hint" })).toBeDisabled();
    fireEvent.click(screen.getByRole("link", { name: "Close session and return to history" }));
    expect(await screen.findByRole("heading", { name: "Learning history" })).toBeVisible();
    expect(mocks.abandonLearningSession).not.toHaveBeenCalled();
  });

  it("confirms before leaving an active reasoning stage when confirmBeforeLeavingSession is enabled", async () => {
    mocks.getDoc.mockResolvedValue(sessionSnapshot("new-session"));
    renderSession();
    await screen.findByLabelText("Message your tutor");

    fireEvent.click(screen.getByRole("link", { name: "Close session and return to history" }));
    expect(await screen.findByRole("heading", { name: "Leave active session?" })).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Stay in session" }));
    expect(screen.queryByRole("heading", { name: "Leave active session?" })).toBeNull();
    expect(screen.getByLabelText("Message your tutor")).toBeVisible();

    fireEvent.click(screen.getByRole("link", { name: "Close session and return to history" }));
    fireEvent.click(await screen.findByRole("button", { name: "Leave session" }));
    expect(await screen.findByRole("heading", { name: "Learning history" })).toBeVisible();
  });

  it("opens the math equation toolbar automatically when mathKeyboardDefaultOpen is enabled", async () => {
    mocks.userProfile = {
      uid: "student-1",
      preferences: {
        mathKeyboardDefaultOpen: true,
        confirmBeforeLeavingSession: true,
      },
    };
    mocks.getDoc.mockResolvedValue(sessionSnapshot("new-session"));
    renderSession();
    await screen.findByLabelText("Message your tutor");
    expect(screen.getByLabelText("Mathematical expression editor")).toBeVisible();
    expect(screen.getByRole("button", { name: "Hide equation" })).toHaveAttribute("aria-expanded", "true");
  });

  it("shows actual mastery progress in the compact Gemini-style header without rigid stage boxes or phase badges", async () => {
    mocks.getDoc.mockResolvedValue(sessionSnapshot("new-session", {
      currentPhase: "method_selection",
      gateStates: {
        problem_understanding: { status: "accepted" },
        relevant_information_identification: { status: "accepted" },
        method_selection: { status: "pending" },
      },
    }));
    renderSession();
    expect(await screen.findByRole("progressbar", { name: "Learning progress" })).toHaveAttribute("aria-valuenow", "25");
    expect(screen.queryByRole("list", { name: "Four Socratic learning stages" })).not.toBeInTheDocument();
    expect(screen.queryByText("Session details")).not.toBeInTheDocument();
    expect(screen.queryByText(/reasoning checks/)).not.toBeInTheDocument();
  });

  it("keeps an incompatible schema-v3 session out of the current workflow", async () => {
    mocks.getDoc.mockResolvedValue(sessionSnapshot("legacy-session", { schemaVersion: 3 }));

    renderSession("legacy-session");

    expect(await screen.findByText("Session unavailable")).toBeVisible();
    expect(screen.getByText(/incompatible legacy workflow/i)).toBeVisible();
  });

  it("reloads a scored session and continues to immutable submission", async () => {
    const scorecard = {
      total: 84,
      feedback: "Your reasoning is strong and your verification can be clearer.",
      generatedAt: 1,
      criteria: Object.fromEntries([
        ["accuracy", 22],
        ["logicalValidity", 20],
        ["methodSelection", 21],
        ["explanationQuality", 21],
      ].map(([category, score]) => [category, {
        category,
        score,
        evidence: [`${category} evidence`],
        reason: `${category} reason`,
        improvementAdvice: `${category} advice`,
        confidence: "high",
        source: "deterministic",
      }])),
    };
    const releasedSolution = {
      method: "Count the equally likely outcomes.",
      justification: "Three of six outcomes are even.",
      steps: ["List the outcomes", "Count the even outcomes"],
      answer: "1/2",
      verification: "3 divided by 6 simplifies to 1/2.",
      interpretation: "An even result occurs half of the time.",
      releasedAt: 1,
    };
    const allAccepted = Object.fromEntries([
      "problem_understanding",
      "relevant_information_identification",
      "method_selection",
      "formula_theorem_justification",
      "guided_computation_or_proof",
      "verification_and_checking",
      "result_interpretation",
    ].map(phase => [phase, { status: "accepted", attemptCount: 1, correctiveCycleCount: 0 }]));
    mocks.getDoc.mockResolvedValue(sessionSnapshot("scored-session", {
      revision: 8,
      status: "ready_for_submission",
      currentPhase: "critical_thinking_scorecard",
      currentPrompt: "Review and submit your learning record.",
      gateStates: allAccepted,
      scorecard,
      releasedSolution,
    }));
    mocks.submitLearningSession.mockResolvedValue({
      session: {
        id: "scored-session",
        schemaVersion: 5,
        workflowVersion: 6,
        revision: 9,
        studentId: "student-1",
        subjectId: "quantitative-methods",
        topicId: "probability",
        subject: "Quantitative Methods",
        topic: "Probability",
        difficulty: "Basic",
        problemId: "probability-basic-1",
        originalQuestion: "What is the probability of rolling an even number?",
        status: "submitted",
        currentPhase: "critical_thinking_scorecard",
        currentStage: "interpretation",
        currentInternalGate: null,
        currentPrompt: "Review and submit your learning record.",
        stageProgress: Object.fromEntries([
          ["problem_understanding", 2],
          ["method_selection", 2],
          ["computation", 1],
          ["interpretation", 2],
        ].map(([stage, totalGates]) => [stage, {
          stage,
          status: "completed",
          acceptedGates: totalGates,
          totalGates,
        }])),
        gates: {},
        allowedSupport: [],
        draft: null,
        scorecard,
        releasedSolution,
        adaptiveRecommendation: null,
        configurationVersions: null,
        promptAdjustment: "maintain",
        createdAt: 1,
        updatedAt: 2,
        learningCompletedAt: 2,
      },
    });

    renderSession("scored-session");

    expect(await screen.findByText("Unlocked worked solution")).toBeVisible();
    expect(screen.getByText("Three of six outcomes are even.")).toBeVisible();
    expect(
      screen.queryByRole("region", { name: "Critical Thinking Scorecard" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("84/100")).not.toBeInTheDocument();

    const submit = screen.getByRole("button", {
      name: /finish session & view scorecard/i,
    });
    fireEvent.click(submit);

    await waitFor(() => {
      expect(mocks.submitLearningSession).toHaveBeenCalledWith("scored-session", 8);
    });
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Session submitted" })).toBeVisible();
    });
    const scorecardRegion = screen.getByRole("region", { name: "Critical Thinking Scorecard" });
    expect(scorecardRegion).toBeVisible();
    expect(within(scorecardRegion).getByText("84/100")).toBeVisible();
    expect(within(scorecardRegion).getByText("Your reasoning is strong and your verification can be clearer.")).toBeVisible();
    expect(screen.queryByText("Unlocked worked solution")).not.toBeInTheDocument();
    expect(screen.queryByText("Three of six outcomes are even.")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View learning history" })).toHaveAttribute(
      "href",
      "/student/history",
    );
    expect(screen.getByRole("link", { name: "Back to dashboard" })).toHaveAttribute(
      "href",
      "/student/dashboard",
    );
    expect(
      screen.queryByRole("link", { name: "Review solution & transcript" }),
    ).not.toBeInTheDocument();
  });

  it("keeps internal lastDiagnosis metadata out of the student conversation UI", async () => {
    mocks.getDoc.mockResolvedValue(sessionSnapshot("new-session", {
      currentPhase: "method_selection",
      lastDiagnosis: {
        category: "weak_justification",
        evidence: ["Only named mean."],
        confidence: "medium",
        severity: "moderate",
        targetPhase: "method_selection",
        correctivePrompt: "Why does the arithmetic mean apply here?",
        resolutionStatus: "open",
        source: "ai",
        incorrectStep: "mean",
        explanation: "Naming a formula alone does not establish its conditions.",
        recommendedAction: "Link equal observation weights to the givens.",
      },
    }));
    const firstRender = renderSession();
    await screen.findByLabelText("Message your tutor");
    expect(screen.queryByRole("region", { name: "Reasoning diagnosis" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Possible misconception detected/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Reviewed step:/i)).not.toBeInTheDocument();
    firstRender.unmount();

    mocks.getDoc.mockResolvedValue(sessionSnapshot("new-session-high", {
      currentPhase: "method_selection",
      lastDiagnosis: {
        category: "weak_justification",
        evidence: ["Only named mean."],
        confidence: "high",
        severity: "moderate",
        targetPhase: "method_selection",
        correctivePrompt: "Why does the arithmetic mean apply here?",
        resolutionStatus: "open",
        source: "ai",
        incorrectStep: "mean",
        explanation: "Naming a formula alone does not establish its conditions.",
        recommendedAction: "Link equal observation weights to the givens.",
      },
    }));
    renderSession("new-session-high");
    await screen.findByLabelText("Message your tutor");
    expect(screen.queryByRole("region", { name: "Reasoning diagnosis" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Diagnostic Feedback/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Next step:/i)).not.toBeInTheDocument();
  });

  it("progresses hints sequentially through allowedSupport without rendering cluttered tier badges", async () => {
    const session = projectedSession({
      allowedSupport: ["socratic_prompt", "targeted_hint", "stronger_hint", "partial_step"],
      supportHistory: [],
    });
    mocks.getDoc.mockResolvedValue(sessionSnapshot("new-session", {
      allowedSupport: session.allowedSupport,
      supportHistory: [],
    }));
    mocks.requestSessionSupport.mockResolvedValueOnce({
      session: {
        ...session,
        revision: 1,
        supportHistory: [{ phase: "problem_understanding", level: "targeted_hint", title: "Guided hint", content: ["Hint 1"], requestedAt: 1 }],
      },
      level: "targeted_hint",
      title: "Guided hint",
      content: ["Hint 1"],
    });
    const view = renderSession();
    await screen.findByLabelText("Message your tutor");
    expect(screen.queryByText(/Level 1 · Conceptual hint unlocked/i)).not.toBeInTheDocument();
    mocks.getDocs.mockResolvedValue(messageSnapshot("Hint 1"));
    fireEvent.click(screen.getByRole("button", { name: "I need a hint" }));
    await waitFor(() =>
      expect(mocks.requestSessionSupport).toHaveBeenCalledWith(
        expect.objectContaining({ requestedLevel: "targeted_hint" }),
      ),
    );
    expect(await screen.findByText("Hint 1")).toBeVisible();
    view.unmount();
  });

  it("separates local tab draft feedback from confirmed account saving and keeps requestId on Retry sending", async () => {
    mocks.getDoc.mockResolvedValue(sessionSnapshot("new-session"));
    mocks.evaluatePhaseResponse
      .mockRejectedValueOnce(new Error("Temporary network issue."))
      .mockResolvedValueOnce({
        session: projectedSession({ revision: 1 }),
        nextPrompt: "Explain your chosen method.",
        tutorMessage: {
          id: "tutor-1",
          role: "assistant",
          text: "Explain your chosen method.",
          phase: "problem_understanding",
          createdAt: 2,
        },
      });

    renderSession();
    const composer = await screen.findByLabelText("Message your tutor");
    fireEvent.change(composer, { target: { value: "Given: a fair six-sided die." } });
    expect(screen.getByText("Draft saved in this tab.")).toBeVisible();
    expect(screen.queryByText("Saved to your account.")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    expect(await screen.findByText("Unable to save. Try again.")).toBeVisible();
    expect(composer).toHaveValue("Given: a fair six-sided die.");

    const retryButton = screen.getByRole("button", { name: "Retry sending" });
    fireEvent.click(retryButton);
    await waitFor(() => expect(mocks.evaluatePhaseResponse).toHaveBeenCalledTimes(2));
    expect(mocks.evaluatePhaseResponse.mock.calls[1][0].requestId).toBe(
      mocks.evaluatePhaseResponse.mock.calls[0][0].requestId,
    );
    expect(await screen.findByText("Saved to your account.")).toBeVisible();
  });

  it("tracks mastery progress at 75% when only interpretation remains without rigid stage subtitles", async () => {
    mocks.getDoc.mockResolvedValue(
      sessionSnapshot("new-session", {
        currentPhase: "verification_and_checking",
        gateStates: {
          problem_understanding: { status: "accepted", attemptCount: 1, correctiveCycleCount: 0 },
          relevant_information_identification: { status: "accepted", attemptCount: 1, correctiveCycleCount: 0 },
          method_selection: { status: "accepted", attemptCount: 1, correctiveCycleCount: 0 },
          formula_theorem_justification: { status: "accepted", attemptCount: 1, correctiveCycleCount: 0 },
          guided_computation_or_proof: { status: "accepted", attemptCount: 1, correctiveCycleCount: 0 },
          verification_and_checking: { status: "pending", attemptCount: 0, correctiveCycleCount: 0 },
          result_interpretation: { status: "locked", attemptCount: 0, correctiveCycleCount: 0 },
        },
      }),
    );

    renderSession();
    await screen.findByLabelText("Message your tutor");
    expect(screen.getByRole("progressbar", { name: "Learning progress" })).toHaveAttribute(
      "aria-valuenow",
      "75",
    );
    expect(screen.queryByRole("list", { name: "Four Socratic learning stages" })).not.toBeInTheDocument();
  });

  it("toggles Current problem and shows submitted turns without leaking lastDiagnosis in Previous reasoning", async () => {
    mocks.getDoc.mockResolvedValue(
      sessionSnapshot("new-session", {
        currentPhase: "method_selection",
        lastDiagnosis: {
          category: "weak_justification",
          evidence: ["SECRET_DIAGNOSIS_EVIDENCE"],
          confidence: "high",
          severity: "moderate",
          targetPhase: "method_selection",
          correctivePrompt: "Why does it apply?",
          resolutionStatus: "open",
          source: "ai",
          explanation: "HIDDEN_AI_REASONING_NOTE",
        },
      }),
    );
    mocks.getDocs.mockResolvedValue({
      docs: [
        {
          id: "t1",
          data: () => ({ role: "student", phase: "problem_understanding", text: "Even sides are 2, 4, 6." }),
          get: () => ({ toMillis: () => 1 }),
        },
        {
          id: "t2",
          data: () => ({ role: "assistant", phase: "method_selection", text: "Which formula counts favourable outcomes?" }),
          get: () => ({ toMillis: () => 2 }),
        },
      ],
    });

    renderSession();
    await screen.findByLabelText("Message your tutor");

    const problemToggle = screen.getByRole("button", { name: /current problem/i });
    expect(problemToggle).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(problemToggle);
    expect(problemToggle).toHaveAttribute("aria-expanded", "false");

    expect(screen.queryByText("Session details")).not.toBeInTheDocument();
    expect(screen.queryByText(/SECRET_DIAGNOSIS_EVIDENCE/)).not.toBeInTheDocument();
    expect(screen.queryByText(/HIDDEN_AI_REASONING_NOTE/)).not.toBeInTheDocument();
  });

  it("omits legacy recoveryMode banners while keeping I need a hint available", async () => {
    const supportHistory = [
      { phase: "problem_understanding", level: "targeted_hint", title: "Guided hint", content: ["Hint 1"], requestedAt: 1 },
    ];
    const session = projectedSession({
      recoveryMode: true,
      allowedSupport: ["socratic_prompt", "targeted_hint"],
      supportHistory,
    });
    mocks.getDoc.mockResolvedValue(sessionSnapshot("new-session", {
      recoveryMode: true,
      allowedSupport: session.allowedSupport,
      supportHistory,
    }));
    mocks.requestSessionSupport.mockResolvedValueOnce({
      session: { ...session, revision: 1 },
      level: "socratic_prompt",
      title: "Guided hint",
      content: ["Try focusing on the requested quantity."],
    });
    renderSession();
    await screen.findByLabelText("Message your tutor");
    expect(screen.queryByText(/Guided recovery active/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "I need a hint" }));
    await waitFor(() =>
      expect(mocks.requestSessionSupport).toHaveBeenCalledWith(
        expect.objectContaining({ requestedLevel: "socratic_prompt" }),
      ),
    );
  });

  it("keeps the hint button clean and enabled even after partial_step has been used", async () => {
    const supportHistory = [
      { phase: "problem_understanding", level: "targeted_hint", title: "Guided hint", content: ["Hint 1"], requestedAt: 1 },
      { phase: "problem_understanding", level: "stronger_hint", title: "Guided hint", content: ["Hint 2"], requestedAt: 2 },
      { phase: "problem_understanding", level: "partial_step", title: "Guided hint", content: ["Hint 3"], requestedAt: 3 },
    ];
    mocks.getDoc.mockResolvedValue(sessionSnapshot("new-session", {
      allowedSupport: ["socratic_prompt", "targeted_hint", "stronger_hint", "partial_step"],
      supportHistory,
    }));
    renderSession();
    await screen.findByLabelText("Message your tutor");
    expect(screen.getByRole("button", { name: "I need a hint" })).toBeEnabled();
    expect(
      screen.queryByText(/All hint levels used/i),
    ).not.toBeInTheDocument();
  });

  it("renders custom problem LaTeX via KaTeX instead of raw markup in the current problem panel", async () => {
    mocks.getDoc.mockResolvedValue(sessionSnapshot("new-session", {
      problemMode: "free_form",
      problemId: null,
      difficulty: null,
      originalQuestion: "Given f(x) = x^{2}+\\frac{2x}{3} , find f(3)",
      originalProblemText: "Given f(x) = [math] , find f(3)",
      originalProblemLatex: "x^{2}+\\frac{2x}{3}",
    }));
    const { container } = renderSession();
    await screen.findByLabelText("Message your tutor");

    const panel = container.querySelector("#current-problem-panel");
    expect(panel).not.toBeNull();
    expect(panel?.querySelector(".katex")).not.toBeNull();
    expect(panel?.querySelector(".katex-html")?.textContent).not.toContain("\\frac");
    expect(panel?.textContent).not.toContain("[math]");
    expect(panel?.textContent).toContain("Given f(x) =");
    expect(panel?.textContent).toContain(", find f(3)");
  });

  it("renders delimited LaTeX inside the unlocked worked solution via KaTeX instead of raw markup", async () => {
    const scorecard = {
      total: 88,
      feedback: "Clear complement reasoning.",
      generatedAt: 1,
      criteria: Object.fromEntries([
        ["accuracy", 22],
        ["logicalValidity", 22],
        ["methodSelection", 22],
        ["explanationQuality", 22],
      ].map(([category, score]) => [category, {
        category,
        score,
        evidence: ["Used $P(A) = 1 - P(A^c)$."],
        reason: "Sound reasoning.",
        improvementAdvice: "Keep verifying steps.",
        confidence: "high",
        source: "ai",
      }])),
    };
    const releasedSolution = {
      method: "Complement rule",
      justification: "Using $P(A) = 1 - P(A^c)$ simplifies finding at least one 6.",
      steps: ["Total outcomes: $6 \\times 6 = 36$."],
      answer: "$\\frac{11}{36}$",
      verification: "Summing directly gives $\\frac{5}{36} + \\frac{5}{36} + \\frac{1}{36} = \\frac{11}{36}$.",
      interpretation: "The chance of at least one 6 is $\\frac{11}{36}$.",
      releasedAt: 1,
    };
    const allAccepted = Object.fromEntries([
      "problem_understanding",
      "relevant_information_identification",
      "method_selection",
      "formula_theorem_justification",
      "guided_computation_or_proof",
      "verification_and_checking",
      "result_interpretation",
    ].map(phase => [phase, { status: "accepted", attemptCount: 1, correctiveCycleCount: 0 }]));
    mocks.getDoc.mockResolvedValue(sessionSnapshot("math-solution", {
      status: "ready_for_submission",
      currentPhase: "critical_thinking_scorecard",
      gateStates: allAccepted,
      scorecard,
      releasedSolution,
    }));

    const { container } = renderSession("math-solution");
    await screen.findByText("Unlocked worked solution");
    const katexHtmlNodes = Array.from(container.querySelectorAll(".katex-html"));
    expect(katexHtmlNodes.length).toBeGreaterThanOrEqual(5);
    expect(katexHtmlNodes.map(node => node.textContent).join(" ")).not.toContain("\\frac");
    expect(container.textContent).not.toContain("$P(A)");
    expect(container.textContent).not.toContain("$\\frac");
  });

  it("allows ending an active session early with confirmation and resets stale save status on reload", async () => {
    mocks.getDoc.mockResolvedValue(sessionSnapshot("new-session"));
    mocks.evaluatePhaseResponse.mockRejectedValueOnce(new Error("Temporary save error"));
    mocks.abandonLearningSession.mockResolvedValue({
      session: projectedSession({ status: "abandoned", revision: 1 }),
    });

    renderSession("new-session");
    const composer = await screen.findByLabelText("Message your tutor");
    fireEvent.change(composer, { target: { value: "My first step." } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Temporary save error");
    expect(screen.getByText("Unable to save. Try again.")).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Reload saved progress" }));
    await waitFor(() => expect(screen.queryByText("Unable to save. Try again.")).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "End early" }));
    expect(await screen.findByRole("alertdialog")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "End session early" }));
    await waitFor(() => expect(mocks.abandonLearningSession).toHaveBeenCalledWith("new-session"));
    expect(await screen.findByRole("heading", { name: "Learning history" })).toBeVisible();
  });
});
