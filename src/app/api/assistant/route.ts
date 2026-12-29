import { answerAssistant } from "@/lib/assistant";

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

function json(payload: unknown, status = 200): Response {
  return Response.json(payload, { status, headers: CORS_HEADERS });
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Send a JSON body with a message." }, 400);
  }

  if (typeof body !== "object" || body === null) {
    return json({ error: "Send a JSON body with a message." }, 400);
  }

  const payload = body as { message?: unknown; cartToken?: unknown };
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
    const answer = answerAssistant({ message, cartToken });
    return json(answer);
  } catch (error) {
    console.error("Assistant request failed", error);
    return json({ error: "The assistant couldn't answer that just now. Please try again." }, 500);
  }
}
