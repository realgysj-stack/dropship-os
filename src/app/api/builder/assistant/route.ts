import { createHash } from "node:crypto";
import { answerBuilderQuestion, type BuilderTurn } from "@/lib/builder-assistant";
import { CORS_ORIGIN } from "@/lib/api";

export const dynamic = "force-dynamic";

/**
 * The merchant-facing builder assistant. Like the storefront assistant it is called from the static
 * storefront, so it answers its own CORS preflight against the configured storefront origin.
 *
 * There is no session here on purpose: a merchant may be reading the setup pages before signing in.
 * The endpoint is therefore rate limited by client address and answers from local facts whenever a
 * model is not configured, so an anonymous caller cannot spend unbounded model credit.
 */
const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": CORS_ORIGIN,
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
  Vary: "Origin",
};

const MAX_BODY_BYTES = 8_192;
const MAX_HISTORY_TURNS = 6;
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 20;

type Bucket = { count: number; resetAt: number };
const buckets = new Map<string, Bucket>();

function clientKey(request: Request): string {
  // Behind a proxy the last address is the one the proxy appended, so the chain cannot be spoofed
  // by a caller setting X-Forwarded-For themselves.
  const forwarded = (request.headers.get("x-forwarded-for") ?? "").split(",").map((part) => part.trim());
  const address = forwarded.filter(Boolean).pop() ?? request.headers.get("x-real-ip") ?? "unknown";
  return createHash("sha256").update(address).digest("hex").slice(0, 32);
}

function limited(key: string): boolean {
  const now = Date.now();
  for (const [bucketKey, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(bucketKey);
  }
  const bucket = buckets.get(key);
  if (!bucket) {
    buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  bucket.count += 1;
  return bucket.count > MAX_PER_WINDOW;
}

function json(payload: unknown, status = 200): Response {
  return Response.json(payload, { status, headers: CORS_HEADERS });
}

export function OPTIONS(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

function history(value: unknown): BuilderTurn[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((turn): turn is BuilderTurn => {
      if (!turn || typeof turn !== "object") return false;
      const record = turn as Record<string, unknown>;
      return typeof record.text === "string" && (record.role === "user" || record.role === "assistant");
    })
    .slice(-MAX_HISTORY_TURNS);
}

export async function POST(request: Request): Promise<Response> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) return json({ error: "That request is too large." }, 413);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Send a JSON body with a message." }, 400);
  }
  if (!body || typeof body !== "object") return json({ error: "Send a JSON body with a message." }, 400);

  const record = body as Record<string, unknown>;
  const message = typeof record.message === "string" ? record.message.trim() : "";
  if (!message) return json({ error: "Ask me something about setting up your shop." }, 400);
  if (message.length > 600) return json({ error: "Shorten that message a little." }, 400);

  if (limited(clientKey(request))) {
    return json({ error: "You are sending messages faster than I can answer. Give it a minute." }, 429);
  }

  const answer = await answerBuilderQuestion({ message, history: history(record.history) });
  return json(answer);
}
