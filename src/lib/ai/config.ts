/**
 * Per-assistant model configuration: the admin's choice between a local agent and a vendor API.
 *
 * Two assistants are configured independently. `shop` is the customer-facing assistant and
 * `builder` is the shop-builder helper. Each stores its own provider, model, key (encrypted with
 * the same key material as integrations), prompt additions, advanced rules and RAG settings.
 *
 * Backwards compatibility is deliberate: until an admin saves a configuration the old behaviour is
 * untouched, because `resolveAssistantModel` reports "no configuration" and the assistant falls
 * back to its existing integrations entry and environment variables. Saving a configuration makes
 * that choice authoritative, including "local", which is the only way an admin can switch a vendor
 * key off without deleting it.
 */
import { db } from "../db";
import { isPublicHttpsUrl } from "../net-guard";
import { decryptSecret, encryptSecret } from "../integrations/crypto";
import { secretCipherKey } from "../integrations/store";
import { getProvider, PROVIDER_IDS, type Protocol } from "./catalog";

export const AI_SETTING_KEY = "ai-assistants";
export const ASSISTANT_ROLES = ["shop", "builder"] as const;

export type AssistantRole = (typeof ASSISTANT_ROLES)[number];
export type AssistantMode = "local" | "api";

export type AssistantConfig = {
  mode: AssistantMode;
  provider: string;
  model: string;
  /** Overrides the provider default, for self-hosted gateways. */
  baseUrl: string;
  temperature: number;
  maxTokens: number;
  /** The admin's extra standing instructions, appended to the base prompt. */
  systemPrompt: string;
  /** Hard rules, kept separate so they are easy to audit and are always appended last. */
  rules: string;
  ragEnabled: boolean;
  ragTopK: number;
  /** Ciphertext. Never leaves the server. */
  encryptedKey: string;
  /** Last four characters of the saved key, for the admin to recognise it. */
  keyHint: string;
  updatedAt: string | null;
};

export type AiConfig = Record<AssistantRole, AssistantConfig>;

export type ResolvedModel = {
  role: AssistantRole;
  provider: string;
  protocol: Protocol;
  baseUrl: string;
  model: string;
  apiKey: string;
  temperature: number;
  maxTokens: number;
  systemPrompt: string;
  rules: string;
  ragEnabled: boolean;
  ragTopK: number;
};

const MAX_PROMPT = 4000;
const MAX_RULES = 4000;
const MAX_MODEL_ID = 120;

export const DEFAULT_ASSISTANT: AssistantConfig = {
  mode: "local",
  provider: "openai",
  model: "gpt-4o-mini",
  baseUrl: "",
  temperature: 0.2,
  maxTokens: 320,
  systemPrompt: "",
  rules: "",
  ragEnabled: true,
  ragTopK: 4,
  encryptedKey: "",
  keyHint: "",
  updatedAt: null,
};

function text(value: unknown, maxLength: number): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function bounded(value: unknown, fallback: number, min: number, max: number): number {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function parseAssistant(raw: unknown): AssistantConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...DEFAULT_ASSISTANT };
  const record = raw as Record<string, unknown>;
  const providerId =
    typeof record.provider === "string" && PROVIDER_IDS.includes(record.provider) ? record.provider : "openai";
  const provider = getProvider(providerId);
  const model = text(record.model, MAX_MODEL_ID) || provider?.models[0]?.id || DEFAULT_ASSISTANT.model;
  return {
    mode: oneOf(record.mode, ["local", "api"] as const, DEFAULT_ASSISTANT.mode),
    provider: providerId,
    model,
    baseUrl: text(record.baseUrl, 300),
    temperature: bounded(record.temperature, DEFAULT_ASSISTANT.temperature, 0, 1),
    maxTokens: Math.round(bounded(record.maxTokens, DEFAULT_ASSISTANT.maxTokens, 64, 2000)),
    systemPrompt: text(record.systemPrompt, MAX_PROMPT),
    rules: text(record.rules, MAX_RULES),
    ragEnabled: record.ragEnabled !== false,
    ragTopK: Math.round(bounded(record.ragTopK, DEFAULT_ASSISTANT.ragTopK, 1, 8)),
    encryptedKey: typeof record.encryptedKey === "string" ? record.encryptedKey : "",
    keyHint: typeof record.keyHint === "string" ? record.keyHint.slice(0, 8) : "",
    updatedAt: typeof record.updatedAt === "string" ? record.updatedAt : null,
  };
}

function readRaw(): Record<string, unknown> | null {
  const row = db().prepare("SELECT value FROM settings WHERE key = ?").get(AI_SETTING_KEY) as
    | { value: string }
    | undefined;
  if (!row) return null;
  try {
    const parsed: unknown = JSON.parse(row.value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** The saved configuration, or defaults when the admin has never saved one. */
export function getAiConfig(): AiConfig {
  const raw = readRaw();
  return {
    shop: parseAssistant(raw?.shop),
    builder: parseAssistant(raw?.builder),
  };
}

/** True once an admin has saved a choice, which is what makes "local" authoritative. */
export function hasAiConfig(): boolean {
  return readRaw() !== null;
}

export type PublicAssistantConfig = Omit<AssistantConfig, "encryptedKey"> & { hasKey: boolean };

/** What the admin UI may see: everything except the ciphertext. */
export function getPublicAiConfig(): Record<AssistantRole, PublicAssistantConfig> {
  const config = getAiConfig();
  const hide = ({ encryptedKey, ...rest }: AssistantConfig): PublicAssistantConfig => ({
    ...rest,
    hasKey: encryptedKey.length > 0,
  });
  return { shop: hide(config.shop), builder: hide(config.builder) };
}

export type ConfigUpdate = {
  mode?: unknown;
  provider?: unknown;
  model?: unknown;
  baseUrl?: unknown;
  temperature?: unknown;
  maxTokens?: unknown;
  systemPrompt?: unknown;
  rules?: unknown;
  ragEnabled?: unknown;
  ragTopK?: unknown;
  /** New plaintext key. Empty string leaves the saved key alone; `clearKey` removes it. */
  apiKey?: unknown;
  clearKey?: unknown;
};

function providerOrDefault(providerId: string, model: string, baseUrl: string): { model: string; baseUrl: string } {
  const provider = getProvider(providerId);
  return {
    model: model || provider?.models[0]?.id || DEFAULT_ASSISTANT.model,
    baseUrl: baseUrl || provider?.baseUrl || "",
  };
}

/** Validate and save one assistant's configuration. Throws on an impossible provider. */
export function updateAssistantConfig(role: AssistantRole, update: ConfigUpdate): AssistantConfig {
  const current = getAiConfig()[role];
  const provider = typeof update.provider === "string" ? update.provider.trim() : current.provider;
  if (!PROVIDER_IDS.includes(provider)) throw new Error(`Unknown provider "${provider.slice(0, 40)}".`);

  // Switching provider must not silently carry the old vendor's endpoint or model id: an admin who
  // changes OpenAI to Mistral expects Mistral's URL, not a cached OpenAI one. A base URL that was
  // customised is still kept, because that is a deliberate gateway choice.
  const switching = provider !== current.provider;
  const previous = getProvider(current.provider);
  const previousBase = previous?.baseUrl ?? "";
  const customBase = current.baseUrl !== "" && current.baseUrl !== previousBase;
  const keepBase = !switching || customBase;
  const model = update.model === undefined ? (switching ? "" : current.model) : text(update.model, MAX_MODEL_ID);
  const baseUrl =
    update.baseUrl !== undefined ? text(update.baseUrl, 300) : keepBase ? current.baseUrl : "";
  // A configured gateway is fetched by the server, so it must be a public HTTPS endpoint.
  if (baseUrl && !isPublicHttpsUrl(baseUrl)) {
    throw new Error("Use a public https:// base URL. Local and private addresses are not allowed.");
  }
  const resolved = providerOrDefault(provider, model, baseUrl);

  let encryptedKey = current.encryptedKey;
  let keyHint = current.keyHint;
  if (update.clearKey === true) {
    encryptedKey = "";
    keyHint = "";
  } else if (typeof update.apiKey === "string" && update.apiKey.trim() !== "") {
    const plain = update.apiKey.trim();
    if (plain.length > 400) throw new Error("That API key is too long.");
    encryptedKey = encryptSecret(plain, secretCipherKey());
    keyHint = plain.slice(-4);
  }

  const next: AssistantConfig = {
    mode: oneOf(update.mode, ["local", "api"] as const, current.mode),
    provider,
    model: resolved.model,
    baseUrl: resolved.baseUrl,
    temperature: bounded(update.temperature, current.temperature, 0, 1),
    maxTokens: Math.round(bounded(update.maxTokens, current.maxTokens, 64, 2000)),
    systemPrompt:
      update.systemPrompt === undefined ? current.systemPrompt : text(update.systemPrompt, MAX_PROMPT),
    rules: update.rules === undefined ? current.rules : text(update.rules, MAX_RULES),
    ragEnabled: update.ragEnabled === undefined ? current.ragEnabled : update.ragEnabled !== false,
    ragTopK: Math.round(bounded(update.ragTopK, current.ragTopK, 1, 8)),
    encryptedKey,
    keyHint,
    updatedAt: new Date().toISOString(),
  };

  const config = getAiConfig();
  config[role] = next;
  db()
    .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
    .run(AI_SETTING_KEY, JSON.stringify(config));
  return next;
}

/**
 * Resolve a usable model, or null when the assistant should stay local.
 *
 * A saved configuration wins outright: mode "local" means null even when a key exists, which is the
 * admin's explicit choice. With no saved configuration the caller keeps its legacy behaviour.
 */
export function resolveAssistantModel(role: AssistantRole): ResolvedModel | null {
  if (!hasAiConfig()) return null;
  const config = getAiConfig()[role];
  if (config.mode !== "api") return null;

  const provider = getProvider(config.provider);
  if (!provider) return null;
  let apiKey = "";
  if (config.encryptedKey) {
    apiKey = decryptSecret(config.encryptedKey, secretCipherKey()) ?? "";
  }
  if (!apiKey && provider.envKey) apiKey = (process.env[provider.envKey] ?? "").trim();
  if (!apiKey && !provider.keyOptional) return null;

  const baseUrl = (config.baseUrl || provider.baseUrl).replace(/\/+$/, "");
  if (!baseUrl) return null;
  return {
    role,
    provider: config.provider,
    protocol: provider.protocol,
    baseUrl,
    model: config.model,
    apiKey,
    temperature: config.temperature,
    maxTokens: config.maxTokens,
    systemPrompt: config.systemPrompt,
    rules: config.rules,
    ragEnabled: config.ragEnabled,
    ragTopK: config.ragTopK,
  };
}
