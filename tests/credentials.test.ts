import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "elberto-credentials-"));
process.env.DATABASE_PATH = path.join(tmpDir, "test.db");

const credentials = await import("@/lib/credentials");
const { db } = await import("@/lib/db");

const ORIGINAL_KEY = process.env.ELBERTO_CREDENTIAL_KEY;
/** A real, correctly-sized base64 key: 32 bytes. */
const KEY_BASE64 = Buffer.alloc(32, 7).toString("base64");
/** A long random-looking string that is not base64 for 32 bytes, so it takes the HKDF path. */
const KEY_DERIVED = "render-generated-value-0123456789-abcdefghijklmnop";
const OTHER_KEY_BASE64 = Buffer.alloc(32, 9).toString("base64");

function setKey(value: string | undefined) {
  if (value === undefined) delete process.env.ELBERTO_CREDENTIAL_KEY;
  else process.env.ELBERTO_CREDENTIAL_KEY = value;
}

afterEach(() => setKey(ORIGINAL_KEY));
afterAll(() => setKey(ORIGINAL_KEY));

describe("credential key material", () => {
  it("uses a base64 value that decodes to exactly 32 bytes", () => {
    const key = credentials.resolveCredentialKey({ ELBERTO_CREDENTIAL_KEY: KEY_BASE64 });
    expect(key.length).toBe(32);
    expect(key.equals(Buffer.alloc(32, 7))).toBe(true);
    key.fill(0);
  });

  it("derives a key with HKDF from a long non-base64 string", () => {
    const key = credentials.resolveCredentialKey({ ELBERTO_CREDENTIAL_KEY: KEY_DERIVED });
    expect(key.length).toBe(32);
    // Deterministic for the same input, which is what lets stored secrets survive redeploys.
    const again = credentials.resolveCredentialKey({ ELBERTO_CREDENTIAL_KEY: KEY_DERIVED });
    expect(key.equals(again)).toBe(true);
    // And distinct from a different string.
    const other = credentials.resolveCredentialKey({ ELBERTO_CREDENTIAL_KEY: `${KEY_DERIVED}x` });
    expect(key.equals(other)).toBe(false);
    key.fill(0);
    again.fill(0);
    other.fill(0);
  });

  it("fails closed when the key is absent", () => {
    expect(() => credentials.resolveCredentialKey({})).toThrow(credentials.CredentialKeyError);
    expect(credentials.credentialKeyConfigured()).toBe(false);
  });

  it("fails closed when the key is too short", () => {
    expect(() => credentials.resolveCredentialKey({ ELBERTO_CREDENTIAL_KEY: "short-key" })).toThrow(
      credentials.CredentialKeyError,
    );
  });

  it("fails closed on an obvious placeholder", () => {
    expect(() => credentials.resolveCredentialKey({ ELBERTO_CREDENTIAL_KEY: "changeme-changeme-changeme-changeme" })).toThrow(
      credentials.CredentialKeyError,
    );
  });

  it("reports a usable key as configured", () => {
    setKey(KEY_BASE64);
    expect(credentials.credentialKeyConfigured()).toBe(true);
  });
});

describe("AES-256-GCM encryption", () => {
  it("round-trips a secret without exposing it in the ciphertext", () => {
    setKey(KEY_BASE64);
    const secret = "sup-secret-api-token-4321";
    const encrypted = credentials.encryptCredential(secret);
    expect(encrypted.last4).toBe("4321");
    expect(encrypted.ciphertext).not.toContain(secret);
    expect(credentials.decryptCredential(encrypted)).toBe(secret);
  });

  it("round-trips with a derived-string key", () => {
    setKey(KEY_DERIVED);
    const encrypted = credentials.encryptCredential("another-supplier-key-wxyz");
    expect(credentials.decryptCredential(encrypted)).toBe("another-supplier-key-wxyz");
  });

  it("rejects tampered ciphertext", () => {
    setKey(KEY_BASE64);
    const encrypted = credentials.encryptCredential("supplier-secret-value");
    const bytes = Buffer.from(encrypted.ciphertext, "base64");
    bytes[0] ^= 0xff;
    expect(() => credentials.decryptCredential({ ...encrypted, ciphertext: bytes.toString("base64") })).toThrow(
      credentials.CredentialDecryptError,
    );
  });

  it("rejects a tampered authentication tag", () => {
    setKey(KEY_BASE64);
    const encrypted = credentials.encryptCredential("supplier-secret-value");
    const tag = Buffer.from(encrypted.tag, "base64");
    tag[0] ^= 0xff;
    expect(() => credentials.decryptCredential({ ...encrypted, tag: tag.toString("base64") })).toThrow(
      credentials.CredentialDecryptError,
    );
  });

  it("rejects decryption with a different key", () => {
    setKey(KEY_BASE64);
    const encrypted = credentials.encryptCredential("supplier-secret-value");
    setKey(OTHER_KEY_BASE64);
    expect(() => credentials.decryptCredential(encrypted)).toThrow(credentials.CredentialDecryptError);
  });

  it("throws a typed key error rather than decrypting when no key is configured", () => {
    setKey(undefined);
    expect(() => credentials.encryptCredential("supplier-secret-value")).toThrow(credentials.CredentialKeyError);
    expect(() =>
      credentials.decryptCredential({ ciphertext: "AAAA", iv: "AAAAAAAAAAAAAAAA", tag: "AAAAAAAAAAAAAAAAAAAAAA==" }),
    ).toThrow(credentials.CredentialKeyError);
  });
});

/* ------------------------------ the HTTP surface ------------------------------ */

let signupRoute: typeof import("@/app/api/merchants/route");
let credentialsRoute: typeof import("@/app/api/merchants/credentials/route");
let credentialRoute: typeof import("@/app/api/merchants/credentials/[id]/route");

const BASE = "http://localhost";

function post(pathname: string, body: unknown, token?: string) {
  return new Request(`${BASE}${pathname}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
}

function get(pathname: string, token?: string) {
  return new Request(`${BASE}${pathname}`, {
    method: "GET",
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
}

function del(pathname: string, token?: string) {
  return new Request(`${BASE}${pathname}`, {
    method: "DELETE",
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
}

async function signup(email: string) {
  const response = await signupRoute.POST(post("/api/merchants", { storeName: `Shop ${email}`, email, password: "quiet-shop-1" }));
  expect(response.status).toBe(201);
  return (await response.json()) as { token: string; store: { id: number; slug: string } };
}

beforeAll(async () => {
  signupRoute = await import("@/app/api/merchants/route");
  credentialsRoute = await import("@/app/api/merchants/credentials/route");
  credentialRoute = await import("@/app/api/merchants/credentials/[id]/route");
});

describe("credential API", () => {
  it("answers 503 and stores nothing when the encryption key is absent", async () => {
    setKey(undefined);
    const { token } = await signup("nokey@example.com");
    const secret = "never-stored-secret-value";
    const response = await credentialsRoute.POST(
      post("/api/merchants/credentials", { provider: "aliexpress", label: "Main", secret }, token),
    );
    expect(response.status).toBe(503);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toEqual({ error: "Credential storage is not configured." });
    expect(JSON.stringify(body)).not.toContain(secret);
    expect(db().prepare("SELECT COUNT(*) AS n FROM store_credentials").get()).toEqual({ n: 0 });

    const list = await credentialsRoute.GET(get("/api/merchants/credentials", token));
    const listBody = (await list.json()) as { configured: boolean; credentials: unknown[] };
    expect(listBody.configured).toBe(false);
    expect(listBody.credentials).toEqual([]);
  });

  it("stores a secret encrypted and never returns it", async () => {
    setKey(KEY_BASE64);
    const { token } = await signup("store-secret@example.com");
    const secret = "supplier-api-secret-9876";
    const response = await credentialsRoute.POST(
      post("/api/merchants/credentials", { provider: "aliexpress", label: "Main", secret }, token),
    );
    expect(response.status).toBe(201);
    const body = (await response.json()) as { credential: Record<string, unknown> };
    expect(body.credential).toMatchObject({ provider: "aliexpress", label: "Main", last4: "9876" });
    expect(body.credential).not.toHaveProperty("secret");
    expect(body.credential).not.toHaveProperty("secret_ciphertext");
    expect(JSON.stringify(body)).not.toContain(secret);

    // Stored as ciphertext, decryptable only by the module, and the plaintext is not in the row.
    const row = db().prepare("SELECT * FROM store_credentials WHERE provider = 'aliexpress' AND label = 'Main'").get() as Record<
      string,
      string
    >;
    expect(row.secret_ciphertext).not.toContain(secret);
    expect(credentials.decryptCredential({
      ciphertext: row.secret_ciphertext,
      iv: row.secret_iv,
      tag: row.secret_tag,
    })).toBe(secret);

    const list = await credentialsRoute.GET(get("/api/merchants/credentials", token));
    const listBody = (await list.json()) as { configured: boolean; credentials: Record<string, unknown>[] };
    expect(listBody.configured).toBe(true);
    expect(listBody.credentials).toHaveLength(1);
    expect(JSON.stringify(listBody)).not.toContain(secret);
    expect(listBody.credentials[0]).not.toHaveProperty("secret_ciphertext");
  });

  it("rejects a duplicate provider and label with a field error", async () => {
    setKey(KEY_BASE64);
    const { token } = await signup("dupe-cred@example.com");
    const first = await credentialsRoute.POST(
      post("/api/merchants/credentials", { provider: "cj", label: "Dropship", secret: "first-secret-1111" }, token),
    );
    expect(first.status).toBe(201);
    const second = await credentialsRoute.POST(
      post("/api/merchants/credentials", { provider: "cj", label: "Dropship", secret: "second-secret-2222" }, token),
    );
    expect(second.status).toBe(400);
    const body = (await second.json()) as { fieldErrors?: Record<string, string> };
    expect(body.fieldErrors?.label).toBeTruthy();
  });

  it("requires a merchant session", async () => {
    expect((await credentialsRoute.GET(get("/api/merchants/credentials"))).status).toBe(401);
    expect(
      (await credentialsRoute.POST(post("/api/merchants/credentials", { provider: "cj", label: "x", secret: "1234" }))).status,
    ).toBe(401);
  });

  it("hides and protects another store's credential", async () => {
    setKey(KEY_BASE64);
    const a = await signup("cred-a@example.com");
    const b = await signup("cred-b@example.com");
    const created = await credentialsRoute.POST(
      post("/api/merchants/credentials", { provider: "cj", label: "A only", secret: "a-secret-3333" }, a.token),
    );
    expect(created.status).toBe(201);
    const { credential } = (await created.json()) as { credential: { id: number } };

    // B's list never shows A's row.
    const listB = (await (await credentialsRoute.GET(get("/api/merchants/credentials", b.token))).json()) as {
      credentials: { id: number }[];
    };
    expect(listB.credentials.some((row) => row.id === credential.id)).toBe(false);

    // B cannot delete A's credential by guessing its id.
    const attack = await credentialRoute.DELETE(del(`/api/merchants/credentials/${credential.id}`, b.token), {
      params: Promise.resolve({ id: String(credential.id) }),
    });
    expect(attack.status).toBe(404);
    expect(db().prepare("SELECT COUNT(*) AS n FROM store_credentials WHERE id = ?").get(credential.id)).toEqual({ n: 1 });

    // A can.
    const own = await credentialRoute.DELETE(del(`/api/merchants/credentials/${credential.id}`, a.token), {
      params: Promise.resolve({ id: String(credential.id) }),
    });
    expect(own.status).toBe(204);
  });
});
