import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import type { ScorecardCategory, ScorecardResult } from "@mindguide/contracts";
import { ProfileContent } from "@/app/components/student/ProfileContent";
import { SettingsContent } from "@/app/components/student/SettingsContent";
import { NotificationContent } from "@/app/components/student/NotificationContent";
import { AchievementGrid } from "@/app/components/student/AchievementGrid";
import { ScorecardDetails } from "@/app/components/session/ScorecardDetails";

const mocks = vi.hoisted(() => ({
  authState: {} as Record<string, unknown>,
  notificationState: {} as Record<string, unknown>,
  getDoc: vi.fn(),
  getCurrentConsentNotice: vi.fn(),
  prepareProfilePhotoDataUrl: vi.fn(),
  setTheme: vi.fn(),
  updateDisplayName: vi.fn(),
  updateProfileDetails: vi.fn(),
  updateUserPreferences: vi.fn(),
  resetPassword: vi.fn(),
  clearError: vi.fn(),
  setLiveAlertPopups: vi.fn(),
  setAlertCategory: vi.fn(),
  markAsRead: vi.fn(),
  markAllAsRead: vi.fn(),
  retryNotifications: vi.fn(),
  scrollIntoView: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: { error: mocks.toastError } }));

vi.mock("motion/react", () => ({
  motion: { div: ({ children }: { children?: React.ReactNode }) => <div>{children}</div> },
}));

vi.mock("firebase/firestore", () => ({
  doc: vi.fn((_db, ...segments: string[]) => ({
    collectionName: segments[0],
    id: segments[1],
    path: segments.join("/"),
  })),
  getDoc: mocks.getDoc,
}));

vi.mock("@/lib/secure-api", () => ({
  getCurrentConsentNotice: mocks.getCurrentConsentNotice,
}));

vi.mock("@/lib/media/profile-photo", async (original) => ({
  ...(await original<typeof import("@/lib/media/profile-photo")>()),
  prepareProfilePhotoDataUrl: mocks.prepareProfilePhotoDataUrl,
}));

vi.mock("@/lib/firebase", () => ({ db: {} }));

vi.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: "dark", setTheme: mocks.setTheme }),
}));

vi.mock("@/stores/auth-store", () => ({
  useAuthStore: () => mocks.authState,
  isAdminRole: (role: unknown) => role === "admin" || role === "teacher",
}));

vi.mock("@/stores/notification-store", () => ({
  useNotificationStore: () => mocks.notificationState,
  getNotificationText: (notification: { title: string; message: string }) => ({
    title: notification.title,
    message: notification.message,
  }),
  getNotificationActionUrl: (notification: { actionUrl?: string }) => notification.actionUrl,
}));

function studentProfile() {
  return {
    uid: "student-1",
    displayName: "Student One",
    email: "student@example.com",
    role: "student",
    stats: {
      sessionsCompleted: 1,
      averageCTScore: 70,
      currentStreak: 1,
      lastSessionDate: null,
      topicPerformance: [],
    },
  };
}

function renderProfile(initialEntry = "/student/profile") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <ProfileContent />
    </MemoryRouter>,
  );
}

function ProfileDestination() {
  const location = useLocation();
  return <p>Profile destination: {location.pathname}{location.hash}</p>;
}

describe("student profile and achievements", () => {
  it("only reports verification after refresh confirms it and displays delivery failures", async () => {
    const sendVerification = vi.fn().mockRejectedValueOnce(new Error("Delivery unavailable")).mockResolvedValue(undefined);
    const refreshVerification = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    Object.assign(mocks.authState, {firebaseUser:{emailVerified:false},sendVerification,refreshVerification});
    renderProfile();
    fireEvent.click(screen.getByRole("button", {name:"Send verification email"}));
    expect(await screen.findByText("Delivery unavailable")).toBeVisible();
    fireEvent.click(screen.getByRole("button", {name:"Send verification email"}));
    expect(await screen.findByText(/Verification email sent/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", {name:"Check verification"}));
    expect(await screen.findByText(/Your email is still unverified/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", {name:"Check verification"}));
    expect(await screen.findByText(/Email verified. You can return/)).toBeVisible();
  });

  beforeEach(() => {
    mocks.getDoc.mockReset();
    mocks.getCurrentConsentNotice.mockReset();
    mocks.prepareProfilePhotoDataUrl.mockReset();
    mocks.updateDisplayName.mockReset();
    mocks.updateProfileDetails.mockReset();
    mocks.clearError.mockReset();
    mocks.scrollIntoView.mockReset();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: mocks.scrollIntoView,
    });
    mocks.updateDisplayName.mockResolvedValue(undefined);
    mocks.updateProfileDetails.mockResolvedValue(undefined);
    mocks.getCurrentConsentNotice.mockRejectedValue(new Error("Offline"));
    mocks.authState = {
      userProfile: studentProfile(),
      updateDisplayName: mocks.updateDisplayName,
      updateProfileDetails: mocks.updateProfileDetails,
      isProfileSaving: false,
      clearError: mocks.clearError,
      error: null,
    };
    mocks.getDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({
        sessionsCompleted: 5,
        averageCTScore: 84,
        currentStreak: 3,
        achievements: {
          first_step: {
            id: "first_step",
            title: "First Step",
            description: "Complete your first learning session.",
            sourceSessionId: "session-1",
            awardedAt: 1,
          },
        },
      }),
    });
  });

  afterEach(cleanup);

  it("loads canonical progress and saves a trimmed display name", async () => {
    renderProfile();

    await waitFor(() => expect(screen.getByText("84%")).toBeVisible());
    expect(screen.getByText("5")).toBeVisible();
    expect(screen.getByText("3")).toBeVisible();
    expect(within(screen.getByRole("region", { name: "Achievements" })).getByText("Earned")).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: /edit name/i }));
    const nameInput = screen.getByRole("textbox");
    fireEvent.change(nameInput, { target: { value: "  Updated Student  " } });
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));

    await waitFor(() => expect(mocks.updateDisplayName).toHaveBeenCalledWith("Updated Student"));
    expect(await screen.findByText("Profile Updated")).toBeVisible();
  });

  it("decays stale stored currentStreak to 0 on ProfileContent when lastSessionDate has expired", async () => {
    mocks.getDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        sessionsCompleted: 5,
        averageCTScore: 84,
        currentStreak: 3,
        lastSessionDate: "2020-01-01",
      }),
    });

    renderProfile();

    await waitFor(() => expect(screen.getByText("84%")).toBeVisible());
    const streakCard = screen.getByText("Day Streak").parentElement;
    expect(streakCard).not.toBeNull();
    expect(within(streakCard!).getByText("0")).toBeVisible();
  });

  it("shows administrator profile context without learner statistics", () => {
    mocks.authState = {
      ...mocks.authState,
      userProfile: { ...studentProfile(), role: "admin" },
    };
    renderProfile();

    expect(screen.getByText(/system administrator account/i)).toBeVisible();
    expect(screen.queryByText("Your Learning Stats")).not.toBeInTheDocument();
    expect(mocks.getDoc).not.toHaveBeenCalled();
  });

  it("shows administrator profile save errors without claiming success", async () => {
    mocks.authState = { ...mocks.authState, userProfile: { ...studentProfile(), role: "admin" } };
    mocks.updateDisplayName.mockRejectedValueOnce(new Error("Profile write failed"));
    renderProfile("/admin/profile");
    fireEvent.click(screen.getByRole("button", { name: /edit name/i }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Updated Admin" } });
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));
    expect(await screen.findByText("Profile write failed")).toBeVisible();
    expect(screen.queryByText("Profile Updated")).not.toBeInTheDocument();
  });

  it("renders all earned and locked achievement states", () => {
    render(
      <AchievementGrid
        achievements={{
          strong_reasoner: {
            id: "strong_reasoner",
            title: "Strong Reasoner",
            description: "Earn a scorecard total of 80 or higher.",
            sourceSessionId: "session-2",
            awardedAt: 2,
          },
        }}
      />,
    );
    const region = screen.getByRole("region", { name: "Achievements" });
    expect(within(region).getAllByText("Not yet earned")).toHaveLength(3);
    expect(within(region).getByText("Earned")).toBeVisible();
  });

  it("scrolls to the stable achievements anchor for a Profile deep link", async () => {
    renderProfile("/student/profile#achievements");

    const region = screen.getByRole("region", { name: "Achievements" });
    expect(region).toHaveAttribute("id", "achievements");
    expect(region).toHaveClass("scroll-mt-6");
    await waitFor(() => {
      expect(mocks.scrollIntoView).toHaveBeenCalledWith({
        behavior: "auto",
        block: "start",
      });
    });
  });

  it("does not force-scroll a normal Profile visit", () => {
    renderProfile();

    expect(screen.getByRole("region", { name: "Achievements" })).toBeVisible();
    expect(mocks.scrollIntoView).not.toHaveBeenCalled();
  });

  it("displays verified badge, sign-in method, member since date, and Settings link", async () => {
    mocks.authState = {
      ...mocks.authState,
      firebaseUser: {
        uid: "student-1",
        emailVerified: true,
        providerData: [{ providerId: "google.com" }],
      },
      userProfile: {
        ...studentProfile(),
        createdAt: new Date("2026-03-15T00:00:00Z"),
      },
    };

    renderProfile();

    expect(screen.getByText("Verified")).toBeVisible();
    expect(screen.getByText("Signed in via Google")).toBeVisible();
    expect(screen.getByText(/Member since Mar 2026/i)).toBeVisible();
    expect(screen.getByRole("link", { name: /preferences & security/i })).toHaveAttribute(
      "href",
      "/student/settings",
    );
  });

  it("allows editing and clearing short bio via updateProfileDetails", async () => {
    renderProfile();

    fireEvent.click(screen.getByRole("button", { name: /edit bio/i }));
    const bioInput = screen.getByLabelText("Short bio");
    fireEvent.change(bioInput, { target: { value: "  Mastering Bayes theorem  " } });
    fireEvent.click(screen.getByRole("button", { name: /save bio/i }));

    await waitFor(() =>
      expect(mocks.updateProfileDetails).toHaveBeenCalledWith({
        bio: "Mastering Bayes theorem",
      }),
    );
    expect(await screen.findByText("Profile Updated")).toBeVisible();
  });

  it("supports preset avatar selection, photo upload, and photo removal", async () => {
    const uploadedDataUrl =
      "data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=";
    mocks.prepareProfilePhotoDataUrl.mockResolvedValueOnce(uploadedDataUrl);

    renderProfile();

    fireEvent.click(screen.getByRole("button", { name: /edit avatar/i }));
    fireEvent.click(screen.getByRole("button", { name: /sigma/i }));
    fireEvent.click(screen.getByRole("button", { name: /emerald/i }));

    const fileInput = screen.getByLabelText("Upload profile photo") as HTMLInputElement;
    const file = new File(["img"], "avatar.png", { type: "image/png" });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => expect(mocks.prepareProfilePhotoDataUrl).toHaveBeenCalledWith(file));
    expect(await screen.findByAltText("Student One profile photo")).toHaveAttribute(
      "src",
      uploadedDataUrl,
    );

    fireEvent.click(screen.getByRole("button", { name: /save avatar/i }));
    await waitFor(() =>
      expect(mocks.updateProfileDetails).toHaveBeenCalledWith({
        avatar: { icon: "sigma", color: "emerald" },
        photoDataUrl: uploadedDataUrl,
      }),
    );

    // Re-open with saved photo and verify Remove Photo clears photoDataUrl to null
    mocks.authState = {
      ...mocks.authState,
      userProfile: {
        ...studentProfile(),
        avatar: { icon: "sigma", color: "emerald" },
        photoDataUrl: uploadedDataUrl,
      },
    };
    cleanup();
    renderProfile();

    fireEvent.click(screen.getByRole("button", { name: /edit avatar/i }));
    fireEvent.click(screen.getByRole("button", { name: /remove photo/i }));
    fireEvent.click(screen.getByRole("button", { name: /save avatar/i }));

    await waitFor(() =>
      expect(mocks.updateProfileDetails).toHaveBeenLastCalledWith({
        avatar: { icon: "sigma", color: "emerald" },
        photoDataUrl: null,
      }),
    );
  });

  it("renders pinned achievements showcase, enforces max 3 pins, and toggles pins", async () => {
    mocks.getDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({
        sessionsCompleted: 5,
        averageCTScore: 84,
        currentStreak: 3,
        achievements: {
          first_step: { id: "first_step", title: "First Step", description: "", sourceSessionId: "s1", awardedAt: 1 },
          dedicated_learner: { id: "dedicated_learner", title: "Dedicated Learner", description: "", sourceSessionId: "s2", awardedAt: 2 },
          three_day_streak: { id: "three_day_streak", title: "Three-Day Streak", description: "", sourceSessionId: "s3", awardedAt: 3 },
          strong_reasoner: { id: "strong_reasoner", title: "Strong Reasoner", description: "", sourceSessionId: "s4", awardedAt: 4 },
        },
      }),
    });

    mocks.authState = {
      ...mocks.authState,
      userProfile: {
        ...studentProfile(),
        pinnedAchievements: ["first_step", "dedicated_learner", "three_day_streak"],
      },
    };

    renderProfile();

    const pinnedShowcase = await screen.findByLabelText("Pinned achievements");
    expect(within(pinnedShowcase).getByText("First Step")).toBeVisible();
    expect(within(pinnedShowcase).getByText("Three-Day Streak")).toBeVisible();

    const achievementsRegion = screen.getByRole("region", { name: "Achievements" });
    expect(within(achievementsRegion).getByText(/Up to 3 badges can be pinned/i)).toBeVisible();
    const unpinnedButton = within(achievementsRegion).getByRole("button", { name: /pin to profile/i });
    expect(unpinnedButton).toBeDisabled();

    const pinnedButtons = within(achievementsRegion).getAllByRole("button", { name: /pinned/i });
    fireEvent.click(pinnedButtons[0]);
    await waitFor(() =>
      expect(mocks.updateProfileDetails).toHaveBeenCalledWith({
        pinnedAchievements: ["dedicated_learner", "three_day_streak"],
      }),
    );
  });

  it("renders Growth & Focus Areas and Privacy & Pilot Consent policy dialog", async () => {
    mocks.getCurrentConsentNotice.mockResolvedValueOnce({
      version: "v2026.10",
      title: "MINDGUIDE Pilot Privacy Notice",
      summary: "We collect learning dialogue data to guide problem solving.",
      collectedData: ["Session responses", "Critical thinking scorecards"],
      purpose: "Formative Socratic instruction.",
      retention: "Retained for the duration of the capstone pilot.",
    });

    mocks.getDoc.mockImplementation(async (ref: { path?: string }) => {
      if (ref.path === "users/student-1/consents/v2026.10") {
        return {
          exists: () => true,
          data: () => ({ version: "v2026.10", acknowledgedAt: new Date("2026-10-01T00:00:00Z") }),
        };
      }
      return {
        exists: () => true,
        data: () => ({
          sessionsCompleted: 4,
          averageCTScore: 81,
          currentStreak: 2,
          misconceptionProfile: {
            logic__invalid_logic: {
              category: "invalid_logic",
              topicId: "discrete-math-logic",
              subject: "Discrete Mathematics",
              status: "confirmed",
              confidence: "high",
              occurrences: 2,
              distinctSessionIds: ["s1", "s2"],
              lastSeenAt: 200,
              lastResolvedAt: null,
              consecutiveResolvedSessions: 0,
            },
            probability__wrong_formula: {
              category: "wrong_formula",
              topicId: "bayes-theorem",
              subject: "Quantitative Methods",
              status: "resolved",
              confidence: "high",
              occurrences: 1,
              distinctSessionIds: ["s3"],
              lastSeenAt: 100,
              lastResolvedAt: 300,
              consecutiveResolvedSessions: 2,
            },
          },
        }),
      };
    });

    renderProfile();

    const growthRegion = await screen.findByRole("region", { name: "Growth and Focus Areas" });
    expect(within(growthRegion).getByText("Logical Error")).toBeVisible();
    expect(within(growthRegion).getByText("Recurring")).toBeVisible();
    expect(within(growthRegion).getByText("Formula Selection Error")).toBeVisible();
    expect(within(growthRegion).getByText("Resolved")).toBeVisible();

    const consentSection = await screen.findByRole("region", { name: "Privacy and Pilot Consent" });
    expect(within(consentSection).getByText(/v2026\.10/)).toBeVisible();
    expect(within(consentSection).getByText(/Accepted/i)).toBeVisible();

    fireEvent.click(within(consentSection).getByRole("button", { name: /view policy/i }));
    expect(await screen.findByText("MINDGUIDE Pilot Privacy Notice")).toBeVisible();
    expect(screen.getByText("Formative Socratic instruction.")).toBeVisible();
  });
});

describe("student settings", () => {
  beforeEach(() => {
    mocks.setTheme.mockReset();
    mocks.resetPassword.mockReset();
    mocks.clearError.mockReset();
    mocks.setLiveAlertPopups.mockReset();
    mocks.setAlertCategory.mockReset();
    mocks.updateUserPreferences.mockReset();
    mocks.resetPassword.mockResolvedValue(undefined);
    mocks.setLiveAlertPopups.mockResolvedValue(undefined);
    mocks.setAlertCategory.mockResolvedValue(undefined);
    mocks.updateUserPreferences.mockResolvedValue(undefined);
    mocks.authState = {
      firebaseUser: { uid: "student-1" },
      userProfile: studentProfile(),
      resetPassword: mocks.resetPassword,
      clearError: mocks.clearError,
      updateUserPreferences: mocks.updateUserPreferences,
      isPreferencesSaving: false,
    };
    mocks.notificationState = {
      liveAlertPopups: true,
      alertCategories: {
        scorecardReady: true,
        sessionReviews: true,
        achievements: true,
      },
      isPreferenceLoading: false,
      isPreferenceSaving: false,
      preferenceError: null,
      setLiveAlertPopups: mocks.setLiveAlertPopups,
      setAlertCategory: mocks.setAlertCategory,
    };
  });

  afterEach(cleanup);

  it("switches theme, persists alert preferences, and requests password recovery", async () => {
    render(<SettingsContent />);

    fireEvent.click(screen.getByRole("button", { name: "Light Mode" }));
    expect(mocks.setTheme).toHaveBeenCalledWith("light");

    fireEvent.click(screen.getByRole("checkbox", { name: /enable live alert popups/i }));
    await waitFor(() => expect(mocks.setLiveAlertPopups).toHaveBeenCalledWith("student-1", false));

    fireEvent.click(screen.getByRole("button", { name: /send reset email/i }));
    await waitFor(() => expect(mocks.resetPassword).toHaveBeenCalledWith("student@example.com"));
    expect(screen.getByRole("button", { name: /reset link sent/i })).toBeDisabled();
  });

  it("updates appearance and learning workspace preferences", async () => {
    render(<SettingsContent />);

    expect(screen.getByRole("button", { name: "Normal" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Large" }));
    await waitFor(() =>
      expect(mocks.updateUserPreferences).toHaveBeenCalledWith({ mathTextSize: "large" }),
    );

    fireEvent.click(screen.getByRole("checkbox", { name: /enable reduced motion/i }));
    await waitFor(() =>
      expect(mocks.updateUserPreferences).toHaveBeenCalledWith({ reducedMotion: true }),
    );

    fireEvent.click(screen.getByRole("checkbox", { name: /open math keyboard by default/i }));
    await waitFor(() =>
      expect(mocks.updateUserPreferences).toHaveBeenCalledWith({ mathKeyboardDefaultOpen: true }),
    );

    const leaveToggle = screen.getByRole("checkbox", { name: /confirm before leaving active session/i });
    expect(leaveToggle).toBeChecked();
    fireEvent.click(leaveToggle);
    await waitFor(() =>
      expect(mocks.updateUserPreferences).toHaveBeenCalledWith({ confirmBeforeLeavingSession: false }),
    );
  });

  it("shows workspace preference save errors inline", async () => {
    mocks.updateUserPreferences.mockRejectedValueOnce(new Error("Workspace preference write failed"));
    render(<SettingsContent />);

    fireEvent.click(screen.getByRole("checkbox", { name: /enable reduced motion/i }));
    expect(await screen.findByText("Workspace preference write failed")).toBeVisible();
  });

  it("renders alert category sub-toggles only when live alerts are enabled", async () => {
    const view = render(<SettingsContent />);

    const scorecardToggle = screen.getByRole("checkbox", { name: /live alerts for scorecard ready/i });
    expect(scorecardToggle).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /live alerts for session reviews/i })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /live alerts for achievements/i })).toBeChecked();

    fireEvent.click(scorecardToggle);
    await waitFor(() =>
      expect(mocks.setAlertCategory).toHaveBeenCalledWith("student-1", "scorecardReady", false),
    );

    view.unmount();
    mocks.notificationState = {
      ...mocks.notificationState,
      liveAlertPopups: false,
    };
    render(<SettingsContent />);
    expect(screen.queryByRole("checkbox", { name: /live alerts for scorecard ready/i })).toBeNull();
  });

  it("keeps preference failures visible and disables the switch while loading", () => {
    mocks.notificationState = {
      ...mocks.notificationState,
      isPreferenceLoading: true,
      preferenceError: "Preference could not be loaded.",
    };
    render(<SettingsContent />);

    expect(screen.getByRole("checkbox", { name: /enable live alert popups/i })).toBeDisabled();
    expect(screen.getByText("Preference could not be loaded.")).toBeVisible();
  });
});

describe("notification center", () => {
  beforeEach(() => {
    mocks.markAsRead.mockReset();
    mocks.markAllAsRead.mockReset();
    mocks.retryNotifications.mockReset();
    mocks.markAsRead.mockResolvedValue(undefined);
    mocks.markAllAsRead.mockResolvedValue(undefined);
    mocks.authState = { userProfile: studentProfile() };
    mocks.notificationState = {
      notifications: [],
      unreadCount: 0,
      isLoading: false,
      error: null,
      markAsRead: mocks.markAsRead,
      markAllAsRead: mocks.markAllAsRead,
      retryNotifications: mocks.retryNotifications,
    };
  });

  afterEach(cleanup);

  function renderNotifications() {
    return render(
      <MemoryRouter initialEntries={["/student/notifications"]}>
        <Routes>
          <Route path="/student/notifications" element={<NotificationContent />} />
          <Route path="/student/profile" element={<ProfileDestination />} />
        </Routes>
      </MemoryRouter>,
    );
  }

  it("renders empty, loading, and retryable error states", () => {
    const view = renderNotifications();
    expect(screen.getByText("All caught up!")).toBeVisible();

    view.unmount();
    mocks.notificationState = { ...mocks.notificationState, isLoading: true };
    const loadingView = renderNotifications();
    expect(screen.getByText(/loading notifications/i)).toBeVisible();

    loadingView.unmount();
    mocks.notificationState = { ...mocks.notificationState, error: "Notifications are offline." };
    renderNotifications();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(mocks.retryNotifications).toHaveBeenCalledOnce();
  });

  it("navigates immediately while the optimistic read write is pending", async () => {
    let finishMarkAsRead: (() => void) | undefined;
    mocks.markAsRead.mockImplementation(() => new Promise<void>((resolve) => {
      finishMarkAsRead = resolve;
    }));
    mocks.notificationState = {
      ...mocks.notificationState,
      unreadCount: 1,
      notifications: [
        {
          id: "achievement_awarded__student-1__award-1",
          title: "Achievement unlocked",
          message: "A new achievement is ready.",
          read: false,
          actionUrl: "/student/profile#achievements",
        },
      ],
    };
    renderNotifications();

    fireEvent.click(screen.getByRole("button", { name: /unread: achievement unlocked/i }));
    await waitFor(() => expect(mocks.markAsRead).toHaveBeenCalledWith("achievement_awarded__student-1__award-1"));
    expect(screen.getByText("Profile destination: /student/profile#achievements")).toBeVisible();
    expect(mocks.markAsRead).toHaveBeenCalledOnce();

    await act(async () => finishMarkAsRead?.());
    expect(await screen.findByText("Profile destination: /student/profile#achievements")).toBeVisible();
  });

  it("reports a delayed read-write failure after navigation without undoing the destination", async () => {
    let reject!: (error: Error) => void;
    mocks.markAsRead.mockImplementation(() => new Promise<void>((_resolve, fail) => { reject = fail; }));
    mocks.notificationState = {...mocks.notificationState, unreadCount:1, notifications:[{id:'pending',title:'Update',message:'Open profile',read:false,actionUrl:'/student/profile#achievements'}]};
    renderNotifications();
    fireEvent.click(screen.getByRole('button',{name:'Unread: Update'}));
    expect(screen.getByText('Profile destination: /student/profile#achievements')).toBeVisible();
    await act(async () => reject(new Error('Read state could not be saved.')));
    expect(mocks.toastError).toHaveBeenCalledWith('Read state could not be saved.');
    expect(screen.getByText('Profile destination: /student/profile#achievements')).toBeVisible();
  });

  it("marks every loaded update as read", async () => {
    mocks.notificationState = {
      ...mocks.notificationState,
      unreadCount: 2,
      notifications: [
        { id: "one", title: "One", message: "First", read: false },
        { id: "two", title: "Two", message: "Second", read: false },
      ],
    };
    renderNotifications();

    fireEvent.click(screen.getByRole("button", { name: /mark all as read/i }));
    await waitFor(() => expect(mocks.markAllAsRead).toHaveBeenCalledOnce());
  });
});

describe("scorecard details", () => {
  afterEach(cleanup);

  it("renders all criteria and suppresses extended coaching in compact mode", () => {
    const scores: Record<ScorecardCategory, number> = {
      accuracy: 20,
      logicalValidity: 22,
      methodSelection: 21,
      explanationQuality: 23,
    };
    const criterion = (category: ScorecardCategory) => ({
      category,
      score: scores[category],
      evidence: [],
      reason: `${category} reason`,
      improvementAdvice: `${category} advice`,
      confidence: "high" as const,
      source: "deterministic" as const,
    });
    const scorecard: ScorecardResult = {
      total: 86,
      feedback: "Clear reasoning overall.",
      generatedAt: 1,
      criteria: {
        accuracy: criterion("accuracy"),
        logicalValidity: criterion("logicalValidity"),
        methodSelection: criterion("methodSelection"),
        explanationQuality: criterion("explanationQuality"),
      },
    };

    const view = render(<ScorecardDetails scorecard={scorecard} />);
    expect(screen.getByRole("region", { name: /critical thinking scorecard/i })).toBeVisible();
    expect(screen.getAllByText(/\/25$/)).toHaveLength(4);
    expect(screen.getByText("Improvement plan")).toBeVisible();

    view.unmount();
    render(<ScorecardDetails scorecard={scorecard} compact />);
    expect(screen.queryByText("Improvement plan")).not.toBeInTheDocument();
    expect(screen.queryByText(/^Improve:/)).not.toBeInTheDocument();
    expect(screen.queryByText(/How to improve:/)).not.toBeInTheDocument();
  });

  it("handles legacy scorecards without criteria or calibration fields safely and never invents data", () => {
    render(
      <ScorecardDetails
        scorecard={{
          total: 82,
          feedback: "Good overall reasoning from earlier session.",
          generatedAt: 1,
        }}
      />,
    );

    expect(screen.getByText("82/100")).toBeVisible();
    expect(
      screen.getByText(/Detailed four-criterion breakdowns were not recorded on this legacy scorecard/i),
    ).toBeVisible();
    expect(screen.getByText("Good overall reasoning from earlier session.")).toBeVisible();
    expect(screen.queryByText(/\/25$/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Uncalibrated formative indicator/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Calibrated formative rubric/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Assistance requests/i)).not.toBeInTheDocument();
  });

  it("renders calibration disclosure, assistance count, progressbars, and evidence only when present", () => {
    const scores: Record<ScorecardCategory, number> = {
      accuracy: 25,
      logicalValidity: 20,
      methodSelection: 22,
      explanationQuality: 18,
    };
    const criterion = (category: ScorecardCategory) => ({
      category,
      score: scores[category],
      evidence: category === "accuracy" ? ["Showed correct substitution step."] : [],
      reason: `${category} evaluation reason`,
      improvementAdvice: scores[category] === 25 ? "None" : `${category} actionable advice`,
      confidence: "high" as const,
      source: "ai" as const,
    });

    render(
      <ScorecardDetails
        scorecard={{
          total: 85,
          feedback: "Solid structure overall.",
          rubricVersion: "ai-formative-v2",
          calibrationStatus: "pending",
          assistanceCount: 2,
          generatedAt: 1,
          criteria: {
            accuracy: criterion("accuracy"),
            logicalValidity: criterion("logicalValidity"),
            methodSelection: criterion("methodSelection"),
            explanationQuality: criterion("explanationQuality"),
          },
        }}
      />,
    );

    expect(
      screen.getByText("Uncalibrated formative indicator — formal rubric calibration is pending."),
    ).toBeVisible();
    expect(screen.getByText("Assistance requests: 2")).toBeVisible();
    expect(screen.getByText("Rubric: ai-formative-v2")).toBeVisible();
    expect(screen.getByRole("progressbar", { name: "Accuracy score" })).toHaveAttribute(
      "aria-valuenow",
      "25",
    );
    expect(screen.getByText("Showed correct substitution step.")).toBeVisible();
    expect(screen.getByText(/How to improve: explanationQuality actionable advice/)).toBeVisible();
  });

  it("strips legacy UUID evidence prefixes and renders delimited LaTeX via KaTeX in scorecard fields", () => {
    const legacyUuid = "51223c4e-9292-425b-ae40-304e6ebe798d";
    const { container } = render(
      <ScorecardDetails
        scorecard={{
          total: 90,
          feedback: "Verified codomain membership in \\(\\mathbb{Z}\\).",
          nextPracticeRecommendation: "Practice set images such as \\(f(A) = \\{2, 3, 4, 5, 6\\}\\).",
          generatedAt: 1,
          criteria: {
            accuracy: {
              category: "accuracy",
              score: 25,
              evidence: [
                "Final answer verified against the approved mathematical reference.",
                `${legacyUuid}_student: Computed \\(f(A) = \\{2, 3, 4, 5, 6\\}\\) inside \\(\\mathbb{Z}\\).`,
              ],
              reason: "Correctly computed \\(f(A) = \\{2, 3, 4, 5, 6\\}\\).",
              improvementAdvice: "None",
              confidence: "high",
              source: "hybrid",
            },
            logicalValidity: {
              category: "logicalValidity",
              score: 20,
              evidence: ["method_student: Checked each element of the domain."],
              reason: "Sound reasoning across \\(\\mathbb{Z}\\).",
              improvementAdvice: "State why each output lies in \\(\\mathbb{Z}\\).",
              confidence: "high",
              source: "ai",
            },
            methodSelection: {
              category: "methodSelection",
              score: 23,
              evidence: [],
              reason: "Applied direct evaluation.",
              improvementAdvice: "None",
              confidence: "high",
              source: "ai",
            },
            explanationQuality: {
              category: "explanationQuality",
              score: 22,
              evidence: [],
              reason: "Clear explanation.",
              improvementAdvice: "None",
              confidence: "high",
              source: "ai",
            },
          },
        }}
      />,
    );

    expect(container.textContent).not.toContain(legacyUuid);
    expect(container.textContent).not.toContain("_student:");
    expect(container.textContent).not.toContain("\\(");
    expect(container.textContent).not.toContain("\\)");
    expect(container.querySelectorAll(".katex").length).toBeGreaterThanOrEqual(7);
    expect(container.querySelectorAll("code")).toHaveLength(0);

    const visibleClone = container.cloneNode(true) as HTMLElement;
    visibleClone.querySelectorAll("annotation").forEach((node) => node.remove());
    expect(visibleClone.textContent).not.toContain("\\mathbb{Z}");
    expect(visibleClone.textContent).toContain("Final answer verified against the approved mathematical reference.");
    expect(visibleClone.textContent).toContain("Checked each element of the domain.");
  });
});
