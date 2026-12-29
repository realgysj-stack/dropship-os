import { answerAssistantSmart, type AssistantTurn } from "@/lib/assistant";

export const dynamic = "force-dynamic";

/** The marketing site is a separate static origin, so this endpoint answers its own CORS preflight. */
const ALLOWED_ORIGIN = "https://realgysj-stack.github.io";
const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Cart-Token",
  "Access-Control-Max-Age": "86400",
  Vary: "Origin",
};

const MAX_MESSAGE_LENGTH = 500;
const MAX_HISTORY_TURNS = 12;

function json(payload: unknown, status = 200): Response {
  return Response.json(payload, { status, headers: CORS_HEADERS });
}

/* ------------------------------- rate limiting ------------------------------ */

/**
 * Per-IP token bucket. The assistant is the only endpoint that can spend money (a model call),
 * so it is the only one that needs this. In-memory is enough: a single Render instance serves
 * this API, and the worst case after a restart is one extra burst.
 */
const WINDOW_MS = 60_000;
const MAX_REQUESTS = 30;
const buckets = new Map<string, { count: number; reset: number }>();

function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return request.headers.get("x-real-ip") ?? "unknown";
}

function limited(key: string): boolean {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || now > bucket.reset) {
    if (buckets.size > 5000) buckets.clear();
    buckets.set(key, { count: 1, reset: now + WINDOW_MS });
    return false;
  }
  bucket.count += 1;
  return bucket.count > MAX_REQUESTS;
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

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(request: Request): Promise<Response> {
  if (limited(clientKey(request))) {
    return json({ error: "You're sending messages faster than I can answer. Give it a minute and try again." }, 429);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Send a JSON body with a message." }, 400);
  }

  if (typeof body !== "object" || body === null) {
    return json({ error: "Send a JSON body with a message." }, 400);
  }

  const payload = body as { message?: unknown; cartToken?: unknown; history?: unknown };
  if (typeof payload.message !== "string") {
    return json({ error: "Ask me something about products, shipping, returns or your order." }, 400);
  }

  const message = payload.message.trim().slice(0, MAX_MESSAGE_LENGTH);
  if (!message) {
    return json({ error: "Ask me something about products, shipping, returns or your order." }, 400);
  }

  const headerToken = request.headers.get("x-cart-token") ?? undefined;
  const cartToken =
    typeof payload.cartToken === "string" && payload.cartToken.trim()
      ? payload.cartToken.trim()
      : headerToken?.trim() || undefined;

  try {
    const answer = await answerAssistantSmart({ message, cartToken, history: parseHistory(payload.history) });
    return json(answer);
  } catch (error) {
    console.error("Assistant request failed", error);
    return json({ error: "The assistant couldn't answer that just now. Please try again." }, 500);
  }
}
