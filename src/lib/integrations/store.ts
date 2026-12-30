import { db } from "../db";
import type {
  IntegrationDefinition,
  IntegrationRecord,
  IntegrationStatus,
  IntegrationView,
} from "./types";
import { decryptSecret, encryptSecret, maskSecret, resolveKey, type KeySource } from "./crypto";

/**
 * Persistence and presentation for stored integrations.
 *
 * Two rules the rest of the admin relies on:
 *   1. A secret is only ever decrypted on the server, and only when it is about to be used
 *      (a connection test, a payment call, or building a masked hint).
 *   2. Environment variables win over stored values. That gives a merchant a way to keep
 *      credentials alive across redeploys on hosts without a persistent disk.
 */

type Row = {
  id: string;
  values_json: string;
  secrets_json: string;
  status: string;
  last_checked_at: string | null;
  last_error: string | null;
  updated_at: string | null;
};

const LOCAL_KEY_SETTING = "integrations-key";

function parseObject(raw: unknown): Record<string, string> {
  if (typeof raw !== "string" || !raw.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === "string") out[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}

function readLocalKey(): string | undefined {
  const row = db().prepare("SELECT value FROM settings WHERE key = ?").get(LOCAL_KEY_SETTING) as
    | { value?: unknown }
    | undefined;
  return typeof row?.value === "string" && row.value ? row.value : undefined;
}

/**
 * Encryption key for this database. When no strong key is configured the generated key is
 * stored alongside the data, which protects against casual inspection only — the UI shows
 * exactly which mode is active.
 */
function key(): Buffer {
  const local = readLocalKey();
  const resolved = resolveKey({ localKey: local });
  if (resolved.source === "local" && !local) {
    db()
      .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
      .run(LOCAL_KEY_SETTING, resolved.key.toString("base64"));
  }
  return resolved.key;
}

export function encryptionInfo(): { source: KeySource; strong: boolean } {
  key();
  const local = readLocalKey();
  const resolved = resolveKey({ localKey: local });
  return { source: resolved.source, strong: resolved.source !== "local" };
}

function rowToRecord(row: Row): IntegrationRecord {
  const status: IntegrationStatus =
    row.status === "connected" || row.status === "error" ? row.status : "unverified";
  return {
    id: row.id,
    values: parseObject(row.values_json),
    secrets: parseObject(row.secrets_json),
    status,
    lastCheckedAt: row.last_checked_at,
    lastError: row.last_error,
    updatedAt: row.updated_at,
  };
}

export function getIntegrationRecord(id: string): IntegrationRecord | null {
  const row = db().prepare("SELECT * FROM integrations WHERE id = ?").get(id) as Row | undefined;
  return row ? rowToRecord(row) : null;
}

export function listIntegrationRecords(): Map<string, IntegrationRecord> {
  const rows = db().prepare("SELECT * FROM integrations").all() as Row[];
  const map = new Map<string, IntegrationRecord>();
  for (const row of rows) map.set(row.id, rowToRecord(row));
  return map;
}

export type SaveInput = {
  /** Non-secret values, already validated. Replaces the stored set. */
  values: Record<string, string>;
  /** Secret fields with a new value. Empty string means "leave unchanged". */
  secrets?: Record<string, string>;
  /** Secret field keys to delete. */
  clearSecrets?: string[];
};

export function saveIntegration(id: string, input: SaveInput): IntegrationRecord {
  const existing = getIntegrationRecord(id);
  const secrets: Record<string, string> = { ...(existing?.secrets ?? {}) };

  for (const key of input.clearSecrets ?? []) delete secrets[key];
  for (const [field, value] of Object.entries(input.secrets ?? {})) {
    if (typeof value !== "string" || value.length === 0) continue;
    secrets[field] = encryptSecret(value, key0());
  }

  db()
    .prepare(
      `INSERT INTO integrations (id, values_json, secrets_json, status, updated_at)
       VALUES (?, ?, ?, ?, datetime('now'))
       ON CONFLICT(id) DO UPDATE SET
         values_json = excluded.values_json,
         secrets_json = excluded.secrets_json,
         status = excluded.status,
         updated_at = excluded.updated_at`,
    )
    .run(
      id,
      JSON.stringify(input.values),
      JSON.stringify(secrets),
      // Any edit invalidates a previous successful check.
      "unverified",
    );

  const saved = getIntegrationRecord(id);
  if (!saved) throw new Error("Integration could not be saved.");
  return saved;
}

/** Small indirection so the crypto key function can be swapped in tests. */
function key0(): Buffer {
  return key();
}

/**
 * The cipher key integrations use, exposed so another module can encrypt its own secrets with the
 * same key material instead of inventing a second scheme. Never log or return this to a client.
 */
export function secretCipherKey(): Buffer {
  return key0();
}

export function clearIntegration(id: string): void {
  db().prepare("DELETE FROM integrations WHERE id = ?").run(id);
}

export function recordCheck(id: string, result: { ok: boolean; message: string }): void {
  db()
    .prepare(
      `UPDATE integrations
         SET status = ?, last_checked_at = datetime('now'), last_error = ?, updated_at = datetime('now')
       WHERE id = ?`,
    )
    .run(result.ok ? "connected" : "error", result.ok ? null : result.message.slice(0, 500), id);
}

/* ------------------------------- environment ------------------------------ */

/** secretKey -> SECRET_KEY */
export function constantCase(fieldKey: string): string {
  return fieldKey
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .toUpperCase();
}

/**
 * The environment variable that supplies a field, if any. A definition lists the variable
 * names it honours; a field matches one exactly (`SMTP_PASSWORD`) or by suffix
 * (`STRIPE_SECRET_KEY` for field `secretKey`).
 */
export function envNameFor(def: IntegrationDefinition, fieldKey: string): string | null {
  const suffix = constantCase(fieldKey);
  const names = def.env ?? [];
  const exact = names.find((name) => name === suffix);
  if (exact) return exact;
  const suffixed = names.find((name) => name.endsWith(`_${suffix}`));
  return suffixed ?? null;
}

function envValue(def: IntegrationDefinition, fieldKey: string): string | null {
  const name = envNameFor(def, fieldKey);
  if (!name) return null;
  const raw = process.env[name];
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
}

/** True when every required field is supplied by the environment rather than the database. */
export function isFromEnv(def: IntegrationDefinition, record: IntegrationRecord | null): boolean {
  const required = def.fields.filter((field) => field.required);
  if (required.length === 0) return false;
  return required.every((field) => envValue(def, field.key) !== null);
}

/* --------------------------------- reading -------------------------------- */

export type ResolvedCredentials = {
  values: Record<string, string>;
  /** Required field keys with no value from either source. */
  missing: string[];
};

/**
 * Merge stored and environment values into plaintext credentials for a server-side call.
 * Never call this from a component that sends its result to the browser.
 */
export function resolveCredentials(def: IntegrationDefinition, record: IntegrationRecord | null): ResolvedCredentials {
  const values: Record<string, string> = { ...(record?.values ?? {}) };
  const secrets = record?.secrets ?? {};
  const keyBuf = key();

  for (const field of def.fields) {
    const fromEnv = envValue(def, field.key);
    if (fromEnv !== null) {
      values[field.key] = fromEnv;
      continue;
    }
    if (field.type === "secret") {
      const cipher = secrets[field.key];
      const plain = cipher ? decryptSecret(cipher, keyBuf) : null;
      if (plain !== null) values[field.key] = plain;
    }
  }

  const missing = def.fields
    .filter((field) => field.required && !String(values[field.key] ?? "").trim())
    .map((field) => field.key);

  return { values, missing };
}

/** Browser-safe projection: values, masked secret hints, status. Never plaintext secrets. */
export function toIntegrationView(def: IntegrationDefinition, record: IntegrationRecord | null): IntegrationView {
  const keyBuf = key();
  const secrets: Record<string, { stored: boolean; hint: string }> = {};

  for (const field of def.fields) {
    if (field.type !== "secret") continue;
    const fromEnv = envValue(def, field.key);
    if (fromEnv !== null) {
      secrets[field.key] = { stored: true, hint: maskSecret(fromEnv) };
      continue;
    }
    const cipher = record?.secrets[field.key];
    const plain = cipher ? decryptSecret(cipher, keyBuf) : null;
    secrets[field.key] = { stored: plain !== null, hint: plain ? maskSecret(plain) : "" };
  }

  const values: Record<string, string> = {};
  for (const field of def.fields) {
    if (field.type === "secret") continue;
    const fromEnv = envValue(def, field.key);
    values[field.key] = fromEnv ?? record?.values[field.key] ?? "";
  }

  return {
    id: def.id,
    values,
    secrets,
    status: record?.status ?? "unverified",
    lastCheckedAt: record?.lastCheckedAt ?? null,
    lastError: record?.lastError ?? null,
    updatedAt: record?.updatedAt ?? null,
    fromEnv: isFromEnv(def, record),
  };
}

/** Required-field completeness, without touching secrets. */
export function isConfigured(def: IntegrationDefinition, record: IntegrationRecord | null): boolean {
  return resolveCredentials(def, record).missing.length === 0;
}
