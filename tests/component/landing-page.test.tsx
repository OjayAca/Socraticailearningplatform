import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LandingPage } from "@/app/components/landing/LandingPage";
import { InteractiveWorkbench } from "@/app/components/landing/InteractiveWorkbench";
import {
  EditorialBenefitsSection,
  FormativeTrustSection,
  FourStagesSection,
} from "@/app/components/landing/LandingSections";

interface AuthMockState {
  firebaseUser: { uid: string } | null;
  userProfile: { role?: "student" | "teacher" | "admin" } | null;
  isLoading: boolean;
  error: string | null;
  reloadProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const mocks = vi.hoisted(() => ({
  authState: {
    firebaseUser: null,
    userProfile: null,
    isLoading: false,
    error: null,
    reloadProfile: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    signOut: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
  } as AuthMockState,
  setTheme: vi.fn(),
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({
    resolvedTheme: "light",
    setTheme: mocks.setTheme,
  }),
}));

vi.mock("motion/react", () => ({
  motion: {
    div: ({ children, className }: { children?: ReactNode; className?: string }) => (
      <div className={className}>{children}</div>
    ),
  },
  useReducedMotion: () => true,
}));

vi.mock("@/stores/auth-store", () => ({
  useAuthStore: () => mocks.authState,
  getDashboardPath: (role: string) =>
    role === "admin" || role === "teacher" ? "/admin/dashboard" : "/student/dashboard",
}));

describe("InteractiveWorkbench", () => {
  afterEach(() => {
    cleanup();
  });

  it("supports roving keyboard navigation and linked tabpanel semantics on topic tabs", () => {
    render(<InteractiveWorkbench />);

    const tablist = screen.getByRole("tablist", { name: "Choose a practice topic" });
    const tabs = within(tablist).getAllByRole("tab");
    const tabpanel = screen.getByRole("tabpanel");

    expect(tabs).toHaveLength(3);
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    expect(tabs[0]).toHaveAttribute("tabindex", "0");
    expect(tabs[1]).toHaveAttribute("tabindex", "-1");
    expect(tabpanel).toHaveAttribute("aria-labelledby", tabs[0].id);
    expect(tabs[0]).toHaveAttribute("aria-controls", tabpanel.id);

    tabs[0].focus();
    fireEvent.keyDown(tabs[0], { key: "ArrowRight" });
    expect(tabs[1]).toHaveAttribute("aria-selected", "true");
    expect(tabs[1]).toHaveFocus();
    expect(tabpanel).toHaveAttribute("aria-labelledby", tabs[1].id);
    expect(screen.getByText(/Find P\(Condition \| Positive\)/i)).toBeInTheDocument();

    fireEvent.keyDown(tabs[1], { key: "End" });
    expect(tabs[2]).toHaveAttribute("aria-selected", "true");
    expect(tabs[2]).toHaveFocus();
    expect(screen.getByText(/4-person review panel with at least 2 engineers/i)).toBeInTheDocument();

    fireEvent.keyDown(tabs[2], { key: "Home" });
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    expect(tabs[0]).toHaveFocus();

    fireEvent.keyDown(tabs[0], { key: "ArrowLeft" });
    expect(tabs[2]).toHaveAttribute("aria-selected", "true");
    expect(tabs[2]).toHaveFocus();
  });

  it("handles radiogroup selection, arrow-key navigation, and stage progress semantics", () => {
    render(<InteractiveWorkbench />);

    const radiogroup = screen.getByRole("radiogroup", {
      name: "Test how MINDGUIDE responds to your reasoning",
    });
    const radios = within(radiogroup).getAllByRole("radio");
    const stepsList = screen.getByRole("list", { name: "Reasoning stage progress" });
    const stepItems = within(stepsList).getAllByRole("listitem");

    expect(radios[0]).toHaveAttribute("aria-checked", "false");
    expect(radios[0]).toHaveAttribute("tabindex", "0");
    expect(radios[1]).toHaveAttribute("aria-checked", "false");
    expect(radios[1]).toHaveAttribute("tabindex", "-1");
    expect(stepItems[1]).toHaveAttribute("aria-current", "step");

    radios[0].focus();
    fireEvent.keyDown(radios[0], { key: "ArrowRight" });
    expect(radios[1]).toHaveAttribute("aria-checked", "true");
    expect(radios[1]).toHaveAttribute("tabindex", "0");
    expect(radios[0]).toHaveAttribute("tabindex", "-1");
    expect(radios[1]).toHaveFocus();
    expect(
      screen.getByText(/All four reasoning checks passed\. Solution and formative evidence unlocked\./i),
    ).toBeInTheDocument();
    expect(within(stepsList).getAllByText("Completed")).toHaveLength(4);

    fireEvent.keyDown(radios[1], { key: "ArrowLeft" });
    expect(radios[0]).toHaveAttribute("aria-checked", "true");
    expect(radios[0]).toHaveFocus();
    expect(
      screen.getByText(/Gate paused at Stage 2: Proof method not yet justified\./i),
    ).toBeInTheDocument();
  });

  it("cycles progressive hints inside aria-live='polite' and resets cleanly", () => {
    render(<InteractiveWorkbench />);

    const hintButton = screen.getByRole("button", { name: /Need a hint\? \(Tier 1 of 3\)/i });
    fireEvent.click(hintButton);

    const hint1 = screen.getByText(/Hint 1 \(Gentle nudge\)/i);
    expect(hint1.closest('[aria-live="polite"]')).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Show next hint \(Tier 2 of 3\)/i }));
    const hint2 = screen.getByText(/Hint 2 \(Conceptual hint\)/i);
    expect(hint2.closest('[aria-live="polite"]')).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Show next hint \(Tier 3 of 3\)/i }));
    expect(screen.getByText(/Hint 3 \(Partial setup\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Cycle back to Tier 1 hint/i }));
    expect(screen.getByText(/Hint 1 \(Gentle nudge\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Reset problem/i }));
    expect(screen.queryByText(/Hint 1 \(Gentle nudge\)/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Need a hint\? \(Tier 1 of 3\)/i })).toBeInTheDocument();
  });

  it("assigns unique SVG marker IDs across multiple workbench instances", () => {
    const { container } = render(
      <div>
        <InteractiveWorkbench />
        <InteractiveWorkbench />
      </div>,
    );

    const markers = Array.from(container.querySelectorAll("marker"));
    const ids = markers.map((marker) => marker.getAttribute("id")).filter(Boolean);
    expect(ids).toHaveLength(6);
    expect(new Set(ids).size).toBe(6);
  });
});

describe("LandingSections", () => {
  afterEach(() => {
    cleanup();
  });

  it("supports horizontal keyboard navigation in EditorialBenefitsSection support ladder", () => {
    render(<EditorialBenefitsSection />);

    const tablist = screen.getByRole("tablist", { name: "Progressive hint tiers" });
    const tabs = within(tablist).getAllByRole("tab");
    const tabpanel = screen.getByRole("tabpanel");

    expect(tabs).toHaveLength(4);
    expect(tabpanel).toHaveAttribute("aria-labelledby", tabs[0].id);

    tabs[0].focus();
    fireEvent.keyDown(tabs[0], { key: "ArrowRight" });
    expect(tabs[1]).toHaveAttribute("aria-selected", "true");
    expect(tabs[1]).toHaveFocus();
    expect(tabpanel).toHaveAttribute("aria-labelledby", tabs[1].id);
    expect(screen.getByText(/Tier 2: Conceptual hint/i)).toBeInTheDocument();

    fireEvent.keyDown(tabs[1], { key: "End" });
    expect(tabs[3]).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(/Full solution unlocked with evidence/i)).toBeInTheDocument();

    fireEvent.keyDown(tabs[3], { key: "Home" });
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
  });

  it("supports vertical keyboard navigation in FourStagesSection and unlocks on Stage 04", () => {
    render(<FourStagesSection />);

    const tablist = screen.getByRole("tablist", { name: "Socratic solver stages" });
    expect(tablist).toHaveAttribute("aria-orientation", "vertical");

    const tabs = within(tablist).getAllByRole("tab");
    const tabpanel = screen.getByRole("tabpanel");

    expect(tabs).toHaveLength(4);
    expect(tabpanel).toHaveAttribute("aria-labelledby", tabs[0].id);
    expect(screen.getByText(/Worked solution unlocks after reasoning/i)).toBeInTheDocument();

    tabs[0].focus();
    fireEvent.keyDown(tabs[0], { key: "ArrowDown" });
    expect(tabs[1]).toHaveAttribute("aria-selected", "true");
    expect(tabs[1]).toHaveFocus();

    fireEvent.keyDown(tabs[1], { key: "End" });
    expect(tabs[3]).toHaveAttribute("aria-selected", "true");
    expect(tabs[3]).toHaveFocus();
    expect(tabpanel).toHaveAttribute("aria-labelledby", tabs[3].id);
    expect(
      screen.getByText(/All four stages verified — worked solution and rubric unlocked/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Worked solution unlocks after reasoning/i)).not.toBeInTheDocument();

    fireEvent.keyDown(tabs[3], { key: "Home" });
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
  });

  it("renders FormativeTrustSection rubric progress bars as SVG without inline styles", () => {
    const { container } = render(<FormativeTrustSection />);

    const styledBars = container.querySelectorAll("[style]");
    expect(styledBars).toHaveLength(0);
    const svgBars = container.querySelectorAll('svg[viewBox="0 0 100 6"]');
    expect(svgBars).toHaveLength(4);
  });
});

describe("LandingPage", () => {
  let observeCalls: Element[];
  let disconnectCount: number;
  let observerCallback: IntersectionObserverCallback | null;
  const originalIntersectionObserver = globalThis.IntersectionObserver;

  beforeEach(() => {
    observeCalls = [];
    disconnectCount = 0;
    observerCallback = null;

    class MockIntersectionObserver implements IntersectionObserver {
      readonly root: Element | Document | null = null;
      readonly rootMargin = "0px";
      readonly thresholds: readonly number[] = [0];

      constructor(callback: IntersectionObserverCallback) {
        observerCallback = callback;
      }

      observe = (target: Element) => {
        observeCalls.push(target);
      };

      unobserve = () => undefined;

      disconnect = () => {
        disconnectCount += 1;
      };

      takeRecords = (): IntersectionObserverEntry[] => [];
    }

    globalThis.IntersectionObserver = MockIntersectionObserver;
    mocks.authState = {
      firebaseUser: null,
      userProfile: null,
      isLoading: false,
      error: null,
      reloadProfile: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
      signOut: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    };
  });

  afterEach(() => {
    cleanup();
    globalThis.IntersectionObserver = originalIntersectionObserver;
  });

  it("attaches IntersectionObserver after transitioning from loading auth state to public landing", () => {
    mocks.authState = {
      ...mocks.authState,
      firebaseUser: { uid: "student-1" },
      isLoading: true,
    };

    const { rerender } = render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>,
    );

    expect(screen.getByLabelText("Loading MINDGUIDE profile")).toBeInTheDocument();
    expect(observeCalls).toHaveLength(0);

    mocks.authState = {
      ...mocks.authState,
      firebaseUser: null,
      isLoading: false,
    };

    rerender(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>,
    );

    expect(observeCalls).toHaveLength(1);
    const header = screen.getByRole("banner");
    expect(header.className).toContain("bg-transparent");

    act(() => {
      observerCallback?.(
        [{ isIntersecting: false } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    });

    expect(header.className).toContain("border-[var(--lp-border)]");

    act(() => {
      observerCallback?.(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    });

    expect(header.className).toContain("bg-transparent");
    expect(disconnectCount).toBe(0);
  });
});
