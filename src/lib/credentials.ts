/**
 * Supplier API secrets, encrypted at rest.
 *
 * Threat model, stated honestly: ciphertext sits in the same SQLite file as everything else,
 * so encryption only protects a copy of the database taken without the deployment's
 * environment. It is still worth having, and it is why the plaintext secret never leaves this
 * module once encrypted.
 *
 * Key material comes from `ELBERTO_CREDENTIAL_KEY` only. There is deliberately no derived,
 * default or generated fallback: when the key is missing or unusable every encrypt/decrypt
 * throws a typed error, and the credentials API answers 503 until an operator configures it.
 * That is the difference between "encrypted" and "encrypted with a key everyone can guess".
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { db } from "./db";
import type { Result } from "./merchants";

const CIPHER = "aes-256-gcm";
const KEY_BYTES = 32;
const IV_BYTES = 12;
/** Fixed context for the derived-key path; changing either value invalidates stored secrets. */
const HKDF_SALT = "elberto-credentials-v1";
const HKDF_INFO = "store-credentials";
/** Values that look like a tutorial placeholder are refused rather than treated as a key. */
const PLACEHOLDER_RE = /(change[-_]?me|placeholder|replace[-_]?me|your[-_]?key|example|dummy|secret123)/i;
/** Strict base64: the only shape that may be read as raw key bytes. */
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

/** The deployment has no usable credential key. Callers must fail closed. */
export class CredentialKeyError extends Error {
  readonly code = "credential_key_unconfigured";
  constructor(message = "Credential storage is not configured.") {
    super(message);
    this.name = "CredentialKeyError";
  }
}

/** Stored ciphertext could not be authenticated or decoded. */
export class CredentialDecryptError extends Error {
  readonly code = "credential_decrypt_failed";
  constructor(message = "The stored credential could not be read.") {
    super(message);
    this.name = "CredentialDecryptError";
  }
}

/** Decode raw key bytes, or null when the value is not base64 for exactly 32 bytes. */
function base64Key(value: string): Buffer | null {
  if (value.length % 4 !== 0 || !BASE64_RE.test(value)) return null;
  try {
    const decoded = Buffer.from(value, "base64");
    return decoded.length === KEY_BYTES ? decoded : null;
  } catch {
    return null;
  }
}

/**
 * Resolve the 32-byte AES key.
 *
 * 1. A value that base64-decodes to exactly 32 bytes is used verbatim.
 * 2. Otherwise a string of at least 32 characters is stretched with HKDF-SHA256, so a
 *    generated random string (Render's `generateValue`) is as usable as a pasted key.
 * 3. Anything absent, short or obviously a placeholder fails closed.
 */
export function resolveCredentialKey(
  env: { ELBERTO_CREDENTIAL_KEY?: string } = process.env as { ELBERTO_CREDENTIAL_KEY?: string },
): Buffer {
  const raw = env.ELBERTO_CREDENTIAL_KEY;
  if (typeof raw !== "string") throw new CredentialKeyError();
  const value = raw.trim();
  if (value.length < 32 || PLACEHOLDER_RE.test(value)) throw new CredentialKeyError();

  const direct = base64Key(value);
  if (direct) return direct;

  return Buffer.from(
    hkdfSync("sha256", Buffer.from(value, "utf8"), Buffer.from(HKDF_SALT, "utf8"), Buffer.from(HKDF_INFO, "utf8"), KEY_BYTES),
  );
}

/** True when a key is configured and usable. The API reports this as `configured`. */
export function credentialKeyConfigured(): boolean {
  try {
    resolveCredentialKey().fill(0);
    return true;
  } catch {
    return false;
  }
}

export type EncryptedSecret = {
  ciphertext: string;
  iv: string;
  tag: string;
  /** The last four characters of the plaintext, for zero-knowledge display. */
  last4: string;
};

/** Only these four characters of a secret may ever be shown or stored in the clear. */
export function last4Of(secret: string): string {
  return secret.slice(-4);
}

/** Encrypt one supplier secret. Throws `CredentialKeyError` when no key is configured. */
export function encryptCredential(secret: string): EncryptedSecret {
  const key = resolveCredentialKey();
  const plaintext = Buffer.from(secret, "utf8");
  try {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(CIPHER, key, iv);
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    return {
      ciphertext: ciphertext.toString("base64"),
      iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      last4: last4Of(secret),
    };
  } finally {
    // Wipe the plaintext copy as soon as the cipher has consumed it.
    plaintext.fill(0);
    key.fill(0);
  }
}

export type StoredCiphertext = { ciphertext: string; iv: string; tag: string };

/**
 * Decrypt one supplier secret. Throws `CredentialKeyError` when the deployment has no key and
 * `CredentialDecryptError` when the ciphertext, IV or tag has been tampered with.
 */
export function decryptCredential(input: StoredCiphertext): string {
  // Resolved outside the try so a missing key stays a key error, not a decrypt error.
  const key = resolveCredentialKey();
  try {
    const iv = Buffer.from(input.iv, "base64");
    const tag = Buffer.from(input.tag, "base64");
    const decipher = createDecipheriv(CIPHER, key, iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(Buffer.from(input.ciphertext, "base64")), decipher.final()]);
    try {
      return plaintext.toString("utf8");
    } finally {
      plaintext.fill(0);
    }
  } catch {
    throw new CredentialDecryptError();
  } finally {
    key.fill(0);
  }
}

/* ------------------------------ store credentials ------------------------------ */

type Row = Record<string, unknown>;

const n = (value: unknown): number => (typeof value === "number" ? value : Number(value ?? 0));
const s = (value: unknown): string => (value == null ? "" : String(value));

/** What the workshop may see about a credential: never the ciphertext or the secret. */
export type CredentialView = {
  id: number;
  provider: string;
  label: string;
  last4: string;
  createdAt: string;
  updatedAt: string;
};

export type CredentialInput = { provider: string; label: string; secret: string };

const PROVIDER_RE = /^[A-Za-z0-9._-]{2,40}$/;

function toView(row: Row): CredentialView {
  return {
    id: n(row.id),
    provider: s(row.provider),
    label: s(row.label),
    last4: s(row.last4),
    createdAt: s(row.created_at),
    updatedAt: s(row.updated_at),
  };
}

/** Every credential for one store, masked. Scoped by the caller's resolved store id. */
export function listStoreCredentials(storeId: number): CredentialView[] {
  const rows = db()
    .prepare(
      "SELECT id, provider, label, last4, created_at, updated_at FROM store_credentials WHERE store_id = ? ORDER BY id",
    )
    .all(storeId) as Row[];
  return rows.map(toView);
}

function validateCredentialInput(input: CredentialInput): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  const provider = typeof input.provider === "string" ? input.provider.trim() : "";
  const label = typeof input.label === "string" ? input.label.trim() : "";
  const secret = typeof input.secret === "string" ? input.secret : "";
  if (!PROVIDER_RE.test(provider)) fieldErrors.provider = "Use a provider name of 2 to 40 letters, digits, dots, dashes or underscores.";
  if (label.length < 2 || label.length > 60) fieldErrors.label = "Use a label between 2 and 60 characters.";
  if (secret.length < 4) fieldErrors.secret = "Paste the supplier API secret.";
  else if (secret.length > 2000) fieldErrors.secret = "Use a secret of 2000 characters or fewer.";
  return fieldErrors;
}

/**
 * Store one encrypted supplier secret for a store. The caller passes the store id it resolved
 * from the merchant's session; nothing here reads a store id from a request body.
 */
export function createStoreCredential(storeId: number, input: CredentialInput): Result<CredentialView> {
  const fieldErrors = validateCredentialInput(input);
  if (Object.keys(fieldErrors).length) return { ok: false, error: "Check the highlighted fields.", fieldErrors };

  const provider = input.provider.trim();
  const label = input.label.trim();
  const duplicate = db()
    .prepare("SELECT 1 FROM store_credentials WHERE store_id = ? AND provider = ? AND label = ?")
    .get(storeId, provider, label);
  if (duplicate) {
    return {
      ok: false,
      error: "You already have a credential with that label.",
      fieldErrors: { label: "You already have a credential with that label." },
    };
  }

  const encrypted = encryptCredential(input.secret);
  try {
    const info = db()
      .prepare(
        `INSERT INTO store_credentials (store_id, provider, label, secret_ciphertext, secret_iv, secret_tag, last4)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(storeId, provider, label, encrypted.ciphertext, encrypted.iv, encrypted.tag, encrypted.last4);
    db().prepare("UPDATE stores SET updated_at = datetime('now') WHERE id = ?").run(storeId);
    // The event records which supplier key changed, never any part of the secret.
    db().prepare("INSERT INTO events (type, message, meta) VALUES ('merchant', ?, ?)").run(
      `Supplier credential stored: ${provider} · ${label}`,
      JSON.stringify({ storeId, provider }),
    );
    const row = db()
      .prepare(
        "SELECT id, provider, label, last4, created_at, updated_at FROM store_credentials WHERE id = ? AND store_id = ?",
      )
      .get(Number(info.lastInsertRowid), storeId) as Row | undefined;
    return { ok: true, value: toView(row ?? {}) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("store_credentials.store_id")) {
      return {
        ok: false,
        error: "You already have a credential with that label.",
        fieldErrors: { label: "You already have a credential with that label." },
      };
    }
    console.error("Storing a supplier credential failed", error);
    return { ok: false, error: "We couldn't store that credential. Please try again." };
  }
}

/** Delete one credential, but only when the caller's store owns it. */
export function deleteStoreCredential(storeId: number, id: number): Result<{ id: number }> {
  if (!Number.isInteger(id) || id <= 0) return { ok: false, error: "That credential does not exist." };
  const row = db().prepare("SELECT id, provider, label FROM store_credentials WHERE id = ? AND store_id = ?").get(id, storeId) as
    | Row
    | undefined;
  if (!row) return { ok: false, error: "That credential does not exist." };

  db().prepare("DELETE FROM store_credentials WHERE id = ? AND store_id = ?").run(id, storeId);
  db().prepare("UPDATE stores SET updated_at = datetime('now') WHERE id = ?").run(storeId);
  db().prepare("INSERT INTO events (type, message, meta) VALUES ('merchant', ?, ?)").run(
    `Supplier credential removed: ${s(row.provider)} · ${s(row.label)}`,
    JSON.stringify({ storeId, provider: s(row.provider) }),
  );
  return { ok: true, value: { id } };
}
