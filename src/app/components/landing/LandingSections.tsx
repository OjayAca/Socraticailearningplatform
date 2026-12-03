import { useId, useRef, useState, type KeyboardEvent } from "react";
import { ArrowRight, Check, LockKeyhole } from "lucide-react";
import { Link } from "react-router";
import {
  CURRICULUM_SUBJECTS,
  EDITORIAL_BENEFITS,
  RUBRIC_LEDGER_ROWS,
  STAGE_SPECIMENS,
  SUPPORT_LADDER_TIERS,
  type EditorialBenefitItem,
  type SupportLadderTier,
} from "./landing-data";
import { getNextRovingIndex } from "./roving-focus";

function BenefitGlyph({ id }: { id: EditorialBenefitItem["id"] }) {
  if (id === "reasoning") {
    return (
      <svg
        viewBox="0 0 32 32"
        width="28"
        height="28"
        fill="none"
        aria-hidden="true"
        className="shrink-0 text-[var(--lp-accent)]"
      >
        <circle cx="7" cy="24" r="3" stroke="currentColor" strokeWidth="1.75" />
        <circle cx="16" cy="14" r="3" stroke="currentColor" strokeWidth="1.75" />
        <circle cx="25" cy="8" r="3" stroke="currentColor" strokeWidth="1.75" />
        <path
          d="M9.2 21.8L13.8 16.2M18.4 12.4L22.6 9.6"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (id === "support") {
    return (
      <svg
        viewBox="0 0 32 32"
        width="28"
        height="28"
        fill="none"
        aria-hidden="true"
        className="shrink-0 text-[var(--lp-brass)]"
      >
        <path
          d="M6 25H13V19H19V13H26"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M23 7L26 7L26 10"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 32 32"
      width="28"
      height="28"
      fill="none"
      aria-hidden="true"
      className="shrink-0 text-[var(--lp-accent)]"
    >
      <rect
        x="5"
        y="5"
        width="22"
        height="22"
        rx="4"
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <path
        d="M10 12H22M10 17H19M10 22H16"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Editorial process benefits paired with an interactive four-tier progressive
 * support ladder demonstrating hint escalation without premature spoilers.
 *
 * @returns The benefits and progressive support section.
 */
export function EditorialBenefitsSection() {
  const [selectedTierId, setSelectedTierId] =
    useState<SupportLadderTier["id"]>("nudge");
  const tierIdPrefix = useId();
  const tierTabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const activeTier =
    SUPPORT_LADDER_TIERS.find((tier) => tier.id === selectedTierId) ??
    SUPPORT_LADDER_TIERS[0];
  const tierPanelId = `${tierIdPrefix}-tier-panel`;
  const activeTierTabId = `${tierIdPrefix}-tier-tab-${activeTier.id}`;

  const handleTierKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    const nextIndex = getNextRovingIndex(
      event.key,
      index,
      SUPPORT_LADDER_TIERS.length,
      "horizontal",
    );
    if (nextIndex === null) {
      return;
    }
    const nextTier = SUPPORT_LADDER_TIERS[nextIndex];
    if (!nextTier) {
      return;
    }
    event.preventDefault();
    setSelectedTierId(nextTier.id);
    tierTabRefs.current[nextIndex]?.focus();
  };

  return (
    <section
      id="benefits"
      aria-labelledby="benefits-heading"
      className="scroll-mt-20 border-t border-[var(--lp-border)] bg-[var(--lp-surface)] py-20 sm:py-28"
    >
      <div className="mx-auto grid max-w-6xl gap-12 px-4 sm:px-6 lg:grid-cols-[0.88fr_1.12fr] lg:gap-16 lg:px-8">
        {/* Sticky editorial intro + interactive support ladder */}
        <div className="lg:sticky lg:top-24 lg:self-start">
          <h2
            id="benefits-heading"
            className="lp-heading text-[var(--lp-ink)]"
          >
            Practice the process, not the shortcut
          </h2>
          <p className="lp-body mt-5 max-w-[60ch] text-[var(--lp-muted)]">
            Every session keeps the focus on your next useful decision, with
            guidance that responds to the reasoning you provide.
          </p>

          <div className="mt-8 border-t border-[var(--lp-border)] pt-6">
            <p className="lp-sm font-semibold text-[var(--lp-ink)]">
              Explore progressive support tiers
            </p>
            <div
              role="tablist"
              aria-label="Progressive hint tiers"
              className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-[var(--lp-surface-muted)] p-1 sm:grid-cols-4"
            >
              {SUPPORT_LADDER_TIERS.map((tier, index) => {
                const isSelected = tier.id === activeTier.id;
                return (
                  <button
                    key={tier.id}
                    ref={(el) => {
                      tierTabRefs.current[index] = el;
                    }}
                    id={`${tierIdPrefix}-tier-tab-${tier.id}`}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    aria-controls={tierPanelId}
                    tabIndex={isSelected ? 0 : -1}
                    onClick={() => setSelectedTierId(tier.id)}
                    onKeyDown={(event) => handleTierKeyDown(event, index)}
                    className={`lp-sm lp-transition-surface min-h-10 rounded-lg px-2.5 py-2 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lp-accent)] ${
                      isSelected
                        ? "bg-[var(--lp-surface)] text-[var(--lp-ink)] shadow-sm"
                        : "text-[var(--lp-muted)] hover:text-[var(--lp-ink)]"
                    }`}
                  >
                    {tier.label}
                  </button>
                );
              })}
            </div>

            <div
              id={tierPanelId}
              role="tabpanel"
              aria-labelledby={activeTierTabId}
              tabIndex={0}
              aria-live="polite"
              className="mt-5 rounded-r-lg border-l-2 border-[var(--lp-accent)] pl-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lp-accent)]"
            >
              <p className="lp-sm font-semibold text-[var(--lp-accent)]">
                {activeTier.stageNote}
              </p>
              <p className="lp-body mt-1.5 text-[var(--lp-ink)]">
                {activeTier.tutorExample}
              </p>
              <p className="lp-sm mt-2.5 font-medium text-[var(--lp-brass)]">
                {activeTier.solutionState}
              </p>
            </div>
          </div>
        </div>

        {/* Hairline-separated editorial rows */}
        <div className="divide-y divide-[var(--lp-border)] border-y border-[var(--lp-border)]">
          {EDITORIAL_BENEFITS.map((benefit) => (
            <article
              key={benefit.id}
              className="flex flex-col gap-4 py-8 sm:flex-row sm:items-start sm:gap-6 sm:py-10"
            >
              <div className="pt-0.5">
                <BenefitGlyph id={benefit.id} />
              </div>
              <div>
                <h3 className="lp-display lp-body font-semibold text-[var(--lp-ink)]">
                  {benefit.title}
                </h3>
                <p className="lp-body mt-2 max-w-[60ch] text-[var(--lp-muted)]">
                  {benefit.description}
                </p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

/**
 * Full-bleed Oxford Navy walkthrough of the four standardized Socratic stages
 * with interactive specimen inspection per stage.
 *
 * @returns The four-stage workflow section.
 */
export function FourStagesSection() {
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const stageIdPrefix = useId();
  const stageTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeStage = STAGE_SPECIMENS[activeIndex] ?? STAGE_SPECIMENS[0];
  const stagePanelId = `${stageIdPrefix}-stage-panel`;
  const activeStageTabId = `${stageIdPrefix}-stage-tab-${activeStage.id}`;
  const isUnlockedStage = activeStage.id === "interpretation";

  const handleStageKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    const nextIndex = getNextRovingIndex(
      event.key,
      index,
      STAGE_SPECIMENS.length,
      "vertical",
    );
    if (nextIndex === null) {
      return;
    }
    event.preventDefault();
    setActiveIndex(nextIndex);
    stageTabRefs.current[nextIndex]?.focus();
  };

  return (
    <section
      id="how-it-works"
      aria-labelledby="workflow-heading"
      className="scroll-mt-20 bg-[var(--lp-navy-stage)] py-16 text-slate-100 sm:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <h2 id="workflow-heading" className="lp-heading text-white">
            Four stages between the problem and the reveal
          </h2>
          <p className="lp-body mt-4 max-w-[60ch] text-slate-300">
            MINDGUIDE follows a consistent Socratic sequence so each answer is
            supported by a clear chain of reasoning.
          </p>
        </div>

        <div className="mt-12 grid gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:items-start lg:gap-14">
          {/* Interactive stage rail */}
          <div
            role="tablist"
            aria-label="Socratic solver stages"
            aria-orientation="vertical"
            className="divide-y divide-white/12 border-y border-white/12"
          >
            {STAGE_SPECIMENS.map((stage, index) => {
              const isSelected = index === activeIndex;
              return (
                <button
                  key={stage.id}
                  ref={(el) => {
                    stageTabRefs.current[index] = el;
                  }}
                  id={`${stageIdPrefix}-stage-tab-${stage.id}`}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-controls={stagePanelId}
                  tabIndex={isSelected ? 0 : -1}
                  onClick={() => setActiveIndex(index)}
                  onKeyDown={(event) => handleStageKeyDown(event, index)}
                  className={`lp-transition-surface flex w-full items-start gap-4 px-3 py-5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                    isSelected
                      ? "bg-white/[0.06]"
                      : "hover:bg-white/[0.03]"
                  }`}
                >
                  <span
                    className={`lp-tabular lp-sm mt-0.5 font-semibold ${
                      isSelected ? "text-amber-300" : "text-slate-400"
                    }`}
                  >
                    {stage.number}
                  </span>
                  <span className="flex-1">
                    <span className="lp-display lp-body block font-semibold text-white">
                      {stage.title}
                    </span>
                    <span className="lp-sm mt-1 block text-slate-300">
                      {stage.description}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {/* Adjacent stage specimen sheet */}
          <div
            id={stagePanelId}
            role="tabpanel"
            aria-labelledby={activeStageTabId}
            tabIndex={0}
            aria-live="polite"
            className="rounded-2xl border border-white/14 bg-[var(--lp-navy-stage-surface)] p-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 sm:p-8"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/12 pb-4">
              <p className="lp-display lp-body font-semibold text-white">
                {activeStage.number}. {activeStage.title}
              </p>
              <p className="lp-sm font-medium text-amber-300">
                {activeStage.gateCheck}
              </p>
            </div>

            <div className="mt-6 space-y-5">
              <div className="border-l-2 border-white/25 pl-4">
                <p className="lp-sm font-semibold text-slate-400">
                  Learner reasoning
                </p>
                <p className="lp-body mt-1.5 text-slate-100">
                  {activeStage.learnerTurn}
                </p>
              </div>

              <div className="border-l-2 border-indigo-400 pl-4">
                <p className="lp-sm font-semibold text-indigo-300">
                  MINDGUIDE response
                </p>
                <p className="lp-body mt-1.5 text-slate-100">
                  {activeStage.tutorFollowUp}
                </p>
              </div>
            </div>

            <div
              className={`mt-7 flex items-center gap-2.5 border-t border-white/12 pt-5 ${
                isUnlockedStage ? "text-emerald-300" : "text-amber-300"
              }`}
            >
              {isUnlockedStage ? (
                <>
                  <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <p className="lp-sm font-semibold">
                    All four stages verified — worked solution and rubric unlocked
                  </p>
                </>
              ) : (
                <>
                  <LockKeyhole className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <p className="lp-sm font-semibold">
                    Worked solution unlocks after reasoning
                  </p>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * Asymmetric learning-trust section presenting formative evidence traceability,
 * the academic-integrity notice, and a deterministic rubric ledger.
 *
 * @returns The learning trust and rubric ledger section.
 */
export function FormativeTrustSection() {
  return (
    <section
      id="learning-trust"
      aria-labelledby="trust-heading"
      className="scroll-mt-20 bg-[var(--lp-bg)] py-20 sm:py-28"
    >
      <div className="mx-auto grid max-w-6xl gap-12 px-4 sm:px-6 lg:grid-cols-[0.92fr_1.08fr] lg:items-start lg:gap-16 lg:px-8">
        <div>
          <h2 id="trust-heading" className="lp-heading text-[var(--lp-ink)]">
            Guidance you can trace back to your own work
          </h2>
          <p className="lp-body mt-5 max-w-[60ch] text-[var(--lp-muted)]">
            Adaptive prompts respond directly to your submitted reasoning. Your
            preserved transcript, formative scorecard, and instructor review
            keep the thinking process open for reflection.
          </p>

          <blockquote className="mt-8 border-l-2 border-[var(--lp-brass)] pl-5">
            <p className="lp-body font-medium text-[var(--lp-ink)]">
              MINDGUIDE supports practice and critical-thinking reflection. Its
              automated practice feedback is not an official grade.
            </p>
          </blockquote>
        </div>

        {/* Hairline rubric ledger */}
        <div className="rounded-2xl border border-[var(--lp-border)] bg-[var(--lp-surface)] p-6 sm:p-8">
          <div className="flex items-baseline justify-between gap-4 border-b border-[var(--lp-border)] pb-4">
            <h3 className="lp-display lp-body font-semibold text-[var(--lp-ink)]">
              Formative rubric ledger
            </h3>
            <p className="lp-tabular lp-sm font-semibold text-[var(--lp-accent)]">
              96 / 100 practice reflection
            </p>
          </div>

          <ul className="divide-y divide-[var(--lp-border)]">
            {RUBRIC_LEDGER_ROWS.map((row) => {
              const widthPercent = Math.round(
                (row.score / row.maxScore) * 100,
              );
              return (
                <li key={row.criterion} className="py-4">
                  <div className="flex items-baseline justify-between gap-4">
                    <p className="lp-body font-semibold text-[var(--lp-ink)]">
                      {row.criterion}
                    </p>
                    <p className="lp-tabular lp-sm shrink-0 font-semibold text-[var(--lp-ink)]">
                      {row.score} / {row.maxScore}
                    </p>
                  </div>
                  <svg
                    viewBox="0 0 100 6"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                    className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full"
                  >
                    <rect
                      width="100"
                      height="6"
                      rx="3"
                      fill="var(--lp-surface-muted)"
                    />
                    <rect
                      width={widthPercent}
                      height="6"
                      rx="3"
                      fill="var(--lp-accent)"
                    />
                  </svg>
                  <p className="lp-sm mt-2 flex items-start gap-2 text-[var(--lp-muted)]">
                    <Check
                      className="mt-0.5 h-4 w-4 shrink-0 text-[var(--lp-accent)]"
                      aria-hidden="true"
                    />
                    <span>{row.evidenceTrace}</span>
                  </p>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </section>
  );
}

/**
 * Validated two-subject curriculum index paired with the focused closing
 * invitation to create an account.
 *
 * @returns The curriculum index and closing CTA section.
 */
export function CurriculumAndClosingSection() {
  return (
    <section
      aria-labelledby="curriculum-heading"
      className="border-t border-[var(--lp-border)] bg-[var(--lp-surface)]"
    >
      <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:px-8">
        <h2 id="curriculum-heading" className="lp-heading text-[var(--lp-ink)]">
          Built around two core mathematical courses
        </h2>
        <p className="lp-body mt-4 max-w-[60ch] text-[var(--lp-muted)]">
          Every topic in the workspace maps directly to your Quantitative
          Methods and Discrete Mathematics syllabus.
        </p>

        <div className="mt-10 grid gap-10 md:grid-cols-2 md:gap-14">
          {CURRICULUM_SUBJECTS.map((column) => (
            <div key={column.subject}>
              <h3 className="lp-display lp-body border-b border-[var(--lp-border-strong)] pb-3 font-semibold text-[var(--lp-ink)]">
                {column.subject}
              </h3>
              <ul className="divide-y divide-[var(--lp-border)]">
                {column.topics.map((topic) => (
                  <li
                    key={topic}
                    className="lp-body py-3 text-[var(--lp-muted)]"
                  >
                    {topic}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>

      {/* Closing invitation */}
      <div className="border-t border-[var(--lp-border)] bg-[var(--lp-bg)] py-20 sm:py-24">
        <div className="mx-auto max-w-3xl px-4 text-center sm:px-6">
          <h2 className="lp-heading text-[var(--lp-ink)]">
            Ready to reason through your next problem?
          </h2>
          <p className="lp-body mx-auto mt-4 max-w-[56ch] text-[var(--lp-muted)]">
            Create your student account and begin a guided Quantitative Methods
            or Discrete Mathematics session.
          </p>
          <div className="mt-8 flex justify-center">
            <Link
              to="/signup"
              className="lp-sm lp-transition-surface inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[var(--lp-btn-bg)] px-7 font-semibold text-white hover:bg-[var(--lp-btn-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lp-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--lp-bg)]"
            >
              <span>Start learning</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
