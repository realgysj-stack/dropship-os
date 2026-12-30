/**
 * One chat call against whichever vendor the admin chose.
 *
 * The three wire formats differ only in envelope: OpenAI-compatible `chat/completions`, Anthropic
 * `messages`, and Google `generateContent`. Everything else — timeouts, refusal handling,
 * truncation, "never throw" — is shared so the assistants behave identically whichever model is
 * behind them. Vendor error bodies are never logged or surfaced, because they can echo the key.
 */
import type { Protocol } from "./catalog";

export type ChatMessage = { role: "user" | "assistant"; content: string };

export type ChatRequest = {
  protocol: Protocol;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  maxTokens: number;
  system: string;
  messages: ChatMessage[];
  timeoutMs?: number;
  /** Injected in tests; production uses the global fetch. */
  fetchImpl?: typeof fetch;
};

export type ChatFailure =
  | "network"
  | "timeout"
  | "auth"
  | "http"
  | "empty"
  | "refusal"
  | "truncated"
  | "parse";

export type ChatResult = { ok: true; text: string } | { ok: false; reason: ChatFailure; status?: number };

export const DEFAULT_TIMEOUT_MS = 12000;
export const ANTHROPIC_VERSION = "2023-06-01";

function failure(reason: ChatFailure, status?: number): ChatResult {
  return status === undefined ? { ok: false, reason } : { ok: false, reason, status };
}

function trimBase(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, "");
}

/** Shared network step: returns the JSON body or a classified failure. Never throws. */
async function post(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  timeoutMs: number,
  fetchImpl: typeof fetch,
): Promise<{ ok: true; payload: unknown } | { ok: false; reason: ChatFailure; status?: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) {
      const status = response.status;
      if (status === 401 || status === 403) return { ok: false, reason: "auth", status };
      return { ok: false, reason: "http", status };
    }
    try {
      return { ok: true, payload: (await response.json()) as unknown };
    } catch {
      return { ok: false, reason: "parse" };
    }
  } catch (error) {
    const aborted = error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError");
    // Report which kind of failure happened without the URL, since a query-string key would leak.
    return { ok: false, reason: aborted ? "timeout" : "network" };
  } finally {
    clearTimeout(timer);
  }
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function cleanText(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
}

/** OpenAI-compatible envelope, which also covers Groq, Mistral, DeepSeek, xAI, Together, Ollama. */
async function openAiChat(request: ChatRequest, fetchImpl: typeof fetch, timeoutMs: number): Promise<ChatResult> {
  const url = `${trimBase(request.baseUrl)}/chat/completions`;
  const headers: Record<string, string> = request.apiKey ? { authorization: `Bearer ${request.apiKey}` } : {};
  const body = {
    model: request.model,
    temperature: request.temperature,
    max_tokens: request.maxTokens,
    messages: [{ role: "system", content: request.system }, ...request.messages],
  };
  const response = await post(url, headers, body, timeoutMs, fetchImpl);
  if (!response.ok) return failure(response.reason, response.status);

  const payload = record(response.payload);
  const choices = payload?.choices;
  const choice = Array.isArray(choices) ? record(choices[0]) : null;
  if (!choice) return failure("parse");
  if (choice.finish_reason === "length") return failure("truncated");
  const message = record(choice.message);
  if (!message) return failure("parse");
  const refusal = message.refusal ?? choice.refusal;
  if (typeof refusal === "string" && refusal.trim()) return failure("refusal");
  const text = cleanText(message.content);
  return text ? { ok: true, text } : failure("empty");
}

/** Anthropic `messages`: system is a top-level field, not a message. */
async function anthropicChat(request: ChatRequest, fetchImpl: typeof fetch, timeoutMs: number): Promise<ChatResult> {
  const url = `${trimBase(request.baseUrl)}/messages`;
  const headers: Record<string, string> = {
    "anthropic-version": ANTHROPIC_VERSION,
    ...(request.apiKey ? { "x-api-key": request.apiKey } : {}),
  };
  const body = {
    model: request.model,
    system: request.system,
    max_tokens: request.maxTokens,
    temperature: request.temperature,
    messages: request.messages,
  };
  const response = await post(url, headers, body, timeoutMs, fetchImpl);
  if (!response.ok) return failure(response.reason, response.status);

  const payload = record(response.payload);
  if (payload?.stop_reason === "max_tokens") return failure("truncated");
  const content = payload?.content;
  if (!Array.isArray(content)) return failure("parse");
  const text = content
    .map((part) => record(part))
    .filter((part): part is Record<string, unknown> => part !== null && part.type === "text")
    .map((part) => cleanText(part.text))
    .filter(Boolean)
    .join(" ");
  return text ? { ok: true, text } : failure("empty");
}

/** Google `generateContent`: roles are "user"/"model" and the key travels in the query. */
async function googleChat(request: ChatRequest, fetchImpl: typeof fetch, timeoutMs: number): Promise<ChatResult> {
  const base = trimBase(request.baseUrl);
  const model = request.model.replace(/^models\//, "");
  const key = request.apiKey ? `?key=${encodeURIComponent(request.apiKey)}` : "";
  const url = `${base}/models/${encodeURIComponent(model)}:generateContent${key}`;
  const body = {
    systemInstruction: { parts: [{ text: request.system }] },
    contents: request.messages.map((message) => ({
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ text: message.content }],
    })),
    generationConfig: { temperature: request.temperature, maxOutputTokens: request.maxTokens },
  };
  const response = await post(url, {}, body, timeoutMs, fetchImpl);
  if (!response.ok) return failure(response.reason, response.status);

  const payload = record(response.payload);
  const feedback = record(payload?.promptFeedback);
  if (typeof feedback?.blockReason === "string" && feedback.blockReason) return failure("refusal");
  const candidates = payload?.candidates;
  const candidate = Array.isArray(candidates) ? record(candidates[0]) : null;
  if (!candidate) return failure("parse");
  if (candidate.finishReason === "MAX_TOKENS") return failure("truncated");
  if (candidate.finishReason === "SAFETY" || candidate.finishReason === "PROHIBITED_CONTENT") {
    return failure("refusal");
  }
  const content = record(candidate.content);
  const parts = content?.parts;
  if (!Array.isArray(parts)) return failure("parse");
  const text = parts
    .map((part) => record(part))
    .map((part) => cleanText(part?.text))
    .filter(Boolean)
    .join(" ");
  return text ? { ok: true, text } : failure("empty");
}

/** Send one chat request. Resolves to a classified result; it never throws. */
export async function chatComplete(request: ChatRequest): Promise<ChatResult> {
  const fetchImpl = request.fetchImpl ?? fetch;
  const timeoutMs = request.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  try {
    if (!request.model.trim()) return failure("parse");
    if (!trimBase(request.baseUrl)) return failure("network");
    if (request.protocol === "anthropic") return await anthropicChat(request, fetchImpl, timeoutMs);
    if (request.protocol === "google") return await googleChat(request, fetchImpl, timeoutMs);
    return await openAiChat(request, fetchImpl, timeoutMs);
  } catch {
    return failure("network");
  }
}
