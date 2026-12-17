import { collection, doc, getDoc, getDocs, query, where, type DocumentData } from "firebase/firestore";
import { auth, db, firebaseSetupMessage } from "./firebase";

export function database() {
  if (!db) throw new Error(firebaseSetupMessage);
  return db;
}
export function currentUser() {
  if (!auth?.currentUser) throw new Error("Your session has ended. Sign in again to continue.");
  return auth.currentUser;
}
export async function requireAdmin() {
  const user = currentUser();
  const [profile, token] = await Promise.all([getDoc(doc(database(), "users", user.uid)), user.getIdTokenResult()]);
  if (profile.get("role") !== "admin" || profile.get("status") !== "active" || token.claims.role !== "admin") throw new Error("Administrator access is required.");
  return user;
}
export async function ownSessions(): Promise<DocumentData[]> {
  const uid = currentUser().uid;
  const snapshot = await getDocs(query(collection(database(), "sessions"), where("studentId", "==", uid)));
  return snapshot.docs.map(item => ({ ...item.data(), id: item.id }));
}
/**
 * Converts a Firestore `Timestamp`, `Date`, numeric epoch ms, or ISO string into epoch milliseconds.
 *
 * @param value - Timestamp-like value to convert.
 * @returns Epoch milliseconds, or `0` when the value is absent or invalid.
 */
export function millis(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isNaN(ms) ? 0 : ms;
  }
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (value && typeof value === "object") {
    const candidate = value as { toMillis?: unknown; toDate?: unknown };
    if (typeof candidate.toMillis === "function") {
      return (candidate.toMillis as () => number)();
    }
    if (typeof candidate.toDate === "function") {
      const date = (candidate.toDate as () => Date)();
      const ms = date.getTime();
      return Number.isNaN(ms) ? 0 : ms;
    }
  }
  return 0;
}
export const topicKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
