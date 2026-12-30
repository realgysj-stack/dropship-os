import { initializeApp, type FirebaseApp } from "firebase/app";
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getAuth,
  getIdToken as readIdToken,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from "firebase/auth";

/**
 * Firebase sign-in for shop builders.
 *
 * The SDK is only initialised when a complete web config was compiled in (see vite.config.ts),
 * so a deployment without Firebase keys simply never touches it. Errors are translated to short
 * sentences here: the UI never sees a raw `FirebaseError`.
 */

type FirebaseConfig = NonNullable<typeof __FIREBASE_CONFIG__>;

const DEFAULT_MESSAGE = "We couldn't sign you in. Please try again.";

const MESSAGES: Record<string, string> = {
  "auth/not-configured": "Sign-in isn't set up on this site yet. Use your email and password instead.",
  "auth/popup-blocked": "Your browser blocked the sign-in window. Allow pop-ups for this site and try again.",
  "auth/popup-closed-by-user": "Sign-in was cancelled.",
  "auth/cancelled-popup-request": "Sign-in was cancelled.",
  "auth/wrong-password": "That email and password didn't match.",
  "auth/invalid-credential": "That email and password didn't match.",
  "auth/user-not-found": "That email and password didn't match.",
  "auth/email-already-in-use": "That email already has an account. Check your password and try again.",
  "auth/weak-password": "Choose a password with at least 8 characters.",
  "auth/invalid-email": "That email address doesn't look right.",
  "auth/missing-password": "Enter your password.",
  "auth/user-disabled": "This account has been turned off.",
  "auth/too-many-requests": "Too many attempts. Wait a moment, then try again.",
  "auth/network-request-failed": "We couldn't reach the sign-in service. Check your connection and try again.",
  "auth/unauthorized-domain": "Sign-in isn't set up for this web address yet.",
  "auth/operation-not-allowed": "That sign-in method isn't available right now.",
};

/** A failed sign-in, already translated into a sentence that is safe to show. */
export class FirebaseSignInError extends Error {
  code: string;

  constructor(code: string, message?: string) {
    super(message ?? MESSAGES[code] ?? DEFAULT_MESSAGE);
    this.name = "FirebaseSignInError";
    this.code = code;
  }
}

function firebaseCode(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code: unknown }).code;
    if (typeof code === "string") return code;
  }
  return "";
}

function translate(error: unknown): FirebaseSignInError {
  if (error instanceof FirebaseSignInError) return error;
  const code = firebaseCode(error);
  return new FirebaseSignInError(code);
}

function firebaseConfig(): FirebaseConfig | null {
  const raw = typeof __FIREBASE_CONFIG__ === "undefined" ? null : __FIREBASE_CONFIG__;
  if (!raw) return null;
  if (!raw.apiKey || !raw.authDomain || !raw.projectId || !raw.appId) return null;
  return raw;
}

let app: FirebaseApp | null = null;
let auth: Auth | null = null;

/** True when a complete Firebase web config was compiled in. */
export function isFirebaseConfigured(): boolean {
  return firebaseConfig() !== null;
}

/** The shared Auth instance, created on first use. */
function getFirebaseAuth(): Auth | null {
  const config = firebaseConfig();
  if (!config) return null;
  if (!auth) {
    app = app ?? initializeApp(config);
    auth = getAuth(app);
  }
  return auth;
}

function requireAuth(): Auth {
  const instance = getFirebaseAuth();
  if (!instance) throw new FirebaseSignInError("auth/not-configured");
  return instance;
}

/** Opens the Google account picker. Resolves once the builder is signed in to Firebase. */
export async function signInWithGoogle(): Promise<void> {
  const instance = requireAuth();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try {
    await signInWithPopup(instance, provider);
  } catch (error) {
    throw translate(error);
  }
}

/** Creates a Firebase account for the given email and password. */
export async function signUpWithEmail(email: string, password: string): Promise<void> {
  const instance = requireAuth();
  try {
    await createUserWithEmailAndPassword(instance, email, password);
  } catch (error) {
    throw translate(error);
  }
}

/** Signs an existing Firebase account in. */
export async function signInWithEmail(email: string, password: string): Promise<void> {
  const instance = requireAuth();
  try {
    await signInWithEmailAndPassword(instance, email, password);
  } catch (error) {
    throw translate(error);
  }
}

/** Clears the Firebase session. Safe to call when Firebase is not configured. */
export async function signOutFirebase(): Promise<void> {
  const instance = getFirebaseAuth();
  if (!instance) return;
  try {
    await signOut(instance);
  } catch (error) {
    throw translate(error);
  }
}

/** A fresh ID token for the signed-in builder, or null when nobody is signed in. */
export async function getFirebaseIdToken(): Promise<string | null> {
  const instance = getFirebaseAuth();
  const user: User | null = instance?.currentUser ?? null;
  if (!user) return null;
  try {
    return await readIdToken(user);
  } catch (error) {
    throw translate(error);
  }
}

/** The signed-in builder's display name, when Firebase has one. */
export function getFirebaseDisplayName(): string | null {
  const instance = getFirebaseAuth();
  const name = instance?.currentUser?.displayName?.trim();
  return name ? name : null;
}
