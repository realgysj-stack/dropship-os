/**
 * Firebase ID tokens: the verifier on its own, and the merchant session endpoint that
 * depends on it.
 *
 * No network and no real certificates are involved. Signing keys come from
 * `crypto.generateKeyPairSync`, and the certificate document is a stub the verifier is handed
 * through its `fetchImpl` option (or the global `fetch` for the route, which cannot take
 * options).
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { generateKeyPairSync, sign as signPayload, type KeyObject } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clearFirebaseKeyCache, verifyFirebaseIdToken } from "@/lib/firebase/verify";

let db: typeof import("@/lib/db").db;
let sessionRoute: typeof import("@/app/api/merchants/session/route");
let meRoute: typeof import("@/app/api/merchants/me/route");
let signupRoute: typeof import("@/app/api/merchants/route");

beforeAll(async () => {
  process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), "elberto-firebase-")), "test.db");
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = "elberto-shops";
  db = (await import("@/lib/db")).db;
  sessionRoute = await import("@/app/api/merchants/session/route");
  meRoute = await import("@/app/api/merchants/me/route");
  signupRoute = await import("@/app/api/merchants/route");
});

beforeEach(() => {
  vi.unstubAllGlobals();
  clearFirebaseKeyCache();
});

const PROJECT = "elberto-shops";
const BASE = "http://localhost";

/* ------------------------------- token making ------------------------------ */

const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const otherKeys = generateKeyPairSync("rsa", { modulusLength: 2048 });

function publicPem(key: KeyObject): string {
  return key.export({ type: "spki", format: "pem" }).toString();
}

const b64 = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString("base64url");

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

type Claims = Record<string, unknown>;

/** Claims a healthy Firebase token carries, overridable per test. */
function claimsFor(email: string, overrides: Claims = {}): Claims {
  const now = nowSeconds();
  return {
    iss: `https://securetoken.google.com/${PROJECT}`,
    aud: PROJECT,
    sub: `uid-${email.split("@")[0]}`,
    exp: now + 3600,
    iat: now,
    auth_time: now,
    email,
    email_verified: true,
    name: "Ada Lovelace",
    firebase: { sign_in_provider: "password" },
    ...overrides,
  };
}

/** Sign a JWT fixture. Every knob exists so a test can break exactly one thing. */
function makeToken(
  claims: Claims,
  options: { key?: KeyObject; kid?: string; alg?: string } = {},
): string {
  const header = { alg: options.alg ?? "RS256", kid: options.kid ?? "test-kid", typ: "JWT" };
  const signingInput = `${b64(header)}.${b64(claims)}`;
  const signature = signPayload("sha256", Buffer.from(signingInput, "utf8"), options.key ?? keys.privateKey);
  return `${signingInput}.${signature.toString("base64url")}`;
}

/** A stub certificate document served over the stubbed fetch. */
function certFetch(certs: Record<string, string> = { "test-kid": publicPem(keys.publicKey) }) {
  return vi.fn(
    async () =>
      new Response(JSON.stringify(certs), {
        status: 200,
        headers: { "content-type": "application/json", "cache-control": "public, max-age=3600" },
      }),
  );
}

/** Route tests cannot pass options, so the certificate document arrives via global fetch. */
function stubCerts(certs?: Record<string, string>) {
  const fetchImpl = certFetch(certs);
  vi.stubGlobal("fetch", fetchImpl);
  return fetchImpl;
}

/* --------------------------------- requests -------------------------------- */

function post(path: string, body: unknown, token?: string) {
  return new Request(`${BASE}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
}

function get(path: string, headers: Record<string, string> = {}) {
  return new Request(`${BASE}${path}`, { method: "GET", headers });
}

function sessionCount(): number {
  return (db().prepare("SELECT COUNT(*) AS n FROM merchant_sessions").get() as { n: number }).n;
}

function accountCount(email: string): number {
  return (
    db().prepare("SELECT COUNT(*) AS n FROM merchant_accounts WHERE email = ?").get(email) as { n: number }
  ).n;
}

/* -------------------------------- verifier --------------------------------- */

describe("Firebase ID token verification", () => {
  it("accepts a well-formed token and returns only the claims the app uses", async () => {
    const token = makeToken(claimsFor("ada@example.com"));
    const result = await verifyFirebaseIdToken(token, { fetchImpl: certFetch() as unknown as typeof fetch });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.claims).toEqual({
      uid: "uid-ada",
      email: "ada@example.com",
      emailVerified: true,
      name: "Ada Lovelace",
      provider: "password",
    });
  });

  it("rejects an expired token by name", async () => {
    const past = nowSeconds() - 120;
    const token = makeToken(claimsFor("ada@example.com", { exp: past, iat: past - 60, auth_time: past - 60 }));
    const result = await verifyFirebaseIdToken(token, { fetchImpl: certFetch() as unknown as typeof fetch });
    expect(result).toEqual({ ok: false, reason: "expired" });
  });

  it("rejects a token minted for another audience or project", async () => {
    const wrongAud = makeToken(claimsFor("ada@example.com", { aud: "some-other-project" }));
    const wrongIss = makeToken(claimsFor("ada@example.com", { iss: "https://securetoken.google.com/other" }));

    const fetchImpl = certFetch() as unknown as typeof fetch;
    expect(await verifyFirebaseIdToken(wrongAud, { fetchImpl })).toEqual({ ok: false, reason: "wrong-audience" });
    expect(await verifyFirebaseIdToken(wrongIss, { fetchImpl })).toEqual({ ok: false, reason: "wrong-audience" });
  });

  it("rejects a tampered signature and a mismatched key", async () => {
    const tampered = makeToken(claimsFor("ada@example.com"), { key: otherKeys.privateKey });
    const result = await verifyFirebaseIdToken(tampered, { fetchImpl: certFetch() as unknown as typeof fetch });
    expect(result).toEqual({ ok: false, reason: "bad-signature" });

    // Rewriting the payload invalidates the signature over header.payload.
    const valid = makeToken(claimsFor("ada@example.com"));
    const [header, , signature] = valid.split(".");
    const swapped = `${header}.${b64(claimsFor("mallory@example.com"))}.${signature}`;
    expect(await verifyFirebaseIdToken(swapped, { fetchImpl: certFetch() as unknown as typeof fetch })).toEqual({
      ok: false,
      reason: "bad-signature",
    });
  });

  it("refuses any algorithm other than RS256", async () => {
    const fetchImpl = certFetch() as unknown as typeof fetch;
    for (const alg of ["none", "HS256", "RS512"]) {
      const token = makeToken(claimsFor("ada@example.com"), { alg });
      expect(await verifyFirebaseIdToken(token, { fetchImpl })).toEqual({ ok: false, reason: "bad-signature" });
    }
  });

  it("rejects malformed tokens without throwing", async () => {
    const fetchImpl = certFetch() as unknown as typeof fetch;
    const cases = [
      "",
      "not-a-jwt",
      "a.b",
      "a.b.c",
      `${b64({ alg: "RS256" })}.${b64({ sub: "x" })}.`,
      `${b64({ alg: "RS256" })}.!!!.${Buffer.from("x").toString("base64url")}`,
    ];
    for (const token of cases) {
      const result = await verifyFirebaseIdToken(token, { fetchImpl });
      expect(result.ok).toBe(false);
    }
  });

  it("rejects a token whose key id is not in the certificate document", async () => {
    const token = makeToken(claimsFor("ada@example.com"), { kid: "unknown-kid" });
    const result = await verifyFirebaseIdToken(token, { fetchImpl: certFetch() as unknown as typeof fetch });
    expect(result).toEqual({ ok: false, reason: "unknown-kid" });
  });

  it("fails closed when the certificates cannot be fetched", async () => {
    const token = makeToken(claimsFor("ada@example.com"));
    const offline = vi.fn(async () => {
      throw new Error("network down");
    });
    expect(await verifyFirebaseIdToken(token, { fetchImpl: offline as unknown as typeof fetch })).toEqual({
      ok: false,
      reason: "certs-unavailable",
    });

    const broken = vi.fn(async () => new Response("no", { status: 503 }));
    expect(await verifyFirebaseIdToken(token, { fetchImpl: broken as unknown as typeof fetch })).toEqual({
      ok: false,
      reason: "certs-unavailable",
    });
  });

  it("rejects a token with no subject, and one dated in the future", async () => {
    const fetchImpl = certFetch() as unknown as typeof fetch;
    const noSub = makeToken(claimsFor("ada@example.com", { sub: "" }));
    expect(await verifyFirebaseIdToken(noSub, { fetchImpl })).toEqual({ ok: false, reason: "malformed" });

    const future = nowSeconds() + 3600;
    const futureIssued = makeToken(claimsFor("ada@example.com", { iat: future, auth_time: future }));
    expect(await verifyFirebaseIdToken(futureIssued, { fetchImpl })).toEqual({ ok: false, reason: "malformed" });

    const badAuthTime = makeToken(claimsFor("ada@example.com", { auth_time: nowSeconds() + 7200 }));
    expect(await verifyFirebaseIdToken(badAuthTime, { fetchImpl })).toEqual({ ok: false, reason: "malformed" });
  });

  it("caches certificates and refetches only after the advertised lifetime", async () => {
    // A long-lived fixture, because this test moves the clock by more than an hour.
    const token = makeToken(claimsFor("ada@example.com", { exp: nowSeconds() + 100_000 }));
    const fetchImpl = certFetch();
    // Start from the real clock so the fixture token's own timestamps stay valid; only the
    // certificate expiry is driven by this fake time.
    let clock = Date.now();
    const options = { fetchImpl: fetchImpl as unknown as typeof fetch, now: () => clock };

    expect((await verifyFirebaseIdToken(token, options)).ok).toBe(true);
    expect((await verifyFirebaseIdToken(token, options)).ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    // max-age was one hour, so the key is still good just before it lapses...
    clock += 3599_000;
    expect((await verifyFirebaseIdToken(token, options)).ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    // ...and refetched after it does.
    clock += 2000;
    expect((await verifyFirebaseIdToken(token, options)).ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

/* ------------------------------ the endpoint ------------------------------- */

describe("POST /api/merchants/session with a Firebase ID token", () => {
  it("opens a shop on first sign-in and returns the same shape as a password login", async () => {
    stubCerts();
    const email = "first-timer@example.com";
    const response = await sessionRoute.POST(post("/api/merchants/session", { idToken: makeToken(claimsFor(email)) }));

    expect(response.status).toBe(200);
    const body = (await response.json()) as { token: string; store: { name: string; status: string } };
    expect(typeof body.token).toBe("string");
    expect(body.store.status).toBe("pending_licence");
    // The token's display name becomes the shop name when none was suggested.
    expect(body.store.name).toBe("Ada Lovelace");
    expect(accountCount(email)).toBe(1);

    // The session it hands back is a real merchant session.
    const me = await meRoute.GET(get("/api/merchants/me", { authorization: `Bearer ${body.token}` }));
    expect(me.status).toBe(200);
    const dashboard = (await me.json()) as { merchant: { email: string; name: string } };
    expect(dashboard.merchant.email).toBe(email);
    expect(dashboard.merchant.name).toBe("Ada Lovelace");
  });

  it("uses a suggested shop name and ignores any client-supplied identity", async () => {
    stubCerts();
    const email = "named@example.com";
    const response = await sessionRoute.POST(
      post("/api/merchants/session", {
        idToken: makeToken(claimsFor(email, { name: "Grace Hopper" })),
        storeName: "Named Shop",
        // All of this is a lie the token contradicts, and none of it may be used.
        email: "victim@example.com",
        uid: "uid-victim",
        name: "Somebody Else",
      }),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as { token: string; store: { name: string } };
    expect(body.store.name).toBe("Named Shop");
    expect(accountCount(email)).toBe(1);
    expect(accountCount("victim@example.com")).toBe(0);

    const dashboard = (await (await meRoute.GET(get("/api/merchants/me", { authorization: `Bearer ${body.token}` }))).json()) as {
      merchant: { email: string; name: string };
    };
    expect(dashboard.merchant.email).toBe(email);
    expect(dashboard.merchant.name).toBe("Grace Hopper");
  });

  it("signs an existing merchant in without creating a second account or shop", async () => {
    const email = "returning@example.com";
    const signup = await signupRoute.POST(
      post("/api/merchants", { storeName: "Returning Shop", email, password: "quiet-shop-1" }),
    );
    expect(signup.status).toBe(201);
    const stores = (db().prepare("SELECT COUNT(*) AS n FROM stores").get() as { n: number }).n;

    stubCerts();
    const response = await sessionRoute.POST(post("/api/merchants/session", { idToken: makeToken(claimsFor(email)) }));
    expect(response.status).toBe(200);
    const body = (await response.json()) as { token: string; store: { name: string } };
    expect(body.store.name).toBe("Returning Shop");
    expect(accountCount(email)).toBe(1);
    expect((db().prepare("SELECT COUNT(*) AS n FROM stores").get() as { n: number }).n).toBe(stores);

    const me = await meRoute.GET(get("/api/merchants/me", { authorization: `Bearer ${body.token}` }));
    expect(me.status).toBe(200);
  });

  it("rejects an expired token with a retryable message and creates no session", async () => {
    stubCerts();
    const email = "stale@example.com";
    const past = nowSeconds() - 120;
    const token = makeToken(claimsFor(email, { exp: past, iat: past - 60, auth_time: past - 60 }));

    const before = sessionCount();
    const response = await sessionRoute.POST(post("/api/merchants/session", { idToken: token }));
    expect(response.status).toBe(401);
    expect(((await response.json()) as { error: string }).error).toBe("That sign-in has expired. Please sign in again.");
    expect(sessionCount()).toBe(before);
    expect(accountCount(email)).toBe(0);
  });

  it("rejects a token for the wrong audience, a tampered one and an unknown key", async () => {
    stubCerts();
    const before = sessionCount();
    const bodies = [
      makeToken(claimsFor("wrong-aud@example.com", { aud: "someone-else" })),
      makeToken(claimsFor("tampered@example.com"), { key: otherKeys.privateKey }),
      makeToken(claimsFor("unknown@example.com"), { kid: "not-published" }),
    ];

    for (const idToken of bodies) {
      const response = await sessionRoute.POST(post("/api/merchants/session", { idToken }));
      expect(response.status).toBe(401);
      expect(((await response.json()) as { error: string }).error).toBe("We couldn't verify that sign-in.");
    }
    expect(sessionCount()).toBe(before);
    for (const email of ["wrong-aud@example.com", "tampered@example.com", "unknown@example.com"]) {
      expect(accountCount(email)).toBe(0);
    }
  });

  it("rejects a malformed token and a body that offers both credentials", async () => {
    stubCerts();
    const before = sessionCount();

    const malformed = await sessionRoute.POST(post("/api/merchants/session", { idToken: "not-a-jwt" }));
    expect(malformed.status).toBe(401);

    const both = await sessionRoute.POST(
      post("/api/merchants/session", { idToken: makeToken(claimsFor("both@example.com")), password: "quiet-shop-1" }),
    );
    expect(both.status).toBe(400);
    expect(sessionCount()).toBe(before);
  });

  it("still signs in with a password, unchanged", async () => {
    const email = "password-user@example.com";
    const signup = await signupRoute.POST(
      post("/api/merchants", { storeName: "Password Shop", email, password: "quiet-shop-1" }),
    );
    expect(signup.status).toBe(201);

    const good = await sessionRoute.POST(post("/api/merchants/session", { email, password: "quiet-shop-1" }));
    expect(good.status).toBe(200);
    const body = (await good.json()) as { token: string; store: { name: string } };
    expect(body.store.name).toBe("Password Shop");
    expect((await meRoute.GET(get("/api/merchants/me", { authorization: `Bearer ${body.token}` }))).status).toBe(200);

    const bad = await sessionRoute.POST(post("/api/merchants/session", { email, password: "wrong-password" }));
    expect(bad.status).toBe(401);
    expect(((await bad.json()) as { error: string }).error).toBe("Those credentials don't match a merchant account.");
  });
});
