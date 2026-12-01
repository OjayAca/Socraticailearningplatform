/** Account, theme, and notification settings. */

import { useState } from "react";
import {
  Bell,
  CheckCircle2,
  Loader2,
  Moon,
  Shield,
  SlidersHorizontal,
  Sun,
} from "lucide-react";
import {
  useAuthStore,
  type WorkspaceAppearancePreferencesUpdate,
} from "@/stores/auth-store";
import { useTheme } from "next-themes";
import { useNotificationStore } from "@/stores/notification-store";
import {
  DEFAULT_ALERT_CATEGORIES,
  DEFAULT_USER_PREFERENCES,
  type AlertCategoryPreferences,
  type MathTextSize,
} from "@/types";
import { Alert } from "../ui/alert";

interface ToggleSwitchRowProps {
  title: string;
  description: string;
  ariaLabel: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  compact?: boolean;
  hasBottomBorder?: boolean;
}

/**
 * Reusable accessible toggle switch row for settings cards.
 *
 * @param props - Toggle label, description, checked state, and change handler.
 * @returns A labeled preference row with a styled toggle switch.
 */
function ToggleSwitchRow({
  title,
  description,
  ariaLabel,
  checked,
  disabled = false,
  onChange,
  compact = false,
  hasBottomBorder = false,
}: ToggleSwitchRowProps) {
  return (
    <div
      className={`flex items-start justify-between gap-6 ${
        hasBottomBorder
          ? "border-b border-slate-100 pb-4 dark:border-slate-800"
          : ""
      }`}
    >
      <div>
        <h4
          className={`font-semibold text-slate-800 dark:text-slate-200 ${
            compact ? "text-sm" : ""
          }`}
        >
          {title}
        </h4>
        <p
          className={`mt-1 text-slate-500 dark:text-slate-400 ${
            compact ? "text-xs" : "text-sm"
          }`}
        >
          {description}
        </p>
      </div>
      <label className="relative inline-flex min-h-11 shrink-0 cursor-pointer items-center">
        <input
          type="checkbox"
          className="sr-only peer"
          checked={checked}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
          aria-label={ariaLabel}
        />
        <div className="h-6 w-11 rounded-full bg-slate-200 peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-500 peer-disabled:opacity-50 after:absolute after:left-[2px] after:top-1/2 after:h-5 after:w-5 after:-translate-y-1/2 after:rounded-full after:border after:border-slate-300 after:bg-white after:transition-all after:content-[''] peer-checked:bg-indigo-600 peer-checked:after:translate-x-full peer-checked:after:border-white dark:bg-slate-700"></div>
      </label>
    </div>
  );
}

const ALERT_CATEGORY_ITEMS: ReadonlyArray<{
  key: keyof AlertCategoryPreferences;
  title: string;
  description: string;
  ariaLabel: string;
}> = [
  {
    key: "scorecardReady",
    title: "Scorecard Ready",
    description: "Notify when a critical-thinking scorecard finishes generating.",
    ariaLabel: "Live alerts for scorecard ready",
  },
  {
    key: "sessionReviews",
    title: "Session Reviews",
    description: "Notify when an administrator reviews or returns a session.",
    ariaLabel: "Live alerts for session reviews",
  },
  {
    key: "achievements",
    title: "Achievements",
    description: "Notify when you unlock a new learning milestone badge.",
    ariaLabel: "Live alerts for achievements",
  },
];

export function SettingsContent() {
  const {
    firebaseUser,
    userProfile,
    resetPassword,
    clearError,
    updateUserPreferences,
    isPreferencesSaving = false,
  } = useAuthStore();
  const { resolvedTheme, setTheme } = useTheme();
  const {
    liveAlertPopups,
    alertCategories = DEFAULT_ALERT_CATEGORIES,
    isPreferenceLoading,
    isPreferenceSaving,
    preferenceError,
    setLiveAlertPopups,
    setAlertCategory,
  } = useNotificationStore();
  const [resetSent, setResetSent] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  const preferences = {
    ...DEFAULT_USER_PREFERENCES,
    ...userProfile?.preferences,
  };
  const isWorkspacePreferenceDisabled =
    !firebaseUser?.uid || isPreferencesSaving || typeof updateUserPreferences !== "function";

  async function handleResetPassword() {
    clearError();
    setResetError(null);
    if (!userProfile?.email) {
      setResetError("Your profile does not contain an email address.");
      return;
    }
    setIsSending(true);
    try {
      await resetPassword(userProfile.email);
      setResetSent(true);
    } catch (caughtError) {
      setResetError(
        caughtError instanceof Error
          ? caughtError.message
          : "The password reset email could not be sent. Try again."
      );
    } finally {
      setIsSending(false);
    }
  }

  async function handleLiveAlertsChange(enabled: boolean) {
    if (!firebaseUser?.uid) return;
    try {
      await setLiveAlertPopups(firebaseUser.uid, enabled);
    } catch {
      // The store retains a visible, actionable preference error.
    }
  }

  async function handleAlertCategoryChange(
    category: keyof AlertCategoryPreferences,
    enabled: boolean
  ) {
    if (!firebaseUser?.uid || typeof setAlertCategory !== "function") return;
    try {
      await setAlertCategory(firebaseUser.uid, category, enabled);
    } catch {
      // The store retains a visible, actionable preference error.
    }
  }

  async function handleWorkspacePreferenceChange(
    updates: WorkspaceAppearancePreferencesUpdate
  ) {
    if (!firebaseUser?.uid || typeof updateUserPreferences !== "function") return;
    setWorkspaceError(null);
    try {
      await updateUserPreferences(updates);
    } catch (caughtError) {
      setWorkspaceError(
        caughtError instanceof Error
          ? caughtError.message
          : "Your workspace preference could not be saved. Try again."
      );
    }
  }

  return (
    <div className="max-w-4xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500 motion-reduce:animate-none">
      <div>
        <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">Settings</h2>
        <p className="text-slate-500 dark:text-slate-400 mt-2">Manage your account preferences and configurations.</p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Appearance Settings */}
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm p-5 sm:p-8 space-y-6">
          <div className="flex items-center gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="w-10 h-10 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 rounded-xl flex items-center justify-center">
              <Sun aria-hidden="true" className="w-5 h-5" />
            </div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">Appearance</h3>
          </div>
          <div className="space-y-6">
            <div className="space-y-3">
              <p className="text-sm text-slate-500 dark:text-slate-400">Select your preferred platform theme.</p>
              <div className="flex gap-4">
                <button
                  type="button"
                  aria-pressed={resolvedTheme === "light"}
                  onClick={() => setTheme("light")}
                  className={`flex min-h-11 flex-1 flex-col items-center gap-2 rounded-2xl border-2 py-4 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                    resolvedTheme === "light" ? "border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-900/50 dark:text-indigo-300" : "border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-600"
                  }`}
                >
                  <Sun aria-hidden="true" className="w-6 h-6" />
                  <span className="font-semibold text-sm">Light Mode</span>
                </button>
                <button
                  type="button"
                  aria-pressed={resolvedTheme === "dark"}
                  onClick={() => setTheme("dark")}
                  className={`flex min-h-11 flex-1 flex-col items-center gap-2 rounded-2xl border-2 py-4 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                    resolvedTheme === "dark" ? "border-slate-800 bg-slate-900 text-white dark:border-slate-500 dark:bg-slate-800" : "border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-600"
                  }`}
                >
                  <Moon aria-hidden="true" className="w-6 h-6" />
                  <span className="font-semibold text-sm">Dark Mode</span>
                </button>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-5 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h4 className="font-semibold text-slate-800 dark:text-slate-200">Math &amp; Text Size</h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Adjust KaTeX equation and reading scale across the workspace.
                  </p>
                </div>
                <div
                  role="group"
                  aria-label="Math and text size"
                  className="inline-flex shrink-0 rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-800"
                >
                  {(["normal", "large"] as const satisfies ReadonlyArray<MathTextSize>).map((size) => {
                    const isSelected = preferences.mathTextSize === size;
                    return (
                      <button
                        key={size}
                        type="button"
                        aria-pressed={isSelected}
                        disabled={isWorkspacePreferenceDisabled}
                        onClick={() => void handleWorkspacePreferenceChange({ mathTextSize: size })}
                        className={`min-h-9 rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50 ${
                          isSelected
                            ? "bg-white text-indigo-700 shadow-sm dark:bg-slate-900 dark:text-indigo-300"
                            : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                        }`}
                      >
                        {size === "normal" ? "Normal" : "Large"}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-5 dark:border-slate-800">
              <ToggleSwitchRow
                title="Reduced motion"
                description="Disable UI animations and transitions for easier viewing."
                ariaLabel="Enable reduced motion"
                checked={preferences.reducedMotion}
                disabled={isWorkspacePreferenceDisabled}
                onChange={(checked) =>
                  void handleWorkspacePreferenceChange({ reducedMotion: checked })
                }
              />
            </div>
          </div>
        </div>

        {/* Account Security */}
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm p-5 sm:p-8 space-y-6">
          <div className="flex items-center gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="w-10 h-10 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 rounded-xl flex items-center justify-center">
              <Shield aria-hidden="true" className="w-5 h-5" />
            </div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">Account Security</h3>
          </div>
          <div className="space-y-4">
            <div>
              <label className="text-sm font-bold text-slate-700 dark:text-slate-300">Account Email</label>
              <p className="text-slate-500 dark:text-slate-400 text-sm mt-1">{userProfile?.email}</p>
            </div>
            <div>
              <label className="text-sm font-bold text-slate-700 dark:text-slate-300 block mb-2">Password Reset</label>
              <button
                type="button"
                onClick={handleResetPassword}
                disabled={isSending || resetSent}
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 py-3 font-semibold text-slate-700 transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                {isSending ? (
                  <Loader2 aria-hidden="true" className="w-4 h-4 animate-spin" />
                ) : resetSent ? (
                  <>
                    <CheckCircle2 aria-hidden="true" className="w-4 h-4 text-emerald-600 dark:text-emerald-400" /> Reset Link Sent
                  </>
                ) : (
                  "Send Reset Email"
                )}
              </button>
              <p className="text-xs text-slate-400 mt-2 text-center">
                We'll send a secure link to your email to reset your password.
              </p>
              {resetError && (
                <Alert tone="error" className="mt-3 text-xs">
                  {resetError}
                </Alert>
              )}
            </div>
          </div>
        </div>

        {/* Learning Workspace Preferences */}
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm p-5 sm:p-8 space-y-6 lg:col-span-2">
          <div className="flex items-center gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="w-10 h-10 bg-violet-50 dark:bg-violet-900/30 text-violet-600 dark:text-violet-400 rounded-xl flex items-center justify-center">
              <SlidersHorizontal aria-hidden="true" className="w-5 h-5" />
            </div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">Learning Workspace</h3>
          </div>
          <div className="space-y-4">
            <ToggleSwitchRow
              title="Math keyboard default"
              description="Open the MathLive equation toolbar automatically instead of keeping it collapsed until clicked."
              ariaLabel="Open math keyboard by default"
              checked={preferences.mathKeyboardDefaultOpen}
              disabled={isWorkspacePreferenceDisabled}
              hasBottomBorder
              onChange={(checked) =>
                void handleWorkspacePreferenceChange({ mathKeyboardDefaultOpen: checked })
              }
            />
            <ToggleSwitchRow
              title="Confirm before leaving session"
              description="Show a confirmation prompt before navigating away from an active Socratic reasoning stage."
              ariaLabel="Confirm before leaving active session"
              checked={preferences.confirmBeforeLeavingSession}
              disabled={isWorkspacePreferenceDisabled}
              onChange={(checked) =>
                void handleWorkspacePreferenceChange({ confirmBeforeLeavingSession: checked })
              }
            />
            {isPreferencesSaving && (
              <p role="status" className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <Loader2 aria-hidden="true" className="w-4 h-4 animate-spin" />
                Saving workspace preferences…
              </p>
            )}
            {workspaceError && (
              <Alert tone="error" className="text-xs">
                {workspaceError}
              </Alert>
            )}
          </div>
        </div>

        {/* Notification popup preference */}
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm p-5 sm:p-8 space-y-6 lg:col-span-2">
          <div className="flex items-center gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="w-10 h-10 bg-orange-50 dark:bg-orange-900/30 text-orange-600 dark:text-orange-400 rounded-xl flex items-center justify-center">
              <Bell className="w-5 h-5" />
            </div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">Notifications</h3>
          </div>
          <div className="space-y-4">
            <ToggleSwitchRow
              title="Live alert popups"
              description="Show a toast when a new submission or review arrives. Every update remains available in the notification center even when popups are off."
              ariaLabel="Enable live alert popups"
              checked={liveAlertPopups}
              disabled={!firebaseUser?.uid || isPreferenceLoading || isPreferenceSaving}
              hasBottomBorder
              onChange={(checked) => void handleLiveAlertsChange(checked)}
            />
            {liveAlertPopups && (
              <div className="ml-2 space-y-3 border-l-2 border-slate-100 pl-4 dark:border-slate-800 sm:ml-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Alert categories
                </p>
                {ALERT_CATEGORY_ITEMS.map((item) => (
                  <ToggleSwitchRow
                    key={item.key}
                    compact
                    title={item.title}
                    description={item.description}
                    ariaLabel={item.ariaLabel}
                    checked={alertCategories[item.key]}
                    disabled={
                      !firebaseUser?.uid ||
                      isPreferenceLoading ||
                      isPreferenceSaving ||
                      typeof setAlertCategory !== "function"
                    }
                    onChange={(checked) =>
                      void handleAlertCategoryChange(item.key, checked)
                    }
                  />
                ))}
              </div>
            )}
            {(isPreferenceLoading || isPreferenceSaving) && (
              <p role="status" className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <Loader2 aria-hidden="true" className="w-4 h-4 animate-spin" />
                {isPreferenceLoading ? "Loading saved preference…" : "Saving preference…"}
              </p>
            )}
            {preferenceError && (
              <Alert tone="error" className="text-xs">
                {preferenceError}
              </Alert>
            )}
          </div>
        </div>

      </div>

    </div>
  );
}
