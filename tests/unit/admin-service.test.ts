import { beforeEach, describe, expect, it, vi } from "vitest";
const memory = vi.hoisted(() => ({ records: new Map<string, any>(), uid: "alice", failCommit: false, queue: Promise.resolve(), serial: 0, commits: 0, failAt: 0, denied: "" }));
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { get currentUser() { return { uid: memory.uid, email: `${memory.uid}@test.invalid`, getIdTokenResult: async () => ({ claims: { role: "admin" } }) }; } }, firebaseSetupMessage: "Firebase is not configured." }));
vi.mock("firebase/firestore", async importOriginal => {
  const original = await importOriginal<typeof import("firebase/firestore")>();
  const snapshot = (path: string) => ({ ref: { path }, id: path.split("/").at(-1)!, exists: () => memory.records.has(path), data: () => memory.records.get(path), get: (field: string) => field.split(".").reduce((value, key) => value?.[key], memory.records.get(path)) });
  return {
    ...original,
    doc: (base: any, ...parts: string[]) => { const path = base.path ? base.path + "/" + (parts.join("/") || `auto-${++memory.serial}`) : parts.join("/"); return { path, id: path.split("/").at(-1) }; },
    collection: (_db: unknown, ...parts: string[]) => ({ path: parts.join("/"), id: parts.at(-1) }),
    where: (field: string, _operator: string, value: unknown) => ({ field, value }),
    query: (ref: any, ...filters: any[]) => ({ ...ref, filters }),
    getDoc: async (ref: any) => snapshot(ref.path),
    getDocs: async (ref: any) => {
      if (ref.path === memory.denied) throw new Error("Read denied");
      const docs = [...memory.records.keys()].filter(path => path.startsWith(ref.path + "/") && path.split("/").length === ref.path.split("/").length + 1)
        .map(snapshot).filter(item => (ref.filters ?? []).every((filter: any) => item.get(filter.field) === filter.value));
      return { docs, size: docs.length };
    },
    setDoc: async (ref: any, value: any) => { if (memory.failCommit) throw new Error("Write failed"); memory.records.set(ref.path, value); },
    serverTimestamp: () => original.Timestamp.now(),
    runTransaction: (_db: unknown, operation: any) => {
      const result = memory.queue.then(async () => {
        const writes: Array<() => void> = [];
        const tx = {
          get: async (ref: any) => { if (writes.length) throw new Error("Transaction read after write"); return snapshot(ref.path); },
          delete: (ref: any) => writes.push(() => memory.records.delete(ref.path)),
          set: (ref: any, value: any, options?: any) => writes.push(() => memory.records.set(ref.path, options?.merge ? { ...memory.records.get(ref.path), ...value } : value)),
          update: (ref: any, value: any) => writes.push(() => memory.records.set(ref.path, { ...memory.records.get(ref.path), ...value })),
        };
        const value = await operation(tx);
        memory.commits++;
        if (memory.commits === memory.failAt) throw new Error("Batch connection interrupted");
        if (memory.failCommit) { memory.failCommit = false; throw new Error("Connection interrupted before commit"); }
        writes.forEach(write => write());
        return value;
      });
      memory.queue = result.then(() => undefined, () => undefined);
      return result;
    },
  };
});
import { adminOperation } from "@/lib/admin-service";
const requestId = "11111111-1111-4111-8111-111111111111";
const reason = "Verified administrator operation";
const invoke = (name: string, value: object) => adminOperation(name, { requestId, ...value });
const audits = () => [...memory.records.entries()].filter(([path]) => path.startsWith("audit_logs/"));
beforeEach(() => {
  memory.records.clear(); memory.uid = "admin"; memory.failCommit = false; memory.queue = Promise.resolve(); memory.serial = 0; memory.commits = 0; memory.failAt = 0; memory.denied = "";
  memory.records.set("users/admin", { role: "admin", status: "active" });
  memory.records.set("users/student", { role: "student", status: "active" });
});
describe("actual administrator service with in-memory Firestore", () => {
  it("denies learner report exports", async () => {
    memory.uid="student";
    await expect(invoke("adminExportReport",{kind:"activity",output:"csv",exportReason:reason})).rejects.toThrow();
  });
  it("exports filtered statuses and subjects without exposing identity in session IDs", async () => {
    memory.records.set("sessions/private-uid_session",{studentId:"private-uid",studentName:"Private Name",subject:"Discrete Mathematics",topic:"Logic",status:"expired",createdAt:100});
    memory.records.set("sessions/other",{studentId:"private-uid",subject:"Quantitative Methods",topic:"Descriptive Statistics",status:"submitted",createdAt:200});
    const exported=await invoke("adminExportReport",{kind:"activity",output:"csv",exportReason:reason,subject:"Discrete Mathematics",topic:"Logic",from:100,to:100});
    expect(exported.rows).toHaveLength(1);
    expect(exported.totalRows).toBe(1);
    expect(exported.rows[0]).toMatchObject({status:"expired",subject:"Discrete Mathematics",topic:"Logic"});
    expect(exported.csv).toContain('"status"');
    expect(exported.csv).not.toContain("private-uid");
    expect(exported.csv).not.toContain("Private Name");
    const identified=await invoke("adminExportReport",{kind:"activity",output:"csv",exportReason:reason,includeIdentity:true});
    expect(identified.csv).toContain("Private Name");
  });
  it("reactivates a deactivated learner directly with audit and preserves unrelated records", async () => {
    memory.records.set("users/student", {role:"student",status:"deactivated"});
    memory.records.set("sessions/saved", {studentId:"student",status:"submitted",scorecard:{total:80}});
    const before=structuredClone(memory.records.get("sessions/saved"));
    await invoke("adminManageUser",{userId:"student",action:"activate",reason});
    expect(memory.records.get("users/student")).toMatchObject({role:"student",status:"active"});
    expect(memory.records.get("sessions/saved")).toEqual(before);
    expect(audits()).toHaveLength(1);
  });
  it.each(["anonymized","unknown"])("rejects activation from %s", async status => {
    memory.records.set("users/student",{role:"student",status});
    await expect(invoke("adminManageUser",{userId:"student",action:"activate",reason})).rejects.toThrow("transition");
    expect(audits()).toHaveLength(0);
  });
  it("rejects suspension of a deactivated learner without writes", async () => {
    const before = { role: "student", status: "deactivated" };
    memory.records.set("users/student", before);
    await expect(invoke("adminManageUser", { userId: "student", action: "suspend", reason })).rejects.toThrow("transition");
    expect(memory.records.get("users/student")).toEqual(before);
    expect(audits()).toHaveLength(0);
    expect(memory.commits).toBe(0);
  });
  it.each([
    ["formula_theorem_references", { kind: "formula", statement: "sum / count", domain: "Quantitative Methods", status: "draft" }],
    ["socratic_prompt_bank", { problemId: "question", phase: "problem_understanding", prompt: "What is requested?", status: "draft" }],
    ["misconception_categories", { name: "Calculation", correctivePrompt: "Check the calculation.", status: "draft" }],
    ["difficulty_policies", { minimumCompletedSessions: 2, increaseScoreThreshold: 80, decreaseScoreThreshold: 50, maxHintsForIncrease: 1, arithmeticErrorAloneLowersDifficulty: false, status: "draft" }],
    ["problems", { subjectId: "quantitative-methods", topicId: "quantitative-methods-descriptive-statistics", subject: "Quantitative Methods", topic: "Descriptive Statistics", difficulty: "Basic", variant: 1, problemText: "Find the mean of the given values.", supportedResponseFormats: ["text"], formulaTheoremReferenceIds: ["formula"], status: "draft", privateSolution: { expectedConcepts: ["mean"], workedSteps: ["Sum then divide."], finalAnswer: "8", interpretation: "The mean is 8.", answerSpecification: { kind: "number", value: 8 } } }],
  ])("creates and updates %s with versioning and audit, then archives", async (collection, value) => {
    memory.records.set("subjects/quantitative-methods", { name: "Quantitative Methods", status: "approved" });
    memory.records.set("topics/quantitative-methods-descriptive-statistics", { name: "Descriptive Statistics", subjectId: "quantitative-methods", status: "approved" });
    memory.records.set("formula_theorem_references/formula", { status: "approved" });
    memory.records.set("problems/question", { status: "draft" });
    await invoke("adminUpsertContent", { collection, id: "created", value });
    expect(memory.records.get(`${collection}/created`).version).toBe(1);
    await invoke("adminUpsertContent", { collection, id: "created", value });
    expect(memory.records.get(`${collection}/created`).version).toBe(2);
    await invoke("adminArchiveContent", { collection, id: "created" });
    expect(memory.records.get(`${collection}/created`).status).toBe("archived");
    expect(audits()).toHaveLength(3);
  });
  it("saves the fixed curriculum and prevents duplicate IDs or removal", async () => {
    await invoke("adminUpsertContent", { collection: "subjects", id: "quantitative-methods", value: { name: "Quantitative Methods", description: "Validated subject", status: "approved" } });
    await invoke("adminUpsertContent", { collection: "topics", id: "quantitative-methods-descriptive-statistics", value: { subjectId: "quantitative-methods", subject: "Quantitative Methods", name: "Descriptive Statistics", status: "approved" } });
    expect(memory.records.get("topics/quantitative-methods-descriptive-statistics").subtopics).toHaveLength(4);
    await expect(invoke("adminArchiveContent", { collection: "topics", id: "quantitative-methods-descriptive-statistics" })).rejects.toThrow("fixed");
    await expect(invoke("adminUpsertContent", { collection: "subjects", id: "duplicate", value: { name: "Quantitative Methods", description: "Duplicate", status: "approved" } })).rejects.toThrow("validated subject");
  });
  it("allows only an active administrator to enter the question-bank readiness review", async () => {
    const result = await invoke("adminCatalogReadiness", {});
    expect(result.cells).toBeDefined();
    for (const profile of [{role:"student",status:"active"},{role:"admin",status:"suspended"}]) {
      memory.records.set("users/admin",profile);
      await expect(invoke("adminCatalogReadiness", {})).rejects.toThrow("Administrator access");
    }
  });
  it("requires an active administrator before any operation", async () => {
    memory.records.get("users/admin").role = "student";
    await expect(invoke("adminManageUser", { userId: "student", action: "suspend", reason })).rejects.toThrow("Administrator access");
    expect(audits()).toHaveLength(0);
  });
  it("commits account status and audit together, and rolls both back on failure", async () => {
    memory.failCommit = true;
    await expect(invoke("adminManageUser", { userId: "student", action: "suspend", reason })).rejects.toThrow("Connection");
    expect(memory.records.get("users/student").status).toBe("active"); expect(audits()).toHaveLength(0);
    await invoke("adminManageUser", { userId: "student", action: "suspend", reason });
    expect(memory.records.get("users/student").status).toBe("suspended"); expect(audits()).toHaveLength(1);
  });
  it("rejects arbitrary collections and invalid content transitions", async () => {
    await expect(invoke("adminDeleteContent", { collection: "users", id: "student", reason })).rejects.toThrow();
    memory.records.set("problems/question", { status: "approved" });
    await expect(invoke("adminSubmitProblemValidation", { problemId: "question" })).rejects.toThrow("Only draft");
    await expect(invoke("adminDeleteContent", { collection: "problems", id: "question", reason })).rejects.toThrow("Only unused");
  });
  it("deletes only unused draft records and their private/scoring material atomically", async () => {
    memory.records.set("problems/question", { status: "draft" });
    memory.records.set("problems/question/private/solution", { finalAnswer: "8" });
    memory.records.set("problem_scoring/question", { finalAnswer: "8" });
    memory.failCommit = true;
    await expect(invoke("adminDeleteContent", { collection: "problems", id: "question", reason })).rejects.toThrow();
    expect(memory.records.has("problems/question/private/solution")).toBe(true);
    await invoke("adminDeleteContent", { collection: "problems", id: "question", reason });
    expect(memory.records.has("problems/question")).toBe(false); expect(memory.records.has("problems/question/private/solution")).toBe(false); expect(memory.records.has("problem_scoring/question")).toBe(false); expect(audits()).toHaveLength(1);
  });
  it.each(["topics/child", "sessions/history", "problems/other/private/solution"])("blocks a dependency in %s", async path => {
    memory.records.set("subjects/math", { status: "draft" });
    memory.records.set("problems/other", { status: "draft" });
    memory.records.set(path, { subjectId: "math" });
    await expect(invoke("adminDeleteContent", { collection: "subjects", id: "math", reason })).rejects.toThrow("referenced");
    expect(memory.records.has("subjects/math")).toBe(true);
  });
  it("fails closed when dependency reads fail", async () => {
    memory.records.set("subjects/math", { status: "draft" }); memory.denied = "sessions";
    await expect(invoke("adminDeleteContent", { collection: "subjects", id: "math", reason })).rejects.toThrow("Read denied");
    expect(memory.records.has("subjects/math")).toBe(true);
  });
  it("validates an active consent policy before changing privacy settings", async () => {
    await expect(invoke("adminUpsertContent", { collection: "system_settings", id: "privacy", value: { currentConsentVersion: "notice" } })).rejects.toThrow("active consent");
    memory.records.set("policy_documents/notice", { status: "active" });
    await invoke("adminUpsertContent", { collection: "system_settings", id: "privacy", value: { currentConsentVersion: "notice", sessionInactivityHours: 48 } });
    expect(memory.records.get("system_settings/privacy").sessionInactivityHours).toBe(48); expect(audits()).toHaveLength(1);
  });
  it("returns partial delivery and resumes without overwriting read notifications", async () => {
    for (let i = 0; i < 401; i++) memory.records.set(`users/student-${i}`, { role: "student", status: "active" });
    memory.failAt = 3;
    const input = { title: "Notice", message: "Meaningful update", reason };
    const partial = await invoke("adminPublishAnnouncement", input);
    expect(partial).toMatchObject({ complete: false, delivered: 400, total: 402 });
    const notification = [...memory.records.keys()].find(path => path.startsWith("notifications/"))!;
    memory.records.get(notification).read = true;
    memory.failAt = 0;
    expect(await invoke("adminPublishAnnouncement", input)).toMatchObject({ complete: true, delivered: 402 });
    expect(memory.records.get(notification).read).toBe(true);
    await invoke("adminPublishAnnouncement", input);
    expect([...memory.records.keys()].filter(path => path.startsWith("notifications/"))).toHaveLength(402);
    expect(audits()).toHaveLength(3);
  });
  it("reviews submitted work once per request without rescoring or resetting notification read state", async () => {
    memory.records.set("sessions/work", { studentId: "student", statsCommittedAt: 200, revision: 1, scorecard: { total: 72 } });
    const input = { sessionId: "work", outcome: "reviewed", comment: "Reasoning reviewed." };
    await invoke("adminReviewSession", input);
    memory.records.get(`notifications/review_${requestId}`).read = true;
    await invoke("adminReviewSession", input);
    expect(memory.records.get("sessions/work").revision).toBe(2);
    expect(memory.records.get("sessions/work").scorecard.total).toBe(72);
    expect(memory.records.get(`notifications/review_${requestId}`).read).toBe(true);
    expect(audits()).toHaveLength(1);
  });
  it("records validation and publishes scoring atomically from explicit evidence", async () => {
    memory.records.set("subjects/quantitative-methods", { name: "Quantitative Methods", status: "approved" });
    memory.records.set("topics/quantitative-methods-descriptive-statistics", { name: "Descriptive Statistics", subject: "Quantitative Methods", status: "approved", subjectId: "quantitative-methods" });
    memory.records.set("formula_theorem_references/formula", { status: "approved" });
    memory.records.set("problems/question", { status: "pending_validation", version: 1, subject: "Quantitative Methods", topic: "Descriptive Statistics", subjectId: "quantitative-methods", topicId: "quantitative-methods-descriptive-statistics", formulaTheoremReferenceIds: ["formula"] });
    memory.records.set("problems/question/private/solution", { answerSpecification: { kind: "number", value: 8 }, expectedConcepts: ["mean"], solutionSteps: ["Sum and divide"], finalAnswer: "8", interpretation: "Mean is 8" });
    const input = { problemId: "question", syllabusReference: "unit-test-only", contentMatrixItem: "unit-test-only", validatorName: "Test validator", validatorRole: "Test", validationDate: 1, evidenceReference: "in-memory-only", evidenceHash: "0123456789abcdef", decision: "approved" };
    memory.failCommit = true;
    await expect(invoke("adminRecordProblemValidation", input)).rejects.toThrow();
    expect(memory.records.has("problem_scoring/question")).toBe(false);
    await invoke("adminRecordProblemValidation", input);
    expect(memory.records.get("problem_scoring/question").problemVersion).toBe(1);
    await invoke("adminRecordProblemValidation", input);
    expect(audits()).toHaveLength(1);
  });
  it("reports all matching rows, preserves score provenance, and exports beyond a page", async () => {
    for (let i = 0; i < 260; i++) memory.records.set(`sessions/${i}`, { studentId: "student", studentName: "Private Name", createdAt: 100, submittedAt: 200, statsCommittedAt: 200, scoringSource: "client_practice", scorecard: { total: 75, rubricVersion: "spark-practice-v1" } });
    const page = await invoke("adminQueryReport", { kind: "scorecards", limit: 250, from: 200, to: 200 });
    expect(page.rows).toHaveLength(250); expect(page.totalRows).toBe(260); expect(page.rows[0].scoreSource).toBe("client_practice"); expect(JSON.stringify(page)).not.toContain("Private Name");
    const next = await invoke("adminQueryReport", { kind: "scorecards", cursor: page.nextCursor }); expect(next.rows).toHaveLength(10);
    const exported = await invoke("adminExportReport", { kind: "scorecards", output: "csv", exportReason: reason, limit: 1 });
    expect(exported.rows).toHaveLength(260); expect(exported.csv.split("\r\n")).toHaveLength(261);
    await expect(invoke("adminQueryReport", { kind: "usage", from: 300, to: 200 })).rejects.toThrow("start date");
  });
  it.each(["learning_progress", "topic_performance", "scorecards", "misconceptions", "activity", "usage"])("supports %s empty reports", async kind => {
    expect((await invoke("adminQueryReport", { kind })).rows).toEqual([]);
    const exported = await invoke("adminExportReport", {kind,output:"csv",exportReason:reason});
    expect(exported.csv).toContain('"kind"');
    expect(exported.csv.split("\r\n")).toHaveLength(1);
  });
  it("computes formative averages for Workflow v6 pending sessions and resolves missing learner names when identity is included", async () => {
    memory.records.set("users/student", { role: "student", status: "active", displayName: "Ada Lovelace" });
    memory.records.set("sessions/s1", {
      studentId: "student",
      studentName: "Learner",
      status: "reviewed",
      subject: "Discrete Mathematics",
      topic: "Logic",
      createdAt: 100,
      submittedAt: 200,
      statsCommittedAt: 200,
      scorecard: { total: 82, rubricVersion: "structured-rubric-v3", calibrationStatus: "pending" },
    });
    memory.records.set("sessions/s2", {
      studentId: "student",
      status: "submitted",
      subject: "Discrete Mathematics",
      topic: "Sets",
      createdAt: 150,
      submittedAt: 300,
      statsCommittedAt: 300,
      scorecard: { total: 91, rubricVersion: "structured-rubric-v3", calibrationStatus: "pending" },
    });

    const identified = await invoke("adminQueryReport", { kind: "learning_progress", includeIdentity: true });
    expect(identified.rows).toHaveLength(1);
    expect(identified.rows[0]).toMatchObject({
      learner: "Ada Lovelace",
      sessionsCompleted: 2,
      scoredSessions: 2,
      averageFormativeScore: 86.5,
      reviewedSessions: 1,
      returnedSessions: 0,
      awaitingReviewSessions: 1,
      scoreTotal: 0,
      averageCTScore: null,
      calibratedSessions: 0,
      excludedUncalibratedSessions: 2,
    });

    const pseudonymized = await invoke("adminQueryReport", { kind: "learning_progress", includeIdentity: false });
    expect(pseudonymized.rows[0].learner).toMatch(/^Learner-[a-f0-9]{12}$/);
    expect(JSON.stringify(pseudonymized)).not.toContain("Ada Lovelace");
  });
  it("aggregates Subject and Topic Performance metrics across sessions and learners", async () => {
    memory.records.set("sessions/t1", {
      studentId: "s1",
      subject: "Quantitative Methods",
      topic: "Probability",
      createdAt: 100,
      submittedAt: 200,
      statsCommittedAt: 200,
      scorecard: { total: 90 },
      supportSummary: { hintsRequested: 0, completedIndependentlyAfterSupport: true },
      adaptiveRecommendation: { masteryStatus: "Mastered" },
      diagnosisSummary: ["none"],
    });
    memory.records.set("sessions/t2", {
      studentId: "s2",
      subject: "Quantitative Methods",
      topic: "Probability",
      createdAt: 120,
      submittedAt: 250,
      statsCommittedAt: 250,
      scorecard: { total: 70 },
      supportSummary: { hintsRequested: 2, completedIndependentlyAfterSupport: false },
      adaptiveRecommendation: { masteryStatus: "Developing" },
      diagnosisSummary: ["wrong_formula"],
    });

    const topicReport = await invoke("adminQueryReport", { kind: "topic_performance" });
    expect(topicReport.rows).toHaveLength(1);
    expect(topicReport.rows[0]).toMatchObject({
      kind: "topic_performance",
      subject: "Quantitative Methods",
      topic: "Probability",
      sessionsCompleted: 2,
      uniqueLearners: 2,
      averageFormativeScore: 80,
      averageHintsUsed: 1,
      independenceRate: 50,
      masteredCount: 1,
      developingCount: 1,
      remediationCount: 0,
      topMisconception: "wrong_formula",
      misconceptionRate: 50,
    });
  });
  it("fails fast on approved records during delete without scanning session subcollections", async () => {
    memory.records.set("problems/approved-question", { status: "approved" });
    memory.denied = "sessions";
    await expect(invoke("adminDeleteContent", { collection: "problems", id: "approved-question", reason })).rejects.toThrow("Only unused");
  });
  it("scans private subcollections across batches above 16 records and deletes unreferenced drafts", async () => {
    memory.records.set("subjects/custom-draft", { status: "draft", name: "Custom Draft Subject", description: "Demo subject" });
    for (let index = 0; index < 20; index += 1) {
      memory.records.set(`problems/extra-${index}`, { status: "approved" });
    }
    memory.records.set("problems/extra-18/private/solution", { subjectId: "custom-draft" });
    await expect(invoke("adminDeleteContent", { collection: "subjects", id: "custom-draft", reason })).rejects.toThrow("referenced");
    memory.records.delete("problems/extra-18/private/solution");
    await invoke("adminDeleteContent", { collection: "subjects", id: "custom-draft", reason });
    expect(memory.records.has("subjects/custom-draft")).toBe(false);
  });
  it("supports creating, updating, archiving, restoring, and deleting custom subjects and topics", async () => {
    await invoke("adminUpsertContent", {
      collection: "subjects",
      id: "applied-linear-algebra",
      value: { name: "Applied Linear Algebra", description: "Custom demo subject.", status: "draft" },
    });
    await invoke("adminUpsertContent", {
      collection: "topics",
      id: "applied-linear-algebra-eigenvalues",
      value: {
        subjectId: "applied-linear-algebra",
        subject: "Applied Linear Algebra",
        name: "Eigenvalues",
        status: "draft",
      },
    });
    await invoke("adminUpsertContent", {
      collection: "subjects",
      id: "applied-linear-algebra",
      value: { name: "Applied Linear Algebra", description: "Approved demo subject.", status: "approved" },
    });
    await invoke("adminArchiveContent", { collection: "subjects", id: "applied-linear-algebra" });
    expect(memory.records.get("subjects/applied-linear-algebra").status).toBe("archived");
    await invoke("adminDeleteContent", { collection: "topics", id: "applied-linear-algebra-eigenvalues", reason });
    expect(memory.records.has("topics/applied-linear-algebra-eigenvalues")).toBe(false);
  });
  it("queries and exports student-scoped reports across all dates without leaking identity when pseudonymized", async () => {
    memory.records.set("users/student-a", { role: "student", status: "active", displayName: "Ada Lovelace" });
    memory.records.set("users/student-b", { role: "student", status: "active", displayName: "Grace Hopper" });
    memory.records.set("sessions/a1", {
      studentId: "student-a",
      studentName: "Ada Lovelace",
      subject: "Quantitative Methods",
      topic: "Probability",
      status: "reviewed",
      submittedAt: 100,
      statsCommittedAt: 100,
      scorecard: { total: 92, criteria: { accuracy: { score: 24 }, logicalValidity: { score: 23 }, methodSelection: { score: 23 }, explanationQuality: { score: 22 } } },
      adaptiveRecommendation: { masteryStatus: "Mastered" },
      diagnosisSummary: ["none"],
    });
    memory.records.set("sessions/b1", {
      studentId: "student-b",
      studentName: "Grace Hopper",
      subject: "Discrete Mathematics",
      topic: "Logic",
      status: "submitted",
      submittedAt: 200,
      statsCommittedAt: 200,
      scorecard: { total: 74, criteria: { accuracy: { score: 18 }, logicalValidity: { score: 19 }, methodSelection: { score: 18 }, explanationQuality: { score: 19 } } },
      adaptiveRecommendation: { masteryStatus: "Developing" },
      diagnosisSummary: ["invalid_logic"],
    });

    const scorecards = await invoke("adminQueryReport", {
      kind: "scorecards",
      studentId: "student-a",
      includeIdentity: true,
    });
    expect(scorecards.rows).toHaveLength(1);
    expect(scorecards.rows[0]).toMatchObject({
      learner: "Ada Lovelace",
      subject: "Quantitative Methods",
      topic: "Probability",
      score: 92,
    });

    const topics = await invoke("adminQueryReport", {
      kind: "topic_performance",
      studentId: "student-a",
      includeIdentity: true,
    });
    expect(topics.rows).toHaveLength(1);
    expect(topics.rows[0]).toMatchObject({
      subject: "Quantitative Methods",
      topic: "Probability",
      sessionsCompleted: 1,
      uniqueLearners: 1,
    });

    const progress = await invoke("adminQueryReport", {
      kind: "learning_progress",
      studentId: "student-a",
      includeIdentity: true,
    });
    expect(progress.rows).toHaveLength(1);
    expect(progress.rows[0]).toMatchObject({
      learner: "Ada Lovelace",
      sessionsCompleted: 1,
      averageFormativeScore: 92,
    });

    const exported = await invoke("adminExportReport", {
      kind: "scorecards",
      studentId: "student-a",
      output: "csv",
      exportReason: reason,
      includeIdentity: false,
    });
    expect(exported.rows).toHaveLength(1);
    expect(exported.filename).toBe("mindguide-scorecards-student.csv");
    expect(exported.csv).not.toContain("student-a");
    expect(exported.csv).not.toContain("Ada Lovelace");
    expect(exported.csv).not.toContain("Grace Hopper");
    expect(audits()).toHaveLength(1);
    expect(audits()[0][1]).toMatchObject({
      action: "adminExportReport",
      target: "scorecards:student:student-a",
      reason,
    });
  });
  it("rejects invalid studentId values in report queries", async () => {
    await expect(
      invoke("adminQueryReport", { kind: "scorecards", studentId: "bad/id" }),
    ).rejects.toThrow("Invalid student identifier");
  });
});
