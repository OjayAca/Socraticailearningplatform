/**
 * Root application component.
 *
 * Initializes the Firebase auth state listener on mount and provides
 * the router. The auth listener runs once and tracks sign-in/sign-out
 * events globally.
 *
 * @module app/App
 */

import { useEffect } from "react";
import { RouterProvider } from "react-router";
import { MotionConfig } from "motion/react";
import { router } from "./routes";
import { isAdminRole, useAuthStore } from "@/stores/auth-store";
import {
  getNotificationActionUrl,
  getNotificationText,
  shouldShowLiveAlertPopup,
  useNotificationStore,
} from "@/stores/notification-store";
import { Toaster } from "./components/ui/sonner";
import { toast } from "sonner";

/**
 * The top-level App component.
 *
 * @returns The rendered application with routing.
 */
export default function App() {
  const initialize = useAuthStore((state) => state.initialize);
  const firebaseUser = useAuthStore((state) => state.firebaseUser);
  const userProfile = useAuthStore((state) => state.userProfile);
  const listenToNotifications = useNotificationStore(
    (state) => state.listenToNotifications
  );
  const stopListening = useNotificationStore((state) => state.stopListening);
  const reducedMotion = Boolean(userProfile?.preferences?.reducedMotion);
  const mathTextSize =
    userProfile?.preferences?.mathTextSize === "large" ? "large" : "normal";

  useEffect(() => {
    const root = document.documentElement;
    if (!userProfile) {
      root.classList.remove("reduce-motion");
      root.dataset.mathSize = "normal";
      return;
    }
    root.classList.toggle("reduce-motion", reducedMotion);
    root.dataset.mathSize = mathTextSize;
  }, [userProfile, reducedMotion, mathTextSize]);

  useEffect(() => {
    const unsubscribe = initialize();
    return unsubscribe;
  }, [initialize]);

  useEffect(() => {
    const isUnverifiedStudent =
      (firebaseUser?.emailVerified === false || userProfile?.emailVerified === false) &&
      !isAdminRole(userProfile?.role);
    if (!firebaseUser?.uid || !userProfile?.uid || isUnverifiedStudent) {
      stopListening();
      return;
    }

    return listenToNotifications(firebaseUser.uid, {
      onNotification: (notification) => {
        const notificationState = useNotificationStore.getState();
        if (
          notificationState.isPreferenceLoading ||
          !shouldShowLiveAlertPopup(
            notification,
            notificationState.liveAlertPopups,
            notificationState.alertCategories
          )
        ) {
          return;
        }

        const { title, message } = getNotificationText(notification);
        const actionUrl = getNotificationActionUrl(
          notification,
          userProfile.role
        );
        toast(title, {
          description: message,
          action: actionUrl
            ? {
                label: "Open",
                onClick: () => void router.navigate(actionUrl),
              }
            : undefined,
        });
      },
    });
  }, [
    firebaseUser?.uid,
    firebaseUser?.emailVerified,
    userProfile?.uid,
    userProfile?.emailVerified,
    userProfile?.role,
    listenToNotifications,
    stopListening,
  ]);

  return (
    <MotionConfig reducedMotion={reducedMotion ? "always" : "user"}>
      <RouterProvider router={router} />
      <Toaster richColors closeButton position="top-right" />
    </MotionConfig>
  );
}
