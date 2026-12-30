/**
 * Server-side verification of Firebase ID tokens.
 *
 * A browser gets an ID token from the Firebase client SDK. Before this app will treat that
 * token as proof of identity it must be checked the way Firebase documents: the signature is
 * RS256 over `header.payload` with a key from Google's published certificate set, and the
 * claims must name our project and still be valid. Everything here fails closed and returns a
 * typed result — a bad token is data, never an exception.
 *
 * No SDK and no npm dependency is involved: `node:crypto` verifies the signature and the
 * certificate document is fetched over plain HTTPS.
 */
import { createPublicKey, verify as verifySignature, X509Certificate } from "node:crypto";
import type { KeyObject } from "node:crypto";
import { firebaseProjectId } from "./config";

/** Google's certificate set for Firebase ID tokens. Public information, not a secret. */
export const FIREBASE_CERT_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

/** Certificate caching is capped at one hour even if Google asks for longer. */
const MAX_CERT_TTL_MS = 60 * 60 * 1000;
const DEFAULT_CERT_TTL_MS = 60 * 60 * 1000;
/** Never hold more than a handful of keys; the real set has two or three. */
const MAX_CACHED_KEYS = 32;
/** Tolerance for clock drift between Google's clocks and ours. */
const CLOCK_SKEW_SECONDS = 60;

/** The parts of a verified token this app actually uses. */
export type FirebaseClaims = {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  provider: string | null;
};

export type TokenFailureReason =
  | "expired"
  | "bad-signature"
  | "wrong-audience"
  | "malformed"
  | "certs-unavailable"
  | "unknown-kid";

export type VerifyTokenResult = { ok: true; claims: FirebaseClaims } | { ok: false; reason: TokenFailureReason };

export type VerifyTokenOptions = {
  /** Injected in tests; production uses the global `fetch`. */
  fetchImpl?: typeof fetch;
  /** Current time in milliseconds since the epoch. Injected in tests. */
  now?: () => number;
  /** Overrides the configured project id; used by callers that know better. */
  projectId?: string;
};

type CachedKey = { key: KeyObject; expiresAt: number };

/** kid -> public key, with the expiry taken from the certificate response. */
const keyCache = new Map<string, CachedKey>();

/**
 * When we last asked Google for the certificate document, and whether it worked. Without this
 * an attacker could mint tokens with random key ids and turn every request into an outbound
 * fetch; with it, one lookup serves every rejection inside the window.
 */
const REFRESH_INTERVAL_MS = 5000;
let lastFetchAt = 0;
let lastFetchOk = false;

const fail = (reason: TokenFailureReason): VerifyTokenResult => ({ ok: false, reason });

/**
 * Decode the base64url segment of a JWT into a JSON object.
 * Returns null for anything that is not a JSON object, which is the only shape we accept.
 */
function decodeSegment(segment: string): Record<string, unknown> | null {
  if (!segment) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(segment, "base64url").toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Seconds since the epoch, or null when the claim is not a usable number. */
function seconds(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * The lifetime to cache a certificate document for, from `Cache-Control: max-age`.
 * Anything unreadable falls back to the full hour, and anything large is capped at it.
 */
function certTtlMs(cacheControl: string | null): number {
  const match = /max-age\s*=\s*(\d+)/i.exec(cacheControl ?? "");
  if (!match) return DEFAULT_CERT_TTL_MS;
  const seconds = Number(match[1]);
  if (!Number.isFinite(seconds)) return DEFAULT_CERT_TTL_MS;
  return Math.min(seconds * 1000, MAX_CERT_TTL_MS);
}

/**
 * The public key inside one entry of the certificate document. Google publishes X.509
 * certificates; a bare `PUBLIC KEY` block is accepted too, because it carries exactly the
 * same public-key material over the same authenticated HTTPS response.
 */
function certificateKey(pem: string): KeyObject | null {
  const key = pem.includes("-----BEGIN CERTIFICATE-----") ? new X509Certificate(pem).publicKey : createPublicKey(pem);
  if (key.type !== "public") return null;
  if (key.asymmetricKeyType !== "rsa") return null;
  return key;
}

/**
 * Fetch Google's certificate document and cache every key in it under its `kid`.
 * Returns false when the document cannot be fetched or parsed, so callers fail closed.
 */
async function refreshKeys(fetchImpl: typeof fetch, now: () => number): Promise<boolean> {
  lastFetchAt = now();
  lastFetchOk = false;
  let response: Response;
  try {
    response = await fetchImpl(FIREBASE_CERT_URL, {
      // Cached by us, so an HTTP cache in front of us would only add staleness we cannot see.
      cache: "no-store",
      headers: { accept: "application/json" },
    });
  } catch {
    return false;
  }
  if (!response.ok) return false;

  let document: unknown;
  try {
    document = await response.json();
  } catch {
    return false;
  }
  if (!document || typeof document !== "object" || Array.isArray(document)) return false;

  const expiresAt = now() + certTtlMs(response.headers.get("cache-control"));
  let stored = 0;
  for (const [kid, pem] of Object.entries(document as Record<string, unknown>)) {
    if (typeof pem !== "string" || !pem.trim()) continue;
    try {
      const key = certificateKey(pem);
      if (!key) continue;
      // Keep the cache bounded in the face of a surprising document.
      if (keyCache.size >= MAX_CACHED_KEYS && !keyCache.has(kid)) keyCache.delete(keyCache.keys().next().value as string);
      keyCache.set(kid, { key, expiresAt });
      stored += 1;
    } catch {
      // One unreadable certificate must not poison the rest of the set.
      continue;
    }
  }
  lastFetchOk = stored > 0;
  return lastFetchOk;
}

/**
 * The public key for a `kid`, from cache when it is fresh, otherwise from Google.
 * Unknown kids force a refresh first because Google rotates keys without warning.
 */
async function publicKeyFor(
  kid: string,
  fetchImpl: typeof fetch,
  now: () => number,
): Promise<{ key: KeyObject } | { failure: TokenFailureReason }> {
  const cached = keyCache.get(kid);
  if (cached && cached.expiresAt > now()) return { key: cached.key };

  // A key id we cannot place, straight after a lookup, is a key id this set does not have.
  if (now() - lastFetchAt < REFRESH_INTERVAL_MS) {
    return { failure: lastFetchOk ? "unknown-kid" : "certs-unavailable" };
  }

  const refreshed = await refreshKeys(fetchImpl, now);
  if (!refreshed) return { failure: "certs-unavailable" };

  const fresh = keyCache.get(kid);
  if (fresh && fresh.expiresAt > now()) return { key: fresh.key };
  return { failure: "unknown-kid" };
}

/**
 * Verify a Firebase ID token. Never throws: every rejection comes back as `{ ok: false }`
 * with a reason the caller can map to a response, and nothing about the token is logged.
 */
export async function verifyFirebaseIdToken(
  token: string,
  options: VerifyTokenOptions = {},
): Promise<VerifyTokenResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  const projectId = options.projectId?.trim() || firebaseProjectId();

  if (typeof token !== "string") return fail("malformed");
  const parts = token.trim().split(".");
  if (parts.length !== 3) return fail("malformed");
  const [rawHeader, rawPayload, rawSignature] = parts;

  const header = decodeSegment(rawHeader);
  if (!header) return fail("malformed");
  // Only RS256 is acceptable. `none` and HMAC algorithms are the classic confusion attacks,
  // and a token that names any other algorithm is never trusted whatever its key claims.
  if (header.alg !== "RS256") return fail("bad-signature");
  const kid = typeof header.kid === "string" ? header.kid.trim() : "";
  if (!kid) return fail("malformed");

  const payload = decodeSegment(rawPayload);
  if (!payload) return fail("malformed");
  if (!rawSignature) return fail("bad-signature");

  const resolved = await publicKeyFor(kid, fetchImpl, now);
  if (!("key" in resolved)) return fail(resolved.failure);
  const key = resolved.key;

  let signatureOk = false;
  try {
    signatureOk = verifySignature(
      "RSA-SHA256",
      Buffer.from(`${rawHeader}.${rawPayload}`, "utf8"),
      key,
      Buffer.from(rawSignature, "base64url"),
    );
  } catch {
    signatureOk = false;
  }
  if (!signatureOk) return fail("bad-signature");

  /* --------------------------------- claims --------------------------------- */
  // Only now that the token is provably minted by Google for some project do the claims mean
  // anything. A token for another Firebase project is answered as a wrong-audience token: it
  // is well formed and signed, it simply is not ours.
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) return fail("wrong-audience");
  if (payload.aud !== projectId) return fail("wrong-audience");

  const nowSeconds = Math.floor(now() / 1000);
  const exp = seconds(payload.exp);
  // An expiry in the past is the one failure worth naming separately, because the client can
  // act on it by refreshing the token.
  if (exp === null) return fail("malformed");
  if (exp <= nowSeconds) return fail("expired");

  const iat = seconds(payload.iat);
  if (iat === null || iat > nowSeconds + CLOCK_SKEW_SECONDS) return fail("malformed");

  // auth_time is when the user actually proved who they are. It cannot be in the future and
  // cannot postdate the token that reports it, give or take clock drift.
  const authTime = seconds(payload.auth_time);
  if (authTime === null || authTime <= 0) return fail("malformed");
  if (authTime > nowSeconds + CLOCK_SKEW_SECONDS) return fail("malformed");
  if (authTime > iat + CLOCK_SKEW_SECONDS) return fail("malformed");

  const sub = typeof payload.sub === "string" ? payload.sub.trim() : "";
  if (!sub) return fail("malformed");

  const rawEmail = typeof payload.email === "string" ? payload.email.trim() : "";
  const provider =
    payload.firebase && typeof payload.firebase === "object" && !Array.isArray(payload.firebase)
      ? (payload.firebase as Record<string, unknown>).sign_in_provider
      : null;

  return {
    ok: true,
    claims: {
      uid: sub,
      email: rawEmail ? rawEmail.toLowerCase() : null,
      emailVerified: payload.email_verified === true,
      name: typeof payload.name === "string" && payload.name.trim() ? payload.name.trim() : null,
      provider: typeof provider === "string" && provider ? provider : null,
    },
  };
}

/** Test seam: forget every cached certificate so a fixture set is read from scratch. */
export function clearFirebaseKeyCache(): void {
  keyCache.clear();
  lastFetchAt = 0;
  lastFetchOk = false;
}
