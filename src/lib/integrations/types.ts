/**
 * Shared contract for the admin integrations manager.
 *
 * The registry (registry.ts) describes *what* can be connected; these types describe
 * how it is stored, verified and rendered. Secrets never leave the server in cleartext:
 * the client only ever receives `IntegrationView`, which carries a masked hint.
 */

export type IntegrationCategory = "payments" | "suppliers" | "email" | "ai" | "storage" | "analytics" | "links";

export const CATEGORY_LABELS: Record<IntegrationCategory, string> = {
  payments: "Payments",
  suppliers: "Suppliers & fulfilment",
  email: "Email",
  ai: "AI & automation",
  storage: "Storage & media",
  analytics: "Analytics & marketing",
  links: "Store links & identity",
};

export const CATEGORY_ORDER: IntegrationCategory[] = [
  "payments",
  "suppliers",
  "email",
  "ai",
  "storage",
  "analytics",
  "links",
];

export type FieldType = "text" | "secret" | "url" | "email" | "select" | "textarea";

export type IntegrationField = {
  /** Storage key, e.g. "secretKey". Stable across releases. */
  key: string;
  label: string;
  type: FieldType;
  placeholder?: string;
  /** One line on where in the vendor dashboard this value lives. */
  help?: string;
  required?: boolean;
  /** Options for a `select` field. The first option is the default. */
  options?: { value: string; label: string }[];
  /** Optional format hint enforced server-side, e.g. "sk_live_…", "whsec_…". */
  prefix?: string;
};

/**
 * How to prove a saved integration works.
 *
 * Every implementation must be a read-only call (or the vendor's own no-op ping) with a
 * short timeout. A test must never create a charge, send an email or place a supplier order.
 */
export type IntegrationTest =
  | { kind: "none" }
  /** GET the URL and accept any 2xx/3xx; used for link-style entries. */
  | { kind: "url"; urlField: string }
  /** Bearer-token GET against a vendor endpoint that lists account data. */
  | { kind: "bearer"; url: string; header?: "authorization" | "x-api-key"; headerPrefix?: string }
  /** HTTP Basic auth GET. */
  | { kind: "basic"; url: string; userField: string; passwordField: string }
  /** POST JSON with a body built from saved fields. */
  | { kind: "json-post"; url: string; body?: Record<string, string> }
  /** Stripe: GET /v1/balance with the secret key. */
  | { kind: "stripe" };

export type IntegrationDefinition = {
  /** Stable id used in URLs, storage and the guide. Lowercase, hyphenated. */
  id: string;
  name: string;
  category: IntegrationCategory;
  /** One sentence on what connecting it unlocks. */
  tagline: string;
  /** Vendor dashboard / documentation home. Required. */
  docsUrl: string;
  /** Where to create an account, when different from docsUrl. */
  signupUrl?: string;
  /** Plain-words headline cost, e.g. "2.9% + 30¢ per successful charge". */
  cost?: string;
  fields: IntegrationField[];
  test: IntegrationTest;
  /** Ordered "where to click" steps shown in the tutorial. */
  setupSteps: string[];
  /** Things that bite people. Shown as a warning list. */
  gotchas?: string[];
  /** Environment variables that can supply the same values (env wins over stored). */
  env?: string[];
  /** Marks the few integrations the launch checklist depends on. */
  essential?: boolean;
};

export type IntegrationStatus = "connected" | "error" | "unverified";

/** Server-side stored row. `secrets` is a JSON object of ciphertext per field key. */
export type IntegrationRecord = {
  id: string;
  values: Record<string, string>;
  secrets: Record<string, string>;
  status: IntegrationStatus;
  lastCheckedAt: string | null;
  lastError: string | null;
  updatedAt: string | null;
};

/** What the admin UI receives. Never includes a secret value. */
export type IntegrationView = {
  id: string;
  values: Record<string, string>;
  /** Per secret field: whether something is stored, plus a safe masked hint. */
  secrets: Record<string, { stored: boolean; hint: string }>;
  status: IntegrationStatus;
  lastCheckedAt: string | null;
  lastError: string | null;
  updatedAt: string | null;
  /** True when required values arrive from environment variables rather than the database. */
  fromEnv: boolean;
};

export type IntegrationTestResult = {
  ok: boolean;
  /** Safe, human-readable result. Never echoes a secret. */
  message: string;
  /** Fields the vendor rejected, when it says so. */
  badFields?: string[];
  checkedAt: string;
};
