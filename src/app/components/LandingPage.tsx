import { useEffect, useRef, useState } from "react";
import { AlertCircle, ArrowRight, Loader2, Moon, Sun } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useTheme } from "next-themes";
import { Link, Navigate } from "react-router";
import { getDashboardPath, useAuthStore } from "@/stores/auth-store";
import { InteractiveWorkbench } from "./landing/InteractiveWorkbench";
import {
  CurriculumAndClosingSection,
  EditorialBenefitsSection,
  FormativeTrustSection,
  FourStagesSection,
} from "./landing/LandingSections";
import { MindGuideLogo } from "./MindGuideLogo";
import { Tooltip } from "./ui/tooltip";

/**
 * Renders the public MINDGUIDE landing page, or delegates to auth redirects
 * and profile recovery states when a Firebase user is signed in.
 *
 * @returns The rendered public landing page or profile gate.
 */
export function LandingPage() {
  const {
    firebaseUser,
    userProfile,
    isLoading,
    error,
    reloadProfile,
    signOut,
  } = useAuthStore();
  const { resolvedTheme, setTheme } = useTheme();
  const reduceMotion = useReducedMotion();
  const isDark = resolvedTheme === "dark";

  const [isScrolled, setIsScrolled] = useState(false);
  const topSentinelRef = useRef<HTMLDivElement | null>(null);
  const showPublicLanding = !firebaseUser;

  useEffect(() => {
    if (!showPublicLanding) {
      return;
    }

    const sentinel = topSentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === "undefined") {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setIsScrolled(!entry.isIntersecting);
        }
      },
      { threshold: 0 },
    );

    observer.observe(sentinel);
    return () => {
      observer.disconnect();
      setIsScrolled(false);
    };
  }, [showPublicLanding]);

  if (firebaseUser && userProfile?.role) {
    return <Navigate to={getDashboardPath(userProfile.role)} replace />;
  }

  if (firebaseUser && isLoading) {
    return <ProfileLoading />;
  }

  if (firebaseUser && !userProfile) {
    return (
      <ProfileUnavailable
        error={error}
        onRetry={() => void reloadProfile().catch(() => undefined)}
        onSignOut={() => void signOut().catch(() => undefined)}
      />
    );
  }

  return (
    <div className="public-page landing-page relative flex min-h-full w-full shrink-0 flex-col bg-[var(--lp-bg)] text-[var(--lp-ink)]">
      {/* Top sentinel at y=0 of the scroll container to toggle scrolled header state */}
      <div
        ref={topSentinelRef}
        aria-hidden="true"
        className="pointer-events-none absolute left-0 top-0 h-px w-full"
      />
      {/* Borderless-at-top sticky header that gains clean separation on scroll */}
      <header
        className={`lp-transition-surface sticky top-0 z-50 w-full shrink-0 ${
          isScrolled
            ? "border-b border-[var(--lp-border)] bg-[var(--lp-bg)]/92 backdrop-blur-md"
            : "border-b border-transparent bg-transparent"
        }`}
      >
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 sm:px-6 lg:px-8">
          <a
            href="#top"
            aria-label="MINDGUIDE home"
            className="flex min-h-11 shrink-0 items-center gap-2.5 rounded-lg px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lp-accent)]"
          >
            <MindGuideLogo
              decorative
              className="h-9 w-10 rounded-lg bg-white p-0.5 shadow-sm"
            />
            <span className="lp-sans hidden text-[1.0625rem] font-extrabold tracking-[-0.02em] text-[var(--lp-ink)] min-[360px]:inline sm:text-[1.125rem]">
              MINDGUIDE
            </span>
          </a>

          <nav
            aria-label="Landing page navigation"
            className="ml-auto hidden items-center gap-7 lg:flex"
          >
            <a
              href="#benefits"
              className="lp-sm lp-transition-ink inline-flex min-h-11 items-center rounded-md font-medium text-[var(--lp-muted)] hover:text-[var(--lp-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lp-accent)]"
            >
              Why MINDGUIDE
            </a>
            <a
              href="#how-it-works"
              className="lp-sm lp-transition-ink inline-flex min-h-11 items-center rounded-md font-medium text-[var(--lp-muted)] hover:text-[var(--lp-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lp-accent)]"
            >
              How it works
            </a>
            <a
              href="#learning-trust"
              className="lp-sm lp-transition-ink inline-flex min-h-11 items-center rounded-md font-medium text-[var(--lp-muted)] hover:text-[var(--lp-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lp-accent)]"
            >
              Learning trust
            </a>
          </nav>

          <div className="ml-auto flex items-center gap-2 lg:ml-6">
            <Tooltip
              label={
                isDark ? "Switch to light theme" : "Switch to dark theme"
              }
            >
              <button
                type="button"
                onClick={() => setTheme(isDark ? "light" : "dark")}
                aria-label={
                  isDark ? "Switch to light theme" : "Switch to dark theme"
                }
                className="lp-transition-surface inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--lp-border-strong)] bg-[var(--lp-surface)] text-[var(--lp-muted)] hover:text-[var(--lp-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lp-accent)]"
              >
                {isDark ? (
                  <Sun className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Moon className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </Tooltip>

            <Link
              to="/login"
              className="lp-sm lp-transition-surface inline-flex min-h-11 items-center justify-center rounded-xl px-3.5 font-semibold text-[var(--lp-ink)] hover:bg-[var(--lp-surface-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lp-accent)] sm:px-4"
            >
              Log in
            </Link>

            <Link
              to="/signup"
              className="lp-sm lp-transition-surface hidden min-h-11 items-center justify-center rounded-xl bg-[var(--lp-btn-bg)] px-4 font-semibold text-white hover:bg-[var(--lp-btn-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lp-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--lp-bg)] sm:inline-flex"
            >
              Start learning
            </Link>
          </div>
        </div>
      </header>

      <main id="top" className="relative">
        {/* Centered Monumental Hero + Interactive Workbench */}
        <section className="lp-drafting-grid relative -mt-16 overflow-x-clip pb-20 pt-24 sm:pb-24 sm:pt-28 lg:pt-32">
          <div className="mx-auto max-w-6xl px-4 text-center sm:px-6 lg:px-8">
            <motion.div
              initial={reduceMotion ? false : { y: 12 }}
              animate={reduceMotion ? undefined : { y: 0 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              className="mx-auto max-w-4xl"
            >
              <h1 className="lp-hero-title text-[var(--lp-ink)]">
                Learn to solve it, not just see the answer.
              </h1>

              <p className="lp-body mx-auto mt-5 max-w-[54ch] text-[var(--lp-muted)]">
                Guided Socratic practice for Quantitative Methods and Discrete
                Mathematics. Justify every step before the worked solution
                unlocks.
              </p>

              <div className="mt-7 flex justify-center">
                <Link
                  to="/signup"
                  className="lp-sm lp-transition-surface inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[var(--lp-btn-bg)] px-7 font-semibold text-white hover:bg-[var(--lp-btn-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lp-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--lp-bg)]"
                >
                  <span>Start learning</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            </motion.div>

            <InteractiveWorkbench />
          </div>
        </section>

        <EditorialBenefitsSection />
        <FourStagesSection />
        <FormativeTrustSection />
        <CurriculumAndClosingSection />
      </main>

      <footer className="border-t border-[var(--lp-border)] bg-[var(--lp-bg)]">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5">
            <MindGuideLogo
              decorative
              className="h-7 w-8 rounded-md bg-white p-0.5"
            />
            <span className="lp-sm font-bold text-[var(--lp-ink)]">
              MINDGUIDE
            </span>
          </div>
          <p className="lp-sm text-[var(--lp-muted)]">
            <span className="font-semibold text-[var(--lp-ink)]">
              Reason Before Reveal
            </span>
            <span> · Learn through the process.</span>
          </p>
        </div>
      </footer>
    </div>
  );
}

function ProfileLoading() {
  return (
    <div className="landing-page flex min-h-full flex-1 flex-col items-center justify-center gap-3 bg-[var(--lp-bg)] p-6 text-[var(--lp-ink)]">
      <Loader2
        role="status"
        aria-label="Loading MINDGUIDE profile"
        className="h-8 w-8 animate-spin text-[var(--lp-accent)]"
      />
      <p className="lp-sm font-medium text-[var(--lp-muted)]">
        Loading your MINDGUIDE profile…
      </p>
    </div>
  );
}

function ProfileUnavailable({
  error,
  onRetry,
  onSignOut,
}: {
  error: string | null;
  onRetry: () => void;
  onSignOut: () => void;
}) {
  return (
    <div className="landing-page flex min-h-full flex-1 items-center justify-center bg-[var(--lp-bg)] p-6 text-[var(--lp-ink)]">
      <div className="w-full max-w-md rounded-2xl border border-red-300 bg-[var(--lp-surface)] p-8 text-center shadow-lg dark:border-red-900/70">
        <AlertCircle className="mx-auto mb-4 h-10 w-10 text-red-600 dark:text-red-400" />
        <h1 className="lp-display text-xl font-bold text-[var(--lp-ink)]">
          Your profile is unavailable
        </h1>
        <p className="lp-sm mt-3 text-[var(--lp-muted)]">
          {error ||
            "Your sign-in succeeded, but MINDGUIDE could not read your Firestore profile."}
        </p>
        <div className="mt-6 grid gap-3">
          <button
            type="button"
            onClick={onRetry}
            className="lp-sm lp-transition-surface min-h-11 w-full rounded-xl bg-[var(--lp-btn-bg)] py-2.5 font-semibold text-white hover:bg-[var(--lp-btn-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lp-accent)]"
          >
            Retry profile
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="lp-sm lp-transition-surface min-h-11 w-full rounded-xl border border-[var(--lp-border-strong)] py-2.5 font-semibold text-[var(--lp-ink)] hover:bg-[var(--lp-surface-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lp-accent)]"
          >
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
