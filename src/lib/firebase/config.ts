/**
 * Firebase project configuration for server-side token checks.
 *
 * Only public identifiers live here: the project id is sent to every browser in the client
 * SDK config anyway, so it is not a secret. No service-account key or API secret is needed,
 * because ID tokens are verified against Google's public certificates.
 */

/** Project used when neither environment variable is set. */
export const DEFAULT_FIREBASE_PROJECT_ID = "elberto-shops";

/**
 * The Firebase project whose ID tokens this deployment accepts.
 *
 * A server-only value wins so one deployment can check a different project than the browser
 * bundle was built for; the public client value is the normal case.
 */
export function firebaseProjectId(): string {
  const candidates = [process.env.FIREBASE_PROJECT_ID, process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID];
  for (const candidate of candidates) {
    const clean = typeof candidate === "string" ? candidate.trim() : "";
    if (clean) return clean;
  }
  return DEFAULT_FIREBASE_PROJECT_ID;
}
