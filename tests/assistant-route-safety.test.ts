import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AssistantConversationState } from "@/lib/assistant-conversations";
import type {
  ModelCompletionResponse,
  PlannerInput,
  PlannerResult,
} from "@/lib/assistant-planner";

/**
 * Route-level safety: cart writes survive a retried turn without applying twice, and a fallback
 * turn decides the conversation's pending slot deliberately instead of leaving stale state behind.
 *
 * Every test drives the real POST handler. Where the turn has to reach the planner, the planner
 * module is wrapped — never reimplemented — so the real planner and the real tool layer (including
 * its idempotency store) run: only the model client is scripted, exactly as the planner's own unit
 * tests do.
 */
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-assistant-route-safety-"));
process.env.DATABASE_PATH = path.join(tmpDir, "assistant-route-safety.db");

const BASE_URL = "http://localhost/api/assistant";

type PlanFn = (input: PlannerInput) => Promise<PlannerResult | null>;

/**
 * The mocked planner module looks here at call time, so a test can change the plan between requests
 * without re-importing the route. `actual` is the genuine module, captured when the mock is built.
 */
const harness: {
  actual: typeof import("@/lib/assistant-planner") | null;
  plan: PlanFn | null;
} = { actual: null, plan: null };

/**
 * Import a clean route instance. The rate limiter keeps in-memory counters, so each test needs its
 * own module instance; the SQLite handle is a `globalThis` singleton, so seeded rows are reused.
 */
async function freshRoute() {
  vi.resetModules();
  return await import("@/app/api/assistant/route");
}

/**
 * The same, with the planner answering through `plan` — or, when it is null, through the real
 * `planAssistant` (which returns null without a configured model, i.e. the fallback path).
 * A model client is reported as configured so the route actually attempts the planner.
 */
async function routeWithPlan(plan: PlanFn | null = null) {
  harness.plan = plan;
  vi.resetModules();
  vi.doMock("@/lib/assistant-planner", async () => {
    const actual = await vi.importActual<typeof import("@/lib/assistant-planner")>(
      "@/lib/assistant-planner",
    );
    harness.actual = actual;
    return {
      ...actual,
      planAssistant: (input: PlannerInput) =>
        harness.plan ? harness.plan(input) : actual.planAssistant(input),
    };
  });
  vi.doMock("@/lib/assistant-model", async () => {
    const actual = await vi.importActual<typeof import("@/lib/assistant-model")>(
      "@/lib/assistant-model",
    );
    return { ...actual, isModelConfigured: () => true };
  });
  return await import("@/app/api/assistant/route");
}

afterEach(() => {
  vi.doUnmock("@/lib/assistant-planner");
  vi.doUnmock("@/lib/assistant-model");
  harness.plan = null;
  vi.resetModules();
});

function post(body: unknown): Request {
  return new Request(BASE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

type Reply = {
  reply: string;
  source?: string;
  conversationId?: string;
  error?: string;
};

async function ask(
  route: { POST: (request: Request) => Promise<Response> },
  body: unknown,
): Promise<{ status: number; payload: Reply }> {
  const response = await route.POST(post(body));
  return { status: response.status, payload: (await response.json()) as Reply };
}

const { db } = await import("@/lib/db");

let cartCounter = 0;
/** A real cart row: a conversation only binds to a token that exists in `carts`. */
function nextCartToken(): string {
  cartCounter += 1;
  const token = `safety-cart-${cartCounter}-${Date.now()}`;
  db().prepare("INSERT OR IGNORE INTO carts (token) VALUES (?)").run(token);
  return token;
}

async function conversationStore() {
  const conversations = await import("@/lib/assistant-conversations");
  const { resolveStore } = await import("@/lib/stores");
  return { conversations, storeId: resolveStore(null).id };
}

/**
 * A conversation that already has one answered exchange, which is what the storefront's client
 * sends as history. Seeded through the real store, not by writing rows by hand.
 */
async function seedPriorTurn(
  cartToken: string,
  patch: Partial<AssistantConversationState> = {},
): Promise<{ conversationId: string; history: { role: "user" | "assistant"; text: string }[] }> {
  const { conversations, storeId } = await conversationStore();
  const state = conversations.loadOrStartConversation({ cartToken, storeId });
  conversations.saveConversation(state, {
    transcript: [
      { role: "user", text: "hello" },
      { role: "assistant", text: "Hi. What can I help you find?" },
    ],
    turnCount: 1,
    ...patch,
  });
  return {
    conversationId: state.id,
    history: [
      { role: "user", text: "hello" },
      { role: "assistant", text: "Hi. What can I help you find?" },
    ],
  };
}

async function storedConversation(conversationId: string, cartToken: string) {
  const { conversations, storeId } = await conversationStore();
  return conversations.loadOrStartConversation({ id: conversationId, cartToken, storeId });
}

/** How many of this product the cart really holds, read back through the API's own cart builder. */
async function cartQuantity(cartToken: string, productId: number): Promise<number> {
  const { buildCart, cartScopeForToken } = await import("@/lib/api");
  const { storeId } = await conversationStore();
  const scope = cartScopeForToken(cartToken, storeId);
  if (scope.cartId == null) return 0;
  return buildCart(scope.cartId)
    .lines.filter((line) => line.productId === productId)
    .reduce((sum, line) => sum + line.qty, 0);
}

/** A model client that replays canned responses in order and fails loudly past the script. */
function scriptedClient(script: ModelCompletionResponse[]) {
  let index = 0;
  return {
    async complete(): Promise<ModelCompletionResponse> {
      if (index >= script.length) throw new Error("script exhausted");
      return script[index++];
    },
  };
}

/** One planner turn that adds a product: the tool call, then the grounded confirmation text. */
function addTurn(productId: number): ModelCompletionResponse[] {
  return [
    { toolCalls: [{ id: "c1", name: "add_to_cart", arguments: { productId, qty: 1 } }] },
    { text: "Done. I added that to your cart." },
  ];
}

const catalogue = (await import("@/lib/queries")).listProducts();
const product = catalogue.find((entry) => entry.status === "active" && entry.inventory > 2);
if (!product) throw new Error("the seeded catalogue needs an active product in stock");

/* ------------------------------ cart write replay ------------------------------ */

describe("cart write idempotency per turn", () => {
  it("replays the stored result for a retried turn instead of adding twice", async () => {
    const { POST } = await routeWithPlan((input) =>
      harness.actual!.planAssistant({
        ...input,
        client: scriptedClient([...addTurn(product.id), ...addTurn(product.id)]),
      }),
    );
    const cartToken = nextCartToken();
    const { conversationId, history } = await seedPriorTurn(cartToken);
    const message = `Add the ${product.title} to my cart`;
    const body = { message, cartToken, conversationId, history };

    const first = await ask({ POST }, body);
    expect(first.status).toBe(200);
    expect(first.payload.conversationId).toBe(conversationId);
    expect(await cartQuantity(cartToken, product.id)).toBe(1);

    // The browser or network resends the identical turn: same conversation, message and history.
    const retry = await ask({ POST }, body);
    expect(retry.status).toBe(200);
    expect(retry.payload.reply.length).toBeGreaterThan(0);
    // One add, not two: the tool layer's replay returned the original confirmed result.
    expect(await cartQuantity(cartToken, product.id)).toBe(1);
  });

  it("still applies two intentional adds made on different turns", async () => {
    const { POST } = await routeWithPlan((input) =>
      harness.actual!.planAssistant({
        ...input,
        client: scriptedClient([...addTurn(product.id), ...addTurn(product.id)]),
      }),
    );
    const cartToken = nextCartToken();
    const { conversationId, history } = await seedPriorTurn(cartToken);
    const message = `Add the ${product.title} to my cart`;

    const first = await ask({ POST }, { message, cartToken, conversationId, history });
    expect(first.status).toBe(200);
    expect(await cartQuantity(cartToken, product.id)).toBe(1);

    // A genuinely new turn: the client's transcript now carries the exchange it just had, which is
    // what makes this turn distinguishable from a retry of the previous one.
    const nextHistory = [
      ...history,
      { role: "user" as const, text: message },
      { role: "assistant" as const, text: first.payload.reply },
    ];
    const second = await ask({ POST }, { message, cartToken, conversationId, history: nextHistory });
    expect(second.status).toBe(200);
    expect(await cartQuantity(cartToken, product.id)).toBe(2);
  });
});

/* ------------------------------ fallback pending state ------------------------------ */

describe("pending state on a fallback turn", () => {
  it("clears a pending question the rules engine has now answered", async () => {
    // No model is injected, so the real planner returns null and the deterministic engine answers.
    const { POST } = await routeWithPlan();
    const cartToken = nextCartToken();
    const { conversationId } = await seedPriorTurn(cartToken, {
      pending: { kind: "question", prompt: "Which product did you mean?" },
    });

    const { status, payload } = await ask({ POST }, {
      message: "the second one",
      cartToken,
      conversationId,
    });
    expect(status).toBe(200);
    expect(payload.reply.length).toBeGreaterThan(0);

    const stored = await storedConversation(conversationId, cartToken);
    // The question is not left open for the next turn to treat as unanswered.
    expect(stored.pending).toBeNull();
    // And the turn still landed: the fallback record was written, not skipped.
    expect(stored.turnCount).toBe(2);
    expect(stored.transcript.at(-2)?.text).toBe("the second one");
  });

  it("does not destroy a pending confirmation the rules engine cannot resolve", async () => {
    const { POST } = await routeWithPlan();
    const cartToken = nextCartToken();
    const pending = {
      kind: "confirmation" as const,
      prompt: "Remove the Alder Tote from your cart?",
      action: { tool: "remove_cart_item", arguments: { itemId: 1 } },
    };
    const { conversationId } = await seedPriorTurn(cartToken, { pending });

    // The engine answers, but only the planner can execute a stored action, and it did not.
    const { status, payload } = await ask({ POST }, {
      message: "what is your returns policy",
      cartToken,
      conversationId,
    });
    expect(status).toBe(200);
    expect(payload.reply.length).toBeGreaterThan(0);

    const stored = await storedConversation(conversationId, cartToken);
    expect(stored.pending?.kind).toBe("confirmation");
    expect(stored.pending?.prompt).toBe(pending.prompt);
    expect(stored.turnCount).toBe(2);
  });
});
