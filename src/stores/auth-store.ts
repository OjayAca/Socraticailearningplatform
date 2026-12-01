/**
 * Authentication state management via Zustand.
 *
 * Manages the current user profile, authentication loading state,
 * and provides actions for sign-in, sign-up, sign-out, and profile updates.
 *
 * @module stores/auth-store
 */

import { clearViews } from "@/lib/view-cache";
import { create } from "zustand";
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  updateProfile,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithCredential,
  sendPasswordResetEmail,
  sendEmailVerification,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  reload,
  getIdToken,
  type User,
} from "firebase/auth";
import {
  doc,
  collection,
  writeBatch,
  getDoc,
  setDoc,
  serverTimestamp,
} from "firebase/firestore";
import { auth, db, firebaseSetupMessage, isFirebaseConfigured } from "@/lib/firebase";
import { isValidProfilePhotoDataUrl } from "@/lib/media/profile-photo";
import { bootstrapProfile, syncOwnEmailVerification } from "@/lib/secure-api";
import { ACHIEVEMENT_IDS, type AchievementId } from "@mindguide/contracts";
import {
  DEFAULT_USER_PREFERENCES,
  normalizeAlertCategoryPreferences,
  type AvatarColorId,
  type AvatarIconId,
  type MathTextSize,
  type UserAvatar,
  type UserPreferences,
  type UserProfile,
  type UserStats,
} from "@/types";

type CanonicalUserRole = "student" | "admin";

class ProfileLoadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProfileLoadError";
  }
}

const profileLoads = new Map<string, Promise<UserProfile>>();
let authStateSequence = 0;
let isSignUpInProgress = false;

const GOOGLE_REDIRECT_ORIGIN_SUFFIXES: Readonly<Record<string, string>> = {
  "https://mindguide-learn.me": "",
  "https://mindguide-learning.vercel.app": ".vercel",
};

/**
 * Resolves the hash suffix used by the Firebase-hosted Google sign-in fallback page
 * for trusted production origins.
 *
 * @param origin - The browser `location.origin` initiating Google sign-in.
 * @returns The suffix string (`""` for primary domain, `".vercel"` for the Vercel alias), or `null` if the origin is not allowlisted.
 */
export function resolveGoogleRedirectOriginSuffix(origin: string): string | null {
  if (Object.prototype.hasOwnProperty.call(GOOGLE_REDIRECT_ORIGIN_SUFFIXES, origin)) {
    return GOOGLE_REDIRECT_ORIGIN_SUFFIXES[origin];
  }
  return null;
}

const VALID_AVATAR_ICONS = new Set<AvatarIconId>([
  "initials",
  "sigma",
  "pi",
  "lambda",
  "compass",
  "network",
  "sparkles",
  "calculator",
]);

const VALID_AVATAR_COLORS = new Set<AvatarColorId>([
  "indigo",
  "emerald",
  "amber",
  "rose",
  "sky",
  "violet",
]);

const VALID_ACHIEVEMENT_ID_SET = new Set<string>(ACHIEVEMENT_IDS);

export interface ProfileDetailsUpdate {
  bio?: string;
  avatar?: UserAvatar;
  photoDataUrl?: string | null;
  pinnedAchievements?: AchievementId[];
}

/** Allowed appearance and learning workspace preference updates persisted on `users/{uid}.preferences`. */
export interface WorkspaceAppearancePreferencesUpdate {
  reducedMotion?: boolean;
  mathTextSize?: MathTextSize;
  mathKeyboardDefaultOpen?: boolean;
  confirmBeforeLeavingSession?: boolean;
}

// ─── Store Shape ─────────────────────────────────────────────

interface AuthState {
  /** The Firebase Auth user object (null when signed out). */
  firebaseUser: User | null;
  /** The Firestore user profile (null until loaded). */
  userProfile: UserProfile | null;
  /** True while the initial auth state is being resolved. */
  isLoading: boolean;
  isNameSaving: boolean;
  isProfileSaving: boolean;
  isPreferencesSaving: boolean;
  /** Error message from the most recent auth operation. */
  error: string | null;

  // ── Actions ──────────────────────────────────────────────
  /** Initializes the auth listener. Call once in App.tsx. */
  initialize: () => () => void;
  /** Reloads the signed-in user's Firestore profile after a recoverable failure. */
  reloadProfile: () => Promise<UserProfile>;
  /** Signs in with email and password, configuring session or local persistence. */
  signIn: (email: string, password: string, rememberMe?: boolean) => Promise<UserProfile>;
  /** Creates a new account with email and password. */
  signUp: (name: string, email: string, password: string) => Promise<UserProfile>;
  /** Signs in with Google OAuth popup. */
  signInWithGoogle: (googleIdToken?: string) => Promise<UserProfile | undefined>;
  /** Sends a password reset email without revealing whether the account exists. */
  resetPassword: (email: string) => Promise<void>;
  sendVerification: () => Promise<void>;
  refreshVerification: () => Promise<boolean>;
  /** Signs out the current user. */
  signOut: () => Promise<void>;
  /** Updates the user's display name. */
  updateDisplayName: (displayName: string) => Promise<void>;
  /** Updates optional profile personalization fields (bio, avatar, photo, pinned badges). */
  updateProfileDetails: (updates: ProfileDetailsUpdate) => Promise<void>;
  /** Updates appearance and learning workspace preferences on the user profile. */
  updateUserPreferences: (updates: WorkspaceAppearancePreferencesUpdate) => Promise<void>;
  /** Clears the current error message. */
  clearError: () => void;
}

// ─── Store Implementation ────────────────────────────────────

export const useAuthStore = create<AuthState>((set, get) => ({
  firebaseUser: null,
  userProfile: null,
  isLoading: true,
  isNameSaving: false,
  isProfileSaving: false,
  isPreferencesSaving: false,
  error: null,

  initialize: () => {
    if (!auth || !isFirebaseConfigured) {
      set({
        firebaseUser: null,
        userProfile: null,
        isLoading: false,
        error: firebaseSetupMessage,
      });
      return () => {};
    }

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      clearViews();
      set({ isNameSaving: false });
      const sequence = ++authStateSequence;

      if (!user) {
        set({
          firebaseUser: null,
          userProfile: null,
          isLoading: false,
          error: null,
        });
        return;
      }

      if (isSignUpInProgress) {
        set({
          firebaseUser: user,
          error: null,
        });
        return;
      }

      // Clear the prior account's profile immediately so an account switch can
      // never briefly inherit its role or preferences.
      set({
        firebaseUser: user,
        userProfile: null,
        isLoading: true,
        error: null,
      });

      try {
        const profile = await loadUserProfile(user);
        if (sequence !== authStateSequence || auth?.currentUser?.uid !== user.uid) {
          return;
        }
        set({ firebaseUser: user, userProfile: profile, isLoading: false, error: null });
      } catch (err) {
        if (sequence !== authStateSequence || auth?.currentUser?.uid !== user.uid) {
          return;
        }
        set({
          firebaseUser: user,
          userProfile: null,
          isLoading: false,
          error: getFirebaseErrorMessage(err),
        });
      }
    });
    return unsubscribe;
  },

  reloadProfile: async () => {
    const user = get().firebaseUser;
    if (!user) {
      const message = "Your session has ended. Sign in again to load your profile.";
      set({ userProfile: null, isLoading: false, error: message });
      throw new Error(message);
    }

    set({ userProfile: null, isLoading: true, error: null });
    try {
      // A rejected load is never cached, so this is a genuine retry.
      const profile = await loadUserProfile(user);
      if (auth?.currentUser?.uid !== user.uid) {
        throw new Error("The signed-in account changed while the profile was loading.");
      }
      set({ firebaseUser: user, userProfile: profile, isLoading: false, error: null });
      return profile;
    } catch (err) {
      const message = getFirebaseErrorMessage(err);
      set({ userProfile: null, isLoading: false, error: message });
      throw new Error(message);
    }
  },

  signIn: async (email: string, password: string, rememberMe = true) => {
    set({ error: null, isLoading: true });
    try {
      const authInstance = requireAuth();
      await setPersistence(
        authInstance,
        rememberMe ? browserLocalPersistence : browserSessionPersistence
      );
      const credential = await signInWithEmailAndPassword(
        authInstance,
        email,
        password
      );
      const profile = await loadUserProfile(credential.user);
      set({
        firebaseUser: credential.user,
        userProfile: profile,
        isLoading: false,
        error: null,
      });
      return profile;
    } catch (err) {
      const message = getFirebaseErrorMessage(err);
      set({
        userProfile: null,
        error: message,
        isLoading: false,
      });
      throw new Error(message);
    }
  },

  signUp: async (name: string, email: string, password: string) => {
    isSignUpInProgress = true;
    set({ error: null, isLoading: true });
    try {
      try {
        const credential = await createUserWithEmailAndPassword(requireAuth(), email, password);
        await updateProfile(credential.user, { displayName: name });
        // Public account creation always writes a student profile. Administrator
        // promotion is intentionally a Firebase Console operation.
        const profile = await createUserProfile(credential.user, name);
        let verificationError: string | null = null;
        if (!credential.user.emailVerified) {
          try {
            await sendEmailVerification(credential.user);
          } catch (verificationErr) {
            verificationError = getFirebaseErrorMessage(verificationErr);
          }
        }
        // Invalidate any auth-listener profile read that began before the signup
        // document was fully written (it may have observed the temporary Auth name).
        ++authStateSequence;
        set({
          firebaseUser: credential.user,
          userProfile: profile,
          isLoading: false,
          error: verificationError,
        });
        return profile;
      } catch (err) {
        const message = getFirebaseErrorMessage(err);
        set({
          userProfile: null,
          error: message,
          isLoading: false,
        });
        throw new Error(message);
      }
    } finally {
      isSignUpInProgress = false;
    }
  },

  signInWithGoogle: async (googleIdToken) => {
    set({ error: null, isLoading: true });
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const credential = googleIdToken
        ? await signInWithCredential(requireAuth(), GoogleAuthProvider.credential(googleIdToken))
        : await signInWithPopup(requireAuth(), provider);
      const profile = await loadUserProfile(credential.user);
      set({
        firebaseUser: credential.user,
        userProfile: profile,
        isLoading: false,
        error: null,
      });
      return profile;
    } catch (err) {
      const googleRedirectOriginSuffix =
        typeof location !== "undefined"
          ? resolveGoogleRedirectOriginSuffix(location.origin)
          : null;
      if ((err as { code?: string })?.code === "auth/popup-blocked" &&
          googleRedirectOriginSuffix !== null) {
        try {
          const state = crypto.randomUUID();
          sessionStorage.setItem("mindguide.google.state", state);
          set({ isLoading: false });
          location.assign(
            `https://socratic-ai-a7765.firebaseapp.com/mindguide-google.html#${state}${googleRedirectOriginSuffix}`,
          );
          return;
        } catch {
          // Restricted browsers can also disable session storage or navigation.
        }
      }
      const message = getFirebaseErrorMessage(err);
      set({
        userProfile: null,
        error: message,
        isLoading: false,
      });
      throw new Error(message);
    }
  },

  resetPassword: async (email: string) => {
    set({ error: null });
    try {
      await sendPasswordResetEmail(requireAuth(), email);
      set({ error: null });
    } catch (err) {
      const message = getFirebaseErrorMessage(err);
      set({ error: message });
      throw new Error(message);
    }
  },

  sendVerification: async () => {
    const user = requireAuth().currentUser;
    if (!user) throw new Error("Sign in again to verify your email.");
    if (!user.emailVerified) await sendEmailVerification(user);
  },

  refreshVerification: async () => {
    const user = requireAuth().currentUser;
    if (!user) throw new Error("Sign in again to verify your email.");
    await reload(user);
    await getIdToken(user, true);
    if (auth?.currentUser?.uid !== user.uid) throw new Error("The signed-in account changed. Try again.");
    await syncEmailVerificationSafely();
    if (user.emailVerified) {
      clearViews();
    }
    set((state) => ({
      firebaseUser: user,
      userProfile: state.userProfile
        ? { ...state.userProfile, emailVerified: user.emailVerified }
        : null,
    }));
    return user.emailVerified;
  },

  signOut: async () => {
    clearViews();
    try {
      if (typeof sessionStorage !== "undefined") {
        for (let index = sessionStorage.length - 1; index >= 0; index--) {
          const key = sessionStorage.key(index);
          if (key?.startsWith("mindguide.pending.") || key?.startsWith("mindguide.draft.")) {
            sessionStorage.removeItem(key);
          }
        }
        sessionStorage.removeItem("mindguide.google.state");
        sessionStorage.removeItem("mindguide.google.result");
      }
    } catch {
      // Ignore storage errors in restricted browsing modes.
    }
    set({ error: null });
    try {
      await firebaseSignOut(requireAuth());
      ++authStateSequence;
      set({
        firebaseUser: null,
        userProfile: null,
        isLoading: false,
        isPreferencesSaving: false,
        error: null,
      });
    } catch (err) {
      const message = getFirebaseErrorMessage(err);
      set({ error: message });
      throw new Error(message);
    }
  },

  updateDisplayName: async (displayName: string) => {
    const { firebaseUser, userProfile: previousProfile } = get();
    if (get().isNameSaving) throw new Error("Your name is already being saved.");
    const sequence = authStateSequence;
    if (!firebaseUser) {
      const error = new Error("Your session has ended. Sign in again to update your profile.");
      set({ error: error.message, isLoading: false });
      throw error;
    }

    const normalizedName = displayName.trim();
    if (!normalizedName || normalizedName.length > 100) {
      const error = new Error("Display name must be between 1 and 100 characters.");
      set({ error: error.message, isLoading: false });
      throw error;
    }

    set({ error: null, isNameSaving: true, userProfile: previousProfile ? { ...previousProfile, displayName: normalizedName } : null });
    try {
      // 1. Update Firebase Auth Profile
      await updateProfile(firebaseUser, { displayName: normalizedName });
      
      if (sequence !== authStateSequence || get().firebaseUser?.uid !== firebaseUser.uid) return;
      // 2. Update Firestore Document
      const userRef = doc(requireDb(), "users", firebaseUser.uid);
      if (isAdminRole(previousProfile?.role)) {
        const batch = writeBatch(requireDb());
        batch.set(userRef, { displayName: normalizedName, updatedAt: serverTimestamp() }, { merge: true });
        batch.set(doc(collection(requireDb(), "audit_logs")), { actorId: firebaseUser.uid, action: "admin_profile_update", target: userRef.path, createdAt: serverTimestamp() });
        await batch.commit();
      } else {
        await setDoc(userRef, { displayName: normalizedName, updatedAt: serverTimestamp() }, { merge: true });
      }
      
      if (sequence !== authStateSequence || get().firebaseUser?.uid !== firebaseUser.uid) return;
      // 3. Reconcile after both writes succeed
      set((state) => ({
        firebaseUser: auth?.currentUser ?? firebaseUser,
        userProfile: state.userProfile
          ? { ...state.userProfile, displayName: normalizedName }
          : null,
        error: null,
        isNameSaving: false,
      }));
    } catch (err) {
      const message = getFirebaseErrorMessage(err);
      if (sequence === authStateSequence && get().firebaseUser?.uid === firebaseUser.uid) {
        set(state => ({ error: message, isNameSaving: false, userProfile: state.userProfile && previousProfile ? { ...state.userProfile, displayName: previousProfile.displayName } : state.userProfile }));
      }
      throw new Error(message);
    }
  },

  updateProfileDetails: async (updates: ProfileDetailsUpdate) => {
    const { firebaseUser, userProfile: previousProfile } = get();
    if (get().isProfileSaving) throw new Error("Your profile changes are already being saved.");
    const sequence = authStateSequence;
    if (!firebaseUser) {
      const error = new Error("Your session has ended. Sign in again to update your profile.");
      set({ error: error.message, isLoading: false });
      throw error;
    }

    const payload: Record<string, unknown> = {};
    const optimisticPatch: Partial<UserProfile> = {};

    if (updates.bio !== undefined) {
      const normalizedBio = updates.bio.replace(/[\r\n]+/g, " ").trim();
      if (normalizedBio.length > 160) {
        const error = new Error("Short bio must be 160 characters or fewer.");
        set({ error: error.message });
        throw error;
      }
      payload.bio = normalizedBio;
      optimisticPatch.bio = normalizedBio;
    }

    if (updates.avatar !== undefined) {
      if (
        !VALID_AVATAR_ICONS.has(updates.avatar.icon) ||
        !VALID_AVATAR_COLORS.has(updates.avatar.color)
      ) {
        const error = new Error("Choose a valid avatar icon and color.");
        set({ error: error.message });
        throw error;
      }
      const cleanAvatar: UserAvatar = {
        icon: updates.avatar.icon,
        color: updates.avatar.color,
      };
      payload.avatar = cleanAvatar;
      optimisticPatch.avatar = cleanAvatar;
    }

    if (updates.photoDataUrl !== undefined) {
      if (updates.photoDataUrl !== null && !isValidProfilePhotoDataUrl(updates.photoDataUrl)) {
        const error = new Error("Profile photo must be a valid compressed PNG, JPG, or WEBP image.");
        set({ error: error.message });
        throw error;
      }
      payload.photoDataUrl = updates.photoDataUrl;
      optimisticPatch.photoDataUrl = updates.photoDataUrl;
    }

    if (updates.pinnedAchievements !== undefined) {
      const deduped: AchievementId[] = [];
      for (const id of updates.pinnedAchievements) {
        if (!VALID_ACHIEVEMENT_ID_SET.has(id)) {
          const error = new Error("One or more pinned achievements are invalid.");
          set({ error: error.message });
          throw error;
        }
        if (!deduped.includes(id)) {
          deduped.push(id);
        }
      }
      if (deduped.length > 3) {
        const error = new Error("You can pin up to 3 achievements.");
        set({ error: error.message });
        throw error;
      }
      payload.pinnedAchievements = deduped;
      optimisticPatch.pinnedAchievements = deduped;
    }

    if (Object.keys(payload).length === 0) return;

    set({
      error: null,
      isProfileSaving: true,
      userProfile: previousProfile ? { ...previousProfile, ...optimisticPatch } : null,
    });

    try {
      const userRef = doc(requireDb(), "users", firebaseUser.uid);
      const firestorePayload = { ...payload, updatedAt: serverTimestamp() };
      if (isAdminRole(previousProfile?.role)) {
        const batch = writeBatch(requireDb());
        batch.set(userRef, firestorePayload, { merge: true });
        batch.set(doc(collection(requireDb(), "audit_logs")), {
          actorId: firebaseUser.uid,
          action: "admin_profile_update",
          target: userRef.path,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
      } else {
        await setDoc(userRef, firestorePayload, { merge: true });
      }

      if (sequence !== authStateSequence || get().firebaseUser?.uid !== firebaseUser.uid) return;
      set((state) => ({
        userProfile: state.userProfile ? { ...state.userProfile, ...optimisticPatch } : null,
        error: null,
        isProfileSaving: false,
      }));
    } catch (err) {
      const message = getFirebaseErrorMessage(err);
      if (sequence === authStateSequence && get().firebaseUser?.uid === firebaseUser.uid) {
        set((state) => ({
          error: message,
          isProfileSaving: false,
          userProfile:
            state.userProfile && previousProfile
              ? {
                  ...state.userProfile,
                  bio: previousProfile.bio,
                  avatar: previousProfile.avatar,
                  photoDataUrl: previousProfile.photoDataUrl,
                  pinnedAchievements: previousProfile.pinnedAchievements,
                }
              : state.userProfile,
        }));
      }
      throw new Error(message);
    }
  },

  updateUserPreferences: async (updates: WorkspaceAppearancePreferencesUpdate) => {
    const { firebaseUser, userProfile: previousProfile } = get();
    if (get().isPreferencesSaving) {
      throw new Error("Your preferences are already being saved.");
    }
    const sequence = authStateSequence;
    if (!firebaseUser) {
      const error = new Error("Your session has ended. Sign in again to save your preferences.");
      set({ error: error.message, isLoading: false });
      throw error;
    }

    const patch: Partial<UserPreferences> = {};
    if (updates.reducedMotion !== undefined) {
      if (typeof updates.reducedMotion !== "boolean") {
        throw new Error("Reduced motion preference must be a boolean.");
      }
      patch.reducedMotion = updates.reducedMotion;
    }
    if (updates.mathTextSize !== undefined) {
      if (updates.mathTextSize !== "normal" && updates.mathTextSize !== "large") {
        throw new Error("Math and text size must be normal or large.");
      }
      patch.mathTextSize = updates.mathTextSize;
    }
    if (updates.mathKeyboardDefaultOpen !== undefined) {
      if (typeof updates.mathKeyboardDefaultOpen !== "boolean") {
        throw new Error("Math keyboard preference must be a boolean.");
      }
      patch.mathKeyboardDefaultOpen = updates.mathKeyboardDefaultOpen;
    }
    if (updates.confirmBeforeLeavingSession !== undefined) {
      if (typeof updates.confirmBeforeLeavingSession !== "boolean") {
        throw new Error("Session exit confirmation preference must be a boolean.");
      }
      patch.confirmBeforeLeavingSession = updates.confirmBeforeLeavingSession;
    }

    if (Object.keys(patch).length === 0) return;

    const basePreferences = normalizeUserPreferences(previousProfile?.preferences);
    const nextPreferences: UserPreferences = {
      ...basePreferences,
      ...patch,
    };

    set({
      error: null,
      isPreferencesSaving: true,
      userProfile: previousProfile ? { ...previousProfile, preferences: nextPreferences } : null,
    });

    try {
      const userRef = doc(requireDb(), "users", firebaseUser.uid);
      await setDoc(
        userRef,
        {
          preferences: patch,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      if (sequence !== authStateSequence || get().firebaseUser?.uid !== firebaseUser.uid) return;
      set((state) => ({
        userProfile: state.userProfile
          ? {
              ...state.userProfile,
              preferences: {
                ...normalizeUserPreferences(state.userProfile.preferences),
                ...patch,
              },
            }
          : null,
        error: null,
        isPreferencesSaving: false,
      }));
    } catch (err) {
      const message = getFirebaseErrorMessage(err);
      if (sequence === authStateSequence && get().firebaseUser?.uid === firebaseUser.uid) {
        set((state) => ({
          error: message,
          isPreferencesSaving: false,
          userProfile:
            state.userProfile && previousProfile
              ? {
                  ...state.userProfile,
                  preferences: previousProfile.preferences,
                }
              : state.userProfile,
        }));
      }
      throw new Error(message);
    }
  },

  clearError: () => set({ error: null }),
}));

// ─── Helpers ─────────────────────────────────────────────────

async function syncEmailVerificationSafely(): Promise<void> {
  if (typeof syncOwnEmailVerification !== "function") return;
  try {
    await syncOwnEmailVerification(false);
  } catch {
    // Non-fatal: Firebase Auth remains authoritative if Firestore sync is temporarily unavailable.
  }
}

/**
 * Fetches the Firestore user profile, creating one if it doesn't exist.
 *
 * @param user - The Firebase Auth user.
 * @returns The user's Firestore profile.
 */
async function fetchOrCreateProfile(user: User): Promise<UserProfile> {
  const userRef = doc(requireDb(), "users", user.uid);
  const snapshot = await getDoc(userRef);

  if (snapshot.exists()) {
    const storedData = snapshot.data();
    await verifyAdministratorAccess(user, storedData);
    if (storedData.emailVerified !== user.emailVerified) {
      void syncEmailVerificationSafely();
    }
    return normalizeUserProfile({
      ...storedData,
      uid: user.uid,
      emailVerified: user.emailVerified,
    });
  }

  return createUserProfile(user, user.displayName || "User");
}

async function verifyAdministratorAccess(user: User, profile: Record<string, unknown>) {
  if (!isAdminRole(profile.role)) return;
  if (profile.role !== "admin" || profile.status !== "active") {
    throw new ProfileLoadError("Your administrator profile needs to be migrated to an active admin account by the Firebase project operator.");
  }
  // Pick up operator-applied claims before any administrator queries mount.
  const token = await user.getIdTokenResult(true);
  if (token.claims.role !== "admin") {
    throw new ProfileLoadError("Your administrator sign-in claim is missing. Ask the Firebase project operator to synchronize your admin access, then retry your profile.");
  }
}

/**
 * Creates a new Firestore user profile document.
 *
 * @param user - The Firebase Auth user.
 * @param displayName - The user's display name.
 * @returns The newly created profile.
 */
async function createUserProfile(
  user: User,
  displayName: string
): Promise<UserProfile> {
  const userRef = doc(requireDb(), "users", user.uid);
  await bootstrapProfile({ displayName });
  const snapshot = await getDoc(userRef);
  if (!snapshot.exists()) {
    throw new ProfileLoadError(
      "Your secure account profile could not be created. Retry or contact the system administrator."
    );
  }
  void syncEmailVerificationSafely();
  return normalizeUserProfile({
    ...snapshot.data(),
    uid: user.uid,
    emailVerified: user.emailVerified,
  });
}

function loadUserProfile(user: User): Promise<UserProfile> {
  const existingLoad = profileLoads.get(user.uid);
  if (existingLoad) return existingLoad;

  const load = fetchOrCreateProfile(user).finally(() => {
    if (profileLoads.get(user.uid) === load) {
      profileLoads.delete(user.uid);
    }
  });
  profileLoads.set(user.uid, load);
  return load;
}

function normalizeAvatar(avatar: unknown): UserAvatar | undefined {
  if (!avatar || typeof avatar !== "object") return undefined;
  const candidate = avatar as { icon?: unknown; color?: unknown };
  if (
    typeof candidate.icon === "string" &&
    VALID_AVATAR_ICONS.has(candidate.icon as AvatarIconId) &&
    typeof candidate.color === "string" &&
    VALID_AVATAR_COLORS.has(candidate.color as AvatarColorId)
  ) {
    return {
      icon: candidate.icon as AvatarIconId,
      color: candidate.color as AvatarColorId,
    };
  }
  return undefined;
}

function normalizePinnedAchievements(value: unknown): AchievementId[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const result: AchievementId[] = [];
  for (const item of value) {
    if (
      typeof item === "string" &&
      VALID_ACHIEVEMENT_ID_SET.has(item) &&
      !result.includes(item as AchievementId)
    ) {
      result.push(item as AchievementId);
    }
    if (result.length >= 3) break;
  }
  return result;
}

function normalizeUserProfile(
  profile: Record<string, unknown> & { uid: string }
): UserProfile {
  const role = normalizeRole(profile.role);
  const bio = typeof profile.bio === "string" ? profile.bio.replace(/[\r\n]+/g, " ").trim().slice(0, 160) : undefined;
  const avatar = normalizeAvatar(profile.avatar);
  const photoDataUrl = isValidProfilePhotoDataUrl(profile.photoDataUrl) ? profile.photoDataUrl : null;
  const pinnedAchievements = normalizePinnedAchievements(profile.pinnedAchievements);

  return {
    ...profile,
    role: role as UserProfile["role"],
    ...(bio !== undefined ? { bio } : {}),
    ...(avatar ? { avatar } : {}),
    photoDataUrl,
    ...(pinnedAchievements ? { pinnedAchievements } : {}),
    stats: normalizeUserStats(profile.stats as UserStats | undefined),
    preferences: normalizeUserPreferences(profile.preferences),
  } as unknown as UserProfile;
}

function normalizeRole(role: unknown): CanonicalUserRole {
  if (role === "student") return "student";
  if (role === "admin" || role === "teacher") return "admin";

  throw new ProfileLoadError(
    "Your account profile does not have a valid role. Ask the system administrator to set it to student or admin in Firestore."
  );
}

/** Returns true for the canonical administrator role and the schema-v2 role value. */
export function isAdminRole(role: unknown): boolean {
  return role === "admin" || role === "teacher";
}

/** Resolves the authenticated landing page without assuming a missing role. */
export function getDashboardPath(role: unknown): string {
  if (isAdminRole(role)) return "/admin/dashboard";
  if (role === "student") return "/student/dashboard";
  return "/login";
}

function normalizeUserStats(stats: UserStats | undefined): UserStats {
  return {
    sessionsCompleted: stats?.sessionsCompleted ?? 0,
    averageCTScore: stats?.averageCTScore ?? 0,
    currentStreak: stats?.currentStreak ?? 0,
    lastSessionDate: stats?.lastSessionDate ?? null,
    topicPerformance: stats?.topicPerformance ?? [],
  };
}

function normalizeUserPreferences(preferences: unknown): UserProfile["preferences"] {
  const stored = preferences as Record<string, unknown> | undefined;
  const liveAlertValue = stored?.liveAlertPopups ?? stored?.liveAlertsEnabled;
  const theme =
    stored?.theme === "light" || stored?.theme === "dark" || stored?.theme === "system"
      ? stored.theme
      : undefined;

  return {
    liveAlertPopups:
      typeof liveAlertValue === "boolean"
        ? liveAlertValue
        : DEFAULT_USER_PREFERENCES.liveAlertPopups,
    alertCategories: normalizeAlertCategoryPreferences(stored?.alertCategories),
    ...(theme ? { theme } : {}),
    reducedMotion:
      typeof stored?.reducedMotion === "boolean"
        ? stored.reducedMotion
        : DEFAULT_USER_PREFERENCES.reducedMotion,
    mathTextSize: stored?.mathTextSize === "large" ? "large" : "normal",
    mathKeyboardDefaultOpen:
      typeof stored?.mathKeyboardDefaultOpen === "boolean"
        ? stored.mathKeyboardDefaultOpen
        : DEFAULT_USER_PREFERENCES.mathKeyboardDefaultOpen,
    confirmBeforeLeavingSession:
      typeof stored?.confirmBeforeLeavingSession === "boolean"
        ? stored.confirmBeforeLeavingSession
        : DEFAULT_USER_PREFERENCES.confirmBeforeLeavingSession,
  };
}

function requireAuth() {
  if (!auth) {
    throw new Error(firebaseSetupMessage);
  }
  return auth;
}

function requireDb() {
  if (!db) {
    throw new Error(firebaseSetupMessage);
  }
  return db;
}

/**
 * Maps Firebase error codes to user-friendly messages.
 *
 * @param error - The caught error from a Firebase operation.
 * @returns A human-readable error string.
 */
function getFirebaseErrorMessage(error: unknown): string {
  if (error instanceof ProfileLoadError) {
    return error.message;
  }

  if (error instanceof Error && error.message === firebaseSetupMessage) {
    return firebaseSetupMessage;
  }

  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code: string }).code;
    switch (code) {
      case "auth/email-already-in-use":
        return "This email is already registered. Try logging in instead.";
      case "auth/invalid-email":
        return "Please enter a valid email address.";
      case "auth/weak-password":
        return "Password must be at least 6 characters.";
      case "auth/user-not-found":
      case "auth/wrong-password":
      case "auth/invalid-credential":
        return "Invalid email or password. Please try again.";
      case "auth/too-many-requests":
        return "Too many attempts. Please wait a moment and try again.";
      case "auth/popup-closed-by-user":
        return "Sign-in popup was closed. Please try again.";
      case "auth/popup-blocked":
        return "Your browser blocked Google sign-in. Open MINDGUIDE in your browser and allow pop-ups for this site, then try again.";
      case "auth/unauthorized-domain":
        return getUnauthorizedDomainMessage();
      case "permission-denied":
      case "firestore/permission-denied":
        return "Your account was authenticated, but its profile could not be read. Verify the Firestore rules or ask the system administrator to check your user record.";
      case "unavailable":
      case "firestore/unavailable":
        return "MINDGUIDE could not reach Firestore. Check your internet connection and try loading your profile again.";
      case "auth/network-request-failed":
        return "MINDGUIDE could not reach Firebase Authentication. Check your internet connection and try again.";
      default:
        return `Firebase could not complete this request (${code}). Try again, then check the Firebase project configuration if it continues.`;
    }
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return "An unexpected authentication error occurred. Please try again.";
}

function getUnauthorizedDomainMessage(): string {
  const hostname =
    typeof window !== "undefined" ? window.location.hostname : "this domain";

  if (hostname === "127.0.0.1") {
    return "Google sign-in is blocked on 127.0.0.1. Open http://localhost:5173 instead.";
  }

  return `Google sign-in is not authorized for ${hostname}. Add this domain in Firebase Console > Authentication > Settings > Authorized domains.`;
}
