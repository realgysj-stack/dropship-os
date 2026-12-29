import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";

/**
 * Secret handling for stored integration credentials.
 *
 * Threat model, stated honestly: these values sit in the same SQLite file as everything
 * else, so encryption only helps against someone who gets a copy of the database without
 * the application's environment. That is worth having, but it is not a substitute for a
 * real secret manager, and the admin UI says so.
 *
 * Key precedence:
 *   1. INTEGRATION_ENCRYPTION_KEY  — 32-byte base64 or hex. Strongest, survives redeploys.
 *   2. Derived from ADMIN_PASSWORD — stable for the deployment, no extra config.
 *   3. Generated and stored in the settings table — protects against casual inspection only.
 */

const CIPHER = "aes-256-gcm";
const VERSION = "v1";

export type KeySource = "env" | "admin-password" | "local";

let cachedKey: { key: Buffer; source: KeySource } | null = null;

/** Parse a 32-byte key from base64 or hex, or null when the value is unusable. */
export function parseKeyMaterial(raw: string | undefined | null): Buffer | null {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) return null;
  try {
    const fromBase64 = Buffer.from(value, "base64");
    if (fromBase64.length === 32) return fromBase64;
  } catch {
    // fall through to hex
  }
  if (/^[0-9a-fA-F]{64}$/.test(value)) return Buffer.from(value, "hex");
  return null;
}

/**
 * Resolve the encryption key. `localKey` is supplied by the caller (read from the settings
 * table) so this module stays free of database imports and easy to test.
 */
export function resolveKey(options: { envKey?: string; adminPassword?: string; localKey?: string } = {}): {
  key: Buffer;
  source: KeySource;
} {
  if (cachedKey) return cachedKey;

  const fromEnv = parseKeyMaterial(options.envKey ?? process.env.INTEGRATION_ENCRYPTION_KEY);
  if (fromEnv) {
    cachedKey = { key: fromEnv, source: "env" };
    return cachedKey;
  }

  const password = options.adminPassword ?? process.env.ADMIN_PASSWORD;
  if (password && password.length > 0) {
    // Fixed salt: the goal is key stability across restarts, not password hashing.
    cachedKey = { key: scryptSync(password, "dropship-os-integrations", 32), source: "admin-password" };
    return cachedKey;
  }

  const local = parseKeyMaterial(options.localKey);
  if (local) {
    cachedKey = { key: local, source: "local" };
    return cachedKey;
  }

  // No key material at all: generate one. The caller persists it.
  cachedKey = { key: randomBytes(32), source: "local" };
  return cachedKey;
}

/** Forget the cached key. Used by tests and by the settings rotation path. */
export function resetKeyCache(): void {
  cachedKey = null;
}

/** Encrypt one secret. Returns `v1.<iv>.<tag>.<cipher>`, all hex. */
export function encryptSecret(plaintext: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(CIPHER, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("hex"), tag.toString("hex"), ciphertext.toString("hex")].join(".");
}

/** Decrypt one secret. Returns null on any tampering or format problem — never throws. */
export function decryptSecret(payload: string, key: Buffer): string | null {
  if (typeof payload !== "string") return null;
  const parts = payload.split(".");
  if (parts.length !== 4 || parts[0] !== VERSION) return null;
  const [, ivHex, tagHex, dataHex] = parts;
  if (!ivHex || !tagHex || !dataHex) return null;
  try {
    const decipher = createDecipheriv(CIPHER, key, Buffer.from(ivHex, "hex"));
    decipher.setAuthTag(Buffer.from(tagHex, "hex"));
    return Buffer.concat([decipher.update(Buffer.from(dataHex, "hex")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** True when a stored value looks like ciphertext this module produced. */
export function isCiphertext(value: unknown): value is string {
  return typeof value === "string" && value.startsWith(`${VERSION}.`) && value.split(".").length === 4;
}

/**
 * Safe display hint for a stored secret: the last four characters when long enough,
 * otherwise just "stored". Never returns more than four characters of the secret.
 */
export function maskSecret(plaintext: string | null): string {
  if (!plaintext) return "stored";
  const value = plaintext.trim();
  if (value.length < 12) return "stored";
  return `••••${value.slice(-4)}`;
}
