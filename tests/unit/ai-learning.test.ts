// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { prepareQuestionBank } from "../../scripts/question-bank-core";
import { questionBankDocuments } from "../../scripts/question-bank-documents";
import { LearningService } from "../../server/services/LearningService";
import { stageHint, verifiedConceptTurn } from "../../server/tutor-dialogue";
import { AI_WORKFLOW_VERSION, allowedSupport, checkMath, educationalContext, initialGates, numericValue, recommendation, GeminiTutor, type Turn, type Score, type Tutor } from "../../server/gemini";
import { unescapeLiteralNewlines } from "../../src/lib/learning/student-message-format";
import { ServiceError, type Env } from "../../server/platform";
import { REASONING_PHASES } from "@mindguide/contracts";

import { MemoryStore } from "../helpers/memory-learning-store";
const env={GEMINI_API_KEY:"unit-test-only",AI_ENABLED:"true",AI_FREE_TIER_CONFIRMED:"true",GEMINI_MODEL:"gemini-3.6-flash",GEMINI_RPM:"100",GEMINI_TPM:"10000000",GEMINI_RPD:"1000"} as Env;
const response=(overrides:Partial<Turn>={}):Turn=>({feedback:"Your reasoning identifies the target.",question:"Which information is given?",accepted:false,confidence:"high",category:"none",evidence:["Student identifies the target quantity."],intent:"answer",leaksSolution:false,...overrides});
const fullScorePayload = (
  evidenceIds: string[],
  overrides: Partial<Record<"accuracy" | "logicalValidity" | "methodSelection" | "explanationQuality", Record<string, unknown>>> = {},
): Score => {
  const base = { evidence: ["Saved learner reasoning"], evidenceIds, reason: "Supported", improvementAdvice: "None", confidence: "high" as const };
  return {
    accuracy: { ...base, indicators: { mathematicalExecution: "full", intermediateSteps: "full", notationAndPrecision: "full" }, ...overrides.accuracy },
    logicalValidity: { ...base, indicators: { stepSoundness: "full", assumptionsSupported: "full", explicitVerification: "full" }, ...overrides.logicalValidity },
    methodSelection: { ...base, indicators: { methodAppropriateness: "full", preconditionsLinked: "full", domainAwareness: "full" }, ...overrides.methodSelection },
    explanationQuality: { ...base, indicators: { contextualMeaning: "full", unitsAndScope: "full", limitationsOrNuance: "full" }, ...overrides.explanationQuality },
    feedback: "Formative assessment",
    solution: { method: "Mean", justification: "Equal weight", steps: ["Sum and divide"], answer: "8", verification: "Check 3*8=24", interpretation: "Average is 8." },
  } as Score;
};
let db:MemoryStore, generate:ReturnType<typeof vi.fn>, service:LearningService;
const baseReference={answerSpecification:{kind:"number",value:8},expectedConcepts:["mean"],solutionSteps:["Sum and divide by the count."],finalAnswer:"8",interpretation:"The average is 8.",problemVersion:1,validationRecordId:"approval"};
beforeEach(()=>{
  db=new MemoryStore();generate=vi.fn().mockResolvedValue(response());service=new LearningService(db,{generate} as Tutor,env,"alice");
  db.put("users/alice",{status:"active",displayName:"Private name",email:"private@example.invalid"});
  db.put("system_settings/privacy",{currentConsentVersion:"ai-notice"});db.put("policy_documents/ai-notice",{status:"active",aiProcessingVersion:"gemini-free-v1"});db.put("users/alice/consents/ai-notice",{version:"ai-notice"});
  db.put("system_settings/pilot",{state:"open",enabledTopicIds:["quantitative-methods-descriptive-statistics"]});db.put("pilot_roster/alice",{status:"admitted"});
  db.put("topics/quantitative-methods-descriptive-statistics",{status:"approved",subjectId:"quantitative-methods",subject:"Quantitative Methods",name:"Descriptive Statistics"});db.put("subjects/quantitative-methods",{status:"approved",name:"Quantitative Methods"});
  db.put("problems/problem",{status:"approved",topicId:"quantitative-methods-descriptive-statistics",difficulty:"Basic",validationRecordId:"approval",version:1,problemText:"Find the mean of 4, 8 and 12."});
  db.put("content_validation_records/approval",{decision:"approved",problemId:"problem",problemVersion:1});db.put("problem_scoring/problem",baseReference);
});
const start=(requestedDifficulty = "Basic")=>service.operation("startLearningSession",{mode:"curated",subjectId:"quantitative-methods",requestedDifficulty,topicId:"quantitative-methods-descriptive-statistics",requestId:crypto.randomUUID()});
const answer=(session:any,intent="answer",requestId=crypto.randomUUID())=>service.operation("evaluatePhaseResponse",{sessionId:session.id,expectedPhase:session.currentPhase,revision:session.revision,intent,response:{plainText:"The target is the average of the given values."},requestId});

describe("AI session authority and recovery",()=>{
  async function varianceMethod() {
    const input={subjectId:"quantitative-methods",question:"Find the population variance of 2, 4, 6."};
    const preview=await service.operation("previewVerifiedProblem",{...input,requestId:crypto.randomUUID()});
    const opening=await service.operation("startLearningSession",{...input,mode:"free_form",confirmationHash:preview.confirmationHash,requestId:crypto.randomUUID()});
    generate.mockResolvedValue(response({accepted:true,questionStage:"method_selection",question:"Why do we use the population variance formula?"}));
    return (await submitText(opening.session,"Find the population variance of the three given observations.")).session;
  }
  function submitText(session:any,plainText:string) {
    return service.operation("evaluatePhaseResponse",{sessionId:session.id,revision:session.revision,expectedPhase:session.currentPhase,response:{plainText},requestId:crypto.randomUUID()});
  }
  it("keeps partial variance evidence across help and reload, then advances on the missing population condition",async()=>{
    const session=await varianceMethod();
    const partial="Because we need to measure the spread of the data.";
    const question="Do the observations cover every member of the group being studied or only a sample?";
    generate.mockResolvedValue(response({outcome:"correct_incomplete",missingCriterion:"formula_theorem_justification",questionStage:"method_selection",feedback:"Variance measures spread.",evidence:[partial],question}));
    const first=await submitText(session,partial);
    expect(first.evaluation.outcome).toBe("correct_incomplete");
    expect(first.nextPrompt).toBe(question);
    expect(first.session.diagnosisSummary).toEqual([]);
    const help={sessionId:session.id,revision:first.session.revision,expectedPhase:"method_selection",response:{plainText:"I don’t know, can you help?"},requestId:crypto.randomUUID()};
    const calls=generate.mock.calls.length;
    generate.mockResolvedValueOnce(response({intent:"help",message:"Think about who is included in the dataset: is it the **whole group** or just a subset?"}));
    const hint=await service.operation("evaluatePhaseResponse",help);
    expect(await service.operation("evaluatePhaseResponse",help)).toEqual(hint);
    expect(hint.session.responseCount).toBe(first.session.responseCount);
    expect(hint.session.supportHistory).toHaveLength(1);
    expect(hint.tutorMessage.text).toContain("whole group");
    expect(generate).toHaveBeenCalledTimes(calls + 1);
    service=new LearningService(db,{generate} as Tutor,env,"alice");
    generate.mockImplementation(async ctx=>{
      expect(educationalContext(ctx).stageEvidence.method_selection).toMatchObject({demonstrated:[partial],missingCriterion:"formula_theorem_justification"});
      return response({accepted:true,outcome:"correct_complete",feedback:"You identified that every member is included.",evidence:[ctx.response.plainText],questionStage:"computation",question:"What is your first calculation?"});
    });
    const complete=await submitText(hint.session,"Because the problem includes all members of the population.");
    expect(complete.evaluation.outcome).toBe("correct_complete");
    expect(complete.session.currentStage).toBe("computation");
    expect(complete.tutorMessage.text).toContain("every member");
  });
  it("diagnoses the group-size misconception cleanly and adapts promptAdjustment without clobbering Gemini dialogue",async()=>{
    const session=await varianceMethod(), claim="Because it is used when there are only a few numbers.";
    generate.mockResolvedValueOnce(response({
      accepted:false,
      outcome:"incorrect",
      category:"conceptual_error",
      incorrectStep:claim,
      explanation:"Group size does not determine population vs. sample.",
      recommendedAction:"Check whether every member of the group is included.",
      message:"Even a tiny dataset can be an entire **population** or a **sample**—size alone doesn't tell us which. Who does this dataset cover?",
      question:"Who does this dataset cover?",
    }));
    const wrong=await submitText(session,claim);
    expect(wrong.evaluation).toMatchObject({outcome:"incorrect",source:"ai"});
    expect(wrong.diagnosis).toMatchObject({category:"conceptual_error",incorrectStep:claim});
    expect(wrong.session.promptAdjustment).toBe("simplify");
    expect(wrong.tutorMessage.text).toContain("size alone doesn't tell us which");
    expect(wrong.session.currentStage).toBe("method_selection");
  });
  it("asks for clarification on an irrelevant reply without crediting it or diagnosing a mistake",async()=>{
    const session=await varianceMethod();
    const question="Which group of observations do you mean?";
    generate.mockResolvedValue(response({outcome:"unclear",category:"unsupported_response",evidence:[],feedback:"Help me connect that to the problem.",question}));
    const result=await submitText(session,"Yesterday was sunny.");
    expect(result.evaluation.outcome).toBe("unclear");
    expect(result.nextPrompt).toBe(question);
    expect(result.diagnosis.category).toBe("none");
    expect(result.session.diagnosisSummary).toEqual([]);
    expect(result.session.currentStage).toBe("method_selection");
  });
  it("leaves qualified or conflicting reasoning to full assessment",()=>{
    for(const plainText of ["Find the union of the two sets, but only keep what is in both.","I do not need to find the union of the two sets."]) {
      expect(verifiedConceptTurn("union","problem_understanding",{plainText})).toBeUndefined();
    }
    expect(verifiedConceptTurn("union","problem_understanding",{plainText:"Find the union of the two sets",latex:"A\\cap B"})).toBeUndefined();
    expect(verifiedConceptTurn("population variance","method_selection",{plainText:"There are only a few numbers, but the size is irrelevant."})).toBeUndefined();
  });
  it("preserves a natural Guided Learning opening without accepting evidence or falling back to a canned template", async () => {
    const richOpening = "Let's explore how **central tendency** summarizes `4, 8, 12`.\n\nWhen you hear *average* here, what idea comes to mind first?";
    generate.mockResolvedValue(response({accepted:true, message:richOpening, question:"When you hear average here, what idea comes to mind first?"}));
    const result = await start();
    expect(result.session.currentPhase).toBe("problem_understanding");
    expect(result.tutorMessage.text).toBe(richOpening);
    expect(result.tutorMessage.text).not.toContain("In your own words, what do you need to find");
    expect(result.session.responseCount).toBe(0);
    expect((await db.get(`sessions/${result.session.id}`)).data.gateStates.problem_understanding.status).not.toBe("accepted");
    expect(generate).toHaveBeenCalledOnce();
  });
  it.each(["mean", "logic", "own mean"])("reassesses conflicting intent through the complete %s workflow and persists one scorecard", async kind => {
    const logic = kind === "logic";
    const problem = logic ? "Evaluate p AND q when p=true and q=false." : "Find the mean of 4, 6, and 8.";
    const finalAnswer = logic ? "false" : "6";
    db.put("problems/problem", {...(await db.get("problems/problem")).data, problemText:problem});
    db.put("problem_scoring/problem", {...baseReference, finalAnswer, answerSpecification:logic ? {kind:"truth",value:false} : {kind:"number",value:6}});
    const own = {mode:"free_form",subjectId:"quantitative-methods",question:problem,requestId:crypto.randomUUID()};
    let {session} = kind === "own mean"
      ? await service.operation("startLearningSession",{...own,...await service.operation("previewVerifiedProblem",own)})
      : await start();
    const submit = async (text:string, accepted=true, conflict=false) => {
      generate.mockResolvedValue(response({accepted, evidence:[text]}));
      if (conflict) generate.mockResolvedValueOnce(response({intent:"question",accepted:true,feedback:"Task successfully completed."}));
      const input={sessionId:session.id,revision:session.revision,expectedPhase:session.currentPhase,response:{plainText:text},requestId:crypto.randomUUID()};
      const result=await service.operation("evaluatePhaseResponse",input);
      expect(await service.operation("evaluatePhaseResponse",input)).toEqual(result);
      session=result.session;
      return result;
    };
    await submit(logic ? "Determine p AND q, given p is true and q is false." : "Find the arithmetic mean of 4, 6 and 8; there are three values.",true,true);
    expect(session.currentPhase).toBe("method_selection");
    await submit(logic ? "Conjunction requires both propositions to be true." : "Sum divided by count because the observations have equal weight.");
    expect(session.currentPhase).toBe("guided_computation_or_proof");
    const wrong=await submit(logic ? "true" : "(4+6+8)/3 = 8",true);
    expect(wrong.evaluation.status).toBe("needs_revision");
    expect(session.currentPhase).toBe("guided_computation_or_proof");
    await submit(logic ? "p AND q is false because q is false and conjunction requires both true." : "18 / 3 = 6");
    expect(session.currentPhase).toBe("verification_and_checking");
    const done=await submit(logic ? "The conjunction is false because q is false; the truth table requires both to be true." : "The mean is 6: sharing the total equally gives 6 per observation. Checking 6 times 3 gives 18.",true,true);
    expect(done.session.currentPhase).toBe("controlled_solution_release");
    expect(done.tutorMessage.text).toContain("View step-by-step solution");
    expect(done.session.scorecard).toBeNull();
    const saved=(await db.get(`sessions/${session.id}`)).data;
    expect(REASONING_PHASES.every(p=>saved.gateStates[p].status === "accepted")).toBe(true);
    const ids=(await db.query(`sessions/${session.id}/responses`)).filter(d=>d.data.evaluation.status==="accepted").map(d=>`${d.path.split('/').at(-1)}_student`);
    const baseScore = fullScorePayload(ids);
    generate.mockResolvedValue({ ...baseScore, solution: { method: "Verified method", justification: "Given conditions", steps: ["Apply the method"], answer: finalAnswer, verification: "Check the result", interpretation: "Answer in context" } });
    const reveal={sessionId:session.id,revision:session.revision,requestId:crypto.randomUUID()};
    const scored=await service.operation("finalizeScorecard",reveal);
    expect(scored.session.scorecard.criteria.accuracy.score).toBe(20);
    expect(scored.session.scorecard.criteria.logicalValidity.score).toBe(21);
    expect(scored.session.scorecard.total).toBe(91);
    expect(scored.session.scorecard.rubricVersion).toBe("structured-rubric-v3");
    expect(await service.operation("finalizeScorecard",reveal)).toEqual(scored);
    expect(await db.query(`sessions/${session.id}/scorecards`)).toHaveLength(1);
    const finish={sessionId:session.id,revision:scored.session.revision,requestId:crypto.randomUUID()};
    const submitted=await service.operation("submitLearningSession",finish);
    expect(await service.operation("submitLearningSession",finish)).toEqual(submitted);
    expect((await db.get(`sessions/${session.id}`)).data.scorecard).toEqual(scored.session.scorecard);
    expect(submitted.session.status).toBe("submitted");
    if (kind === "own mean") {
      const progress = (await db.get("learning_progress/alice")).data;
      expect(progress.topicRecommendations.descriptive_statistics.evidence).toMatchObject({currentDifficulty:"Basic",completedSessions:1});
      generate.mockResolvedValue(response());
      const followUp = await service.operation("createFollowUpSession",{sessionId:session.id,requestId:crypto.randomUUID()});
      expect(followUp.session).toMatchObject({topicId:session.topicId,difficulty:"Basic",problemId:"problem"});
    }
  });

  it("keeps unresolved intent gated with explicit recovery and accounts for the extra call", async () => {
    const {session}=await start();
    generate.mockResolvedValue(response({intent:"question",accepted:true,feedback:"You successfully completed everything."}));
    const result=await answer(session);
    expect(generate).toHaveBeenCalledTimes(3);
    expect(generate.mock.calls.at(-1)![0].reassessIntent).toBe(true);
    expect((await db.get("ai_usage/shared")).data.requests).toBe(3);
    expect(result.session.currentPhase).toBe(session.currentPhase);
    expect(result.session.responseCount).toBe(0);
    expect(result.tutorMessage.text).toContain("could not reliably assess");
    expect(result.tutorMessage.text).not.toContain("successfully completed");
  });

  it("does not accept unsupported praise or empty assessment evidence", async () => {
    const {session}=await start();
    generate.mockResolvedValue(response({accepted:true,evidence:[],feedback:"Everything is complete."}));
    const result=await answer(session);
    expect(result.evaluation.status).toBe("needs_revision");
    expect(result.session.currentPhase).toBe(session.currentPhase);
    expect(result.tutorMessage.text).not.toContain("Everything is complete");
  });

  it.each(["problem_understanding","method_selection","guided_computation_or_proof","result_interpretation"])("routes hints in %s through Gemini with silent leak retry and without granting evidence", async phase => {
    let {session}=await start();
    const stored=(await db.get(`sessions/${session.id}`)).data;
    db.put(`sessions/${session.id}`,{...stored,currentPhase:phase,allowedSupport:["socratic_prompt","targeted_hint","stronger_hint","partial_step"]});
    generate
      .mockResolvedValueOnce(response({accepted:true,message:"The final answer is 8.",question:"The final answer is 8."}))
      .mockResolvedValueOnce(response({accepted:true,intent:"help",message:"Think of balancing the values equally—for a smaller example like `2` and `6`, the balance point is `4`. How would you apply that idea here?",question:"How would you apply that idea here?"}));
    const result=await service.operation("requestSessionSupport",{sessionId:session.id,revision:session.revision,requestedLevel:"targeted_hint",requestId:crypto.randomUUID()});
    session=result.session;
    expect(session.currentPhase).toBe(phase);
    expect(session.responseCount).toBe(0);
    expect(session.supportHistory.at(-1).phase).toBe(phase);
    expect(session.supportHistory.at(-1).content.join(" ")).toContain("balancing the values equally");
    expect(session.supportHistory.at(-1).content.join(" ")).not.toContain("final answer is 8");
    expect(generate.mock.calls.at(-1)![0]).toMatchObject({intent:"help",supportLevel:"targeted_hint",avoidAnswerLeak:true});
  });
  it.each(["invented", "assistant", "wrong_stage", "wrong_solution", "low_confidence", "quota"])("preserves reasoning on failed reveal: %s, then recovers the same request", async failure => {
    let {session} = await start();
    generate.mockResolvedValue(response({accepted:true}));
    for (let i=0;i<4;i++) {
      ({session}=await service.operation("evaluatePhaseResponse",{sessionId:session.id,revision:session.revision,expectedPhase:session.currentPhase,response:{plainText:session.currentPhase==="guided_computation_or_proof"?"(4+8+12)/3 = 8":session.currentPhase==="verification_and_checking"?"Checking 8 * 3 = 24 confirms the average is 8 per observation.":"The givens determine the average by equal weighting."},requestId:crypto.randomUUID()}));
    }
    const messages = await db.query(`sessions/${session.id}/messages`);
    const studentIds = messages.filter(m=>m.data.role === "student").map(m=>m.data.id);
    const tutorId = messages.find(m=>m.data.role === "assistant")!.data.id;
    const good = fullScorePayload(studentIds, {
      accuracy: { evidence: ["learner work"], improvementAdvice: "Explain units" },
      logicalValidity: { evidence: ["learner work"], improvementAdvice: "Explain units" },
      methodSelection: { evidence: ["learner work"], improvementAdvice: "Explain units" },
      explanationQuality: { evidence: ["learner work"], improvementAdvice: "Explain units" },
    });
    good.feedback = "Reasoning assessed";
    good.solution = {method:"Mean",justification:"Equal weighting",steps:["Sum and divide"],answer:"8",verification:"Recompute",interpretation:"Average value"};
    const bad=structuredClone(good);
    if(failure === "invented") bad.accuracy.evidenceIds=["final_answer"];
    if(failure === "assistant") bad.accuracy.evidenceIds=[tutorId];
    if(failure === "wrong_stage") bad.accuracy.evidenceIds=[messages.find(m=>m.data.role==="student" && m.data.phase==="method_selection")!.data.id];
    if(failure === "wrong_solution") bad.solution.answer="9";
    if(failure === "low_confidence") bad.accuracy.confidence="low";
    if(failure === "quota") generate.mockRejectedValueOnce(new ServiceError(429,"ai-quota","Quota unavailable"));
    else generate.mockResolvedValueOnce(bad);
    const input={sessionId:session.id,revision:session.revision,requestId:crypto.randomUUID()};
    await expect(service.operation("finalizeScorecard",input)).rejects.toThrow();
    const saved=(await db.get(`sessions/${session.id}`)).data;
    expect(saved.scorecard).toBeNull();expect(saved.releasedSolution).toBeNull();expect(saved.revision).toBe(session.revision);
    expect(saved.gateStates.result_interpretation.status).toBe("accepted");
    generate.mockResolvedValue(good);
    const result=await service.operation("finalizeScorecard",input);
    expect(result.session.status).toBe("ready_for_submission");
    expect(result.session.scorecard.criteria.accuracy.source).toBe("hybrid");
    expect((await db.get("learning_progress/alice")).data).toBeNull();
    const calls=generate.mock.calls.length;
    expect(await service.operation("finalizeScorecard",input)).toEqual(result);
    expect(generate).toHaveBeenCalledTimes(calls);
  });
  it.each(["wrong_formula", "invalid_logic", "incorrect_interpretation"] as const)("records %s and provides corrective dialogue instead of an error", async category => {
    const {session} = await start();
    generate.mockResolvedValue(response({accepted:true,category,question:"Advance to the next stage.",evidence:["A specific part of the student's reasoning needs correction."]}));
    const requestId = crypto.randomUUID();
    const result = await answer(session,"answer",requestId);
    expect(result.session.currentPhase).toBe(session.currentPhase);
    expect(result.evaluation.status).toBe("needs_revision");
    expect(result.diagnosis).toMatchObject({category,resolutionStatus:"open",correctivePrompt:result.nextPrompt});
    expect(result.session.diagnosisSummary).toContain(category);
    expect(result.tutorMessage.text).not.toContain("Advance to");
    expect(result.tutorMessage.text).not.toContain("8");
    const saved = await db.get(`sessions/${session.id}/responses/${requestId}`);
    expect(saved.data.diagnosis.category).toBe(category);
    expect((await db.get(`sessions/${session.id}/messages/${requestId}_tutor`)).data.text).toBe(result.tutorMessage.text);
    const calls = generate.mock.calls.length;
    expect(await answer(session,"answer",requestId)).toEqual(result);
    expect(generate).toHaveBeenCalledTimes(calls);
    generate.mockResolvedValue(response({accepted:true}));
    expect((await answer(result.session)).session.currentPhase).toBe("method_selection");
  });

  it("preserves a reliable, specific corrective prompt for an ordinary wrong answer", async () => {
    const {session} = await start();
    generate.mockResolvedValue(response({category:"invalid_logic",feedback:"Let's check the implication you used.",question:"Does that conclusion follow from every given condition?"}));
    const result = await answer(session);
    expect(result.nextPrompt).toBe("Does that conclusion follow from every given condition?");
    expect(result.session.currentPhase).toBe(session.currentPhase);
    expect(result.diagnosis.category).toBe("invalid_logic");
  });

  it("keeps an incomplete answer in its stage until mastery is demonstrated", async () => {
    let {session} = await start();
    generate.mockResolvedValue(response({accepted:false,category:"skipped_reasoning"}));
    ({session} = await answer(session));
    expect(session.currentPhase).toBe("problem_understanding");
    expect(session.stageProgress.problem_understanding.status).toBe("active");
    generate.mockResolvedValue(response({accepted:true}));
    ({session} = await answer(session));
    expect(session.currentPhase).toBe("method_selection");
    expect(session.stageProgress.problem_understanding.status).toBe("completed");
    expect(session.gates.problem_understanding.attemptCount).toBe(2);
  });

  it("advances an existing partially completed stage without repeating accepted criteria", async () => {
    const {session} = await start();
    const stored = (await db.get(`sessions/${session.id}`)).data;
    const earlier = {phase:"method_selection",status:"accepted",attemptCount:1,correctiveCycleCount:0};
    db.put(`sessions/${session.id}`, {...stored,currentPhase:"formula_theorem_justification",gateStates:{...stored.gateStates,method_selection:earlier},gateEvaluations:{method_selection:earlier}});
    generate.mockResolvedValue(response({accepted:true}));
    const result = await answer({...session,currentPhase:"formula_theorem_justification"});
    expect(result.session.currentPhase).toBe("guided_computation_or_proof");
    expect(result.session.gates.method_selection).toEqual(earlier);
    expect(result.session.gates.formula_theorem_justification.status).toBe("accepted");
    const context = educationalContext(generate.mock.calls.at(-1)![0]);
    expect(context.currentStageCriteria).toEqual(["method_selection","formula_theorem_justification"]);
    expect(context.nextStage).toBe("computation");
    expect(context.nextPhase).toBe("guided_computation_or_proof");
  });

  it("recovers only the authenticated user's exact saved operation without generating again", async () => {
    const input = { mode: "curated", subjectId: "quantitative-methods", requestedDifficulty: "Basic", topicId: "quantitative-methods-descriptive-statistics", requestId: crypto.randomUUID() };
    const result = await service.operation("startLearningSession", input);
    const calls = generate.mock.calls.length;
    const recovery = { operation: "startLearningSession", input };
    expect(await service.operation("getLearningOperationResult", recovery)).toEqual({ status: "complete", result });
    await expect(service.operation("getLearningOperationResult", { ...recovery, input: { ...input, topicId: "different" } })).rejects.toThrow("does not match");
    const own = db.records.get(`ai_operations/alice_${input.requestId}`)!;
    db.records.delete(`ai_operations/alice_${input.requestId}`);
    db.records.set(`ai_operations/bob_${input.requestId}`, own);
    expect(await service.operation("getLearningOperationResult", recovery)).toEqual({ status: "missing" });
    expect(generate).toHaveBeenCalledTimes(calls);
  });
  it("keeps the request lease valid through a slow retried provider call", async () => {
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    generate.mockImplementation(async () => { clock.mockReturnValue(now + 95000); return response(); });
    try { expect((await start()).session.needsOpening).toBe(false); }
    finally { clock.mockRestore(); }
  });
  it("pins private references and starts an AI conversation",async()=>{
    const {session}=await start();expect(session.workflowVersion).toBe(AI_WORKFLOW_VERSION);expect(session.needsOpening).toBe(false);
    expect((await db.get(`sessions/${session.id}/private/reference`)).data.finalAnswer).toBe("8");expect(JSON.stringify(session)).not.toContain('"finalAnswer"');
    expect(await db.query(`sessions/${session.id}/messages`)).toHaveLength(1);
  });
  it("requires the current AI processing consent",async()=>{
    db.put("policy_documents/ai-notice",{status:"active"});await expect(start()).rejects.toThrow("privacy notice");expect(generate).not.toHaveBeenCalled();
  });
  it("allows active accounts by default without a pilot_roster entry and blocks revoked or suspended accounts",async()=>{
    db.records.delete("pilot_roster/alice");
    expect((await start()).session.id).toBeTruthy();
    db.put("pilot_roster/alice",{status:"revoked"});
    await expect(start()).rejects.toMatchObject({status:403,message:expect.stringContaining("revoked")});
    db.put("pilot_roster/alice",{status:"admitted"});
    db.put("users/alice",{status:"suspended"});
    await expect(start()).rejects.toMatchObject({status:403,message:expect.stringContaining("not active")});
  });
  it("reports remaining launch blockers together before reserving work",async()=>{
    db.put("system_settings/pilot",{state:"closed",enabledTopicIds:[]});
    db.records.delete("problems/problem");
    const disabled=new LearningService(db,{generate} as Tutor,{...env,AI_ENABLED:"false"},"alice");
    const failure=await disabled.operation("startLearningSession",{mode:"curated",subjectId:"quantitative-methods",requestedDifficulty:"Basic",topicId:"quantitative-methods-descriptive-statistics",requestId:crypto.randomUUID()}).catch(error=>error);
    expect(failure.message).toContain("sessions are paused");
    expect(failure.message).toContain("topic is not enabled");
    expect(failure.message).toContain("AI service is disabled");
    expect(failure.message).toContain("no approved prepared questions");
    expect(generate).not.toHaveBeenCalled();
    expect(await db.query("sessions")).toHaveLength(0);
  });
  it("requires a valid matching subject and topic and enforces adaptive assignment without level substitution", async () => {
    const valid = {mode:"curated",subjectId:"quantitative-methods",topicId:"quantitative-methods-descriptive-statistics",requestedDifficulty:"Basic",requestId:crypto.randomUUID()};
    for (const change of [{topicId:undefined},{requestedDifficulty:"Expert"},{subjectId:"discrete-mathematics"}]) {
      await expect(service.operation("startLearningSession",{...valid,...change})).rejects.toThrow();
    }
    const {topicId} = valid;
    expect(await service.operation("getPreparedTopicIds",{subjectId:valid.subjectId})).toEqual([topicId]);
    db.put("content_validation_records/approval",{decision:"draft"});
    expect(await service.operation("getPreparedTopicIds",{subjectId:valid.subjectId})).toEqual([]);
    expect(await db.query("sessions")).toHaveLength(0);
  });

  it("enforces adaptive difficulty and reports exhausted levels without substituting another level", async () => {
    // Even if a client sends requestedDifficulty: "Advanced", Basic is enforced
    const {session} = await start("Advanced");
    expect(session.difficulty).toBe("Basic");
    expect((await start("Advanced")).session.id).toBe(session.id);
    expect(generate).toHaveBeenCalledOnce();

    // Exhausting Basic leaves Intermediate untouched instead of auto-promoting
    db.put("problems/problem",{...(await db.get("problems/problem")).data,difficulty:"Intermediate"});
    db.records.delete(`sessions/${session.id}`);
    db.records.delete("learning_progress/alice/assignment_state/quantitative-methods-descriptive-statistics");
    await expect(start()).rejects.toThrow("available at your current Basic level for this topic. Choose another topic or enter your own problem.");
  });

  it("does not assign stale or unapproved content",async()=>{
    db.put("content_validation_records/approval",{decision:"approved",problemId:"problem",problemVersion:2});await expect(start()).rejects.toThrow("No unanswered");
  });
  it("excludes questions with an incomplete private mathematical specification", async () => {
    db.put("problem_scoring/problem", {...baseReference,answerSpecification:{kind:"number"}});
    expect(await service.operation("getPreparedTopicIds",{subjectId:"quantitative-methods"})).toEqual([]);
    await expect(start()).rejects.toThrow("No unanswered");
    expect(await db.query("sessions")).toHaveLength(0);
  });
  it("does not assign an altered approved snapshot",async()=>{
    db.put("content_validation_records/approval",{decision:"approved",problemId:"problem",problemVersion:1,scoringSnapshotHash:"wrong"});await expect(start()).rejects.toThrow("No unanswered");
  });
  it("accepts assessed reasoning and advances only one gate",async()=>{
    const {session}=await start();generate.mockResolvedValue(response({accepted:true}));const result=await answer(session);
    expect(result.session.currentPhase).toBe("method_selection");expect(result.session.gates.problem_understanding.status).toBe("accepted");expect(result.session.gates.relevant_information_identification.status).toBe("accepted");expect(result.session.responseCount).toBe(1);expect(result.session.releasedSolution).toBeNull();
  });
  it.each(["question","help"])("%s does not count as a failed attempt",async(intent)=>{
    const {session}=await start();generate.mockResolvedValue(response({intent:intent as "question"|"help"}));const result=await answer(session,intent);
    expect(result.session.responseCount).toBe(0);expect(result.session.currentPhase).toBe(session.currentPhase);
    expect((await db.get(`sessions/${session.id}`)).data.gateStates.problem_understanding.attemptCount).toBe(0);
  });
  it.each(["question", "help"] as const)("recognizes natural %s messages sent using the answer action",async(intent)=>{
    const {session}=await start();generate.mockResolvedValue(response({intent}));
    const result = await answer(session);
    expect(result.session.responseCount).toBe(0);
    expect(result.session.currentPhase).toBe(session.currentPhase);
    expect((await db.get(`sessions/${session.id}`)).data.gateStates.problem_understanding.attemptCount).toBe(0);
  });
  it("keeps hints always available via Gemini without marking help as a failed attempt",async()=>{
    let {session}=await start();
    expect(session.allowedSupport).toEqual(["socratic_prompt","targeted_hint","stronger_hint","partial_step"]);
    generate.mockResolvedValue(response({intent:"help",message:"Think about what all three numbers share equally. What operation combines them?"}));
    ({session}=await answer(session,"help"));
    expect(session.responseCount).toBe(0);
    expect(session.supportHistory.at(-1).level).toBe("targeted_hint");

    generate.mockResolvedValue(response({accepted:false,outcome:"incorrect",category:"conceptual_error",evidence:["Wrong goal"]}));
    ({session}=await answer(session,"answer"));
    expect(session.responseCount).toBe(1);
    expect(session.allowedSupport).toEqual(["socratic_prompt","targeted_hint","stronger_hint","partial_step"]);
  });
  it("replays a duplicate request without a second model call",async()=>{
    const {session}=await start();const requestId=crypto.randomUUID();const first=await answer(session,"answer",requestId);const calls=generate.mock.calls.length;
    expect(await answer(session,"answer",requestId)).toEqual(first);expect(generate).toHaveBeenCalledTimes(calls);
  });
  it("rejects stale tabs before calling Gemini",async()=>{
    const {session}=await start();await answer(session);const calls=generate.mock.calls.length;await expect(answer(session)).rejects.toThrow("changed");expect(generate).toHaveBeenCalledTimes(calls);
  });
  it("does not overwrite a draft changed during request reservation",async()=>{
    const {session}=await start();const calls=generate.mock.calls.length;
    const original=db.commit.bind(db);let changed=false;
    vi.spyOn(db,"commit").mockImplementation(async writes=>{
      await original(writes);
      if(!changed && writes.some(w=>w.doc.path.startsWith("ai_locks/"))){
        changed=true;const doc=await db.get(`sessions/${session.id}`);
        db.put(doc.path,{...doc.data,revision:doc.data.revision+1,draft:{methodology:"New work from another tab"}});
      }
    });
    await expect(answer(session)).rejects.toThrow("changed while");
    expect(generate).toHaveBeenCalledTimes(calls);
    expect((await db.get(`sessions/${session.id}`)).data.draft.methodology).toBe("New work from another tab");
  });
  it("preserves student work on quota failure and retries the same operation",async()=>{
    const {session}=await start();generate.mockRejectedValueOnce(new ServiceError(429,"ai-quota","Free quota exhausted"));const requestId=crypto.randomUUID();
    await expect(answer(session,"answer",requestId)).rejects.toThrow("quota");
    expect((await db.get(`sessions/${session.id}`)).data.revision).toBe(session.revision);
    expect((await db.query(`sessions/${session.id}/messages`)).filter(m=>m.data.role==="student")).toHaveLength(1);
    generate.mockResolvedValue(response());await answer(session,"answer",requestId);expect((await db.query(`sessions/${session.id}/messages`)).filter(m=>m.data.role==="student")).toHaveLength(1);
  });
  it("recovers the reserved session when the opening call fails",async()=>{
    generate.mockRejectedValueOnce(new Error("network"));await expect(start()).rejects.toThrow("network");
    expect(await db.query("sessions")).toHaveLength(1);generate.mockResolvedValue(response());const result=await start();expect(result.session.needsOpening).toBe(false);expect(await db.query("sessions")).toHaveLength(1);
  });
  it("enforces shared free quota before calling the model",async()=>{
    const limited=new LearningService(db,{generate} as Tutor,{...env,GEMINI_RPM:"1"},"alice");const result=await limited.operation("startLearningSession",{mode:"curated",subjectId:"quantitative-methods",requestedDifficulty:"Basic",topicId:"quantitative-methods-descriptive-statistics",requestId:crypto.randomUUID()});
    await expect(limited.operation("evaluatePhaseResponse",{sessionId:result.session.id,expectedPhase:result.session.currentPhase,revision:result.session.revision,response:{plainText:"Find the requested average"},requestId:crypto.randomUUID()})).rejects.toThrow("free AI allowance");expect(generate).toHaveBeenCalledTimes(1);
  });
  it("asks for clarification on low confidence without falsely diagnosing a misconception",async()=>{
    let {session}=await start();generate.mockResolvedValue(response({accepted:true,confidence:"low",category:"wrong_formula",question:"Move on to the next stage.",incorrectStep:"A guessed error",explanation:"Your formula is definitely wrong.",recommendedAction:"Replace the formula immediately."}));
    const result = await answer(session);
    expect(result.session.currentPhase).toBe(session.currentPhase);
    expect(result.evaluation.status).toBe("needs_revision");
    expect(result.diagnosis.category).toBe("none");
    expect(result.diagnosis.incorrectStep).toBeNull();
    expect(result.diagnosis.recommendedAction).not.toContain("Replace the formula");
    expect(result.session.diagnosisSummary).toEqual([]);
    expect(result.tutorMessage.text).toContain("understand your reasoning more clearly");
    expect(result.tutorMessage.text).not.toContain("Move on");
    session = result.session;
    generate.mockResolvedValue(response({leaksSolution:true}));await expect(answer(session)).rejects.toThrow("revision");
    expect((await db.get(`sessions/${session.id}`)).data.revision).toBe(session.revision);
  });
  it("does not unlock a solution before all reasoning",async()=>{
    const {session}=await start();await expect(service.operation("finalizeScorecard",{sessionId:session.id,revision:session.revision,requestId:crypto.randomUUID()})).rejects.toThrow("all reasoning");
  });
  it("corrects conflicting mathematical acceptance conversationally and rejects ownership changes",async()=>{
    const {session}=await start();const stored=(await db.get(`sessions/${session.id}`)).data;
    db.put(`sessions/${session.id}`,{...stored,currentPhase:"guided_computation_or_proof"});generate.mockResolvedValue(response({accepted:true}));
    const result = await service.operation("evaluatePhaseResponse",{sessionId:session.id,expectedPhase:"guided_computation_or_proof",revision:session.revision,response:{plainText:"9"},requestId:crypto.randomUUID()});
    expect(result.session.currentPhase).toBe("guided_computation_or_proof");
    expect(result.diagnosis).toMatchObject({category:"computational_error",resolutionStatus:"open",source:"hybrid"});
    expect(result.tutorMessage.text).toContain("one operation at a time");
    expect(result.tutorMessage.text).not.toContain("8");
    db.put(`sessions/${session.id}`,{...stored,studentId:"bob"});await expect(answer(session)).rejects.toThrow("unavailable");
  });
  it("scores four criteria, unlocks after scoring, and submits exactly once",async()=>{
    let {session}=await start();const stored=(await db.get(`sessions/${session.id}`)).data;
    const gates=Object.fromEntries(REASONING_PHASES.map(p=>[p,{status:"accepted",attemptCount:1,correctiveCycleCount:0}]));
    db.put(`sessions/${session.id}`,{...stored,currentPhase:"controlled_solution_release",gateStates:gates,draft:{answer:{plainText:"8"},methodology:"Sum and divide",reflection:"Average value"}});
    db.put(`sessions/${session.id}/messages/method_student`,{id:"method_student",role:"student",phase:"method_selection",text:"Sum and divide by the number of equally weighted observations.",createdAt:new Date()});
    for (const [id,phase,text] of [["method_student","method_selection","Sum and divide because observations have equal weight."],["computation_student","guided_computation_or_proof","(4+8+12)/3=8"],["interpretation_student","result_interpretation","The average value is 8 per observation."]]) {
      db.put(`sessions/${session.id}/messages/${id}`,{id,role:"student",phase,text,createdAt:new Date()});
      db.put(`sessions/${session.id}/responses/${id.replace(/_student$/,"")}`,{phase,response:{plainText:text},evaluation:{status:"accepted"},createdAt:new Date()});
    }
    const score = fullScorePayload(["method_student","computation_student","interpretation_student"], {
      accuracy: { evidence: ["Student response: sum and divide"], reason: "Appropriate method", improvementAdvice: "Explain the equal weights" },
      logicalValidity: { indicators: { stepSoundness: "full", assumptionsSupported: "full", explicitVerification: "none" }, evidence: ["Student response: sum and divide"], reason: "No explicit verification", improvementAdvice: "Verify the answer" },
      methodSelection: { indicators: { methodAppropriateness: "full", preconditionsLinked: "partial", domainAwareness: "full" }, evidence: ["Student response: sum and divide"], reason: "Appropriate method", improvementAdvice: "Explain the equal weights" },
      explanationQuality: { indicators: { contextualMeaning: "full", unitsAndScope: "full", limitationsOrNuance: "none" }, evidence: ["Student response: sum and divide"], reason: "Brief interpretation", improvementAdvice: "Note limitations" },
    });
    score.feedback = "Strong method; explain the conditions.";
    generate.mockResolvedValue(score);const finished=await service.operation("finalizeScorecard",{sessionId:session.id,revision:session.revision,requestId:crypto.randomUUID()});session=finished.session;
    // deterministic scores: accuracy 25 + logicalValidity 16 (no explicit verification) + methodSelection 20 + explanationQuality 20 = 81
    expect(session.scorecard.criteria.logicalValidity.score).toBe(16);
    expect(session.scorecard.total).toBe(81);expect(session.releasedSolution.answer).toBe("8");
    const input={sessionId:session.id,revision:session.revision,requestId:crypto.randomUUID()};await service.operation("submitLearningSession",input);await service.operation("submitLearningSession",input);
    expect((await db.get("learning_progress/alice")).data.sessionsCompleted).toBe(1);
  });
  it("completes four stages and reveals from the conversation without a final draft",async()=>{
    let {session}=await start();
    generate.mockResolvedValue(response({intent:"help"}));
    ({session}=await service.operation("requestSessionSupport",{sessionId:session.id,revision:session.revision,requestedLevel:"socratic_prompt",requestId:crypto.randomUUID()}));
    generate.mockResolvedValue(response({accepted:true}));
    for (const phase of ["problem_understanding", "method_selection", "guided_computation_or_proof", "verification_and_checking"]) {
      expect(session.currentPhase).toBe(phase);
      ({session}=await service.operation("evaluatePhaseResponse",{sessionId:session.id,revision:session.revision,expectedPhase:phase,response:{plainText:phase==="guided_computation_or_proof"?"(4+8+12)/3 = 8":phase==="verification_and_checking"?"Checking 8 * 3 = 24 confirms the mean is 8 per observation across all three values.":"The observations have equal weight; sum them and divide by their count."},requestId:crypto.randomUUID()}));
    }
    expect(session.responseCount).toBe(4);
    for (const phase of REASONING_PHASES) expect(session.gates[phase].status).toBe("accepted");
    expect((await db.get(`sessions/${session.id}`)).data.draft).toBeNull();
    const learnerMessages = (await db.query(`sessions/${session.id}/messages`)).filter(m=>m.data.role === "student");
    generate.mockResolvedValue(fullScorePayload(learnerMessages.map(m=>m.data.id)));
    ({session}=await service.operation("finalizeScorecard",{sessionId:session.id,revision:session.revision,requestId:crypto.randomUUID()}));
    const input={sessionId:session.id,revision:session.revision,requestId:crypto.randomUUID()};
    await service.operation("submitLearningSession",input);
    await service.operation("submitLearningSession",input);
    expect((await db.get(`sessions/${session.id}`)).data.status).toBe("submitted");
    const progress=(await db.get("learning_progress/alice")).data;
    expect(progress.sessionsCompleted).toBe(1);
    expect(progress.achievements.first_step.sourceSessionId).toBe(session.id);
    expect(await db.query("notifications")).toHaveLength(2);
    expect((await db.get("learning_progress/alice/assignment_state/quantitative-methods-descriptive-statistics")).data.activeSessionId).toBeNull();
  });
});

describe("core feature completion regressions",()=>{
  it("does not promote an exhausted Basic bank or consume AI quota",async()=>{
    db.put("sessions/attempted",{studentId:"alice",topicId:"quantitative-methods-descriptive-statistics",problemId:"problem",responseCount:1,status:"abandoned"});
    db.put("problems/harder",{...(await db.get("problems/problem")).data,difficulty:"Intermediate"});
    await expect(start()).rejects.toMatchObject({code:"question-bank-exhausted"});
    expect(generate).not.toHaveBeenCalled();
    expect((await db.get("ai_usage/shared")).data).toBeNull();
  });
  it("selects another eligible same-level question",async()=>{
    db.put("sessions/attempted",{studentId:"alice",topicId:"quantitative-methods-descriptive-statistics",problemId:"problem",responseCount:1});
    db.put("problems/second",{...(await db.get("problems/problem")).data,validationRecordId:"second-approval"});
    db.put("content_validation_records/second-approval",{decision:"approved",problemId:"second",problemVersion:1});
    db.put("problem_scoring/second",{...baseReference,validationRecordId:"second-approval"});
    expect((await start()).session.problemId).toBe("second");
  });
  it("passes bare-answer check to Gemini and preserves skipped_reasoning guidance without clobbering Gemini dialogue",async()=>{
    const {session}=await start();
    db.put(`sessions/${session.id}`,{...(await db.get(`sessions/${session.id}`)).data,currentPhase:"guided_computation_or_proof"});
    const barePrompt="You gave 8—walk me through how you calculated that step by step.";
    generate.mockResolvedValue(response({accepted:false,outcome:"correct_incomplete",category:"skipped_reasoning",missingCriterion:"guided_computation_or_proof",evidence:["8"],message:barePrompt,question:"How did you calculate 8?"}));
    const result=await service.operation("evaluatePhaseResponse",{sessionId:session.id,revision:session.revision,expectedPhase:"guided_computation_or_proof",response:{plainText:"8"},requestId:crypto.randomUUID()});
    expect(generate.mock.calls.at(-1)![0].deterministicChecks.isBareAnswer).toBe(true);
    expect(result.session.currentPhase).toBe("guided_computation_or_proof");
    expect(result.diagnosis.category).toBe("skipped_reasoning");
    expect(result.tutorMessage.text).toBe(barePrompt);
    expect(result.session.releasedSolution).toBeNull();
  });
  it("passes QM-07-B01 signed-square check to Gemini and records computational_error while preserving Gemini dialogue",async()=>{
    db.put("problems/problem",{...(await db.get("problems/problem")).data,problemText:"Let f(x)=x². Find its image and preimage."});
    db.put("problem_scoring/problem",{...baseReference,answerSpecification:{kind:"proof",conclusion:"Image and preimage",requirements:["Check each mapping"]}});
    const {session}=await start();
    db.put(`sessions/${session.id}`,{...(await db.get(`sessions/${session.id}`)).data,currentPhase:"guided_computation_or_proof"});
    const geminiMsg="Check what happens when you square a negative number—what is $(-2) \\times (-2)$?";
    generate.mockResolvedValue(response({confidence:"low",message:geminiMsg,question:"What is (-2) * (-2)?"}));
    const requestId=crypto.randomUUID();
    const result=await service.operation("evaluatePhaseResponse",{sessionId:session.id,revision:session.revision,expectedPhase:"guided_computation_or_proof",response:{plainText:"f(-2)=-4 and f(-1)=-1"},requestId});
    expect(generate.mock.calls.at(-1)![0].deterministicChecks.arithmeticError).toMatchObject({
      incorrectStep:"f(-2)=-4",
      correctivePrompt:expect.stringContaining("two identical factors"),
    });
    expect(result.diagnosis).toMatchObject({category:"computational_error",incorrectStep:"f(-2)=-4",confidence:"high",source:"hybrid"});
    expect(result.nextPrompt).toBe("What is (-2) * (-2)?");
    expect(result.tutorMessage.text).toBe(geminiMsg);
    expect((await db.get(`sessions/${session.id}/responses/${requestId}`)).data.diagnosis).toEqual(result.diagnosis);
  });
  it.each(["wrong_formula","procedural_error","invalid_logic","skipped_reasoning","weak_justification","incorrect_interpretation","theorem_condition_violation","unrecognized_alternative"] as const)("persists structured %s without advancing",async category=>{
    const {session}=await start();
    generate.mockResolvedValue(response({category,incorrectStep:"My stated method applies here.",explanation:"The applicability condition has not been established.",recommendedAction:"State the condition and connect it to a given."}));
    const result=await answer(session);
    expect(result.diagnosis).toMatchObject({category,incorrectStep:"My stated method applies here.",recommendedAction:"State the condition and connect it to a given."});
    expect(result.diagnosis.explanation).toBeTruthy();
    expect(result.session.currentPhase).toBe(session.currentPhase);
    if(category==="unrecognized_alternative") expect(result.session.diagnosisSummary).not.toContain(category);
  });
  it("rejects release from another learner and smuggled client completion flags",async()=>{
    const {session}=await start();
    const release={sessionId:session.id,revision:session.revision,requestId:crypto.randomUUID(),gateStates:Object.fromEntries(REASONING_PHASES.map(p=>[p,{status:"accepted"}])),scorecard:{total:100}};
    await expect(service.operation("finalizeScorecard",release)).rejects.toThrow("all reasoning");
    db.put(`sessions/${session.id}`,{...(await db.get(`sessions/${session.id}`)).data,studentId:"bob"});
    await expect(service.operation("requestSessionSupport",{sessionId:session.id,revision:session.revision,requestId:crypto.randomUUID(),requestedLevel:"full_solution"})).rejects.toMatchObject({status:403});
    expect(generate).toHaveBeenCalledOnce();
  });

  it("calibrates inflated 25/25 AI scorecard down when learner explanation or verification is shallow", async () => {
    let { session } = await start();
    generate.mockResolvedValue(response({ accepted: true }));
    ({ session } = await service.operation("evaluatePhaseResponse", {
      sessionId: session.id, revision: session.revision, expectedPhase: "problem_understanding",
      response: { plainText: "Find the arithmetic mean of 4, 8, and 12." }, requestId: crypto.randomUUID(),
    }));
    expect(session.promptAdjustment).toBe("deepen");
    ({ session } = await service.operation("evaluatePhaseResponse", {
      sessionId: session.id, revision: session.revision, expectedPhase: "method_selection",
      response: { plainText: "Use the mean because every value has equal weight." }, requestId: crypto.randomUUID(),
    }));
    ({ session } = await service.operation("evaluatePhaseResponse", {
      sessionId: session.id, revision: session.revision, expectedPhase: "guided_computation_or_proof",
      response: { plainText: "(4+8+12)/3 = 8" }, requestId: crypto.randomUUID(),
    }));
    ({ session } = await service.operation("evaluatePhaseResponse", {
      sessionId: session.id, revision: session.revision, expectedPhase: "verification_and_checking",
      response: { plainText: "Checking: 8 * 3 = 24. The answer is 8." }, requestId: crypto.randomUUID(),
    }));
    const learnerMessages = (await db.query(`sessions/${session.id}/messages`)).filter(m => m.data.role === "student");
    generate.mockResolvedValue(fullScorePayload(learnerMessages.map(m => m.data.id), {
      accuracy: { indicators: { mathematicalExecution: "full", intermediateSteps: "none", notationAndPrecision: "full" } },
      explanationQuality: { indicators: { contextualMeaning: "none", unitsAndScope: "none", limitationsOrNuance: "none" } },
    }));
    const scored = await service.operation("finalizeScorecard", { sessionId: session.id, revision: session.revision, requestId: crypto.randomUUID() });
    expect(scored.session.scorecard.criteria.explanationQuality.score).toBeLessThanOrEqual(10);
    expect(scored.session.scorecard.criteria.accuracy.score).toBeLessThanOrEqual(20);
    expect(scored.session.scorecard.total).toBeLessThan(100);
  });

  it("allows 21-25 mastery when learner provides thorough verified reasoning and contextual explanation", async () => {
    let { session } = await start();
    generate.mockResolvedValue(response({ accepted: true }));
    ({ session } = await service.operation("evaluatePhaseResponse", {
      sessionId: session.id, revision: session.revision, expectedPhase: "problem_understanding",
      response: { plainText: "We need to find the arithmetic mean of the three given observations 4, 8, and 12." }, requestId: crypto.randomUUID(),
    }));
    ({ session } = await service.operation("evaluatePhaseResponse", {
      sessionId: session.id, revision: session.revision, expectedPhase: "method_selection",
      response: { plainText: "I will use the arithmetic mean because all three observations carry equal weight and we want the central value across the entire group." }, requestId: crypto.randomUUID(),
    }));
    ({ session } = await service.operation("evaluatePhaseResponse", {
      sessionId: session.id, revision: session.revision, expectedPhase: "guided_computation_or_proof",
      response: { plainText: "First I sum the observations: 4 + 8 + 12 = 24, then divide by count 3 to get 24 / 3 = 8. As a verification check, multiplying 8 * 3 returns 24." }, requestId: crypto.randomUUID(),
    }));
    ({ session } = await service.operation("evaluatePhaseResponse", {
      sessionId: session.id, revision: session.revision, expectedPhase: "verification_and_checking",
      response: { plainText: "The mean of 8 represents the equal-share value per observation across the three data points, though it summarizes center rather than individual spread." }, requestId: crypto.randomUUID(),
    }));
    const learnerMessages = (await db.query(`sessions/${session.id}/messages`)).filter(m => m.data.role === "student");
    generate.mockResolvedValue(fullScorePayload(learnerMessages.map(m => m.data.id)));
    const scored = await service.operation("finalizeScorecard", { sessionId: session.id, revision: session.revision, requestId: crypto.randomUUID() });
    expect(scored.session.scorecard.total).toBe(100);
  });

  it("passes bare method-name check to Gemini in method_selection, preserves Gemini guidance, and adapts promptAdjustment", async () => {
    db.put("problem_scoring/problem", {
      ...baseReference,
      requiredFormula: "mean",
      formulaTheoremConditions: ["Each observation carries equal weight."],
    });
    const { session } = await start();
    db.put(`sessions/${session.id}`, { ...(await db.get(`sessions/${session.id}`)).data, currentPhase: "method_selection" });
    const methodPrompt = "Good choice naming the **mean**! What condition on the observations makes the arithmetic mean valid here?";
    generate.mockResolvedValueOnce(response({
      accepted: false,
      outcome: "correct_incomplete",
      category: "weak_justification",
      missingCriterion: "formula_theorem_justification",
      evidence: ["I will use the mean formula"],
      message: methodPrompt,
      question: "What condition on the observations makes the arithmetic mean valid here?",
    }));
    const filler = await service.operation("evaluatePhaseResponse", {
      sessionId: session.id, revision: session.revision, expectedPhase: "method_selection",
      response: { plainText: "I will use the mean formula" }, requestId: crypto.randomUUID(),
    });
    expect(generate.mock.calls.at(-1)![0].deterministicChecks.isBareMethodName).toBe(true);
    expect(filler.session.currentPhase).toBe("method_selection");
    expect(filler.diagnosis.category).toBe("weak_justification");
    expect(filler.session.promptAdjustment).toBe("simplify");
    expect(filler.tutorMessage.text).toBe(methodPrompt);

    generate.mockResolvedValueOnce(response({ accepted: true, evidence: ["equal weights"] }));
    const semantic = await service.operation("evaluatePhaseResponse", {
      sessionId: filler.session.id, revision: filler.session.revision, expectedPhase: "method_selection",
      response: { plainText: "equal weights" }, requestId: crypto.randomUUID(),
    });
    expect(semantic.session.currentPhase).toBe("guided_computation_or_proof");
  });

  it("penalizes accuracy and logicalValidity under Process + Outcome scoring when multiple computation errors and strategic hints occur", async () => {
    let { session } = await start();
    generate.mockResolvedValue(response({ accepted: true }));
    ({ session } = await service.operation("evaluatePhaseResponse", {
      sessionId: session.id, revision: session.revision, expectedPhase: "problem_understanding",
      response: { plainText: "We need to find the arithmetic mean of the given numbers 4, 8, and 12." }, requestId: crypto.randomUUID(),
    }));
    ({ session } = await service.operation("evaluatePhaseResponse", {
      sessionId: session.id, revision: session.revision, expectedPhase: "method_selection",
      response: { plainText: "Use the arithmetic mean because every observation has equal weight." }, requestId: crypto.randomUUID(),
    }));
    // Two failed computation attempts unlock targeted_hint and stronger_hint
    ({ session } = await service.operation("evaluatePhaseResponse", {
      sessionId: session.id, revision: session.revision, expectedPhase: "guided_computation_or_proof",
      response: { plainText: "4 + 8 + 12 = 20, so 20 / 3 = 6.67." }, requestId: crypto.randomUUID(),
    }));
    ({ session } = await service.operation("requestSessionSupport", {
      sessionId: session.id, revision: session.revision, requestedLevel: "targeted_hint", requestId: crypto.randomUUID(),
    }));
    ({ session } = await service.operation("evaluatePhaseResponse", {
      sessionId: session.id, revision: session.revision, expectedPhase: "guided_computation_or_proof",
      response: { plainText: "4 + 8 + 12 = 24, so 24 / 2 = 10." }, requestId: crypto.randomUUID(),
    }));
    ({ session } = await service.operation("requestSessionSupport", {
      sessionId: session.id, revision: session.revision, requestedLevel: "stronger_hint", requestId: crypto.randomUUID(),
    }));
    generate.mockResolvedValue(response({ accepted: true }));
    ({ session } = await service.operation("evaluatePhaseResponse", {
      sessionId: session.id, revision: session.revision, expectedPhase: "guided_computation_or_proof",
      response: { plainText: "First I sum 4 + 8 + 12 = 24, then divide by 3 to get 8. Checking: 8 * 3 = 24." }, requestId: crypto.randomUUID(),
    }));
    ({ session } = await service.operation("evaluatePhaseResponse", {
      sessionId: session.id, revision: session.revision, expectedPhase: "verification_and_checking",
      response: { plainText: "The mean of 8 is the equal-share value per observation across the group, summarizing center rather than spread." }, requestId: crypto.randomUUID(),
    }));
    const learnerMessages = (await db.query(`sessions/${session.id}/messages`)).filter(m => m.data.role === "student");
    const idsFor = (phases: string[]) => learnerMessages.filter(m => phases.includes(m.data.phase)).slice(-4).map(m => m.data.id);
    generate.mockResolvedValue(fullScorePayload([], {
      accuracy: { evidenceIds: idsFor(["guided_computation_or_proof"]) },
      logicalValidity: { evidenceIds: idsFor(["guided_computation_or_proof", "verification_and_checking"]) },
      methodSelection: { evidenceIds: idsFor(["method_selection"]) },
      explanationQuality: { evidenceIds: idsFor(["verification_and_checking"]) },
    }));
    const scored = await service.operation("finalizeScorecard", { sessionId: session.id, revision: session.revision, requestId: crypto.randomUUID() });
    expect(scored.session.scorecard.criteria.accuracy.score).toBeLessThanOrEqual(12);
    expect(scored.session.scorecard.criteria.logicalValidity.score).toBeLessThanOrEqual(12);
    expect(scored.session.scorecard.supportSummary?.completedIndependentlyAfterSupport).toBe(false);
    expect(scored.session.scorecard.assistanceCount).toBe(2);
  });

  it("grants partial credit on valid intermediate steps when final arithmetic disagrees", async () => {
    const { session: partialSession } = await start();
    const partialStored = (await db.get(`sessions/${partialSession.id}`)).data;
    const allAccepted = Object.fromEntries(REASONING_PHASES.map(p => [p, { status: "accepted", attemptCount: 1, correctiveCycleCount: 0 }]));
    db.put(`sessions/${partialSession.id}`, { ...partialStored, currentPhase: "controlled_solution_release", gateStates: allAccepted });
    for (const [id, phase, text] of [
      ["method_student", "method_selection", "Use mean because all values have equal weight."],
      ["computation_student", "guided_computation_or_proof", "(4 + 8 + 12) / 3 = 9"],
      ["interpretation_student", "result_interpretation", "The mean summarizes the average value per observation across the observations."],
    ]) {
      db.put(`sessions/${partialSession.id}/messages/${id}`, { id, role: "student", phase, text, createdAt: new Date() });
      db.put(`sessions/${partialSession.id}/responses/${id.replace(/_student$/, "")}`, { phase, response: { plainText: text }, evaluation: { status: "accepted" }, createdAt: new Date() });
    }
    generate.mockResolvedValue(fullScorePayload(["method_student", "computation_student", "interpretation_student"]));
    const partialScored = await service.operation("finalizeScorecard", { sessionId: partialSession.id, revision: partialSession.revision, requestId: crypto.randomUUID() });
    expect(partialScored.session.scorecard.criteria.accuracy.score).toBeGreaterThanOrEqual(6);
    expect(partialScored.session.scorecard.criteria.accuracy.score).toBeLessThanOrEqual(12);
  });

  it("restricts stageHint reference details by checkpoint and handles incomplete or missing reference", () => {
    const ref = {
      requiredFormula: "Bayes theorem",
      expectedConcepts: ["Bayes theorem", "conditional event partitions"],
      formulaTheoremConditions: ["Prior probabilities must be positive"],
    };
    const stage1Targeted = stageHint("problem_understanding", "targeted_hint", ref, "");
    expect(stage1Targeted.feedback).not.toContain("Bayes theorem");
    expect(stage1Targeted.feedback).toContain("conditional event partitions");
    const stage1Stronger = stageHint("problem_understanding", "stronger_hint", ref, "");
    expect(stage1Stronger.feedback).toBe("Try just one part of this step.");
    expect(stageHint("method_selection", "stronger_hint", ref, "").feedback).toContain("Prior probabilities must be positive");
    expect(stageHint("problem_understanding", "targeted_hint", undefined, "").feedback).toBe("Let's focus on one detail.");
  });

  it("selectively regresses from computation to method_selection on a formula/condition violation while preserving earlier stage evidence", async () => {
    let { session } = await start();
    generate.mockResolvedValue(response({ accepted: true, evidence: ["Goal: arithmetic mean of 4, 8, and 12."] }));
    ({ session } = await service.operation("evaluatePhaseResponse", {
      sessionId: session.id, revision: session.revision, expectedPhase: "problem_understanding",
      response: { plainText: "We need the arithmetic mean of the three values 4, 8, and 12." }, requestId: crypto.randomUUID(),
    }));
    expect(session.currentPhase).toBe("method_selection");
    generate.mockResolvedValue(response({ accepted: true, evidence: ["Each value has equal weight."] }));
    ({ session } = await service.operation("evaluatePhaseResponse", {
      sessionId: session.id, revision: session.revision, expectedPhase: "method_selection",
      response: { plainText: "Use the mean because each value has equal weight." }, requestId: crypto.randomUUID(),
    }));
    expect(session.currentPhase).toBe("guided_computation_or_proof");

    // In computation, learner uses an invalid theorem/formula setup that requires revisiting method_selection
    generate.mockResolvedValue(response({
      accepted: false,
      outcome: "incorrect",
      category: "theorem_condition_violation",
      confidence: "high",
      questionStage: "method_selection",
      incorrectStep: "Dividing by n minus 1 for the mean",
      evidence: ["Applied sample variance denominator n minus 1 instead of count n for the mean."],
      feedback: "That denominator belongs to sample variance rather than the arithmetic mean.",
      question: "Which denominator does the arithmetic mean formula require for three observations?",
    }));
    const regressed = await service.operation("evaluatePhaseResponse", {
      sessionId: session.id, revision: session.revision, expectedPhase: "guided_computation_or_proof",
      response: { plainText: "I divide the sum by n minus 1 instead of n." }, requestId: crypto.randomUUID(),
    });
    expect(regressed.session.currentPhase).toBe("method_selection");
    expect(regressed.session.stageProgress.problem_understanding.status).toBe("completed");
    expect(regressed.session.stageProgress.method_selection.status).toBe("active");
    expect(regressed.session.gates.problem_understanding?.status).toBe("accepted");
    expect(regressed.session.gates.method_selection?.demonstrated).toContain("Each value has equal weight.");
  });

  it("rejects negated condition claims in method_selection, tracks self-correction with neutral Socratic prompt, and activates recoveryMode on 3rd cycle", async () => {
    db.put("problem_scoring/problem", {
      ...baseReference,
      requiredFormula: "mean",
      formulaTheoremConditions: ["Each observation carries equal weight."],
    });
    let { session } = await start();
    generate.mockResolvedValue(response({ accepted: true }));
    ({ session } = await service.operation("evaluatePhaseResponse", {
      sessionId: session.id, revision: session.revision, expectedPhase: "problem_understanding",
      response: { plainText: "Find the arithmetic mean of 4, 8, and 12." }, requestId: crypto.randomUUID(),
    }));
    expect(session.currentPhase).toBe("method_selection");

    // 1. Contradictory/negated condition passes conditionContradiction to Gemini and preserves Gemini's dialogue
    const contradictionMsg = "Check that assumption again—when we compute an **arithmetic mean**, do all values have equal weight or different weights?";
    generate.mockResolvedValueOnce(response({
      accepted: false,
      outcome: "incorrect",
      category: "theorem_condition_violation",
      confidence: "high",
      incorrectStep: "observations do not have equal weight",
      explanation: "The arithmetic mean treats every observation with equal weight.",
      recommendedAction: "Verify whether each observation contributes equally.",
      evidence: ["Use the mean because the observations do not have equal weight."],
      message: contradictionMsg,
      question: "Do all values have equal weight or different weights?",
    }));
    const negated = await service.operation("evaluatePhaseResponse", {
      sessionId: session.id, revision: session.revision, expectedPhase: "method_selection",
      response: { plainText: "Use the mean because the observations do not have equal weight." }, requestId: crypto.randomUUID(),
    });
    expect(generate.mock.calls.at(-1)![0].deterministicChecks.conditionContradiction).toBeTruthy();
    expect(negated.session.currentPhase).toBe("method_selection");
    expect(negated.diagnosis.category).toBe("theorem_condition_violation");
    expect(negated.tutorMessage.text).toBe(contradictionMsg);
    expect(negated.nextPrompt).toBe("Do all values have equal weight or different weights?");

    // 2. Neutral socratic_prompt keeps highestHintLevel at 0 and does not disqualify self-correction
    const neutral = await service.operation("requestSessionSupport", {
      sessionId: negated.session.id, revision: negated.session.revision, requestedLevel: "socratic_prompt", requestId: crypto.randomUUID(),
    });
    expect(neutral.session.supportSummary?.highestHintLevel).toBe(0);
    expect(neutral.session.supportSummary?.hintsRequested).toBe(1);

    // 3. Independent self-correction with equivalent phrasing advances and records selfCorrected: true
    generate.mockResolvedValue(response({ accepted: true, evidence: ["All observations contribute equally."] }));
    const corrected = await service.operation("evaluatePhaseResponse", {
      sessionId: neutral.session.id, revision: neutral.session.revision, expectedPhase: "method_selection",
      response: { plainText: "All observations contribute equally." }, requestId: crypto.randomUUID(),
    });
    expect(corrected.session.currentPhase).toBe("guided_computation_or_proof");
    expect(corrected.evaluation.selfCorrected).toBe(true);
    expect(corrected.session.supportSummary?.selfCorrections).toBeGreaterThanOrEqual(1);

    // 4. Repeated failed cycles in computation do not activate legacy recoveryMode
    generate.mockResolvedValue(response({ accepted: false, outcome: "incorrect", category: "procedural_error", confidence: "high", incorrectStep: "4 * 8 * 12", evidence: ["Multiplied instead of summing."] }));
    let compSession = corrected.session;
    for (let i = 0; i < 3; i++) {
      const attempt = await service.operation("evaluatePhaseResponse", {
        sessionId: compSession.id, revision: compSession.revision, expectedPhase: "guided_computation_or_proof",
        response: { plainText: `I multiply the numbers step ${i + 1}.` }, requestId: crypto.randomUUID(),
      });
      compSession = attempt.session;
    }
    expect(compSession.recoveryMode).toBe(false);
  });

  it("does not reduce accuracy when step-by-step calculation is mathematically correct without explicit verification prose", async () => {
    let { session } = await start();
    generate.mockResolvedValue(response({ accepted: true }));
    ({ session } = await service.operation("evaluatePhaseResponse", {
      sessionId: session.id, revision: session.revision, expectedPhase: "problem_understanding",
      response: { plainText: "We need to determine the arithmetic mean of the three observations 4, 8, and 12." }, requestId: crypto.randomUUID(),
    }));
    ({ session } = await service.operation("evaluatePhaseResponse", {
      sessionId: session.id, revision: session.revision, expectedPhase: "method_selection",
      response: { plainText: "Use the arithmetic mean because every data point is treated with the same importance." }, requestId: crypto.randomUUID(),
    }));
    ({ session } = await service.operation("evaluatePhaseResponse", {
      sessionId: session.id, revision: session.revision, expectedPhase: "guided_computation_or_proof",
      response: { plainText: "First I add 4 + 8 + 12 = 24, and then divide 24 / 3 = 8." }, requestId: crypto.randomUUID(),
    }));
    ({ session } = await service.operation("evaluatePhaseResponse", {
      sessionId: session.id, revision: session.revision, expectedPhase: "verification_and_checking",
      response: { plainText: "Check: 8 * 3 = 24. The mean of 8 represents the equal-share value per observation across the three data points in this group." }, requestId: crypto.randomUUID(),
    }));
    const learnerMessages = (await db.query(`sessions/${session.id}/messages`)).filter(m => m.data.role === "student");
    generate.mockResolvedValue(fullScorePayload(learnerMessages.map(m => m.data.id)));
    const scored = await service.operation("finalizeScorecard", { sessionId: session.id, revision: session.revision, requestId: crypto.randomUUID() });
    expect(scored.session.scorecard.criteria.accuracy.score).toBe(25);
    expect(scored.session.scorecard.supportSummary).toMatchObject({
      hintsRequested: 0,
      highestHintLevel: 0,
      solutionUnlocked: true,
    });
    expect(scored.session.scorecard.nextPracticeRecommendation).toBeTruthy();
  });
});

describe("Mathematics and adaptation",()=>{
  it.each([["(4+8+12)/3",8],["-2^2",-4],["2^-2",0.25],["50%",0.5],["1/0",null],["2;process.exit()",null],["2**3",null]])("bounded arithmetic %s",(input,expected)=>expect(numericValue(String(input))).toBe(expected));
  it("keeps proofs and unsupported notation distinct from wrong mathematics",()=>{
    expect(checkMath({plainText:"Suppose each box has at most one object..."},{kind:"proof"})).toBe("unsupported");
    expect(checkMath({plainText:"9"},baseReference.answerSpecification)).toBe("incorrect");
    expect(checkMath({plainText:"(4+8+12)/3"},baseReference.answerSpecification)).toBe("correct");
    expect(checkMath({plainText:"x+x"},{kind:"expression",expression:"2x"})).toBe("unsupported");
    expect(checkMath({plainText:"\\frac{4+8+12}{3}"},baseReference.answerSpecification)).toBe("correct");
    expect(checkMath({plainText:"mean = 8"},baseReference.answerSpecification)).toBe("correct");
  });
  it("keeps hints available across active stages and clears them once all reasoning is accepted",()=>{
    const gates=initialGates();
    expect(allowedSupport(gates, [{phase:"problem_understanding",level:"socratic_prompt"}])).toEqual(["socratic_prompt","targeted_hint","stronger_hint","partial_step"]);
    const allDone=Object.fromEntries(REASONING_PHASES.map(p=>[p,{status:"accepted",attemptCount:1,correctiveCycleCount:0}]));
    expect(allowedSupport(allDone)).toEqual([]);
    expect(gates.problem_understanding.status).toBe("pending");
  });
  const history=(score:number,support=false,difficulty="Basic")=>Array.from({length:3},(_,i)=>({id:`s${i}`,problemId:`q${i}`,difficulty,status:"submitted",workflowVersion:6,statsCommittedAt:new Date(),submittedAt:new Date(i),scorecard:{criteria:Object.fromEntries(["accuracy","logicalValidity","methodSelection","explanationQuality"].map(k=>[k,{score}]))},supportHistory:support?[{level:"partial_step"}]:[]}));
  it("uses reasoning and assistance, not only answer accuracy",()=>{
    expect(recommendation("Basic",history(22)).recommendedDifficulty).toBe("Intermediate");expect(recommendation("Basic",history(22,true)).recommendedDifficulty).toBe("Basic");expect(recommendation("Intermediate",history(10,false,"Intermediate")).recommendedDifficulty).toBe("Basic");
    expect(recommendation("Basic",history(22).slice(0,2)).recommendedDifficulty).toBe("Basic");
  });
  it("excludes incomplete histories and clamps both recommendation boundaries",()=>{
    const incomplete = history(25).map(session=>({...session,statsCommittedAt:null}));
    expect(recommendation("Basic",[...history(22).slice(0,2),...incomplete]).confidence).toBe("low");
    expect(recommendation("Advanced",history(25,false,"Advanced")).recommendedDifficulty).toBe("Advanced");
    expect(recommendation("Basic",history(5)).recommendedDifficulty).toBe("Basic");
  });
  it.each([
    { score:22, current:"Basic", decision:"advance", next:"Intermediate", question:"QM-08-I01" },
    { score:18, current:"Intermediate", decision:"maintain_mixed_evidence", next:"Intermediate", question:"QM-08-I01" },
    { score:10, current:"Intermediate", decision:"remediation", next:"Basic", question:"QM-08-B01" },
  ])("assigns $question through session start after $decision", async ({ score, current, decision, next, question }) => {
    const topicId = "quantitative-methods-descriptive-statistics";
    const source = await readFile("scripts/data/E_MINDGUIDE_Problem_Bank.json");
    const approval = JSON.parse(await readFile("scripts/data/QUESTION_BANK_APPROVAL_2026-10-25.json", "utf8"));
    const sourceHash = createHash("sha256").update(source).digest("hex");
    expect(sourceHash).toBe(approval.sourceFileHash);
    const records = (await prepareQuestionBank(JSON.parse(source.toString()))).filter(r => r.problem.topicId === topicId);
    const originals = await questionBankDocuments(records, sourceHash, approval);
    db.put("problems/problem", { ...(await db.get("problems/problem")).data, status:"draft" });
    for (const [path, fields] of originals) db.put(path, fields);

    const attempts = history(score, false, current);
    for (const attempt of attempts) db.put(`sessions/${attempt.id}`, { ...attempt, studentId:"alice", topicId });
    const { session } = await start();
    expect(session).toMatchObject({ topicId, difficulty:next, problemId:question });
    const saved = (await db.get(`sessions/${session.id}`)).data;
    expect(saved.adaptiveRecommendation).toMatchObject({
      decision, recommendedDifficulty:next,
      evidence:{ topicId, currentDifficulty:current, completedSessions:3, sessionIds:["s2", "s1", "s0"] },
    });
    expect(saved.originalQuestion).toBe(originals.get(`problems/${question}`)?.problemText);
  });
  it("fails safely before using provider capacity when approved content is absent", async () => {
    db.put("problems/problem",{...(await db.get("problems/problem")).data,status:"draft"});
    await expect(start()).rejects.toThrow("No unanswered, approved question");
    expect(generate).not.toHaveBeenCalled();
    expect(await db.query("sessions")).toHaveLength(0);
  });
  it("does not send account identity or secrets as educational context",()=>{
    const context=educationalContext({session:{studentId:"secret-uid",studentName:"Private Name",email:"email@private.invalid",currentPhase:"method_selection"},reference:{apiKey:"secret-api"},messages:[],intent:"question"});
    expect(JSON.stringify(context)).not.toMatch(/secret-uid|Private Name|private.invalid|secret-api/);
  });
  it("rejects malformed or truncated Gemini output",async()=>{
    vi.stubGlobal("fetch",vi.fn().mockResolvedValue(Response.json({candidates:[{finishReason:"MAX_TOKENS",content:{parts:[{text:'{"accepted":'}]}}]})));
    try {await expect(new GeminiTutor(env).generate({session:{},reference:{},messages:[],intent:"opening"})).rejects.toThrow("incomplete");} finally {vi.unstubAllGlobals();}
  });
  it.each([
    [404, "ai-model-unavailable", 503],
    [429, "ai-quota", 429],
  ])("distinguishes provider status %s without retrying or exposing provider details",async(status,code,expectedStatus)=>{
    const fetchMock=vi.fn().mockResolvedValue(Response.json({error:{status:"NOT_FOUND",message:"private-provider-detail"}},{status}));
    vi.stubGlobal("fetch",fetchMock);
    try {
      const error=await new GeminiTutor(env).generate({session:{},reference:{},messages:[],intent:"opening"}).catch(error=>error);
      expect(error).toMatchObject({code,status:expectedStatus});
      expect(error.message).not.toContain("private-provider-detail");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {vi.unstubAllGlobals();}
  });
  it("recovers from two consecutive transient 503 responses before failing", async () => {
    vi.useFakeTimers();
    const validTurn = response({ question: "What quantities are given?" });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ error: { status: "UNAVAILABLE" } }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ error: { status: "UNAVAILABLE" } }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(validTurn) }] } }] }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const pending = new GeminiTutor(env).generate({ session: {}, reference: {}, messages: [], intent: "opening" });
      await vi.runAllTimersAsync();
      await expect(pending).resolves.toMatchObject({ question: "What quantities are given?" });
      expect(fetchMock).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
  it("normalizes null/empty optional fields and markdown fences in Gemini output, and retries once on malformed output", async () => {
    const validWithQuirks = {
      message: "Great start identifying the goal! Which numbers are given?",
      feedback: "",
      question: null,
      accepted: false,
      confidence: "high",
      category: "none",
      evidence: ["", "Identifies the goal", "  "],
      intent: "answer",
      leaksSolution: false,
      demonstratedStages: null,
      incorrectStep: null,
      explanation: "   ",
      recommendedAction: "",
      missingCriterion: null,
      outcome: null,
      questionStage: null,
    };
    const fetchMock = vi.fn().mockResolvedValueOnce(
      Response.json({
        candidates: [{ finishReason: "STOP", content: { parts: [{ text: "```json\n" + JSON.stringify(validWithQuirks) + "\n```" }] } }],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      const parsed = await new GeminiTutor(env).generate({ session: {}, reference: {}, messages: [], intent: "opening" });
      expect(parsed).toMatchObject({
        message: "Great start identifying the goal! Which numbers are given?",
        evidence: ["Identifies the goal"],
        accepted: false,
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const retryValid = response({ message: "Recovered on second try.", question: "What is next?" });
    const retryFetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: '{"accepted":true' }] } }] }))
      .mockResolvedValueOnce(Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(retryValid) }] } }] }));
    vi.stubGlobal("fetch", retryFetch);
    try {
      const recovered = await new GeminiTutor(env).generate({ session: {}, reference: {}, messages: [], intent: "answer" });
      expect(recovered).toMatchObject({ message: "Recovered on second try." });
      expect(retryFetch).toHaveBeenCalledTimes(2);
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('"event":"gemini_invalid_output"'));
    } finally {
      warnSpy.mockRestore();
      vi.unstubAllGlobals();
    }

    const failWarnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const alwaysBadFetch = vi.fn().mockImplementation(async () =>
      Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "not-json" }] } }] }),
    );
    vi.stubGlobal("fetch", alwaysBadFetch);
    try {
      const err = await new GeminiTutor(env).generate({ session: {}, reference: {}, messages: [], intent: "answer" }).catch(e => e);
      expect(err).toMatchObject({ code: "invalid-ai-output", status: 503 });
      expect(alwaysBadFetch).toHaveBeenCalledTimes(2);
      expect(failWarnSpy).toHaveBeenCalledTimes(2);
    } finally {
      failWarnSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});

describe('custom problem secure integration', () => {
  const input = (question = 'sample variance: 2, 4, 6') => ({ mode:'free_form', subjectId:'quantitative-methods', question, requestId:crypto.randomUUID() });
  it("ignores browser classifications and binds the server's instructional level to confirmation", async () => {
    const request = { ...input(), topicId:"discrete-mathematics-logic", requestedDifficulty:"Advanced" };
    const preview = await service.operation("previewVerifiedProblem", request);
    db.put("learning_progress/alice", {topicRecommendations:{descriptive_statistics:{
      recommendedDifficulty:"Intermediate", reason:"Saved topic recommendation", confidence:"medium"
    }}});
    await expect(service.operation("startLearningSession", {...request,...preview})).rejects.toThrow("Confirm");
    expect(await db.query("sessions")).toHaveLength(0);
    const confirmed = await service.operation("previewVerifiedProblem", request);
    const {session} = await service.operation("startLearningSession", {...request,...confirmed});
    expect(session).toMatchObject({topicId:"quantitative-methods-descriptive-statistics",difficulty:null});
    expect(educationalContext(generate.mock.calls[0][0])).toMatchObject({instructionalLevel:"Intermediate",difficulty:null});
    expect(educationalContext({...generate.mock.calls[0][0],intent:"score"})).not.toHaveProperty("instructionalLevel");
  });

  it("rejects an old confirmation for a different approved subject sharing the same grammar", async () => {
    for (const [id,name,topic] of [
      ["quantitative-methods","Quantitative Methods","Functions"],
      ["discrete-mathematics","Discrete Mathematics","Relations and Functions"],
    ]) {
      db.put("subjects/"+id,{name,status:"approved"});
      db.put("topics/"+id+"-"+topic.toLowerCase().replaceAll(" ","-"),{subjectId:id,subject:name,name:topic,status:"approved"});
    }
    db.put("system_settings/pilot",{state:"open",enabledTopicIds:["quantitative-methods-functions","discrete-mathematics-relations-and-functions"]});
    const request=input("Given f(x) = x+1, find f(2).");
    const preview=await service.operation("previewVerifiedProblem",request);
    await expect(service.operation("startLearningSession",{...request,...preview,subjectId:"discrete-mathematics"})).rejects.toThrow("Confirm");
    expect(await db.query("sessions")).toHaveLength(0);
  });

  it('computes a private reference and preserves the Socratic gates', async () => {
    const request = input();
    const preview = await service.operation('previewVerifiedProblem', request);
    expect(preview).not.toHaveProperty('givens');
    expect(preview).not.toHaveProperty('finalAnswer');
    expect(preview.confirmationHash).toHaveLength(43);
    const {session} = await service.operation('startLearningSession', {...request,...preview,referenceAnswer:'999',answerSpecification:{kind:'number',value:999}});
    expect((await db.get(`sessions/${session.id}/private/reference`)).data.finalAnswer).toBe('4');
    expect(session).not.toHaveProperty('answerSpecification');
    expect(session.releasedSolution).toBeNull();
    expect(session.currentPhase).toBe('problem_understanding');
    expect(generate.mock.calls[0][0].reference.finalAnswer).toBe('4');
    expect(generate.mock.calls[0][0].reference.answerSpecification).toMatchObject({kind:'number',value:4});
    await expect(service.operation('finalizeScorecard',{sessionId:session.id,revision:session.revision,requestId:crypto.randomUUID()})).rejects.toThrow();
  });
  it.each(['mean: 2, garbage', 'Find the union of {1} and {2}.', 'variance: 2, 4'])('rejects %s without writes', async question => {
    await expect(service.operation('previewVerifiedProblem',input(question))).rejects.toMatchObject({status:422});
    await expect(service.operation('startLearningSession',{...input(question),confirmationHash:'invented'})).rejects.toMatchObject({status:422});
    expect(await db.query('sessions')).toHaveLength(0);
    expect(generate).not.toHaveBeenCalled();
  });
  it.each([{question:'mean: 2, 3'}, {subjectId:'discrete-mathematics'}, {questionLatex:'2, 8'}])('rejects changed confirmed inputs %j', async change => {
    const request = input('mean: [math]'); request.question = 'mean: [math]';
    const full = {...request,questionLatex:'2, 4'};
    const preview = await service.operation('previewVerifiedProblem',full);
    await expect(service.operation('startLearningSession',{...full,...preview,...change})).rejects.toMatchObject({status:422});
    expect(await db.query('sessions')).toHaveLength(0);
  });
  it('preserves both original forms and expands notation for the tutor', async () => {
    const request = {...input('mean: [math]'),questionLatex:'2, 4'};
    const preview = await service.operation('previewVerifiedProblem',request);
    const {session} = await service.operation('startLearningSession',{...request,...preview});
    expect(session.originalQuestion).toBe('mean: 2, 4');
    expect(session.originalProblemText).toBe('mean: [math]');
    expect(session.originalProblemLatex).toBe('2, 4');
    expect((await db.get(`sessions/${session.id}/private/reference`)).data.finalAnswer).toBe('3');
  });
  it('blocks a leaking custom opening without releasing a solution', async () => {
    const request=input(); const preview=await service.operation('previewVerifiedProblem',request);
    generate.mockResolvedValue(response({feedback:'The final answer is 4.'}));
    await expect(service.operation('startLearningSession',{...request,...preview})).rejects.toMatchObject({status:503});
    const sessions=await db.query('sessions');
    expect(sessions[0].data.releasedSolution).toBeNull();
    expect(sessions[0].data.gateStates.problem_understanding.status).not.toBe('accepted');
    expect(await db.query(`${sessions[0].path}/messages`)).toHaveLength(0);
  });
  it('resumes identical custom work but refuses to silently substitute a different active problem', async () => {
    const request=input(); const preview=await service.operation('previewVerifiedProblem',request);
    const first=await service.operation('startLearningSession',{...request,...preview});
    const retry=await service.operation('startLearningSession',{...request,...preview,requestId:crypto.randomUUID()});
    expect(retry.session.id).toBe(first.session.id);
    const changed=input('mean: 2, 4, 6');
    const confirmed=await service.operation('previewVerifiedProblem',changed);
    await expect(service.operation('startLearningSession',{...changed,...confirmed})).rejects.toMatchObject({status:409});
    expect(await db.query('sessions')).toHaveLength(1);
    expect(generate).toHaveBeenCalledOnce();
  });
  it('does not bypass validation when another assignment is active', async () => {
    await start();
    await expect(service.operation('startLearningSession',{...input('mean: invalid'),confirmationHash:'old'})).rejects.toMatchObject({status:422});
    expect(await db.query('sessions')).toHaveLength(1);
  });
  it('rejects malformed preview contracts and unapproved subjects', async () => {
    await expect(service.operation('previewVerifiedProblem',{...input(),question:'x'.repeat(2001)})).rejects.toMatchObject({status:400});
    db.put('subjects/quantitative-methods',{status:'draft'});
    await expect(service.operation('previewVerifiedProblem',input())).rejects.toThrow('subject');
  });
});

describe('remediation regressions across the six core features', () => {
  it('scores below 50/100 under Process + Outcome calibration when wrong formula, wrong calculation, heavy hints, and weak explanation occur', async () => {
    let { session } = await start();
    // Stage 1: valid understanding
    generate.mockResolvedValue(response({ accepted: true, evidence: ['Goal: arithmetic mean of 4, 8, and 12.'] }));
    ({ session } = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id, revision: session.revision, expectedPhase: 'problem_understanding',
      response: { plainText: 'Find the arithmetic mean of the three observations 4, 8, and 12.' }, requestId: crypto.randomUUID(),
    }));

    // Stage 2: two wrong-formula attempts + Level 2 strategic hint before brief valid method
    generate.mockResolvedValue(response({ accepted: false, outcome: 'incorrect', category: 'wrong_formula', confidence: 'high', evidence: ['Selected median formula instead of mean.'] }));
    for (let i = 0; i < 2; i++) {
      ({ session } = await service.operation('evaluatePhaseResponse', {
        sessionId: session.id, revision: session.revision, expectedPhase: 'method_selection',
        response: { plainText: `I will use the median formula attempt ${i + 1}.` }, requestId: crypto.randomUUID(),
      }));
    }
    ({ session } = await service.operation('requestSessionSupport', {
      sessionId: session.id, revision: session.revision, requestedLevel: 'stronger_hint', requestId: crypto.randomUUID(),
    }));
    generate.mockResolvedValue(response({ accepted: true, evidence: ['Arithmetic mean because all observations have equal weight.'] }));
    ({ session } = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id, revision: session.revision, expectedPhase: 'method_selection',
      response: { plainText: 'Use arithmetic mean because values have equal weight.' }, requestId: crypto.randomUUID(),
    }));

    // Stage 3: two wrong computation attempts + Level 2 hint before corrected arithmetic
    for (const bad of ['4 + 8 + 12 = 30', '4 + 8 + 12 = 20']) {
      ({ session } = await service.operation('evaluatePhaseResponse', {
        sessionId: session.id, revision: session.revision, expectedPhase: 'guided_computation_or_proof',
        response: { plainText: bad }, requestId: crypto.randomUUID(),
      }));
    }
    ({ session } = await service.operation('requestSessionSupport', {
      sessionId: session.id, revision: session.revision, requestedLevel: 'stronger_hint', requestId: crypto.randomUUID(),
    }));
    generate.mockResolvedValue(response({ accepted: true, evidence: ['Sum 24 divided by 3 gives 8.'] }));
    ({ session } = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id, revision: session.revision, expectedPhase: 'guided_computation_or_proof',
      response: { plainText: '(4 + 8 + 12) / 3 = 8' }, requestId: crypto.randomUUID(),
    }));

    // Stage 4: verification check with weak, minimal interpretation + Level 2 hint
    generate.mockResolvedValue(response({ accepted: false, outcome: 'incorrect', category: 'incorrect_interpretation', confidence: 'high', evidence: ['Wrong interpretation.'] }));
    ({ session } = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id, revision: session.revision, expectedPhase: 'verification_and_checking',
      response: { plainText: 'It is 100.' }, requestId: crypto.randomUUID(),
    }));
    ({ session } = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id, revision: session.revision, expectedPhase: 'verification_and_checking',
      response: { plainText: 'Maybe 12.' }, requestId: crypto.randomUUID(),
    }));
    ({ session } = await service.operation('requestSessionSupport', {
      sessionId: session.id, revision: session.revision, requestedLevel: 'stronger_hint', requestId: crypto.randomUUID(),
    }));
    generate.mockResolvedValue(response({ accepted: true, evidence: ['Check 8*3=24.'] }));
    ({ session } = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id, revision: session.revision, expectedPhase: 'verification_and_checking',
      response: { plainText: 'Check: 8 * 3 = 24. Result is 8.' }, requestId: crypto.randomUUID(),
    }));

    const learnerMessages = (await db.query(`sessions/${session.id}/messages`)).filter(m => m.data.role === 'student');
    const stageEvidenceIds = (phases: string[]) => learnerMessages.filter(m => phases.includes(m.data.phase)).slice(-4).map(m => m.data.id);
    generate.mockResolvedValue(fullScorePayload([], {
      accuracy: { evidenceIds: stageEvidenceIds(['guided_computation_or_proof']) },
      logicalValidity: { evidenceIds: stageEvidenceIds(['guided_computation_or_proof', 'verification_and_checking']) },
      methodSelection: { evidenceIds: stageEvidenceIds(['method_selection']) },
      explanationQuality: {
        evidenceIds: stageEvidenceIds(['verification_and_checking']),
        indicators: { contextualMeaning: 'none', unitsAndScope: 'partial', limitationsOrNuance: 'none' },
      },
    }));
    const scored = await service.operation('finalizeScorecard', { sessionId: session.id, revision: session.revision, requestId: crypto.randomUUID() });
    expect(scored.session.scorecard.criteria.accuracy.score).toBeLessThanOrEqual(12);
    expect(scored.session.scorecard.criteria.logicalValidity.score).toBeLessThanOrEqual(12);
    expect(scored.session.scorecard.criteria.methodSelection.score).toBeLessThanOrEqual(12);
    expect(scored.session.scorecard.criteria.explanationQuality.score).toBeLessThanOrEqual(10);
    expect(scored.session.scorecard.total).toBeLessThan(50);
  });

  it('isolates activeTopicMisconceptions by singular topicId instead of leaking across topics', async () => {
    db.put('learning_progress/alice', {
      misconceptionProfile: {
        'discrete-mathematics-logic__invalid_logic': {
          category: 'invalid_logic',
          topicId: 'discrete-mathematics-logic',
          subject: 'Discrete Mathematics',
          status: 'confirmed',
          confidence: 'high',
          occurrences: 2,
          distinctSessionIds: ['s1', 's2'],
          lastSeenAt: 1000,
          lastResolvedAt: null,
          consecutiveResolvedSessions: 0,
        },
      },
    });
    const { session } = await start();
    expect(educationalContext(generate.mock.calls[0][0])).not.toHaveProperty('activeTopicMisconceptions');
    expect((await db.get(`sessions/${session.id}`)).data.activeTopicMisconceptions).toBeUndefined();
  });

  it('counts a single stage self-correction once (not twice) across multi-phase stages', async () => {
    let { session } = await start();
    generate.mockResolvedValue(response({ accepted: true }));
    ({ session } = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id, revision: session.revision, expectedPhase: 'problem_understanding',
      response: { plainText: 'Find the arithmetic mean of 4, 8, and 12.' }, requestId: crypto.randomUUID(),
    }));
    generate.mockResolvedValue(response({ accepted: false, outcome: 'incorrect', category: 'wrong_formula', confidence: 'high', evidence: ['Wrong formula'] }));
    ({ session } = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id, revision: session.revision, expectedPhase: 'method_selection',
      response: { plainText: 'Use the median formula because it is quicker.' }, requestId: crypto.randomUUID(),
    }));
    generate.mockResolvedValue(response({ accepted: true, evidence: ['Use mean because values carry equal weight.'] }));
    ({ session } = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id, revision: session.revision, expectedPhase: 'method_selection',
      response: { plainText: 'Use the mean because every observation has equal weight.' }, requestId: crypto.randomUUID(),
    }));
    expect(session.gates.method_selection?.selfCorrected).toBe(true);
    expect(session.gates.formula_theorem_justification?.selfCorrected).toBe(false);
    expect(session.supportSummary?.selfCorrections).toBe(1);
  });

  it('preserves a safe domain-specific opening prompt and normalizes third-person diagnosis hints', async () => {
    generate.mockResolvedValue(response({
      accepted: true,
      feedback: 'Let us examine the frequency data in this problem.',
      question: 'In your own words, what are you asked to find from these observations?',
    }));
    const { session } = await start();
    expect(session.currentPrompt).toBe('In your own words, what are you asked to find from these observations?');

    const hint = stageHint('method_selection', 'targeted_hint', { expectedConcepts: ['mean'] }, '', {
      lastDiagnosis: {
        category: 'wrong_formula',
        explanation: 'The student selected an inapplicable formula for this question.',
        resolutionStatus: 'open',
      },
    });
    expect(hint.feedback).toContain('You selected an inapplicable formula');
    expect(hint.feedback).not.toMatch(/\bthe student\b/i);
  });

  it('does not overwrite Stage 4 uncertainty with a canned loop and accepts natural verification without buzzwords', async () => {
    let { session } = await start();
    generate.mockResolvedValue(response({ accepted: true }));
    ({ session } = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id, revision: session.revision, expectedPhase: 'problem_understanding',
      response: { plainText: 'Find the arithmetic mean of 4, 8, and 12.' }, requestId: crypto.randomUUID(),
    }));
    ({ session } = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id, revision: session.revision, expectedPhase: 'method_selection',
      response: { plainText: 'Use the mean because all three observations carry equal weight.' }, requestId: crypto.randomUUID(),
    }));
    ({ session } = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id, revision: session.revision, expectedPhase: 'guided_computation_or_proof',
      response: { plainText: '4 + 8 + 12 = 24, and 24 / 3 = 8.' }, requestId: crypto.randomUUID(),
    }));
    expect(session.currentPhase).toBe('verification_and_checking');

    // Replying "idk" preserves Gemini's guiding nudge even if demonstratedStages echoes "interpretation" while accepted=false
    const idkGuidance = 'No problem! Notice you got 8 as the mean of 3 numbers. If each of the 3 values were 8, what total would you expect?';
    generate.mockResolvedValueOnce(response({
      accepted: false,
      outcome: 'unclear',
      category: 'none',
      demonstratedStages: ['interpretation'],
      evidence: [],
      message: idkGuidance,
      question: 'If each of the 3 values were 8, what total would you expect?',
    }));
    const stuck = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id, revision: session.revision, expectedPhase: 'verification_and_checking',
      response: { plainText: 'idk' }, requestId: crypto.randomUUID(),
    });
    expect(stuck.session.currentPhase).toBe('verification_and_checking');
    expect(stuck.tutorMessage.text).toBe(idkGuidance);
    expect(stuck.tutorMessage.text).not.toContain('an independent verification check is still required');

    // Natural mathematical verification without magic keywords completes Stage 4 when Gemini accepts it
    const acceptedStage4Msg = 'Exactly—multiplying $8 \\times 3 = 24$ recovers the sum, and $8$ represents the equal share per observation.';
    generate.mockResolvedValueOnce(response({
      accepted: true,
      outcome: 'correct_complete',
      demonstratedStages: ['interpretation'],
      evidence: ['8 * 3 = 24 matches the sum; 8 is the average per observation.'],
      message: acceptedStage4Msg,
      question: 'Ready to view your solution?',
    }));
    const verified = await service.operation('evaluatePhaseResponse', {
      sessionId: stuck.session.id, revision: stuck.session.revision, expectedPhase: 'verification_and_checking',
      response: { plainText: 'u asked me what you get when you multiply 8 by 3, so i answered 24, which means 8 is the equal share' }, requestId: crypto.randomUUID(),
    });
    expect(verified.session.currentPhase).toBe('controlled_solution_release');
    expect(verified.tutorMessage.text).toContain(acceptedStage4Msg);
  });

  it('advances verification_and_checking to result_interpretation instead of completing early when Gemini asks a final interpretation question', async () => {
    let { session } = await start();
    generate.mockResolvedValue(response({ accepted: true }));
    ({ session } = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id, revision: session.revision, expectedPhase: 'problem_understanding',
      response: { plainText: 'Find the arithmetic mean of 4, 8, and 12.' }, requestId: crypto.randomUUID(),
    }));
    ({ session } = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id, revision: session.revision, expectedPhase: 'method_selection',
      response: { plainText: 'Use the mean because all three observations carry equal weight.' }, requestId: crypto.randomUUID(),
    }));
    ({ session } = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id, revision: session.revision, expectedPhase: 'guided_computation_or_proof',
      response: { plainText: '4 + 8 + 12 = 24, and 24 / 3 = 8.' }, requestId: crypto.randomUUID(),
    }));
    expect(session.currentPhase).toBe('verification_and_checking');

    const followUpPrompt = 'Spot on! Multiplying 8 by 3 recovers 24. Now for the final step: what does this mean of 8 tell us about the dataset 4, 8, 12 in plain terms?';
    generate.mockResolvedValueOnce(response({
      accepted: true,
      outcome: 'correct_complete',
      evidence: ['8 * 3 = 24'],
      message: followUpPrompt,
      question: 'Now for the final step: what does this mean of 8 tell us about the dataset 4, 8, 12 in plain terms?',
    }));
    const afterCheck = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id, revision: session.revision, expectedPhase: 'verification_and_checking',
      response: { plainText: '8 * 3 = 24' }, requestId: crypto.randomUUID(),
    });
    expect(afterCheck.session.currentPhase).toBe('result_interpretation');
    expect(afterCheck.session.gates.verification_and_checking.status).toBe('accepted');
    expect(afterCheck.session.gates.result_interpretation?.status).not.toBe('accepted');
    expect(afterCheck.tutorMessage.text).toBe(followUpPrompt);
    expect(afterCheck.tutorMessage.text).not.toContain("You've worked through this problem!");

    generate.mockResolvedValueOnce(response({
      accepted: true,
      outcome: 'correct_complete',
      evidence: ['8 is the equal-share average across the three numbers.'],
      message: 'Great plain-terms summary—you have mastered every step of this problem!',
      question: 'Ready to view your step-by-step solution?',
    }));
    const completed = await service.operation('evaluatePhaseResponse', {
      sessionId: afterCheck.session.id, revision: afterCheck.session.revision, expectedPhase: 'result_interpretation',
      response: { plainText: 'The mean of 8 means if the total 24 were shared equally across the 3 values, each would be 8.' }, requestId: crypto.randomUUID(),
    });
    expect(completed.session.currentPhase).toBe('controlled_solution_release');
  });

  it('preserves Gemini natural dialogue on method_selection and non-accepted arithmetic turns without hardcoded templates', async () => {
    let { session } = await start();
    generate.mockResolvedValueOnce(response({ accepted: true, evidence: ['Goal is mean.'] }));
    ({ session } = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id, revision: session.revision, expectedPhase: 'problem_understanding',
      response: { plainText: 'Find the mean of 4, 8, and 12.' }, requestId: crypto.randomUUID(),
    }));

    // Short method_selection reply accepted by Gemini should not be clobbered by "You named a method..."
    const methodReply = 'Nice—the arithmetic mean fits here because all observations carry equal weight. What sum do you get first?';
    generate.mockResolvedValueOnce(response({
      accepted: true,
      outcome: 'correct_complete',
      evidence: ['Use the arithmetic mean'],
      message: methodReply,
      question: 'What sum do you get first?',
    }));
    ({ session } = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id, revision: session.revision, expectedPhase: 'method_selection',
      response: { plainText: 'arithmetic mean' }, requestId: crypto.randomUUID(),
    }));
    expect(session.currentPhase).toBe('guided_computation_or_proof');
    expect(generate.mock.calls.at(-1)![0].deterministicChecks.isBareMethodName).toBe(true);

    // Arithmetic error where Gemini already set accepted=false preserves Gemini's explanation
    const mathNudge = 'Close! Check $4 + 8 + 12$ carefully—what do $4 + 8$ and then $+ 12$ give?';
    generate.mockResolvedValueOnce(response({
      accepted: false,
      outcome: 'incorrect',
      category: 'computational_error',
      incorrectStep: '4 + 8 + 12 = 30',
      explanation: 'Adding 4, 8, and 12 does not equal 30.',
      recommendedAction: 'Re-add the three numbers.',
      evidence: ['4 + 8 + 12 = 30'],
      message: mathNudge,
      question: 'What do 4 + 8 and then + 12 give?',
    }));
    const badMath = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id, revision: session.revision, expectedPhase: 'guided_computation_or_proof',
      response: { plainText: '4 + 8 + 12 = 30' }, requestId: crypto.randomUUID(),
    });
    expect(badMath.session.currentPhase).toBe('guided_computation_or_proof');
    expect(badMath.diagnosis.category).toBe('computational_error');
    expect(badMath.tutorMessage.text).toBe(mathNudge);
  });

  it('auto-expires stale inactive sessions instead of resuming them on startLearningSession', async () => {
    const staleDate = new Date(Date.now() - 25 * 3600000);
    db.put('system_settings/privacy', { currentConsentVersion: 'ai-notice', sessionInactivityHours: 24 });
    db.put('sessions/alice_stale-1', {
      schemaVersion: 5,
      workflowVersion: AI_WORKFLOW_VERSION,
      revision: 2,
      studentId: 'alice',
      subjectId: 'quantitative-methods',
      topicId: 'quantitative-methods-descriptive-statistics',
      problemMode: 'curated',
      problemId: 'problem',
      status: 'in_progress',
      needsOpening: false,
      responseCount: 0,
      lastActivityAt: staleDate,
      createdAt: staleDate,
      updatedAt: staleDate,
    });
    db.put('learning_progress/alice/assignment_state/quantitative-methods-descriptive-statistics', {
      activeSessionId: 'alice_stale-1',
    });

    const started = await start();
    expect(started.session.id).not.toBe('alice_stale-1');
    expect(started.session.status).toBe('in_progress');
    expect((await db.get('sessions/alice_stale-1')).data.status).toBe('expired');
    expect(
      (await db.get('learning_progress/alice/assignment_state/quantitative-methods-descriptive-statistics')).data.activeSessionId,
    ).toBe(started.session.id);
  });

  it('answers conceptual questions directly without counting an attempt or penalizing the scorecard', async () => {
    const { session } = await start();
    const explanation = 'We divide by the total count $n$ so every value contributes equally to the balance point. For instance, the mean of $2$ and $6$ is $(2+6)/2 = 4$.\n\nReady to try applying that to `4, 8, 12`?';
    generate.mockResolvedValueOnce(response({
      intent: 'question',
      accepted: false,
      category: 'none',
      evidence: [],
      message: explanation,
      question: 'Ready to try applying that to 4, 8, 12?',
    }));
    const asked = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id,
      revision: session.revision,
      expectedPhase: session.currentPhase,
      response: { plainText: 'Why do we divide by n instead of something else?' },
      requestId: crypto.randomUUID(),
    });
    expect(asked.tutorMessage.text).toBe(explanation);
    expect(asked.session.responseCount).toBe(0);
    expect(asked.session.currentPhase).toBe('problem_understanding');
    expect((await db.get(`sessions/${session.id}`)).data.gateStates.problem_understanding.attemptCount).toBe(0);
  });

  it('supports organic multi-milestone progress in one turn and scores the session cleanly', async () => {
    let { session } = await start();
    generate.mockResolvedValueOnce(response({
      accepted: true,
      outcome: 'correct_complete',
      demonstratedStages: ['problem_understanding', 'method_selection'],
      evidence: ['Goal is the mean of 4, 8, 12; arithmetic mean applies because all values carry equal weight.'],
      message: 'Nice work! You clearly identified both what we are finding and why equal weighting makes the arithmetic mean fit.\n\nWhat do you get when you work through the calculation?',
      question: 'What do you get when you work through the calculation?',
    }));
    const combined = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id,
      revision: session.revision,
      expectedPhase: 'problem_understanding',
      response: { plainText: 'We need the arithmetic mean of 4, 8, and 12, and the mean applies because every observation has equal weight.' },
      requestId: crypto.randomUUID(),
    });
    session = combined.session;
    expect(session.currentPhase).toBe('guided_computation_or_proof');
    expect(session.stageProgress.problem_understanding.status).toBe('completed');
    expect(session.stageProgress.method_selection.status).toBe('completed');

    generate.mockResolvedValueOnce(response({
      accepted: true,
      outcome: 'correct_complete',
      demonstratedStages: ['computation', 'interpretation'],
      evidence: ['Sum 24/3=8, checked 8*3=24, interpreted as equal share per observation.'],
      message: 'Spot-on calculation, check, and interpretation!',
      question: 'Ready to view your solution?',
    }));
    const finished = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id,
      revision: session.revision,
      expectedPhase: 'guided_computation_or_proof',
      response: { plainText: '4 + 8 + 12 = 24, so 24 / 3 = 8. Checking 8 * 3 = 24 confirms the equal-share value per observation is 8 across the group.' },
      requestId: crypto.randomUUID(),
    });
    session = finished.session;
    expect(session.currentPhase).toBe('controlled_solution_release');

    const studentMessages = (await db.query(`sessions/${session.id}/messages`)).filter(m => m.data.role === 'student');
    const ids = studentMessages.map(m => m.data.id);
    generate.mockResolvedValueOnce(fullScorePayload(ids));
    const scored = await service.operation('finalizeScorecard', { sessionId: session.id, revision: session.revision, requestId: crypto.randomUUID() });
    expect(scored.session.scorecard.total).toBe(100);
  });

  it('does not falsely flag a non-computation numeric answer like dataset count as a computational_error', async () => {
    const { session } = await start();
    generate.mockResolvedValueOnce(response({
      accepted: true,
      outcome: 'correct_complete',
      evidence: ['Correctly identified n = 3 observations.'],
      message: 'Yes, there are **3** values here! Which rule combines them to find the mean?',
      question: 'Which rule combines them to find the mean?',
    }));
    const reply = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id,
      revision: session.revision,
      expectedPhase: 'problem_understanding',
      response: { plainText: '3' },
      requestId: crypto.randomUUID(),
    });
    expect(reply.diagnosis?.category).toBe('none');
    expect(reply.session.currentPhase).toBe('method_selection');
  });

  it('preserves rich Gemini step-by-step messages on medium-confidence or empty-evidence sub-question replies without incrementing correctiveCycleCount', async () => {
    let { session } = await start();
    generate.mockResolvedValueOnce(response({ accepted: true, evidence: ['Goal identified.'] }));
    ({ session } = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id, revision: session.revision, expectedPhase: 'problem_understanding',
      response: { plainText: 'Find the arithmetic mean of 4, 8, and 12.' }, requestId: crypto.randomUUID(),
    }));

    const richStepReply = 'Spot on—there are **3** observations here, and each carries equal weight. Ready to move on to summing them?';
    generate.mockResolvedValueOnce(response({
      accepted: false,
      outcome: 'correct_incomplete',
      confidence: 'medium',
      category: 'none',
      evidence: [],
      message: richStepReply,
      question: 'Ready to move on to summing them?',
    }));
    const subStep = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id, revision: session.revision, expectedPhase: 'method_selection',
      response: { plainText: '3 observations' }, requestId: crypto.randomUUID(),
    });
    expect(subStep.tutorMessage.text).toBe(richStepReply);
    expect(subStep.tutorMessage.text).not.toContain('understand your reasoning more clearly');
    expect(subStep.evaluation.correctiveCycleCount).toBe(0);
    expect(subStep.session.recoveryMode).toBeFalsy();

    // Rich accepted turn with omitted evidence backfills learner text instead of triggering corrective fallback
    const advanceReply = 'Great explanation! Now let us compute the sum and divide by 3.';
    generate.mockResolvedValueOnce(response({
      accepted: true,
      confidence: 'high',
      category: 'none',
      evidence: [],
      message: advanceReply,
      question: 'What is the sum divided by 3?',
    }));
    const advanced = await service.operation('evaluatePhaseResponse', {
      sessionId: subStep.session.id, revision: subStep.session.revision, expectedPhase: 'method_selection',
      response: { plainText: 'Use the arithmetic mean because all observations have equal weight.' }, requestId: crypto.randomUUID(),
    });
    expect(advanced.tutorMessage.text).toBe(advanceReply);
    expect(advanced.session.currentPhase).toBe('guided_computation_or_proof');
  });

  it('applies approved Firestore difficulty_policies when computing adaptive topic recommendations', async () => {
    db.put('problems/problem_intermediate', {
      status: 'approved',
      topicId: 'quantitative-methods-descriptive-statistics',
      difficulty: 'Intermediate',
      validationRecordId: 'approval_int',
      version: 1,
      problemText: 'Find the sample variance of 2, 4, and 6.',
    });
    db.put('content_validation_records/approval_int', {
      decision: 'approved',
      problemId: 'problem_intermediate',
      problemVersion: 1,
    });
    db.put('problem_scoring/problem_intermediate', {
      ...baseReference,
      finalAnswer: '4',
      answerSpecification: { kind: 'number', value: 4 },
      validationRecordId: 'approval_int',
    });
    db.put('difficulty_policies/topic-custom', {
      subjectId: 'quantitative-methods',
      topicId: 'quantitative-methods-descriptive-statistics',
      minimumCompletedSessions: 2,
      increaseScoreThreshold: 72,
      decreaseScoreThreshold: 40,
      maxHintsForIncrease: 2,
      arithmeticErrorAloneLowersDifficulty: false,
      status: 'approved',
    });

    for (let idx = 0; idx < 2; idx++) {
      const sid = `prior_${idx}`;
      db.put(`sessions/${sid}`, {
        id: sid,
        studentId: 'alice',
        workflowVersion: 6,
        status: 'submitted',
        statsCommittedAt: new Date(idx + 1),
        submittedAt: new Date(idx + 1),
        topicId: 'quantitative-methods-descriptive-statistics',
        subjectId: 'quantitative-methods',
        problemId: `prob_${idx}`,
        difficulty: 'Basic',
        instructionalLevel: 'Basic',
        supportHistory: [],
        gateEvaluations: {},
        diagnosisSummary: [],
        scorecard: {
          criteria: {
            accuracy: { score: 19 },
            logicalValidity: { score: 19 },
            methodSelection: { score: 19 },
            explanationQuality: { score: 19 },
          },
        },
      });
    }

    const { session } = await start();
    expect(session.difficulty).toBe('Intermediate');
    expect(session.adaptiveRecommendation?.recommendedDifficulty).toBe('Intermediate');
    expect(session.adaptiveRecommendation?.decision).toBe('advance');
  });

  it('persists interactive visuals on assistant messages, strips visual-only answer leaks without extra retries, and keeps diagram requests penalty-free', async () => {
    const { session } = await start();
    const safeVisual = {
      kind: 'distribution_plot' as const,
      title: 'Balancing Values Around the Mean',
      parts: [
        { id: 'v1', label: 'Data Points', explanation: 'Plot 4, 8, and 12 on the line to inspect symmetry.' },
        { id: 'v2', label: 'Balance Point', explanation: 'The mean sits at the center of equal total distance.' },
      ],
      distribution: {
        variant: 'number_line' as const,
        min: 0,
        max: 16,
        markers: [
          { value: 4, label: '4', partId: 'v1' },
          { value: 12, label: '12', partId: 'v1' },
        ],
      },
    };

    const callsBeforeDiagramRequest = generate.mock.calls.length;
    generate.mockResolvedValueOnce(response({
      intent: 'question',
      accepted: false,
      feedback: 'Here is a number line to help visualize the spread.',
      question: 'Which point sits halfway between 4 and 12?',
      message: 'Here is a number line showing your values. Notice how they sit symmetrically—what value sits halfway between them?',
      visual: safeVisual,
    }));

    const diagramTurn = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id,
      expectedPhase: session.currentPhase,
      revision: session.revision,
      intent: 'answer',
      response: { plainText: 'Can you show me a diagram for this?' },
      requestId: crypto.randomUUID(),
    });

    expect(diagramTurn.tutorMessage.visual?.kind).toBe('distribution_plot');
    expect(diagramTurn.session.responseCount).toBe(session.responseCount);
    expect(diagramTurn.session.supportUsage ?? 0).toBe(0);
    expect(generate).toHaveBeenCalledTimes(callsBeforeDiagramRequest + 1);

    const savedMsg = await db.get(`sessions/${session.id}/messages/${diagramTurn.tutorMessage.id}`);
    expect(savedMsg.data?.visual?.title).toBe('Balancing Values Around the Mean');

    const callsBeforeLeakCheck = generate.mock.calls.length;
    generate.mockResolvedValueOnce(response({
      intent: 'question',
      accepted: false,
      message: 'Think about where the center of the three numbers sits.',
      question: 'How do you find the center of three evenly spaced numbers?',
      visual: {
        ...safeVisual,
        parts: [{ id: 'leak', label: 'Answer', explanation: 'The final answer is 8.' }],
      },
    }));

    const strippedTurn = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id,
      expectedPhase: diagramTurn.session.currentPhase,
      revision: diagramTurn.session.revision,
      intent: 'question',
      response: { plainText: 'Can you show me another chart?' },
      requestId: crypto.randomUUID(),
    });

    expect(strippedTurn.tutorMessage.visual).toBeUndefined();
    expect(strippedTurn.tutorMessage.text).toContain('center of the three numbers');
    expect(generate).toHaveBeenCalledTimes(callsBeforeLeakCheck + 1);
  });

  it('completes Stage 4 immediately when Gemini congratulates mastery even if questionStage is interpretation or message mentions represents', async () => {
    let { session } = await start();
    generate.mockResolvedValue(response({ accepted: true }));
    ({ session } = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id, revision: session.revision, expectedPhase: 'problem_understanding',
      response: { plainText: 'Find the arithmetic mean of 4, 8, and 12.' }, requestId: crypto.randomUUID(),
    }));
    ({ session } = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id, revision: session.revision, expectedPhase: 'method_selection',
      response: { plainText: 'Use the mean because all three observations carry equal weight.' }, requestId: crypto.randomUUID(),
    }));
    ({ session } = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id, revision: session.revision, expectedPhase: 'guided_computation_or_proof',
      response: { plainText: '4 + 8 + 12 = 24, and 24 / 3 = 8.' }, requestId: crypto.randomUUID(),
    }));
    expect(session.currentPhase).toBe('verification_and_checking');

    const congratsMessage =
      "Fantastic job! You've nailed both the calculation and what it represents: 8 is the equal share per observation. You've mastered all the steps from understanding the problem to interpreting your results. Excellent work!";
    generate.mockResolvedValueOnce(response({
      accepted: true,
      outcome: 'correct_complete',
      demonstratedStages: ['interpretation'],
      questionStage: 'interpretation',
      evidence: ['Interpreted 8 as the equal-share average across the 3 values.'],
      message: congratsMessage,
      question: 'What does this probability represent?',
    }));

    const done = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id,
      revision: session.revision,
      expectedPhase: 'verification_and_checking',
      response: { plainText: '8 is the equal share per observation across all three values' },
      requestId: crypto.randomUUID(),
    });

    expect(done.session.currentPhase).toBe('controlled_solution_release');
    expect(done.session.gates.verification_and_checking.status).toBe('accepted');
    expect(done.session.gates.result_interpretation.status).toBe('accepted');
    expect(done.session.stageProgress.interpretation.status).toBe('completed');
    expect(done.tutorMessage.text).toContain('View step-by-step solution');
  });

  it('does not falsely reject Stage 4 interpretation as computational_error when computation is already mastered and echoed in demonstratedStages', async () => {
    let { session } = await start();
    generate.mockResolvedValue(response({ accepted: true }));
    ({ session } = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id, revision: session.revision, expectedPhase: 'problem_understanding',
      response: { plainText: 'Find the arithmetic mean of 4, 8, and 12.' }, requestId: crypto.randomUUID(),
    }));
    ({ session } = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id, revision: session.revision, expectedPhase: 'method_selection',
      response: { plainText: 'Use the mean because all three observations carry equal weight.' }, requestId: crypto.randomUUID(),
    }));
    ({ session } = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id, revision: session.revision, expectedPhase: 'guided_computation_or_proof',
      response: { plainText: '4 + 8 + 12 = 24, and 24 / 3 = 8.' }, requestId: crypto.randomUUID(),
    }));
    expect(session.currentPhase).toBe('verification_and_checking');

    generate.mockResolvedValueOnce(response({
      accepted: true,
      outcome: 'correct_complete',
      demonstratedStages: ['computation', 'interpretation'],
      evidence: ['Interpreted the rounded 30.56% meaning across repeated trials.'],
      message: "Fantastic job! You've mastered all the steps and interpreted the result clearly. Excellent work!",
      question: 'Ready to view your step-by-step solution?',
    }));

    const done = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id,
      revision: session.revision,
      expectedPhase: 'verification_and_checking',
      response: { plainText: 'theres 30.56% chance across many repetitions' },
      requestId: crypto.randomUUID(),
    });

    expect(done.session.currentPhase).toBe('controlled_solution_release');
    expect(done.session.stageProgress.interpretation.status).toBe('completed');
    expect(done.diagnosis?.category).toBe('none');
  });

  it('accepts LaTeX-only evidence fallback, handles whitespace/mixed checkMath, and unescapes literal newlines without breaking LaTeX commands', async () => {
    expect(checkMath({ plainText: '8', latex: '   ' }, { kind: 'number', value: 8 })).toBe('correct');
    expect(checkMath({ plainText: '8', latex: '4 + 8 + 12 = 24' }, { kind: 'number', value: 8 })).toBe('correct');
    expect(
      unescapeLiteralNewlines('Step 1: $x \\neq 0$ and $\\neg p$. \\n\\nUsing the rule with $\\nu$ and $\\notin A$.'),
    ).toBe('Step 1: $x \\neq 0$ and $\\neg p$. \n\nUsing the rule with $\\nu$ and $\\notin A$.');

    const { session } = await start();
    generate.mockResolvedValueOnce(response({
      accepted: true,
      outcome: 'correct_complete',
      evidence: [],
      message: 'Good symbolic setup! Next, which method fits?',
      question: 'Which method fits?',
    }));
    const latexOnlyResult = await service.operation('evaluatePhaseResponse', {
      sessionId: session.id,
      revision: session.revision,
      expectedPhase: 'problem_understanding',
      response: { plainText: '', latex: '\\bar{x} = ?' },
      requestId: crypto.randomUUID(),
    });
    expect(latexOnlyResult.evaluation.status).toBe('accepted');
    expect(latexOnlyResult.session.currentPhase).toBe('method_selection');
  });
});
