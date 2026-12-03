/** Profile details, identity customization, and learner insights. */

import { useEffect, useId, useRef, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  FileText,
  KeyRound,
  Loader2,
  Mail,
  Pencil,
  Pin,
  Shield,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  User,
  X,
} from "lucide-react";
import { motion } from "motion/react";
import { Link, useLocation } from "react-router";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { prepareProfilePhotoDataUrl } from "@/lib/media/profile-photo";
import { getCurrentConsentNotice } from "@/lib/secure-api";
import { resolveStoredStreak } from "@/lib/learning/session-state";
import { isAdminRole, useAuthStore } from "@/stores/auth-store";
import type { UserAvatar, UserStats } from "@/types";
import {
  DIAGNOSIS_CATEGORY_LABELS,
  type AchievementAward,
  type AchievementId,
  type AdaptiveRecommendation,
  type GetCurrentConsentNoticeResponse,
  type PersistentMisconceptionRecord,
} from "@mindguide/contracts";
import { ACHIEVEMENT_CATALOG } from "../achievement-catalog";
import { AchievementGrid } from "../AchievementGrid";
import { UserAvatarBadge } from "../UserAvatarBadge";
import {
  AVATAR_COLOR_OPTIONS,
  AVATAR_ICON_OPTIONS,
  DEFAULT_USER_AVATAR,
} from "../user-avatar-options";
import { Alert } from "../ui/alert";

function formatTopicTitle(topicKey: string): string {
  return topicKey
    .split(/[_-]+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(" ");
}

function toDateValue(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === "number" || typeof value === "string") {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (typeof value === "object") {
    const maybeTimestamp = value as { toDate?: () => Date; seconds?: number };
    if (typeof maybeTimestamp.toDate === "function") {
      const parsed = maybeTimestamp.toDate();
      return Number.isNaN(parsed.getTime()) ? null : parsed;
    }
    if (typeof maybeTimestamp.seconds === "number") {
      const parsed = new Date(maybeTimestamp.seconds * 1000);
      return Number.isNaN(parsed.getTime()) ? null : parsed;
    }
  }
  return null;
}

function formatMonthYear(value: unknown): string | null {
  const date = toDateValue(value);
  if (!date) return null;
  return date.toLocaleDateString(undefined, { month: "short", year: "numeric" });
}

function formatShortDate(value: unknown): string | null {
  const date = toDateValue(value);
  if (!date) return null;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function resolveSignInMethodLabel(
  providerData?: ReadonlyArray<{ providerId?: string | null }>,
): string {
  const hasGoogle = providerData?.some((entry) => entry?.providerId === "google.com");
  return hasGoogle ? "Google" : "Email & Password";
}

export function ProfileContent() {
  const { hash } = useLocation();
  const {
    userProfile,
    firebaseUser,
    sendVerification,
    refreshVerification,
    updateDisplayName,
    updateProfileDetails,
    isNameSaving,
    isProfileSaving = false,
    error,
    clearError,
  } = useAuthStore();

  const photoInputId = useId();
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const saveSuccessTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [verificationBusy, setVerificationBusy] = useState(false);
  const [verificationMessage, setVerificationMessage] = useState("");
  const [isEditing, setIsEditing] = useState(false);
  const [newName, setNewName] = useState(userProfile?.displayName || "");
  const [isSaving, setIsSaving] = useState(false);

  const [isEditingBio, setIsEditingBio] = useState(false);
  const [bioDraft, setBioDraft] = useState(userProfile?.bio ?? "");

  const [isEditingAvatar, setIsEditingAvatar] = useState(false);
  const [avatarDraft, setAvatarDraft] = useState<UserAvatar>(
    userProfile?.avatar ?? DEFAULT_USER_AVATAR,
  );
  const [photoDraft, setPhotoDraft] = useState<string | null>(userProfile?.photoDataUrl ?? null);
  const [isProcessingPhoto, setIsProcessingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [learningStats, setLearningStats] = useState<UserStats | null>(null);
  const [achievements, setAchievements] = useState<Partial<Record<AchievementId, AchievementAward>>>({});
  const [topicRecommendations, setTopicRecommendations] = useState<Record<string, AdaptiveRecommendation>>({});
  const [misconceptionProfile, setMisconceptionProfile] = useState<
    Record<string, PersistentMisconceptionRecord>
  >({});

  const [consentNotice, setConsentNotice] = useState<GetCurrentConsentNoticeResponse | null>(null);
  const [consentAcknowledgedAt, setConsentAcknowledgedAt] = useState<unknown>(null);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [policyOpen, setPolicyOpen] = useState(false);

  const displayName = userProfile?.displayName || "User";
  const isAdministrator = isAdminRole(userProfile?.role);
  const canUpdateProfileDetails = typeof updateProfileDetails === "function";
  const isEmailVerified = Boolean(firebaseUser?.emailVerified || userProfile?.emailVerified);
  const memberSince = formatMonthYear(userProfile?.createdAt);
  const signInMethod = firebaseUser ? resolveSignInMethodLabel(firebaseUser.providerData) : null;
  const savedAvatar = userProfile?.avatar ?? DEFAULT_USER_AVATAR;
  const savedPhotoDataUrl = userProfile?.photoDataUrl ?? null;
  const pinnedIds = (userProfile?.pinnedAchievements ?? []).filter((id) =>
    Boolean(achievements[id]),
  );
  const pinnedCatalogItems = pinnedIds
    .map((id) => ACHIEVEMENT_CATALOG.find((item) => item.id === id))
    .filter((item): item is (typeof ACHIEVEMENT_CATALOG)[number] => Boolean(item));

  useEffect(() => {
    if (!db || !userProfile?.uid || isAdministrator) return;
    let active = true;
    getDoc(doc(db, "learning_progress", userProfile.uid))
      .then((snapshot) => {
        if (!active || !snapshot.exists()) return;
        const progress = snapshot.data();
        setAchievements(progress.achievements ?? {});
        setTopicRecommendations((progress.topicRecommendations ?? {}) as Record<string, AdaptiveRecommendation>);
        setMisconceptionProfile(
          (progress.misconceptionProfile ?? {}) as Record<string, PersistentMisconceptionRecord>,
        );
        const completed = Number(progress.sessionsCompleted ?? 0);
        setLearningStats({
          sessionsCompleted: completed,
          averageCTScore: Number(
            progress.averageCTScore ??
              (completed ? Math.round(Number(progress.scoreTotal ?? 0) / completed) : 0),
          ),
          currentStreak: resolveStoredStreak(
            Number(progress.currentStreak ?? 0),
            progress.lastSessionDate,
            progress.lastSessionAt,
          ),
          lastSessionDate: progress.lastSessionAt ?? null,
          topicPerformance: [],
        });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [isAdministrator, userProfile?.uid]);

  useEffect(() => {
    if (!db || !userProfile?.uid || isAdministrator) return;
    if (typeof getCurrentConsentNotice !== "function") return;
    const database = db;
    const uid = userProfile.uid;
    let active = true;

    getCurrentConsentNotice()
      .then(async (notice) => {
        if (!active || !notice?.version) return;
        setConsentNotice(notice);
        try {
          const consentSnap = await getDoc(doc(database, "users", uid, "consents", notice.version));
          if (!active) return;
          if (consentSnap.exists()) {
            setConsentAccepted(true);
            setConsentAcknowledgedAt(consentSnap.data()?.acknowledgedAt ?? null);
          } else {
            setConsentAccepted(false);
            setConsentAcknowledgedAt(null);
          }
        } catch {
          // Non-fatal: keep notice summary available even if consent read fails.
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [isAdministrator, userProfile?.uid]);

  useEffect(() => {
    if (hash !== "#achievements") return;
    document.getElementById("achievements")?.scrollIntoView({
      behavior: "auto",
      block: "start",
    });
  }, [hash]);

  useEffect(() => {
    return () => {
      if (saveSuccessTimeoutRef.current) {
        clearTimeout(saveSuccessTimeoutRef.current);
      }
    };
  }, []);

  const stats = learningStats ?? userProfile?.stats;

  function triggerSaveSuccess() {
    if (saveSuccessTimeoutRef.current) {
      clearTimeout(saveSuccessTimeoutRef.current);
    }
    setSaveSuccess(true);
    saveSuccessTimeoutRef.current = setTimeout(() => {
      saveSuccessTimeoutRef.current = null;
      setSaveSuccess(false);
    }, 3000);
  }

  async function handleSaveName(e: React.FormEvent) {
    e.preventDefault();
    clearError();
    setSaveError(null);
    if (!newName.trim() || newName.trim() === userProfile?.displayName) {
      setIsEditing(false);
      return;
    }

    if (isSaving || isNameSaving) return;
    setIsSaving(true);
    setIsEditing(false);
    try {
      await updateDisplayName(newName.trim());
      triggerSaveSuccess();
      setIsEditing(false);
    } catch (caughtError) {
      setIsEditing(true);
      setSaveError(
        caughtError instanceof Error
          ? caughtError.message
          : "Your display name could not be updated. Try again.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function handleSaveBio(e: React.FormEvent) {
    e.preventDefault();
    if (!canUpdateProfileDetails || isProfileSaving) return;
    clearError();
    setSaveError(null);
    const normalized = bioDraft.replace(/[\r\n]+/g, " ").trim();
    if (normalized === (userProfile?.bio ?? "")) {
      setIsEditingBio(false);
      return;
    }

    try {
      await updateProfileDetails({ bio: normalized });
      setIsEditingBio(false);
      triggerSaveSuccess();
    } catch (caughtError) {
      setSaveError(
        caughtError instanceof Error
          ? caughtError.message
          : "Your bio could not be updated. Try again.",
      );
    }
  }

  async function handlePhotoSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setPhotoError(null);
    setIsProcessingPhoto(true);
    try {
      const dataUrl = await prepareProfilePhotoDataUrl(file);
      setPhotoDraft(dataUrl);
    } catch (caughtError) {
      setPhotoError(
        caughtError instanceof Error
          ? caughtError.message
          : "The selected image could not be processed. Try another photo.",
      );
    } finally {
      setIsProcessingPhoto(false);
    }
  }

  async function handleSaveAvatar() {
    if (!canUpdateProfileDetails || isProfileSaving || isProcessingPhoto) return;
    clearError();
    setSaveError(null);
    setPhotoError(null);

    try {
      await updateProfileDetails({
        avatar: avatarDraft,
        photoDataUrl: photoDraft,
      });
      setIsEditingAvatar(false);
      triggerSaveSuccess();
    } catch (caughtError) {
      setSaveError(
        caughtError instanceof Error
          ? caughtError.message
          : "Your avatar could not be updated. Try again.",
      );
    }
  }

  async function handleTogglePin(achievementId: AchievementId) {
    if (!canUpdateProfileDetails || isProfileSaving || !achievements[achievementId]) return;
    clearError();
    setSaveError(null);
    const current = userProfile?.pinnedAchievements ?? [];
    const next = current.includes(achievementId)
      ? current.filter((id) => id !== achievementId)
      : [...current, achievementId].slice(0, 3);

    try {
      await updateProfileDetails({ pinnedAchievements: next });
      triggerSaveSuccess();
    } catch (caughtError) {
      setSaveError(
        caughtError instanceof Error
          ? caughtError.message
          : "Your pinned achievements could not be updated. Try again.",
      );
    }
  }

  async function verifyEmail(refresh: boolean) {
    setVerificationBusy(true);
    setVerificationMessage("");
    try {
      if (refresh) {
        const verified = await refreshVerification();
        setVerificationMessage(
          verified
            ? "Email verified. You can return to task selection."
            : "Your email is still unverified. Open the verification link, then check again.",
        );
      } else {
        await sendVerification();
        setVerificationMessage(
          "Verification email sent. Open its link, then select Check verification.",
        );
      }
    } catch (caughtError) {
      setVerificationMessage(
        caughtError instanceof Error
          ? caughtError.message
          : "Verification could not be completed. Try again.",
      );
    } finally {
      setVerificationBusy(false);
    }
  }

  const misconceptionEntries = Object.entries(misconceptionProfile);
  const activeFocusAreas = misconceptionEntries
    .filter(([, record]) => record.status === "confirmed" || record.status === "tentative")
    .sort(([, a], [, b]) => {
      if (a.status !== b.status) return a.status === "confirmed" ? -1 : 1;
      return (b.lastSeenAt ?? 0) - (a.lastSeenAt ?? 0);
    });
  const resolvedFocusAreas = misconceptionEntries
    .filter(([, record]) => record.status === "resolved")
    .sort(([, a], [, b]) => (b.lastResolvedAt ?? 0) - (a.lastResolvedAt ?? 0));

  const prefersReducedMotion =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const previewAvatar = isEditingAvatar ? avatarDraft : savedAvatar;
  const previewPhoto = isEditingAvatar ? photoDraft : savedPhotoDataUrl;

  return (
    <div className="max-w-4xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500 motion-reduce:animate-none">
      {/* Hero Profile Card */}
      <div className="relative overflow-hidden rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8 dark:border-slate-800 dark:bg-slate-900">
        <div className="absolute top-0 left-0 h-32 w-full bg-gradient-to-r from-indigo-500 to-purple-500 opacity-10 dark:opacity-20" />

        <div className="relative z-10 flex flex-col items-center gap-6 md:flex-row md:items-start">
          <div className="flex shrink-0 flex-col items-center gap-2.5">
            <UserAvatarBadge
              size="lg"
              displayName={displayName}
              avatar={previewAvatar}
              photoDataUrl={previewPhoto}
              className="border-4 border-white shadow-xl dark:border-slate-900"
            />
            {canUpdateProfileDetails && (
              <button
                type="button"
                disabled={isProfileSaving}
                onClick={() => {
                  setAvatarDraft(savedAvatar);
                  setPhotoDraft(savedPhotoDataUrl);
                  setPhotoError(null);
                  setIsEditingAvatar((prev) => !prev);
                }}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <Camera aria-hidden="true" className="h-3.5 w-3.5 text-indigo-500" />
                <span>{isEditingAvatar ? "Close Avatar" : "Edit Avatar"}</span>
              </button>
            )}
          </div>

          <div className="min-w-0 w-full flex-1 text-center md:text-left">
            {isEditing ? (
              <form onSubmit={handleSaveName} className="flex flex-col items-center gap-3 md:flex-row">
                <input
                  type="text"
                  aria-label="Full name"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  maxLength={100}
                  className="min-h-11 w-full min-w-0 max-w-xs flex-1 rounded-xl border-2 border-indigo-200 bg-transparent px-4 py-2 text-base font-bold focus:border-indigo-600 focus:outline-none sm:text-xl dark:border-indigo-800 dark:text-white dark:focus:border-indigo-400"
                  autoFocus
                />
                <div className="flex shrink-0 gap-2">
                  <button
                    type="submit"
                    disabled={isSaving || !newName.trim()}
                    className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-indigo-600 px-6 py-2 font-medium text-white transition hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50"
                  >
                    {isSaving ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : "Save"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEditing(false)}
                    className="inline-flex min-h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-xl bg-slate-100 px-6 py-2 font-medium text-slate-700 transition hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <div className="flex min-w-0 flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div className="flex min-w-0 flex-col gap-3 md:flex-row md:items-center">
                  <h2 className="min-w-0 [overflow-wrap:anywhere] text-2xl font-bold text-slate-900 sm:text-3xl dark:text-white">
                    {displayName}
                  </h2>
                  <button
                    type="button"
                    disabled={isSaving || isNameSaving}
                    onClick={() => {
                      setNewName(displayName);
                      setSaveError(null);
                      setIsEditing(true);
                    }}
                    className="inline-flex min-h-11 shrink-0 items-center self-center whitespace-nowrap rounded-full bg-indigo-50 px-4 py-2 text-sm font-medium text-indigo-600 transition-colors hover:text-indigo-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50 md:self-auto dark:bg-indigo-950/50 dark:text-indigo-400 dark:hover:text-indigo-300"
                  >
                    {isSaving || isNameSaving ? "Saving name…" : "Edit Name"}
                  </button>
                </div>

                <Link
                  to={isAdministrator ? "/admin/settings" : "/student/settings"}
                  className="inline-flex min-h-10 items-center justify-center gap-1.5 self-center rounded-full border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 md:self-auto dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <span>Preferences &amp; Security</span>
                  <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                </Link>
              </div>
            )}

            {/* Bio / Learning Focus */}
            <div className="mt-3">
              {isEditingBio ? (
                <form onSubmit={handleSaveBio} className="space-y-2">
                  <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
                    <input
                      type="text"
                      aria-label="Short bio"
                      placeholder="e.g., Strengthening Discrete Math proofs and probability"
                      value={bioDraft}
                      onChange={(e) => setBioDraft(e.target.value)}
                      maxLength={160}
                      className="min-h-10 flex-1 rounded-xl border border-indigo-200 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none dark:border-indigo-800 dark:bg-slate-950 dark:text-white dark:focus:border-indigo-400"
                      autoFocus
                    />
                    <div className="flex shrink-0 justify-center gap-2">
                      <button
                        type="submit"
                        disabled={isProfileSaving}
                        className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50"
                      >
                        {isProfileSaving ? (
                          <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          "Save Bio"
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={isProfileSaving}
                        onClick={() => {
                          setBioDraft(userProfile?.bio ?? "");
                          setIsEditingBio(false);
                        }}
                        className="inline-flex min-h-10 items-center justify-center rounded-xl bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {bioDraft.trim().length}/160 characters · Leave blank to clear
                  </p>
                </form>
              ) : (
                <div className="flex flex-wrap items-center justify-center gap-2 md:justify-start">
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    {userProfile?.bio ? (
                      userProfile.bio
                    ) : (
                      <span className="italic text-slate-400 dark:text-slate-500">
                        Add a short bio or learning focus…
                      </span>
                    )}
                  </p>
                  {canUpdateProfileDetails && (
                    <button
                      type="button"
                      disabled={isProfileSaving}
                      onClick={() => {
                        setBioDraft(userProfile?.bio ?? "");
                        setSaveError(null);
                        setIsEditingBio(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold text-indigo-600 transition hover:bg-indigo-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50 dark:text-indigo-400 dark:hover:bg-indigo-950/50"
                    >
                      <Pencil aria-hidden="true" className="h-3 w-3" />
                      <span>Edit Bio</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Identity & Metadata Badges */}
            <div className="mt-4 flex flex-wrap justify-center gap-2.5 text-xs sm:text-sm font-medium text-slate-600 md:justify-start dark:text-slate-300">
              <div className="flex max-w-full min-w-0 items-center gap-1.5 rounded-lg border border-slate-100 bg-slate-50 px-3 py-1.5 dark:border-slate-800 dark:bg-slate-800/50">
                <Mail aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-400" />
                <span className="truncate">{userProfile?.email}</span>
                {isEmailVerified && (
                  <span className="ml-1 inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                    <CheckCircle2 aria-hidden="true" className="h-3 w-3" />
                    Verified
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 rounded-lg border border-emerald-100 bg-emerald-50 px-3 py-1.5 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-400">
                <Shield aria-hidden="true" className="h-4 w-4 text-emerald-500" />
                <span className="capitalize">{userProfile?.role || "Pending Role"}</span>
              </div>

              {signInMethod && (
                <div className="flex items-center gap-1.5 rounded-lg border border-slate-100 bg-slate-50 px-3 py-1.5 dark:border-slate-800 dark:bg-slate-800/50">
                  <KeyRound aria-hidden="true" className="h-3.5 w-3.5 text-slate-400" />
                  <span>Signed in via {signInMethod}</span>
                </div>
              )}

              {memberSince && (
                <div className="flex items-center gap-1.5 rounded-lg border border-slate-100 bg-slate-50 px-3 py-1.5 dark:border-slate-800 dark:bg-slate-800/50">
                  <span>Member since {memberSince}</span>
                </div>
              )}
            </div>

            {/* Pinned Achievements Showcase */}
            {!isAdministrator && pinnedCatalogItems.length > 0 && (
              <div
                aria-label="Pinned achievements"
                className="mt-4 flex flex-wrap items-center justify-center gap-2 md:justify-start"
              >
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <Pin aria-hidden="true" className="h-3 w-3" />
                  Pinned:
                </span>
                {pinnedCatalogItems.map(({ id, title, Icon }) => (
                  <span
                    key={id}
                    className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
                  >
                    <Icon aria-hidden="true" className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                    {title}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Avatar & Photo Editor Drawer */}
        {isEditingAvatar && (
          <div className="relative z-10 mt-6 rounded-2xl border border-slate-200 bg-slate-50/80 p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
              <div className="space-y-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Profile Picture &amp; Avatar
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Upload a square-cropped photo (PNG, JPG, or WEBP up to 5 MB) or choose a STEM badge.
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    ref={photoInputRef}
                    id={photoInputId}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    aria-label="Upload profile photo"
                    onChange={(e) => void handlePhotoSelected(e)}
                    className="sr-only"
                  />
                  <button
                    type="button"
                    disabled={isProcessingPhoto || isProfileSaving}
                    onClick={() => photoInputRef.current?.click()}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3.5 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300 dark:hover:bg-indigo-950/40"
                  >
                    {isProcessingPhoto ? (
                      <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Camera aria-hidden="true" className="h-3.5 w-3.5" />
                    )}
                    <span>{isProcessingPhoto ? "Processing…" : "Upload Photo"}</span>
                  </button>

                  {photoDraft && (
                    <button
                      type="button"
                      disabled={isProcessingPhoto || isProfileSaving}
                      onClick={() => {
                        setPhotoDraft(null);
                        setPhotoError(null);
                      }}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3.5 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 disabled:opacity-50 dark:border-rose-900/60 dark:bg-slate-900 dark:text-rose-300 dark:hover:bg-rose-950/30"
                    >
                      <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>Remove Photo</span>
                    </button>
                  )}
                </div>
                {photoDraft && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Custom photo active. Remove photo to display your selected STEM icon instead.
                  </p>
                )}
                {photoError && (
                  <Alert tone="error" className="mt-2 text-xs">
                    {photoError}
                  </Alert>
                )}
              </div>

              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  disabled={isProcessingPhoto || isProfileSaving}
                  onClick={() => void handleSaveAvatar()}
                  className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50"
                >
                  {isProfileSaving ? (
                    <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    "Save Avatar"
                  )}
                </button>
                <button
                  type="button"
                  disabled={isProfileSaving}
                  onClick={() => {
                    setAvatarDraft(savedAvatar);
                    setPhotoDraft(savedPhotoDataUrl);
                    setPhotoError(null);
                    setIsEditingAvatar(false);
                  }}
                  className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
              </div>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <p className="mb-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Preset Icon
                </p>
                <div className="flex flex-wrap gap-2">
                  {AVATAR_ICON_OPTIONS.map((option) => {
                    const selected = avatarDraft.icon === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() =>
                          setAvatarDraft((prev) => ({ ...prev, icon: option.id }))
                        }
                        className={`min-h-9 rounded-lg border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                          selected
                            ? "border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/60 dark:text-indigo-200"
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                        }`}
                      >
                        {option.glyph ? `${option.glyph} ${option.label}` : option.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Accent Color
                </p>
                <div className="flex flex-wrap gap-2">
                  {AVATAR_COLOR_OPTIONS.map((option) => {
                    const selected = avatarDraft.color === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() =>
                          setAvatarDraft((prev) => ({ ...prev, color: option.id }))
                        }
                        className={`inline-flex min-h-9 items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                          selected
                            ? "border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/60 dark:text-indigo-200"
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`h-3 w-3 rounded-full ${option.swatchClass}`}
                        />
                        <span>{option.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {saveSuccess && (
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: -10 }}
            animate={prefersReducedMotion ? undefined : { opacity: 1, y: 0 }}
            role="status"
            className="absolute top-4 right-4 z-20 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-medium text-emerald-700 shadow-sm dark:border-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-400"
          >
            <CheckCircle2 aria-hidden="true" className="h-4 w-4" /> Profile Updated
          </motion.div>
        )}
      </div>

      {firebaseUser && !firebaseUser.emailVerified && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100">
          <h3 className="font-bold">Verify your email</h3>
          <p className="mt-2 text-sm">
            Pilot admission requires a verified email and an administrator invitation.
          </p>
          <div className="mt-3 flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              disabled={verificationBusy}
              onClick={() => void verifyEmail(false)}
              className="min-h-11 rounded-xl border border-amber-300 bg-white/80 px-4 py-2 text-sm font-semibold text-amber-950 transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:opacity-50 dark:border-amber-700 dark:bg-amber-900/30 dark:text-amber-100"
            >
              Send verification email
            </button>
            <button
              type="button"
              disabled={verificationBusy}
              onClick={() => void verifyEmail(true)}
              className="min-h-11 rounded-xl border border-amber-300 bg-white/80 px-4 py-2 text-sm font-semibold text-amber-950 transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:opacity-50 dark:border-amber-700 dark:bg-amber-900/30 dark:text-amber-100"
            >
              Check verification
            </button>
          </div>
        </section>
      )}
      {verificationMessage && (
        <p role="status" className="text-sm text-slate-700 dark:text-slate-300">
          {verificationMessage}
        </p>
      )}

      {(saveError || error) && <Alert tone="error">{saveError || error}</Alert>}

      {isAdministrator ? (
        <div className="rounded-3xl border border-emerald-200 bg-emerald-50/60 p-4 sm:p-8 dark:border-emerald-900 dark:bg-emerald-950/20">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
              <Shield className="h-6 w-6" />
            </div>
            <div>
              <h3 className="text-xl font-bold text-slate-900 dark:text-white">
                System administrator account
              </h3>
              <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
                This account can review all submitted learning sessions and return
                guidance to students. Student learning statistics do not apply to
                administrator profiles.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <>
          <h3 className="mt-12 mb-6 text-xl font-bold text-slate-900 dark:text-white">
            Your Learning Stats
          </h3>
          <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
            <div className="flex flex-col items-center justify-center rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400">
                <User className="h-6 w-6" />
              </div>
              <div className="text-2xl font-bold text-slate-900 sm:text-3xl dark:text-white">
                {stats?.sessionsCompleted || 0}
              </div>
              <div className="mt-1 text-sm font-medium text-slate-500 dark:text-slate-400">
                Sessions Completed
              </div>
            </div>

            <div className="flex flex-col items-center justify-center rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-400">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <div className="text-2xl font-bold text-slate-900 sm:text-3xl dark:text-white">
                {stats?.averageCTScore || 0}%
              </div>
              <div className="mt-1 text-sm font-medium text-slate-500 dark:text-slate-400">
                Avg Scorecard Total
              </div>
            </div>

            <div className="flex flex-col items-center justify-center rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-orange-50 text-orange-600 dark:bg-orange-900/30 dark:text-orange-400">
                <Sun className="h-6 w-6" />
              </div>
              <div className="text-2xl font-bold text-slate-900 sm:text-3xl dark:text-white">
                {stats?.currentStreak || 0}
              </div>
              <div className="mt-1 text-sm font-medium text-slate-500 dark:text-slate-400">
                Day Streak
              </div>
            </div>
          </div>

          {Object.keys(topicRecommendations).length > 0 && (
            <section className="mt-10" aria-label="Topic Mastery">
              <h3 className="mb-4 text-xl font-bold text-slate-900 dark:text-white">
                Topic Mastery
              </h3>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {Object.entries(topicRecommendations).map(([key, rec]) => {
                  const status = rec.masteryStatus ?? "Developing";
                  const badgeTone =
                    status === "Mastered"
                      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                      : status === "Needs remediation"
                        ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                        : "bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300";
                  const topicTitle = formatTopicTitle(key);
                  return (
                    <div
                      key={key}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div>
                        <p className="text-sm font-bold text-slate-900 dark:text-white">
                          {topicTitle}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          Recommended level: {rec.recommendedDifficulty}
                          {rec.decisionLabel ? ` · ${rec.decisionLabel}` : ""}
                        </p>
                      </div>
                      <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${badgeTone}`}>
                        {status}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {misconceptionEntries.length > 0 && (
            <section className="mt-10" aria-label="Growth and Focus Areas">
              <div className="mb-4 flex items-center gap-2">
                <Sparkles aria-hidden="true" className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                <h3 className="text-xl font-bold text-slate-900 dark:text-white">
                  Growth &amp; Focus Areas
                </h3>
              </div>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Active Focus Areas
                  </h4>
                  {activeFocusAreas.length > 0 ? (
                    <ul className="mt-3 space-y-2.5">
                      {activeFocusAreas.map(([key, record]) => (
                        <li
                          key={key}
                          className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-800/40"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                              {DIAGNOSIS_CATEGORY_LABELS[record.category] ?? record.category}
                            </p>
                            <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                              {formatTopicTitle(record.topicId)} · {record.subject}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                              record.status === "confirmed"
                                ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                                : "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200"
                            }`}
                          >
                            {record.status === "confirmed" ? "Recurring" : "Watch"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                      No active recurring misconceptions right now.
                    </p>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Resolved Strengths
                  </h4>
                  {resolvedFocusAreas.length > 0 ? (
                    <ul className="mt-3 space-y-2.5">
                      {resolvedFocusAreas.map(([key, record]) => (
                        <li
                          key={key}
                          className="flex items-center justify-between gap-3 rounded-xl border border-emerald-100 bg-emerald-50/60 px-3.5 py-2.5 dark:border-emerald-900/40 dark:bg-emerald-950/20"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                              {DIAGNOSIS_CATEGORY_LABELS[record.category] ?? record.category}
                            </p>
                            <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                              {formatTopicTitle(record.topicId)} · {record.subject}
                            </p>
                          </div>
                          <span className="shrink-0 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                            Resolved
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                      Resolved concepts will appear here once mastered across sessions.
                    </p>
                  )}
                </div>
              </div>
            </section>
          )}

          <div className="mt-10">
            <AchievementGrid
              achievements={achievements}
              pinnedIds={pinnedIds}
              onTogglePin={canUpdateProfileDetails ? (id) => void handleTogglePin(id) : undefined}
              isPinSaving={isProfileSaving}
            />
          </div>

          {consentNotice && (
            <section
              aria-label="Privacy and Pilot Consent"
              className="mt-10 flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                  <ShieldCheck aria-hidden="true" className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Privacy &amp; Pilot Consent ({consentNotice.version})
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {consentAccepted
                      ? `Accepted${formatShortDate(consentAcknowledgedAt) ? ` on ${formatShortDate(consentAcknowledgedAt)}` : ""}`
                      : "Pending acknowledgement when starting your next session"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPolicyOpen(true)}
                className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <FileText aria-hidden="true" className="h-3.5 w-3.5" />
                <span>View Policy</span>
              </button>
            </section>
          )}

          <DialogPrimitive.Root open={policyOpen} onOpenChange={setPolicyOpen}>
            <DialogPrimitive.Portal>
              <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50" />
              <DialogPrimitive.Content className="fixed top-1/2 left-1/2 z-50 max-h-[85dvh] w-[min(34rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 text-slate-950 shadow-xl dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <DialogPrimitive.Title className="text-lg font-bold text-slate-950 dark:text-white">
                      {consentNotice?.title ?? "Privacy & Pilot Consent"}
                    </DialogPrimitive.Title>
                    <DialogPrimitive.Description className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Version {consentNotice?.version}
                    </DialogPrimitive.Description>
                  </div>
                  <DialogPrimitive.Close
                    aria-label="Close privacy policy dialog"
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                  >
                    <X aria-hidden="true" className="h-4 w-4" />
                  </DialogPrimitive.Close>
                </div>

                {consentNotice && (
                  <div className="mt-4 space-y-4 text-sm text-slate-700 dark:text-slate-300">
                    <p>{consentNotice.summary}</p>
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Purpose
                      </h4>
                      <p className="mt-1 text-xs leading-5">{consentNotice.purpose}</p>
                    </div>
                    {consentNotice.collectedData.length > 0 && (
                      <div>
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Data Collected
                        </h4>
                        <ul className="mt-1 list-disc space-y-1 pl-5 text-xs">
                          {consentNotice.collectedData.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Retention
                      </h4>
                      <p className="mt-1 text-xs leading-5">{consentNotice.retention}</p>
                    </div>
                  </div>
                )}

                <div className="mt-6 flex justify-end">
                  <DialogPrimitive.Close asChild>
                    <button
                      type="button"
                      className="min-h-10 rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Close
                    </button>
                  </DialogPrimitive.Close>
                </div>
              </DialogPrimitive.Content>
            </DialogPrimitive.Portal>
          </DialogPrimitive.Root>
        </>
      )}
    </div>
  );
}
