import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { applicationDefault } from "firebase-admin/app";
import { loadOperatorCredentials } from "./lib/operator-auth.ts";

// Firebase Rules simulator only: no Firestore documents are created or changed.
await loadOperatorCredentials();
const env = await readFile(".env", "utf8");
const project = env.match(/^VITE_FIREBASE_PROJECT_ID\s*=\s*["']?([^\s"'\r\n]+)/m)?.[1];
if (!project || project.startsWith("demo-")) throw new Error("Use the existing configured project.");
const root = "/databases/(default)/documents/";
const profile = { status: "active", role: "student" };
const getMock = (path: string, data: unknown, name = "get") => ({ function: name, args: [{ exactValue: root + path }], result: { value: { data } } });
const cases: Array<{ name: string; test: any }> = [];
function scenario(name: string, expectation: "ALLOW" | "DENY", path: string, method: string, data: any, options: any = {}) {
  cases.push({ name, test: {
    expectation, request: { auth: { uid: "rules-alice", token: { role: "student", email: "rules-alice@test.invalid", email_verified: true } }, path: root + path, method, ...options.request },
    resource: { data }, functionMocks: [{ function: "exists", args: [{ anyValue: {} }], result: { value: true } }, getMock("users/rules-alice", profile), ...(options.mocks ?? [])], expressionReportLevel: "VISITED",
  } });
}
scenario("approved topics", "ALLOW", "topics/topic", "get", { status: "approved" });
scenario("draft topics", "DENY", "topics/topic", "get", { status: "draft" });
scenario("approved questions", "ALLOW", "problems/question", "get", { status: "approved" });
scenario("draft questions", "DENY", "problems/question", "get", { status: "draft" });
scenario("learner cannot edit questions", "DENY", "problems/question", "update", { status: "approved" }, { request: { resource: { data: { status: "draft" } } } });
scenario("own progress", "ALLOW", "learning_progress/rules-alice", "get", {});
scenario("other progress", "DENY", "learning_progress/rules-bob", "get", {});
scenario("own session", "ALLOW", "sessions/session", "get", { studentId: "rules-alice" });
scenario("other session", "DENY", "sessions/session", "get", { studentId: "rules-bob" });
scenario("private solution stays private", "DENY", "problems/question/private/solution", "get", {});
scenario("own response history", "ALLOW", "sessions/session/responses/answer", "get", {}, { mocks: [getMock("sessions/session", { studentId: "rules-alice" })] });
scenario("other response history", "DENY", "sessions/session/responses/answer", "get", {}, { mocks: [getMock("sessions/session", { studentId: "rules-bob" })] });
scenario("responses are append-only", "DENY", "sessions/session/responses/answer", "update", {}, { mocks: [getMock("sessions/session", { studentId: "rules-alice" })] });
scenario("self promotion", "DENY", "users/rules-alice", "update", profile, { request: { resource: { data: { ...profile, role: "admin" } } } });
scenario("admin profile bootstrap forbidden", "DENY", "users/rules-alice", "create", {}, { request: { resource: { data: { ...profile, role: "admin" } } } });
scenario("unauthenticated topics", "DENY", "topics/topic", "get", { status: "approved" }, { request: { auth: null } });
const time = "2026-09-20T00:00:00Z";
const newProfile = { schemaVersion: 5, displayName: "Rules Alice", email: "rules-alice@test.invalid", role: "student", status: "active", preferences: {}, createdAt: time, updatedAt: time };
scenario("student profile creation", "ALLOW", "users/rules-alice", "create", {}, { request: { time, resource: { data: newProfile } } });
const session = { schemaVersion: 5, workflowVersion: 5, studentId: "rules-alice", subjectId: "math", topicId: "topic", subject: "Math", topic: "Topic", difficulty: "Basic", problemMode: "curated", problemId: "question", originalQuestion: "What is the answer?", scoringSource: "client_practice", revision: 0, status: "in_progress", responseCount: 0, statsCommittedAt: null, scorecard: null, firstAnswerCorrect: null, currentPhase: "problem_understanding", gateStates: {}, gateEvaluations: {}, createdAt: time, updatedAt: time, lastActivityAt: time };
const topicMock = getMock("topics/topic", { status: "approved", subjectId: "math" });
const questionMock = getMock("problems/question", { status: "approved", validationRecordId: "record", topicId: "topic", difficulty: "Basic" });
scenario("create own learning session", "DENY", "sessions/new", "create", {}, { request: { time, resource: { data: session } }, mocks: [topicMock, questionMock] });
scenario("cannot create another learner session", "DENY", "sessions/new", "create", {}, { request: { time, resource: { data: { ...session, studentId: "rules-bob" } } }, mocks: [topicMock, questionMock] });
const afterSession = { ...session, revision: 1, responseCount: 1 };
const response = { phase: "problem_understanding", response: { plainText: "Determine the requested quantity." }, evaluation: { phase: "problem_understanding", status: "accepted" }, diagnosis: {}, studentId: "rules-alice", createdAt: time };
scenario("append own response with matching session update", "DENY", "sessions/session/responses/answer", "create", {}, { request: { time, resource: { data: response } }, mocks: [getMock("sessions/session", session), getMock("sessions/session", afterSession, "getAfter")] });
scenario("cannot append another learner response", "DENY", "sessions/session/responses/answer", "create", {}, { request: { time, resource: { data: response } }, mocks: [getMock("sessions/session", { ...session, studentId: "rules-bob" }), getMock("sessions/session", afterSession, "getAfter")] });
scenario("update own session", "DENY", "sessions/session", "update", session, { request: { time, resource: { data: afterSession } }, mocks: [getMock("sessions/session", session)] });
scenario("cannot change session owner", "DENY", "sessions/session", "update", session, { request: { time, resource: { data: { ...afterSession, studentId: "rules-bob" } } }, mocks: [getMock("sessions/session", session)] });
const progress = { userId: "rules-alice", sessionsCompleted: 1, averageCTScore: 75, updatedAt: time };
scenario("save own progress", "DENY", "learning_progress/rules-alice", "create", {}, { request: { time, resource: { data: progress } } });
scenario("cannot save other progress", "DENY", "learning_progress/rules-bob", "create", {}, { request: { time, resource: { data: { ...progress, userId: "rules-bob" } } } });
scenario("write assignment state", "DENY", "learning_progress/rules-alice/assignment_state/topic", "create", {}, { request: { time, resource: { data: { activeSessionId: "session", answeredProblemIds: [], updatedAt: time } } }, mocks: [getMock("sessions/session", session, "getAfter")] });
scenario("record own consent", "ALLOW", "users/rules-alice/consents/notice", "create", {}, { request: { time, resource: { data: { version: "notice", acknowledgedAt: time, source: "web" } } }, mocks: [getMock("users/rules-alice", profile, "getAfter"), getMock("policy_documents/notice", { status: "active" }), getMock("system_settings/privacy", { currentConsentVersion: "notice" })] });
const adminOptions = { request: { auth: { uid: "rules-admin", token: { role: "admin" } } }, mocks: [getMock("users/rules-admin", { role: "admin", status: "active" })] };
const studentProfileDoc = { role: "student", status: "active", displayName: "Rules Alice" };
scenario("learner cannot write removed academicProfile field", "DENY", "users/rules-alice", "update", studentProfileDoc, { request: { time, resource: { data: { ...studentProfileDoc, academicProfile: { course: "IT" }, updatedAt: time } } } });
scenario("admin cannot write removed academicProfile field", "DENY", "users/student", "update", studentProfileDoc, { ...adminOptions, request: { ...adminOptions.request, time, resource: { data: { ...studentProfileDoc, academicProfile: { course: "IT" }, lastAcademicProfileEdit: "edit", updatedAt: time } } } });

// Profile enhancement rules (bio, avatar, photoDataUrl, pinnedAchievements)
scenario("owner can update valid single-line bio", "ALLOW", "users/rules-alice", "update", studentProfileDoc, { request: { time, resource: { data: { ...studentProfileDoc, bio: "Focusing on Discrete Math proofs", updatedAt: time } } } });
scenario("owner can clear bio to empty string", "ALLOW", "users/rules-alice", "update", { ...studentProfileDoc, bio: "Old bio" }, { request: { time, resource: { data: { ...studentProfileDoc, bio: "", updatedAt: time } } } });
scenario("owner cannot set multiline bio", "DENY", "users/rules-alice", "update", studentProfileDoc, { request: { time, resource: { data: { ...studentProfileDoc, bio: "line1\nline2", updatedAt: time } } } });
scenario("owner cannot exceed 160 char bio", "DENY", "users/rules-alice", "update", studentProfileDoc, { request: { time, resource: { data: { ...studentProfileDoc, bio: "x".repeat(161), updatedAt: time } } } });

scenario("owner can update valid avatar preset", "ALLOW", "users/rules-alice", "update", studentProfileDoc, { request: { time, resource: { data: { ...studentProfileDoc, avatar: { icon: "sigma", color: "emerald" }, updatedAt: time } } } });
scenario("owner cannot set unknown avatar icon", "DENY", "users/rules-alice", "update", studentProfileDoc, { request: { time, resource: { data: { ...studentProfileDoc, avatar: { icon: "robot", color: "emerald" }, updatedAt: time } } } });
scenario("owner cannot set unknown avatar color", "DENY", "users/rules-alice", "update", studentProfileDoc, { request: { time, resource: { data: { ...studentProfileDoc, avatar: { icon: "sigma", color: "neon" }, updatedAt: time } } } });
scenario("owner cannot add extra avatar keys", "DENY", "users/rules-alice", "update", studentProfileDoc, { request: { time, resource: { data: { ...studentProfileDoc, avatar: { icon: "sigma", color: "indigo", extra: true }, updatedAt: time } } } });

const validWebpDataUrl = "data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=";
scenario("owner can upload valid raster photoDataUrl", "ALLOW", "users/rules-alice", "update", studentProfileDoc, { request: { time, resource: { data: { ...studentProfileDoc, photoDataUrl: validWebpDataUrl, updatedAt: time } } } });
scenario("owner can remove photoDataUrl with null", "ALLOW", "users/rules-alice", "update", { ...studentProfileDoc, photoDataUrl: validWebpDataUrl }, { request: { time, resource: { data: { ...studentProfileDoc, photoDataUrl: null, updatedAt: time } } } });
scenario("owner cannot upload svg photoDataUrl", "DENY", "users/rules-alice", "update", studentProfileDoc, { request: { time, resource: { data: { ...studentProfileDoc, photoDataUrl: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=", updatedAt: time } } } });
scenario("owner cannot upload oversized photoDataUrl", "DENY", "users/rules-alice", "update", studentProfileDoc, { request: { time, resource: { data: { ...studentProfileDoc, photoDataUrl: `data:image/jpeg;base64,${"A".repeat(100000)}`, updatedAt: time } } } });

scenario("owner can pin up to 3 unique achievements", "ALLOW", "users/rules-alice", "update", studentProfileDoc, { request: { time, resource: { data: { ...studentProfileDoc, pinnedAchievements: ["first_step", "three_day_streak", "strong_reasoner"], updatedAt: time } } } });
scenario("owner cannot pin more than 3 achievements", "DENY", "users/rules-alice", "update", studentProfileDoc, { request: { time, resource: { data: { ...studentProfileDoc, pinnedAchievements: ["first_step", "dedicated_learner", "three_day_streak", "strong_reasoner"], updatedAt: time } } } });
scenario("owner cannot pin duplicate achievements", "DENY", "users/rules-alice", "update", studentProfileDoc, { request: { time, resource: { data: { ...studentProfileDoc, pinnedAchievements: ["first_step", "first_step"], updatedAt: time } } } });
scenario("owner cannot pin unknown achievement id", "DENY", "users/rules-alice", "update", studentProfileDoc, { request: { time, resource: { data: { ...studentProfileDoc, pinnedAchievements: ["fake_badge"], updatedAt: time } } } });
scenario("other user cannot update pinnedAchievements", "DENY", "users/rules-bob", "update", studentProfileDoc, { request: { time, resource: { data: { ...studentProfileDoc, pinnedAchievements: ["first_step"], updatedAt: time } } } });

// User preference rules (appearance, workspace, notification alert categories)
scenario("owner can update valid workspace, appearance, and alert category preferences", "ALLOW", "users/rules-alice", "update", studentProfileDoc, {
  request: {
    time,
    resource: {
      data: {
        ...studentProfileDoc,
        preferences: {
          liveAlertPopups: true,
          reducedMotion: true,
          mathTextSize: "large",
          mathKeyboardDefaultOpen: true,
          confirmBeforeLeavingSession: false,
          alertCategories: {
            scorecardReady: true,
            sessionReviews: false,
            achievements: true,
          },
        },
        updatedAt: time,
      },
    },
  },
});
scenario("owner cannot set invalid mathTextSize preference", "DENY", "users/rules-alice", "update", studentProfileDoc, {
  request: { time, resource: { data: { ...studentProfileDoc, preferences: { mathTextSize: "huge" }, updatedAt: time } } },
});
scenario("owner cannot set unknown preferences key", "DENY", "users/rules-alice", "update", studentProfileDoc, {
  request: { time, resource: { data: { ...studentProfileDoc, preferences: { unknownSetting: true }, updatedAt: time } } },
});
scenario("owner cannot set unknown or non-bool alertCategories key", "DENY", "users/rules-alice", "update", studentProfileDoc, {
  request: {
    time,
    resource: {
      data: {
        ...studentProfileDoc,
        preferences: { alertCategories: { scorecardReady: "yes", extra: true } },
        updatedAt: time,
      },
    },
  },
});
for (const [from, to, expected] of [["deactivated","active","ALLOW"],["suspended","active","ALLOW"],["active","deactivated","ALLOW"],["anonymized","active","DENY"],["deactivated","suspended","DENY"]] as const) {
  scenario(`account transition ${from} to ${to}`, expected, "users/student", "update", {role:"student",status:from}, {...adminOptions, request:{...adminOptions.request,time,resource:{data:{role:"student",status:to,updatedAt:time}}}});
}
scenario("learner cannot reactivate self", "DENY", "users/rules-alice", "update", {role:"student",status:"deactivated"}, {request:{time,resource:{data:{role:"student",status:"active",updatedAt:time}}}});
scenario("admin lists users", "ALLOW", "users/student", "list", { role: "student" }, adminOptions);
scenario("admin reads private solutions", "ALLOW", "problems/question/private/solution", "get", {}, adminOptions);
scenario("admin creates audit records", "ALLOW", "audit_logs/event", "create", {}, { ...adminOptions, request: { ...adminOptions.request, time, resource: { data: { actorId: "rules-admin", action: "test", createdAt: time } } } });
scenario("admin cannot rewrite audit records", "DENY", "audit_logs/event", "update", {}, { ...adminOptions, request: { ...adminOptions.request, resource: { data: { action: "changed" } } } });
scenario("admin cannot delete faculty evidence", "DENY", "content_validation_records/evidence", "delete", {}, adminOptions);
scenario("student cannot read audit records", "DENY", "audit_logs/event", "get", {});
scenario("student cannot change privacy settings", "DENY", "system_settings/privacy", "update", {}, { request: { resource: { data: { currentConsentVersion: "other" } } } });
scenario("claim alone cannot grant admin access", "DENY", "audit_logs/event", "get", {}, { request: { auth: { uid: "rules-alice", token: { role: "admin" } } } });

scenario("cannot read published answer references", "DENY", "problem_scoring/question", "get", {});
scenario("cannot read pinned legacy answer references", "DENY", "sessions/session/practice_reference/reference", "get", {}, { mocks: [getMock("sessions/session", session)] });
scenario("cannot read private AI references", "DENY", "sessions/session/private/reference", "get", {}, { mocks: [getMock("sessions/session", session)] });
scenario("cannot write tutor messages", "DENY", "sessions/session/messages/message", "create", {}, {request:{resource:{data:{text:"spoof"}}},mocks:[getMock("sessions/session",session)]});
scenario("cannot fabricate scorecard", "DENY", "sessions/session/scorecards/score", "create", {}, {request:{resource:{data:{total:100}}},mocks:[getMock("sessions/session",session)]});
scenario("cannot update quota", "DENY", "ai_usage/shared", "update", {}, {request:{resource:{data:{daily:0}}}});
scenario("cannot read problem intake cache", "DENY", "ai_problem_intakes/entry", "get", {});
scenario("cannot write problem intake cache", "DENY", "ai_problem_intakes/entry", "create", {}, {request:{resource:{data:{topicId:"topic"}}}});
scenario("own tutor history", "ALLOW", "sessions/session/messages/message", "get", {}, {mocks:[getMock("sessions/session",session)]});
scenario("other tutor history", "DENY", "sessions/session/messages/message", "get", {}, {mocks:[getMock("sessions/session",{...session,studentId:"rules-bob"})]});
scenario("list own tutor conversation", "ALLOW", "sessions/session/messages/message", "list", {}, {mocks:[getMock("sessions/session",session)]});
scenario("cannot list another learner conversation", "DENY", "sessions/session/messages/message", "list", {}, {mocks:[getMock("sessions/session",{...session,studentId:"rules-bob"})]});
scenario("signed out cannot list tutor conversation", "DENY", "sessions/session/messages/message", "list", {}, {request:{auth:null},mocks:[getMock("sessions/session",session)]});
scenario("inactive learner cannot list tutor conversation", "DENY", "sessions/session/messages/message", "list", {}, {
  request:{auth:{uid:"rules-inactive",token:{role:"student"}}},
  mocks:[getMock("users/rules-inactive",{status:"suspended",role:"student"}),getMock("sessions/session",{...session,studentId:"rules-inactive"})],
});
const aiDraftSession={...session,workflowVersion:6,currentPhase:"controlled_solution_release"};
scenario("save final draft only", "ALLOW", "sessions/session", "update", aiDraftSession, {request:{time,resource:{data:{...aiDraftSession,revision:1,draft:{answer:{plainText:"8"},methodology:"Explanation",reflection:"Interpretation"}}}},mocks:[getMock("sessions/session",aiDraftSession)]});
scenario("cannot smuggle gate change with draft", "DENY", "sessions/session", "update", aiDraftSession, {request:{time,resource:{data:{...aiDraftSession,revision:1,gateStates:{accepted:true},draft:{answer:{plainText:"8"},methodology:"Explanation",reflection:"Interpretation"}}}},mocks:[getMock("sessions/session",aiDraftSession)]});
const adminProfile = { role: "admin", status: "active", displayName: "Levi Acasio" };
scenario("admin updates own displayName without preferences", "ALLOW", "users/rules-admin", "update", adminProfile, {
  ...adminOptions,
  request: { ...adminOptions.request, time, resource: { data: { ...adminProfile, displayName: "Admin", updatedAt: time } } },
});
scenario("owner cannot set empty displayName", "DENY", "users/rules-admin", "update", adminProfile, {
  ...adminOptions,
  request: { ...adminOptions.request, time, resource: { data: { ...adminProfile, displayName: "", updatedAt: time } } },
});

const unverifiedAuth = { uid: "rules-alice", token: { role: "student", email: "rules-alice@test.invalid", email_verified: false } };
scenario("unverified student denied topics read", "DENY", "topics/topic", "get", { status: "approved" }, { request: { auth: unverifiedAuth } });
scenario("unverified student denied problems read", "DENY", "problems/question", "get", { status: "approved" }, { request: { auth: unverifiedAuth } });
scenario("unverified student denied session read", "DENY", "sessions/session", "get", { studentId: "rules-alice" }, { request: { auth: unverifiedAuth } });
scenario("unverified student denied notification read", "DENY", "notifications/n1", "get", { recipientId: "rules-alice" }, { request: { auth: unverifiedAuth } });
scenario("unverified student denied consent creation", "DENY", "users/rules-alice/consents/notice", "create", {}, {
  request: { auth: unverifiedAuth, time, resource: { data: { version: "notice", acknowledgedAt: time, source: "web" } } },
  mocks: [getMock("users/rules-alice", profile, "getAfter"), getMock("policy_documents/notice", { status: "active" }), getMock("system_settings/privacy", { currentConsentVersion: "notice" })],
});
scenario("unverified student can bootstrap own user doc", "ALLOW", "users/rules-alice", "create", {}, {
  request: { auth: unverifiedAuth, time, resource: { data: newProfile } },
});
scenario("unverified student can read own user doc", "ALLOW", "users/rules-alice", "get", profile, {
  request: { auth: unverifiedAuth },
});
scenario("verified student cannot fabricate notifications", "DENY", "notifications/fake", "create", {}, {
  request: { time, resource: { data: { recipientId: "rules-alice", eventType: "achievement_awarded", read: false, createdAt: time } } },
});
scenario("verified student cannot create legacy operations", "DENY", "users/rules-alice/operations/op1", "create", {}, {
  request: { time, resource: { data: { name: "op", sessionId: "session", result: {}, createdAt: time } } },
  mocks: [getMock("sessions/session", session, "getAfter")],
});
scenario("verified student cannot exceed draft latex size limit", "DENY", "sessions/session", "update", aiDraftSession, {
  request: { time, resource: { data: { ...aiDraftSession, revision: 1, draft: { answer: { plainText: "8", latex: "x".repeat(4001) }, methodology: "Explanation", reflection: "Interpretation" } } } },
  mocks: [getMock("sessions/session", aiDraftSession)],
});
scenario("student cannot create profile with invalid schemaVersion", "DENY", "users/rules-alice", "create", {}, {
  request: { time, resource: { data: { ...newProfile, schemaVersion: "bad" } } },
});
scenario("student cannot create profile with whitespace displayName", "DENY", "users/rules-alice", "create", {}, {
  request: { time, resource: { data: { ...newProfile, displayName: "   " } } },
});
scenario("admin cannot spoof audit log actorId", "DENY", "audit_logs/event", "create", {}, {
  ...adminOptions,
  request: { ...adminOptions.request, time, resource: { data: { actorId: "other-admin", action: "test", createdAt: time } } },
});
scenario("admin cannot backdate audit log timestamp", "DENY", "audit_logs/event", "create", {}, {
  ...adminOptions,
  request: { ...adminOptions.request, time, resource: { data: { actorId: "rules-admin", action: "test", createdAt: "2020-01-01T00:00:00Z" } } },
});
cases.push({
  name: "nonexistent session does not bypass ownership check",
  test: {
    expectation: "DENY",
    request: { auth: { uid: "rules-alice", token: { role: "student", email: "rules-alice@test.invalid", email_verified: true } }, path: root + "sessions/missing", method: "get" },
    resource: { data: {} },
    functionMocks: [{ function: "exists", args: [{ exactValue: root + "sessions/missing" }], result: { value: false } }, getMock("users/rules-alice", profile)],
    expressionReportLevel: "VISITED",
  },
});

const token = await applicationDefault().getAccessToken();
const option = (name: string) => process.argv.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
let releaseName: string | null = null;
let source = { files: [{ name: "firestore.rules", content: await readFile("firestore.rules", "utf8") }] };
if (process.argv.includes("--deployed")) {
  const headers = { Authorization: `Bearer ${token.access_token}` };
  const releaseResponse = await fetch(`https://firebaserules.googleapis.com/v1/projects/${project}/releases/cloud.firestore`, { headers });
  if (!releaseResponse.ok) throw new Error(`Cannot read deployed rules release: ${releaseResponse.status}`);
  const release = await releaseResponse.json();
  releaseName = release.rulesetName;
  const rulesResponse = await fetch(`https://firebaserules.googleapis.com/v1/${release.rulesetName}`, { headers });
  if (!rulesResponse.ok) throw new Error(`Cannot read deployed rules: ${rulesResponse.status}`);
  source = (await rulesResponse.json()).source;
  console.log(`Testing deployed Firestore rules for ${project}.`);
}
// Save the exact tested source for review/rollback without deploying or changing data.
if (option("source-report")) await writeFile(option("source-report")!, JSON.stringify({ project, releaseName, source }, null, 2));
const result = await fetch(`https://firebaserules.googleapis.com/v1/projects/${project}:test`, {
  method: "POST", headers: { Authorization: `Bearer ${token.access_token}`, "Content-Type": "application/json" },
  body: JSON.stringify({ source, testSuite: { testCases: cases.map(item => item.test) } }),
});
const report = await result.json();
if (!result.ok) throw new Error(`Rules simulator returned ${result.status}: ${JSON.stringify(report.error?.message)}`);
if (option("report")) await writeFile(option("report")!, JSON.stringify({
  project, releaseName, mode: process.argv.includes("--deployed") ? "deployed" : "local",
  sourceHash: createHash("sha256").update(JSON.stringify(source)).digest("hex"),
  checkedAt: new Date().toISOString(), issues: report.issues ?? [],
  results: cases.map((item, index) => ({ name: item.name, expected: item.test.expectation,
    state: report.testResults?.[index]?.state ?? "NOT_RETURNED",
    debugMessages: report.testResults?.[index]?.debugMessages ?? [],
  })),
}, null, 2));
if (report.issues?.length) console.log(JSON.stringify(report.issues, null, 2));
const failures: string[] = [];
for (const [index, test] of (report.testResults ?? []).entries()) {
  console.log(`${test.state}: ${cases[index]?.name}`);
  if (test.state !== "SUCCESS") { failures.push(cases[index]?.name); console.log(JSON.stringify(test.debugMessages ?? test, null, 2)); }
}
if (report.issues?.some((issue: any) => issue.severity === "ERROR") || failures.length || report.testResults?.length !== cases.length) throw new Error("Rules simulator checks failed.");
console.log(`Rules compiled; ${cases.length} access checks passed without database writes.`);
