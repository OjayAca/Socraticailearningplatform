/**
 * Frontend and migration types still used by the secure MINDGUIDE application.
 */

import type { Timestamp } from "firebase/firestore";
import type { AchievementId, NotificationEventType } from "@mindguide/contracts";

// ─── User Types ──────────────────────────────────────────────

/** Canonical roles accepted by schema-v4 application code. */
export type UserRole = "student" | "admin";

/** Supported math and prose reading scale options. */
export type MathTextSize = "normal" | "large";

/** Per-category live notification popup toggles stored in `users/{uid}.preferences.alertCategories`. */
export interface AlertCategoryPreferences {
  scorecardReady: boolean;
  sessionReviews: boolean;
  achievements: boolean;
}

/** Default per-category live alert popup settings. */
export const DEFAULT_ALERT_CATEGORIES: AlertCategoryPreferences = {
  scorecardReady: true,
  sessionReviews: true,
  achievements: true,
};

/**
 * Normalizes a persisted `alertCategories` preference map, defaulting missing
 * or non-boolean fields to `true`.
 *
 * @param value - Raw value read from Firestore.
 * @returns Normalized {@link AlertCategoryPreferences}.
 */
export function normalizeAlertCategoryPreferences(value: unknown): AlertCategoryPreferences {
  if (!value || typeof value !== "object") {
    return { ...DEFAULT_ALERT_CATEGORIES };
  }
  const candidate = value as Record<string, unknown>;
  return {
    scorecardReady:
      typeof candidate.scorecardReady === "boolean"
        ? candidate.scorecardReady
        : DEFAULT_ALERT_CATEGORIES.scorecardReady,
    sessionReviews:
      typeof candidate.sessionReviews === "boolean"
        ? candidate.sessionReviews
        : DEFAULT_ALERT_CATEGORIES.sessionReviews,
    achievements:
      typeof candidate.achievements === "boolean"
        ? candidate.achievements
        : DEFAULT_ALERT_CATEGORIES.achievements,
  };
}

/** Persisted user workspace, appearance, and notification preferences. */
export interface UserPreferences {
  liveAlertPopups: boolean;
  alertCategories: AlertCategoryPreferences;
  theme?: "light" | "dark" | "system";
  reducedMotion: boolean;
  mathTextSize: MathTextSize;
  mathKeyboardDefaultOpen: boolean;
  confirmBeforeLeavingSession: boolean;
}

/** Default user preferences applied when fields are unset in Firestore. */
export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  liveAlertPopups: true,
  alertCategories: { ...DEFAULT_ALERT_CATEGORIES },
  reducedMotion: false,
  mathTextSize: "normal",
  mathKeyboardDefaultOpen: false,
  confirmBeforeLeavingSession: true,
};

export type AvatarIconId =
  | "initials"
  | "sigma"
  | "pi"
  | "lambda"
  | "compass"
  | "network"
  | "sparkles"
  | "calculator";

export type AvatarColorId =
  | "indigo"
  | "emerald"
  | "amber"
  | "rose"
  | "sky"
  | "violet";

export interface UserAvatar {
  icon: AvatarIconId;
  color: AvatarColorId;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  emailVerified?: boolean;
  role: UserRole | null;
  bio?: string;
  avatar?: UserAvatar;
  photoDataUrl?: string | null;
  pinnedAchievements?: AchievementId[];
  createdAt: Timestamp;
  stats: UserStats;
  preferences: UserPreferences;
}

interface TopicPerformance {
  topic: Topic;
  subject: Subject;
  attemptsCount: number;
  averageScorecardTotal: number;
  lastDifficulty: MindGuideDifficulty;
  lastErrorTypes: string[];
  consecutiveStrongSessions: number;
  consecutiveWeakSessions: number;
}

export interface UserStats {
  sessionsCompleted: number;
  averageCTScore: number;
  currentStreak: number;
  lastSessionDate: Timestamp | null;
  topicPerformance: TopicPerformance[];
}

import { SUBJECT_TOPICS } from "../data/validated-curriculum";
export { SUBJECT_TOPICS };

type Subject = keyof typeof SUBJECT_TOPICS;
export type Topic = (typeof SUBJECT_TOPICS)[Subject][number];
export type MindGuideDifficulty = "Basic" | "Intermediate" | "Advanced";

interface MindGuideSocraticPrompts {
  problem_understanding: string;
  method_selection: string;
  formula_theorem_justification: string;
  guided_computation_or_reasoning: string;
  error_diagnosis: string;
  progressive_unlock: string;
  scorecard: string;
}

export interface MindGuideProblem {
  id: string;
  subject: Subject;
  topic: Topic;
  difficulty: MindGuideDifficulty;
  problemText: string;
  expectedConcepts: string[];
  requiredFormula?: string;
  requiredTheorem?: string;
  socraticPrompts: MindGuideSocraticPrompts;
  solutionSteps: string[];
  finalAnswer: string;
  interpretation: string;
}

type NotificationDocumentId =
  `${NotificationEventType}__${string}__${string}`;

export interface AppNotification {
  id: NotificationDocumentId;
  eventType: NotificationEventType;
  senderId: string;
  recipientId: string;
  sessionId?: string;
  announcementId?: string;
  achievementId?: AchievementId;
  title: string;
  message: string;
  read: boolean;
  actionUrl?: string;
  createdAt: Timestamp;
  userId?: string;
}
