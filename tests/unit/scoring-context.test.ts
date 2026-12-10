// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { GeminiTutor, educationalContext, SYSTEM_PROMPT, type TutorContext } from "../../server/gemini";
import type { Env } from "../../server/platform";

// Actual DM-06-B01 browser correction/hint sequence; identity removed and message
// IDs anonymized. No learner record or achievement is created by these tests.
const captured: TutorContext = JSON.parse(readFileSync(new URL("../fixtures/corrected-probability-scoring.json", import.meta.url), "utf8"));
const env = { GEMINI_API_KEY:"unit-test-only", GEMINI_MODEL:"test-model" } as Env;

describe("scoring context after corrected reasoning", () => {
  it("fits the real corrected session into the unchanged budget without losing evidence", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({candidates:[{finishReason:"MAX_TOKENS"}]}));
    vi.stubGlobal("fetch", fetchMock);
    try {
      // Reaching the provider boundary distinguishes this from the old local
      // context-too-long rejection; the response is deliberately not a score.
      await expect(new GeminiTutor(env).generate(captured)).rejects.toThrow("incomplete");
      expect(fetchMock).toHaveBeenCalledOnce();
      const body = JSON.parse(fetchMock.mock.calls[0][1].body);
      const serialized = body.contents[0].parts[0].text;
      const sent = JSON.parse(serialized);
      expect(SYSTEM_PROMPT.length + serialized.length + JSON.stringify(body.generationConfig.responseJsonSchema).length + 4096).toBeLessThanOrEqual(32000);
      expect(sent.learnerEvidence).toEqual(captured.messages.filter(m=>m.role==="student").map(({id,phase,text})=>({id,phase,text})));
      expect(sent.assessedResponses).toEqual(captured.assessedResponses!.map(({messageId,phase,status})=>({messageId,phase,status})));
      expect(sent.assessedResponses.some((r:any)=>r.status==="needs_revision")).toBe(true);
      expect(sent.assessedResponses.filter((r:any)=>r.status==="accepted")).toHaveLength(4);
      const acceptedId = (phase: string) => captured.assessedResponses!.find(r => r.phase === phase && r.status === "accepted")!.messageId;
      const stageIds = (phases: string[]) => captured.assessedResponses!.filter(r => phases.includes(r.phase)).map(r => r.messageId);
      expect(sent.intent).toBe("score");
      expect(sent.requiredEvidenceOptions.accuracy).toEqual(stageIds(["guided_computation_or_proof", "verification_and_checking"]));
      expect(sent.requiredEvidenceOptions.methodSelection).toEqual([acceptedId("method_selection")]);
      expect(sent.requiredEvidenceOptions.explanationQuality).toEqual([acceptedId("result_interpretation")]);
      expect(sent.requiredEvidenceOptions.logicalValidity).toContain(acceptedId("guided_computation_or_proof"));
      expect(body.generationConfig.responseJsonSchema.properties.accuracy.properties.indicators).toBeDefined();
      expect(body.generationConfig.responseJsonSchema.properties.accuracy.properties.score).toBeUndefined();
      expect(body.generationConfig.responseJsonSchema.properties.accuracy.properties.evidenceIds.items).toEqual({
        type: "string",
        enum: stageIds(["guided_computation_or_proof", "verification_and_checking"]),
      });
      expect(body.generationConfig.responseJsonSchema.properties.methodSelection.properties.evidenceIds.items).toEqual({
        type: "string",
        enum: [acceptedId("method_selection")],
      });
      expect(body.generationConfig.responseJsonSchema.properties.explanationQuality.properties.evidenceIds.items).toEqual({
        type: "string",
        enum: [acceptedId("result_interpretation")],
      });
      expect(sent.assistance).toEqual(captured.session.supportHistory);
      expect(sent.stageDiagnostics.gates.guided_computation_or_proof).toMatchObject({ attemptCount: 2, correctiveCycleCount: 1 });
      expect(sent.reference.sourceGuidance).toEqual(captured.reference.sourceGuidance);
      expect(sent.reference.finalAnswer).toBe(captured.reference.finalAnswer);
      expect(sent.conversation).toEqual(captured.messages.slice(-12).filter(m=>m.role!=="student").map(({id,role,phase,text})=>({id,role,phase,text})));
    } finally { vi.unstubAllGlobals(); }
  });

  it("keeps separate mathematical notation in scoring evidence and preserves normal tutoring context", () => {
    const context = structuredClone(captured);
    context.messages[0] = {id:"notation",role:"student",phase:"guided_computation_or_proof",text:"My corrected calculation\n\\frac{1}{4}+\\frac{1}{4}=\\frac{1}{2}"};
    expect(educationalContext(context).learnerEvidence).toContainEqual({id:"notation",phase:"guided_computation_or_proof",text:context.messages[0].text});
    const tutoring = educationalContext({...context,intent:"answer"});
    expect(tutoring.stageEvidence).toEqual(context.session.gateEvaluations);
    expect(tutoring.conversation.some(m=>m.role==="student")).toBe(true);
  });

  it("compacts verbose multi-turn tutoring context under 32,000 chars without dropping current response or checks", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ candidates: [{ finishReason: "MAX_TOKENS" }] }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const longTutorContext = structuredClone(captured);
      longTutorContext.intent = "answer";
      longTutorContext.response = { plainText: "A^c = {1, 2, 4, 5, 7, 8, 10, 11}", latex: "A^c = U \\setminus A" };
      longTutorContext.deterministicChecks = { mathResult: "correct" };
      longTutorContext.reference.sourceGuidance = {
        assumptions: "Universe U = {1..12}. ".repeat(120),
        approvedStatements: Array.from({ length: 10 }, (_, idx) => `Theorem ${idx}: `.repeat(40)),
        expectedReasoning: "Step-by-step expected reasoning. ".repeat(150),
      };
      for (let index = 0; index < 12; index += 1) {
        longTutorContext.messages.push({
          id: `tutor-${index}`,
          role: index % 2 === 0 ? "assistant" : "student",
          phase: "guided_computation_or_proof",
          text: `Turn ${index} detailed explanation. `.repeat(90),
        });
      }

      expect(JSON.stringify(educationalContext(longTutorContext)).length + SYSTEM_PROMPT.length + 4096).toBeGreaterThan(32000);

      await expect(new GeminiTutor(env).generate(longTutorContext)).rejects.toThrow("incomplete");
      expect(fetchMock).toHaveBeenCalledOnce();
      const body = JSON.parse(fetchMock.mock.calls[0][1].body);
      const serialized = body.contents[0].parts[0].text;
      const sent = JSON.parse(serialized);
      expect(SYSTEM_PROMPT.length + serialized.length + JSON.stringify(body.generationConfig.responseJsonSchema).length + 4096).toBeLessThanOrEqual(32000);
      expect(sent.response).toEqual(longTutorContext.response);
      expect(sent.deterministicChecks).toEqual({ mathResult: "correct" });
      expect(sent.reference.finalAnswer).toBe(longTutorContext.reference.finalAnswer);
      expect(sent.remainingMasteryDimensions.length).toBeGreaterThan(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("compacts verbose tutor dialogue and reference extras when multi-turn scoring exceeds 32,000 chars without dropping learner evidence", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ candidates: [{ finishReason: "MAX_TOKENS" }] }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const longContext = structuredClone(captured);
      for (let index = 0; index < 12; index += 1) {
        longContext.messages.push({
          id: `long-tutor-${index}`,
          role: "assistant",
          phase: "guided_computation_or_proof",
          text: `Step ${index}: `.repeat(240),
        });
      }
      longContext.session.supportHistory = Array.from({ length: 14 }, (_, index) => ({
        phase: "guided_computation_or_proof",
        level: "targeted_hint",
        requestedAt: 1_793_263_000_000 + index,
        content: [`Verbose hint guidance ${index} `.repeat(30)],
      }));

      expect(JSON.stringify(educationalContext(longContext)).length + SYSTEM_PROMPT.length + 4096).toBeGreaterThan(32000);

      await expect(new GeminiTutor(env).generate(longContext)).rejects.toThrow("incomplete");
      expect(fetchMock).toHaveBeenCalledOnce();
      const body = JSON.parse(fetchMock.mock.calls[0][1].body);
      const serialized = body.contents[0].parts[0].text;
      const sent = JSON.parse(serialized);
      expect(SYSTEM_PROMPT.length + serialized.length + JSON.stringify(body.generationConfig.responseJsonSchema).length + 4096).toBeLessThanOrEqual(32000);
      expect(sent.learnerEvidence).toEqual(
        longContext.messages.filter(m => m.role === "student").map(({ id, phase, text }) => ({ id, phase, text })),
      );
      expect(sent.assessedResponses).toHaveLength(captured.assessedResponses!.length);
      expect(sent.requiredEvidenceOptions.accuracy).toBeDefined();
      expect(typeof sent.reference.sourceGuidance).toBe("object");
      expect(sent.reference.sourceGuidance).not.toBe("[object Object]");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("still rejects genuinely oversized evidence before a provider request", async () => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch",fetchMock);
    try {
      const context = structuredClone(captured);
      context.messages.push({id:"oversize",role:"student",phase:"result_interpretation",text:"x".repeat(32000)});
      await expect(new GeminiTutor(env).generate(context)).rejects.toThrow("too long");
      expect(fetchMock).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); }
  });

  it("supports organic multi-stage demonstratedStages responses in requiredEvidenceOptions", () => {
    const context: TutorContext = {
      ...captured,
      assessedResponses: [
        { messageId: "m1_student", phase: "problem_understanding", demonstratedStages: ["problem_understanding", "method_selection"], status: "accepted" },
        { messageId: "m2_student", phase: "guided_computation_or_proof", demonstratedStages: ["computation", "interpretation"], status: "accepted" },
      ],
    };
    const sent = educationalContext(context);
    expect(sent.requiredEvidenceOptions?.methodSelection).toEqual(["m1_student"]);
    expect(sent.requiredEvidenceOptions?.accuracy).toEqual(["m2_student"]);
    expect(sent.requiredEvidenceOptions?.explanationQuality).toEqual(["m2_student"]);
  });
});
