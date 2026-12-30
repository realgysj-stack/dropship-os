import { createHash, randomUUID } from "node:crypto";
import { isIP } from "node:net";
import {
  answerAssistantSmart,
  type AssistantReply,
  type AssistantTurn,
} from "@/lib/assistant";
import { isModelConfigured } from "@/lib/assistant-model";
import { planAssistant } from "@/lib/assistant-planner";
import { runCartAction } from "@/lib/assistant-actions";
import {
  loadOrStartConversation,
  saveConversation,
  type AssistantConversationState,
} from "@/lib/assistant-conversations";
import { resolveNamedStore, resolveStore } from "@/lib/stores";
import type { Store } from "@/lib/types";
import { CORS_ORIGIN } from "@/lib/api";

export const dynamic = "force-dynamic";

/**
 * The marketing site is a separate static origin, so this endpoint answers its own CORS preflight.
 * The allowed origin comes from the same configuration the rest of the JSON API uses
 * (`STOREFRONT_ORIGIN`, with the GitHub Pages origin as the documented fallback) so a deployment
 * that moves the storefront does not silently break the assistant.
 */
const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": CORS_ORIGIN,
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Cart-Token, X-Store-Slug",
  "Access-Control-Max-Age": "86400",
  Vary: "Origin",
};

const MAX_MESSAGE_LENGTH = 500;
const MAX_HISTORY_TURNS = 12;
/** Upper bound on the raw request body. A normal turn is well under 2 kB. */
const MAX_BODY_BYTES = 8_192;

/**
 * Cart tokens are opaque client-generated strings. This mirrors `CART_TOKEN_RE` in
 * `src/lib/api.ts` (which is not exported): between 8 and 100 non-whitespace characters.
 * Keeping the rule identical means a token accepted here is a token the cart API accepts too.
 */
const CART_TOKEN_RE = /^\S{8,100}$/;

const REQUEST_ID_HEADER = "X-Request-Id";

const EMPTY_MESSAGE_ERROR = "Ask me something about products, shipping, returns or your order.";
const BAD_BODY_ERROR = "Send a JSON body with a message.";
const BAD_CART_TOKEN_ERROR =
  "That cart reference doesn't look valid. Refresh the page and try again.";
const BODY_TOO_LARGE_ERROR = "That request is too large. Send a shorter message.";
const RATE_LIMITED_ERROR =
  "You're sending messages faster than I can answer. Give it a minute and try again.";

function json(payload: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(payload, { status, headers: { ...CORS_HEADERS, ...headers } });
}

/* ------------------------------- observability ------------------------------ */

/**
 * One structured line per request: request id, status, intent, source, latency and tool count.
 * Deliberately excludes message text, cart tokens, headers and bodies — those never belong in logs.
 */
function logTurn(entry: {
  requestId: string;
  status: number;
  intent: string | null;
  source: string | null;
  latencyMs: number;
  conversationId?: string | null;
  storeSlug?: string | null;
  plannerUsed?: boolean;
  toolCount?: number;
  fallbackReason?: string;
  error?: string;
}): void {
  console.log(
    JSON.stringify({
      event: "assistant_request",
      requestId: entry.requestId,
      status: entry.status,
      intent: entry.intent,
      source: entry.source,
      latencyMs: entry.latencyMs,
      conversationId: entry.conversationId ?? null,
      storeSlug: entry.storeSlug ?? null,
      plannerUsed: entry.plannerUsed === true,
      toolCount: entry.toolCount ?? 0,
      ...(entry.fallbackReason ? { fallbackReason: entry.fallbackReason } : {}),
      ...(entry.error ? { error: entry.error } : {}),
    }),
  );
}

/** Reason-only log for a conversation read or write failure. Never carries shopper text. */
function logConversationFailure(stage: "load" | "save", error: unknown): void {
  console.error("Assistant conversation", {
    stage,
    error: error instanceof Error ? error.name : "UnknownError",
  });
}

/* ------------------------------- rate limiting ------------------------------ */

/**
 * Sliding-window counters in memory. The assistant is the only endpoint that can spend money
 * (a model call), so it is the only one that needs this. A single instance serves this API, and
 * the worst case after a restart is one extra burst.
 *
 * Keying strategy, chosen to fix the spoofable first `X-Forwarded-For` value:
 *
 * - Per-IP: read from the proxy headers only when the deployment declares it sits behind a proxy
 *   that controls them (`TRUST_PROXY_HEADERS=0|false|off|no` disables) and only when every hop is
 *   a well-formed IP address. Junk values never mint a fresh bucket; they fall back to the shared
 *   identity below. This is the persistent weakness of any header-derived identity, which is why
 *   it is not the only control.
 * - Per-cart: a validated cart token is a stable, harder-to-mint client identity, so a caller
 *   cannot escape this bucket by varying headers.
 * - Global: a per-window ceiling that bounds total spend even when every other key is spoofed.
 *
 * Entries expire individually (`reset`), so a busy window never wipes counters wholesale the way
 * the old "clear the whole map at 5000 entries" path did.
 */
const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_IP = 30;
const MAX_REQUESTS_PER_CART = 20;
const MAX_REQUESTS_GLOBAL = 600;
const SWEEP_INTERVAL_MS = 1_000;
/** Counters for callers with no usable identity share this bucket rather than getting a free one. */
const SHARED_IDENTITY = "unattributed";

type Bucket = { count: number; reset: number };
const buckets = new Map<string, Bucket>();
let lastSweep = 0;

function trustProxyHeaders(): boolean {
  const raw = process.env.TRUST_PROXY_HEADERS?.trim().toLowerCase();
  if (!raw) return true; // Deployments behind the managed proxy, as documented in the Dockerfile.
  return raw !== "0" && raw !== "false" && raw !== "off" && raw !== "no";
}

/** A stable, non-spoofable-per-request identifier for the caller. */
function clientIdentity(request: Request): string {
  if (!trustProxyHeaders()) return SHARED_IDENTITY;

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const hops = forwarded.split(",").map((hop) => hop.trim());
    if (hops.length > 0 && hops.every((hop) => isIP(hop) !== 0)) return `ip:${hops[0]}`;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp && isIP(realIp) !== 0) return `ip:${realIp}`;
  return SHARED_IDENTITY;
}

function sweepExpired(now: number): void {
  if (now - lastSweep < SWEEP_INTERVAL_MS) return;
  lastSweep = now;
  for (const [key, bucket] of buckets) {
    if (now >= bucket.reset) buckets.delete(key);
  }
}

function overLimit(key: string, limit: number, now: number): boolean {
  const bucket = buckets.get(key);
  if (!bucket || now >= bucket.reset) {
    buckets.set(key, { count: 1, reset: now + WINDOW_MS });
    return false;
  }
  bucket.count += 1;
  return bucket.count > limit;
}

/* -------------------------------- request body ------------------------------ */

type BodyRead = { ok: true; text: string } | { ok: false; tooLarge: boolean };

/** Read the body with a hard byte cap, so an oversized payload is refused before it is parsed. */
async function readCappedBody(request: Request, maxBytes: number): Promise<BodyRead> {
  const declared = request.headers.get("content-length");
  if (declared) {
    const length = Number(declared);
    if (Number.isFinite(length) && length > maxBytes) return { ok: false, tooLarge: true };
  }

  if (!request.body) return { ok: true, text: "" };
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return { ok: false, tooLarge: true };
    }
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();
  return { ok: true, text };
}

/** Parse the conversation transcript, dropping anything malformed rather than failing the turn. */
function parseHistory(value: unknown): AssistantTurn[] {
  if (!Array.isArray(value)) return [];
  const turns: AssistantTurn[] = [];
  for (const entry of value.slice(-MAX_HISTORY_TURNS)) {
    if (!entry || typeof entry !== "object") continue;
    const { role, text } = entry as { role?: unknown; text?: unknown };
    if ((role !== "user" && role !== "assistant") || typeof text !== "string") continue;
    const trimmed = text.trim().slice(0, MAX_MESSAGE_LENGTH);
    if (!trimmed) continue;
    turns.push({ role, text: trimmed });
  }
  return turns;
}

/**
 * Resolve the cart token: the body value wins, the header is the fallback. Both are validated,
 * because an unchecked token would let a caller read another shop's cart by guessing or crafting
 * one. Returns null when nothing usable was supplied, and "invalid" when a value fails the rule.
 */
function resolveCartToken(
  bodyToken: unknown,
  headerToken: string | null,
): { ok: true; token: string | undefined } | { ok: false } {
  const fromBody = typeof bodyToken === "string" && bodyToken.trim() ? bodyToken.trim() : null;
  const fromHeader = headerToken?.trim() ? headerToken.trim() : null;

  for (const candidate of [fromBody, fromHeader]) {
    if (candidate !== null && !CART_TOKEN_RE.test(candidate)) return { ok: false };
  }
  return { ok: true, token: fromBody ?? fromHeader ?? undefined };
}

/** Bounded transcript kept on the server, mirroring the planner's own cap. */
const MAX_TRANSCRIPT_TURNS = 40;
/** How many previously shown products the fallback path remembers for follow-ups. */
const MAX_SHOWN_IDS = 12;

/**
 * Conversation ids are opaque server-issued base64url strings. Anything that does not look like
 * one is treated as absent, so a junk or forged value starts a fresh conversation rather than
 * failing the shopper's turn. The store still validates the id against the cart token.
 */
const CONVERSATION_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

function normaliseConversationId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return CONVERSATION_ID_RE.test(trimmed) ? trimmed : null;
}

/**
 * The storefront a turn belongs to: the header wins, the body `store` field is the fallback, and
 * either may be a store slug or a store code.
 *
 * A named shop must exist. An unknown address is answered with a 404 rather than the platform
 * catalogue, because the master store is not a public shop and a shopper must never be quoted its
 * prices under a shop's name. A request that names no shop at all keeps the assistant's internal
 * default — the platform catalogue owner — which is what the console and internal callers use. A
 * known but suspended store is still returned and refused by the caller.
 */
function resolveRequestStore(request: Request, bodyValue: unknown): Store | null {
  const fromHeader = request.headers.get("x-store-slug")?.trim() ?? "";
  const fromBody = typeof bodyValue === "string" ? bodyValue.trim() : "";
  const address = fromHeader || fromBody;
  return address ? resolveNamedStore(address) : resolveStore(null);
}

/**
 * The fallback turn record: the transcript grows by the user's message and the rules answer, and
 * the products just shown are appended to what was shown before. Prior shown ids and constraints
 * survive, so a follow-up like "the second one" still resolves after a rules-only turn.
 *
 * The pending slot is decided deliberately rather than left alone, because leaving it alone is
 * what let a question outlive the turn that answered it:
 *
 * - A pending question is cleared. The deterministic engine answered this turn, and an answer to
 *   the shopper's reply means the earlier question is no longer open. `AssistantReply` carries no
 *   "this reply asks something new" signal — `confirmation` is a write proposal, not a question,
 *   and nothing in `src/lib/assistant.ts` sets it — so there is no new question to record and the
 *   honest state is "nothing pending".
 * - A pending confirmation is kept. Only the planner can execute a stored action
 *   (`resolveConfirmation` in `src/lib/assistant-planner.ts`), and that runs through `executeTool`;
 *   this engine performs no writes and never builds a `confirmation`, so a fallback turn cannot
 *   have resolved one. Dropping it here would silently destroy an action the shopper still has to
 *   answer, while keeping it lets the next "yes" finish the job.
 */
function fallbackPatch(
  state: AssistantConversationState,
  message: string,
  answer: AssistantReply,
): Parameters<typeof saveConversation>[1] {
  const transcript = [...state.transcript, { role: "user" as const, text: message }];
  if (answer.reply.trim()) transcript.push({ role: "assistant" as const, text: answer.reply.trim() });
  const shownIds = [...state.shownIds];
  for (const product of answer.products) {
    if (!shownIds.includes(product.id)) shownIds.push(product.id);
  }
  return {
    transcript: transcript.slice(-MAX_TRANSCRIPT_TURNS),
    shownIds: shownIds.slice(-MAX_SHOWN_IDS),
    pending: state.pending?.kind === "confirmation" ? state.pending : null,
    turnCount: state.turnCount + 1,
  };
}

/* ------------------------------- idempotency ------------------------------- */

/** Bumped only if the key's ingredients change, so a deploy cannot replay across a format change. */
const IDEMPOTENCY_KEY_VERSION = "v1";

/**
 * A per-turn idempotency key for the tool layer's write replay (`context.idempotencyKey` in
 * `src/lib/assistant-tools.ts`). The same key must come back for a retry of one turn and a new key
 * must exist for the next turn, so the material is a hash of things that are stable for a retry and
 * change for a new turn:
 *
 * - the conversation id, which the client echoes unchanged when it resends a turn;
 * - the message text;
 * - a turn stamp. The client's own count of prior user turns is the only discriminator that
 *   survives a retry: a retried request carries the same history, while the server-side
 *   conversation has already advanced past the turn that committed. Falling back to the stored
 *   turn count keeps new turns distinct for a client that sends no history, at the cost of not
 *   being able to tell such a retry from a new turn — preferring a duplicated write over silently
 *   dropping a real one. The shipped storefront always sends history.
 *
 * Only a digest leaves this function: no message text, token or other raw value is logged or
 * returned, and nothing here reads a secret.
 */
function turnIdempotencyKey(input: {
  conversationId: string;
  message: string;
  history: AssistantTurn[];
  turnCount: number;
}): string {
  const clientTurns = input.history.filter((turn) => turn.role === "user").length;
  const turnStamp = clientTurns > 0 ? clientTurns : input.turnCount;
  return createHash("sha256")
    .update(
      [IDEMPOTENCY_KEY_VERSION, input.conversationId, String(turnStamp), input.message].join("\u0000"),
    )
    .digest("hex");
}

/** Only the fields a planner result actually owns are written back. */
function plannerPatch(
  conversation: AssistantConversationState,
): Parameters<typeof saveConversation>[1] {
  return {
    transcript: conversation.transcript,
    shownIds: conversation.shownIds,
    rejectedIds: conversation.rejectedIds,
    constraints: conversation.constraints,
    pending: conversation.pending,
    turnCount: conversation.turnCount,
  };
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: { ...CORS_HEADERS, [REQUEST_ID_HEADER]: randomUUID() },
  });
}

export async function POST(request: Request): Promise<Response> {
  const requestId = randomUUID();
  const startedAt = Date.now();
  const respondHeaders = { [REQUEST_ID_HEADER]: requestId };

  const finish = (
    payload: unknown,
    status: number,
    meta: {
      intent: string | null;
      source: string | null;
      error?: string;
      conversationId?: string | null;
      storeSlug?: string | null;
      plannerUsed?: boolean;
      toolCount?: number;
      fallbackReason?: string;
    },
  ): Response => {
    logTurn({
      requestId,
      status,
      intent: meta.intent,
      source: meta.source,
      latencyMs: Date.now() - startedAt,
      conversationId: meta.conversationId ?? null,
      storeSlug: meta.storeSlug ?? null,
      plannerUsed: meta.plannerUsed,
      toolCount: meta.toolCount,
      ...(meta.fallbackReason ? { fallbackReason: meta.fallbackReason } : {}),
      ...(meta.error ? { error: meta.error } : {}),
    });
    return json(payload, status, respondHeaders);
  };

  const now = Date.now();
  sweepExpired(now);

  // Global first: it bounds total spend even if every other key is spoofed.
  if (overLimit("global", MAX_REQUESTS_GLOBAL, now)) {
    return finish({ error: RATE_LIMITED_ERROR }, 429, { intent: null, source: null });
  }
  if (overLimit(clientIdentity(request), MAX_REQUESTS_PER_IP, now)) {
    return finish({ error: RATE_LIMITED_ERROR }, 429, { intent: null, source: null });
  }

  const read = await readCappedBody(request, MAX_BODY_BYTES);
  if (!read.ok) {
    return finish({ error: BODY_TOO_LARGE_ERROR }, 413, { intent: null, source: null });
  }

  let body: unknown;
  try {
    body = JSON.parse(read.text);
  } catch {
    return finish({ error: BAD_BODY_ERROR }, 400, { intent: null, source: null });
  }

  if (typeof body !== "object" || body === null) {
    return finish({ error: BAD_BODY_ERROR }, 400, { intent: null, source: null });
  }

  const payload = body as {
    message?: unknown;
    cartToken?: unknown;
    history?: unknown;
    conversationId?: unknown;
    store?: unknown;
  };
  if (typeof payload.message !== "string") {
    return finish({ error: EMPTY_MESSAGE_ERROR }, 400, { intent: null, source: null });
  }

  const message = payload.message.trim().slice(0, MAX_MESSAGE_LENGTH);
  if (!message) {
    return finish({ error: EMPTY_MESSAGE_ERROR }, 400, { intent: null, source: null });
  }

  const cart = resolveCartToken(payload.cartToken, request.headers.get("x-cart-token"));
  if (!cart.ok) {
    return finish({ error: BAD_CART_TOKEN_ERROR }, 400, { intent: null, source: null });
  }

  if (cart.token && overLimit(`cart:${cart.token}`, MAX_REQUESTS_PER_CART, now)) {
    return finish({ error: RATE_LIMITED_ERROR }, 429, { intent: null, source: null });
  }

  try {
    // Every read below is store-scoped. An unknown or invisible shop is refused outright, while
    // a known but suspended storefront is answered honestly instead of served master prices.
    const store = resolveRequestStore(request, payload.store);
    if (!store) return finish({ error: "That shop does not exist." }, 404, { intent: null, source: null });
    const storeSlug = store.slug || null;
    const storeUnavailable = !store.isMaster && store.status !== "active";
    let history = parseHistory(payload.history);

    // Conversation state is authoritative and cart-bound. A failed load never fails the turn:
    // the shopper still gets an answer, just without durable state this time.
    let conversation: AssistantConversationState | null = null;
    try {
      conversation = loadOrStartConversation({
        id: normaliseConversationId(payload.conversationId),
        cartToken: cart.token ?? null,
        storeId: store.id,
      });
    } catch (error) {
      logConversationFailure("load", error);
    }

    // A follow-up such as "which is cheaper" only means something against the previous turn. The
    // stored transcript is the authoritative copy, so it stands in when the browser sends no
    // history, or a trimmed one whose last turn is missing.
    if (conversation && history.filter((turn) => turn.role === "user").length === 0) {
      history = conversation.transcript.map((turn) => ({ role: turn.role, text: turn.text }));
    }

    let answer: AssistantReply | null = null;
    let plannerUsed = false;
    let fallbackReason: string | undefined;

    /*
     * The planner runs only when a model client is configured, or when a confirmation is
     * outstanding — that branch executes a stored tool call before any client is required, so a
     * resolved confirmation never needs a model. A suspended store bypasses it entirely so the
     * honest unavailable message is deterministic.
     */
    const pendingConfirmation = conversation?.pending?.kind === "confirmation";
    const plannerEligible =
      !storeUnavailable && conversation !== null && (isModelConfigured() || pendingConfirmation);

    if (plannerEligible && conversation) {
      const planned = await planAssistant({
        message,
        cartToken: cart.token,
        storeSlug,
        history,
        conversation,
        // Without this the tool layer's replay store is never consulted, so a browser or network
        // retry of a cart write would apply it twice. Derived per turn, never logged.
        idempotencyKey: turnIdempotencyKey({
          conversationId: conversation.id,
          message,
          history,
          turnCount: conversation.turnCount,
        }),
      });
      if (planned) {
        answer = planned.reply;
        plannerUsed = true;
        try {
          saveConversation(conversation, plannerPatch(planned.conversation));
        } catch (error) {
          logConversationFailure("save", error);
        }
      } else {
        fallbackReason = "planner_null";
      }
    }

    if (!answer) {
      // Why the planner did not answer this turn. Reported the same way whether the deterministic
      // cart action below or the rules engine answers, because it describes the planner, not them.
      const unplannedReason = storeUnavailable
        ? "store_unavailable"
        : conversation === null
          ? "conversation_unavailable"
          : "model_not_configured";

      /*
       * A clear cart request ("add the bottle to my cart", "add it") is answered here, before the
       * rules engine, because the engine can only describe a cart and would otherwise reply with a
       * cart view. It runs only on the path where the planner did not answer, so a configured model
       * keeps full control of the turn, and it never runs for a suspended store, which keeps that
       * storefront's existing honest answer. The layer writes through `executeTool`, so every cart
       * validation, price, stock and store rule is the tool layer's own.
       */
      if (!storeUnavailable) {
        try {
          answer = await runCartAction({
            message,
            store,
            cartToken: cart.token,
            conversationId: conversation?.id ?? null,
            // Same retry-safe key the planner path uses: a browser retry of one turn must not add twice.
            idempotencyKey: conversation
              ? turnIdempotencyKey({
                  conversationId: conversation.id,
                  message,
                  history,
                  turnCount: conversation.turnCount,
                })
              : null,
            shownIds: conversation?.shownIds ?? [],
          });
        } catch (error) {
          // A failure here must not cost the shopper an answer: fall through to the engine.
          console.error("Assistant cart action", {
            error: error instanceof Error ? error.name : "UnknownError",
          });
        }
      }

      if (!answer) {
        // Existing fallback semantics: the deterministic engine, with its own optional model
        // rephrase, is exactly what answered before this change.
        answer = await answerAssistantSmart({
          message,
          cartToken: cart.token,
          history,
          storeSlug,
          priorShownIds: conversation?.shownIds ?? null,
        });
      }

      if (!plannerUsed && fallbackReason === undefined) fallbackReason = unplannedReason;

      if (conversation) {
        try {
          saveConversation(conversation, fallbackPatch(conversation, message, answer));
        } catch (error) {
          logConversationFailure("save", error);
        }
      }
    }

    const reply = conversation ? { ...answer, conversationId: conversation.id } : answer;
    return finish(reply, 200, {
      intent: typeof answer.intent === "string" ? answer.intent : null,
      source: typeof answer.source === "string" ? answer.source : null,
      conversationId: conversation?.id ?? null,
      storeSlug,
      plannerUsed,
      toolCount: 0,
      ...(fallbackReason ? { fallbackReason } : {}),
    });
  } catch (error) {
    // Only the error name is logged: a provider or database message can echo shopper text.
    return finish({ error: "The assistant couldn't answer that just now. Please try again." }, 500, {
      intent: null,
      source: null,
      error: error instanceof Error ? error.name : "UnknownError",
    });
  }
}
