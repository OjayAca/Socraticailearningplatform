# Custom problem input

Updated for free-form natural-language intake (`revise` branch, 2026-11-28). Uses a **two-tier hybrid pipeline** connected to the existing secure Socratic service: deterministic validation & solving fast-path when input matches a canonical family, plus Gemini-backed natural-language trapping, topic classification, and reference generation when students type problems in their own words without any special formatting.

## Two-tier hybrid intake flow

1. **Mode-first, no formatting required in the UI (`src/app/components/student/SecureTaskStart.tsx`)**:
   - Students first choose **Prepared Problem** (Subject → Topic) or **Own Problem** (straight to problem input).
   - In **Own Problem**, there are no subject selection buttons—the backend automatically detects the subject and topic across all enabled topics, and students can type, paste, or enter LaTeX-only equations (minimum 4 combined characters, maximum 2000) without placeholder text.
   - Optional LaTeX notation (`MathInput`) no longer requires a `[math]` placeholder; when `[math]` is omitted, `combineProblemText()` joins the text and LaTeX cleanly while preserving `[math]` substitution when provided.
   - `SecureTaskStart` calls `startLearningSession` (`mode: "free_form"`) directly in a single request (`confirmationHash` is optional, while `previewVerifiedProblem` + `confirmationHash` verification remain supported).
2. **Tier 1 — Deterministic Fast Path (`verifyOwnProblem`)**:
   - Rejects curriculum-excluded content (`pigeonhole`, `regression`) immediately.
   - If the text matches the bounded deterministic grammar (`src/lib/learning/custom-problem-grammar.ts`), `solveVerifiedProblem()` computes the exact `PrivateProblemReference` in JavaScript without an intake AI call (using `selectAutoDetectedTopic` when `subjectId` is omitted).
   - Before Tier 2 AI intake, `isStandaloneBasicArithmetic` (`server/problem-intake.ts`) traps standalone elementary arithmetic expressions (e.g., `what is 5 + 5?`, `12 * 4`, `add 5 and 5`, `\frac{10}{2} + 3`) deterministically with HTTP `422 invalid-problem` and an answer-free Socratic redirect (`BASIC_ARITHMETIC_REDIRECT_MESSAGE`) to Quantitative Methods and Discrete Mathematics — creating zero sessions and consuming zero AI quota.
3. **Tier 2 — AI Intake, Trapping, Consistency Checks & Adaptive Reference (`server/problem-intake.ts`)**:
   - On non-canonical natural-language input, `LearningService.resolveOwnProblem` checks a server-only Firestore cache (`ai_problem_intakes/{uid}_{inputHash}`, 15-minute TTL, explicitly denied to clients in `firestore.rules`).
   - On cache miss, it acquires `ai_locks/{uid}`, reserves shared quota, and calls `GeminiTutor.analyzeProblem(...)` (with Markdown code-fence stripping, `normalizeIntakePayload` cleanup, and bounded parse retries) using `PROBLEM_INTAKE_SYSTEM_PROMPT` and enabled `VALIDATED_TOPICS` (across both subjects in Auto-detect mode).
   - **Trapping**: `off_topic` (including elementary arithmetic word problems without Quantitative Methods or Discrete Mathematics concepts, never computing or revealing the numeric answer in `rejectionReason`), `wrong_subject` (in explicit-subject mode, suggesting the other MINDGUIDE subject), `incomplete` (missing numbers/details), `not_a_problem`, `unsafe` (prompt injection), and excluded-curriculum prompts return HTTP `422 invalid-problem` with friendly guidance and create zero sessions.
   - **Deterministic upgrade**: When Gemini maps a natural-language prompt to a `canonicalQuestion` within the 6 deterministic families, `validateAndBuildIntakeReference` upgrades it to `solveVerifiedProblem` (`resolutionSource: "deterministic_normalized"`).
   - **Broader curriculum problems & self-checks**: For valid word problems outside the 6 deterministic families (e.g., Bayes' theorem, conditional probability, distributions, derivatives, proofs), `validateAndBuildIntakeReference` validates Gemini's structured `PrivateProblemReference`, verifies `finalAnswer` consistency against `answerSpecification` (`checkMath`) and `solutionSteps` arithmetic (`diagnoseArithmetic`), attaches fallback `safeHints` across all 7 phases, and maps to the real approved/enabled `topicId` so `learning_progress/{uid}` and approved `difficulty_policies` supply adaptive `instructionalLevel` and `activeTopicMisconceptions`.
   - **Live operator probe**: Run `npm run ai:probe:intake -- --free-tier-confirmed` to test live Gemini intake classification/trapping without touching Firestore or student data.

## Topic scope

| Stable catalog ID | Supported family | Accepted display-name aliases |
| --- | --- | --- |
| quantitative-methods-functions | Function evaluation | Functions |
| discrete-mathematics-relations-and-functions | Function evaluation only | Relations and Functions |
| quantitative-methods-descriptive-statistics | Statistics | Descriptive Statistics; Measures of Central Tendency (legacy) |
| quantitative-methods-introduction-to-probability | Classical probability | Introduction to Probability |
| discrete-mathematics-discrete-probability | Classical probability only | Discrete Probability |
| discrete-mathematics-combinatorics | Counting | Combinatorics; Counting Principles (legacy) |
| discrete-mathematics-set-theory | Numerical sets | Set Theory |
| discrete-mathematics-logic | Boolean evaluation | Logic |

Aliases support engine compatibility only. The API requires a real stable catalog ID with its correct approved subject/topic record; aliases never bypass approval. Other catalog topics remain unsupported for custom input. Shared UI guidance and family mapping live in `src/lib/learning/custom-problem-config.ts`.

## Examples and reference formats

| Input | Reference |
| --- | --- |
| Given f(x) = 2x + 3, find f(5). | 13 |
| Given f(x) = x^2 + 2x + 1, find f(3). | 16 |
| Find f(4) if f(x) = 3x - 2. | 10 |
| Find the mean of the scores 4, 8, and 12. | 8 |
| median: -2, 4, 9 | 4 |
| mode: 2, 2, 5 | {2} |
| Find the range of 2, 9, and 5. | 7 |
| sample variance: 2, 4, 6 | 4 |
| population variance: 2, 4, 6 | 2.6666666666666665 |
| sample standard deviation: 2, 4, 6 | 2 |
| population standard deviation: 2, 4, 6 | 1.632993161855452 |
| product: 3, 4 | 12 |
| permutation: 5, 2 | 20 |
| How many combinations are possible when choosing 3 from 8? | 56 |
| probability: 2, 8 | 0.25 |
| Find the probability of 3 favorable outcomes out of 10 equally likely outcomes. | 0.3 |
| Find the union of {1, 2, 3} and {2, 3, 4}. | {1, 2, 3, 4} |
| Find the intersection of {1, 2, 3} and {2, 3, 4}. | {2, 3} |
| Find the difference of {1, 2, 3} and {2, 3, 4}. | {1} |
| Evaluate p AND q when p=true and q=false. | false |

Statistics/counting accept `Find`, `Calculate`, `Compute`, or `What is`, optionally `the`, followed by the operation and `of`/`for`, or the compact colon form. Datasets use commas and optional final `and`; prose beyond this grammar is rejected. A trailing period/question mark is accepted. Sets are sorted and deduplicated; difference is left minus right. No mode is `{}`, tied modes contain every most frequent value. Numeric references use finite JavaScript numbers; counting uses exact integer calculations and safe-integer output. Other numeric answers use absolute tolerance 0.000001. Boolean references use the existing truth specification.

## Mathematical notation

Use the existing MathInput plain-text field and collapsible optional notation editor (`Mathematical notation (optional)`). The notation editor stays collapsed by default to keep plain-text problem entry clean, and expands when toggled or automatically when `[math]` or extracted LaTeX is present. Insert `[math]` exactly once in the sentence where notation belongs (manually or via the `+ Insert [math] in problem` button). Example: text `Given f(x) = [math], find f(3).`, notation `x^{2}+\\frac{2x}{3}` (use single backslashes in the editor). The fields are submitted unchanged together. There is no implicit preference for one field over the other.

Supported normalization: `\\left`, `\\right`, escaped braces, spacing commands, `\\cdot`, `\\times`, `\\div`, literal braced integer powers, simple non-nested `\\frac{a}{b}`, `\\cup`, `\\cap`, `\\setminus`, `\\land`/`\\wedge`, `\\lor`/`\\vee`, `\\neg`/`\\lnot`, and corresponding Unicode set/logical symbols. Unknown commands fail the mathematical grammar. KaTeX rendering is only a preview, never mathematical validation. MathInput still supports its existing learner-response behavior; only the custom-problem text limit is configured to 2000.

## Bounds and exclusions

- Text: existing API minimum 8, maximum 2000 characters. Notation: maximum 2000 characters. The placeholder must be expanded into a supported complete problem.
- Dataset/set: at most 50 numbers per operand, absolute value at most 1,000,000. Empty sets are allowed; empty datasets are not. Sample dispersion requires at least two values. Specify population or sample explicitly.
- Function: variable x only, numeric input/constants within +/-1,000,000; expression length 240 and at most 100 tokens including inserted multiplication. Parentheses, unary signs, +, -, *, /, and literal integer exponents 0–10. Implicit multiplication before x or `(` is supported. Powers follow conventional unary-minus precedence. Chained powers, negative exponents, scientific notation, other variables/functions, and division by zero are rejected.
- Non-counting numerical results/intermediates: absolute value at most 1e12. Floating-point calculations are deterministic, not arbitrary-precision symbolic algebra.
- Counting: integer counts 0–100; permutation/combination exactly n,r with r <= n; result at most Number.MAX_SAFE_INTEGER. Product intermediate results are also bounded.
- Probability: two integer counts 0–1,000,000, total positive, favorable <= total; equal likelihood is assumed by the compact form.
- Logic: single-letter variables, explicit unique true/false assignments; expression 240 characters/100 tokens; precedence parentheses, NOT, AND, OR. Unknown variables/operators fail.
- No calculus, domain/range, composition, arbitrary word problems, conditional probability, distributions, symbolic sets, proofs, or quantifiers. UI toolbar availability does not imply validator support.
- Photo and file extraction (`/api/learning/extract-problem` via `ProblemMediaCapture`): learners can take a photo or upload a PNG, JPEG, WEBP image, or PDF (up to 4 MB) to transcribe a problem into `MathInput`. Uploaded bytes are processed ephemerally via Gemini multimodal extraction (with membership, consent, pilot, and shared quota enforcement) and never stored. Extracted text and optional LaTeX populate `MathInput` for learner review and must still pass the exact same bounded deterministic validator (`verifyOwnProblem`) before a session can start.

## Security and session flow

Preview and start share request schemas. After membership/consent checks, preview checks approved catalog topic and subject. Start additionally preserves pilot admission, enabled-topic and disabled-backend checks. The deterministic engine normalizes notation, parses the entire input, checks family compatibility and parameters, and computes a reference privately. Expected parser failures become HTTP 422 `invalid-problem`; malformed API contracts remain HTTP 400; unrelated infrastructure failures are not converted into mathematical errors.

The service SHA-256 digest binds original text, notation, topic, difficulty and parsed givens. The engine's internal serialized confirmation material is not the API hash. Every start recomputes it and the reference, including when an existing active assignment is present. Changing either field or difficulty requires a new preview. This is an input consistency fingerprint, not an authorization token: all permissions and calculations are independently repeated. Browser-provided answer/reference fields are stripped by the schema and never used.

The original forms are stored as originalProblemText/originalProblemLatex; originalQuestion contains the expanded sentence so the current session UI and tutor receive the complete problem. Reference answers remain in the existing private reference document. No new chatbot, alternate scoring path or browser reference authority is introduced. Existing request IDs, leases, ownership checks, progressive support, reasoning gates, histories and scorecards remain in force. A synchronous UI submission lock prevents duplicate clicks, and the same captured fields are used for preview and start.

The deterministic validator establishes only bounded mathematical validity. AI pedagogy, diagnosis, reasoning assessment and final gated solution release still use the existing tutor. Prompt rules continue to treat questions as untrusted data. Tests with a fake tutor do not establish real-model behavior or deployed readiness.

## Local verification

No new environment variables are required. Keep the existing .env Firebase project and AI_ENABLED setting unchanged. Unit/component tests use isolated in-memory fixtures and require no live AI or database writes. No demo/emulator setup is needed. A real interactive AI session remains unavailable until separately authorized rollout readiness and genuine approvals are satisfied.

Feature coverage is in `tests/unit/verified-problems.test.ts`, `tests/unit/problem-intake.test.ts`, `tests/unit/problem-extractor.test.ts`, `tests/unit/ai-learning.test.ts`, `tests/component/task-start-p1.test.tsx`, `tests/component/task-start-media.test.tsx`, and `tests/component/custom-problem-integration.test.tsx`. Existing secure-session, math-input, authentication, prepared-problem, ownership, reasoning-gate and reveal tests are retained. Run `npm run check` (`typecheck`, `lint`, `test`, `build`, and `scan:bundle`) to verify changes locally. The active browser call chain is `src/lib/secure-api.ts` through `src/lib/ai-client.ts` to `app/api/learning/route.ts` and `server/services/LearningService.ts`.
