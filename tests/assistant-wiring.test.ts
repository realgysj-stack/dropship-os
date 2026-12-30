import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AssistantConversationState } from "@/lib/assistant-conversations";
import type { PlannerInput, PlannerResult } from "@/lib/assistant-planner";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-assistant-wiring-"));
process.env.DATABASE_PATH = path.join(tmpDir, "assistant-wiring.db");

const BASE_URL = "http://localhost/api/assistant";
const MERCHANT_STORE = "northline-supply";

/**
 * The route keeps in-memory rate-limit counters and is imported dynamically so the database path
 * above is applied first. `vi.resetModules` gives every test a clean module instance; the SQLite
 * handle is a `globalThis` singleton, so the seeded database is reused rather than rebuilt.
 */
async function freshRoute() {
  vi.resetModules();
  return await import("@/app/api/assistant/route");
}

function post(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(BASE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

type Reply = {
  reply: string;
  products: { id: number; priceCents: number }[];
  source?: string;
  intent?: string;
  conversationId?: string;
  error?: string;
};

async function ask(
  route: { POST: (request: Request) => Promise<Response> },
  body: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; payload: Reply }> {
  const response = await route.POST(post(body, headers));
  return { status: response.status, payload: (await response.json()) as Reply };
}

const { db } = await import("@/lib/db");

let cartCounter = 0;
/**
 * Every test gets its own cart token so conversation rows never collide. The cart row must exist:
 * a conversation binds to a real cart, and an unbound conversation cannot be loaded back by token.
 */
function nextCartToken(): string {
  cartCounter += 1;
  const token = `wiring-cart-${cartCounter}-${Date.now()}`;
  db().prepare("INSERT OR IGNORE INTO carts (token) VALUES (?)").run(token);
  return token;
}

afterEach(() => {
  vi.doUnmock("@/lib/assistant-planner");
  vi.doUnmock("@/lib/assistant-model");
  vi.resetModules();
});

/* --------------------------------- store scope ---------------------------- */

describe("store scope", () => {
  it("takes the store from X-Store-Slug and quotes that store's listing prices", async () => {
    const { POST } = await freshRoute();
    const { listStoreListings, getStoreBySlug } = await import("@/lib/stores");
    const store = getStoreBySlug(MERCHANT_STORE)!;
    const prices = new Map(listStoreListings(store.id).map((line) => [line.productId, line.price]));

    const { status, payload } = await ask(
      { POST },
      { message: "recommend something", cartToken: nextCartToken() },
      { "X-Store-Slug": MERCHANT_STORE },
    );
    expect(status).toBe(200);
    expect(payload.products.length).toBeGreaterThan(0);
    for (const product of payload.products) {
      expect(prices.has(product.id)).toBe(true);
      expect(product.priceCents).toBe(prices.get(product.id));
    }
    // The merchant's retail price is its own: the catalogue price must not leak through.
    expect(payload.products.some((product) => product.priceCents !== prices.get(product.id))).toBe(false);
  });

  it("accepts the store from the body when the header is absent", async () => {
    const { POST } = await freshRoute();
    const { listStoreListings, getStoreBySlug } = await import("@/lib/stores");
    const store = getStoreBySlug(MERCHANT_STORE)!;
    const listed = new Set(listStoreListings(store.id).map((line) => line.productId));

    const { status, payload } = await ask(
      { POST },
      { message: "recommend something", cartToken: nextCartToken(), store: MERCHANT_STORE },
    );
    expect(status).toBe(200);
    for (const product of payload.products) expect(listed.has(product.id)).toBe(true);
  });

  it("falls back to the master store for an unknown slug", async () => {
    const { POST } = await freshRoute();
    const message = "recommend something";
    const scoped = await ask(
      { POST },
      { message, cartToken: nextCartToken() },
      { "X-Store-Slug": "no-such-shop" },
    );
    const master = await ask({ POST }, { message, cartToken: nextCartToken() });
    expect(scoped.status).toBe(200);
    expect(master.status).toBe(200);
    expect(scoped.payload.products.map((product) => product.id)).toEqual(
      master.payload.products.map((product) => product.id),
    );
  });

  it("answers a suspended store honestly instead of serving master data", async () => {
    const { POST } = await freshRoute();
    const { getStoreBySlug } = await import("@/lib/stores");
    const store = getStoreBySlug(MERCHANT_STORE)!;
    db().prepare("UPDATE stores SET status = 'suspended' WHERE id = ?").run(store.id);
    try {
      const { status, payload } = await ask(
        { POST },
        { message: "recommend something", cartToken: nextCartToken() },
        { "X-Store-Slug": MERCHANT_STORE },
      );
      expect(status).toBe(200);
      expect(payload.reply).toContain("isn't selling right now");
      expect(payload.products).toEqual([]);
    } finally {
      db().prepare("UPDATE stores SET status = 'active' WHERE id = ?").run(store.id);
    }
  });
});

/* ------------------------------ conversation ------------------------------- */

describe("conversation state", () => {
  it("returns a conversationId and reuses it on the next turn", async () => {
    const { POST } = await freshRoute();
    const cartToken = nextCartToken();
    const first = await ask({ POST }, { message: "recommend something", cartToken });
    expect(first.status).toBe(200);
    const conversationId = first.payload.conversationId;
    expect(typeof conversationId).toBe("string");
    expect(conversationId!.length).toBeGreaterThan(0);

    const second = await ask({ POST }, { message: "thanks", cartToken, conversationId });
    expect(second.status).toBe(200);
    expect(second.payload.conversationId).toBe(conversationId);
  });

  it("starts a fresh conversation for an invalid conversationId without erroring", async () => {
    const { POST } = await freshRoute();
    const cartToken = nextCartToken();
    const seeded = await ask({ POST }, { message: "hello", cartToken });
    const bogus = await ask({ POST }, { message: "hello", cartToken, conversationId: "not a real id!!" });
    expect(bogus.status).toBe(200);
    expect(typeof bogus.payload.conversationId).toBe("string");
    expect(bogus.payload.conversationId).not.toBe("not a real id!!");
    expect(bogus.payload.conversationId).not.toBe(seeded.payload.conversationId);
  });

  it("keeps a rules-only turn in the transcript so state does not reset", async () => {
    const { POST } = await freshRoute();
    const cartToken = nextCartToken();
    const first = await ask({ POST }, { message: "recommend something", cartToken });
    const conversationId = first.payload.conversationId!;

    const { loadOrStartConversation } = await import("@/lib/assistant-conversations");
    const { resolveStore } = await import("@/lib/stores");
    // Conversations are store-scoped now, so the read must name the same store the route used.
    const stored = loadOrStartConversation({ id: conversationId, cartToken, storeId: resolveStore().id });
    expect(stored.turnCount).toBe(1);
    expect(stored.transcript.map((turn) => turn.role)).toEqual(["user", "assistant"]);
    expect(stored.transcript[0].text).toBe("recommend something");
    expect(stored.shownIds.length).toBeGreaterThan(0);
  });
});

/* -------------------------------- planner ---------------------------------- */

describe("planner routing", () => {
  async function routeWithPlanner(
    plan: (input: PlannerInput) => PlannerResult | null,
  ): Promise<{ POST: (request: Request) => Promise<Response>; planMock: ReturnType<typeof vi.fn> }> {
    const planMock = vi.fn(async (input: PlannerInput) => plan(input));
    vi.resetModules();
    vi.doMock("@/lib/assistant-planner", () => ({ planAssistant: planMock }));
    vi.doMock("@/lib/assistant-model", async () => {
      const actual = await vi.importActual<typeof import("@/lib/assistant-model")>("@/lib/assistant-model");
      return { ...actual, isModelConfigured: () => true };
    });
    const route = await import("@/app/api/assistant/route");
    return { POST: route.POST, planMock };
  }

  function plannedResult(input: PlannerInput, text: string): PlannerResult {
    const conversation: AssistantConversationState = {
      ...input.conversation,
      transcript: [
        ...input.conversation.transcript,
        { role: "user", text: input.message },
        { role: "assistant", text },
      ],
      turnCount: input.conversation.turnCount + 1,
    };
    return {
      reply: {
        reply: text,
        products: [],
        suggestions: [],
        intent: "search",
        source: "model",
        conversationId: input.conversation.id,
      },
      conversation,
    };
  }

  it("uses the planner when a model client is configured, without calling the engine", async () => {
    const { POST, planMock } = await routeWithPlanner((input) =>
      plannedResult(input, "Planned answer from the model."),
    );
    const { status, payload } = await ask(
      { POST },
      { message: "do you have headphones", cartToken: nextCartToken() },
      { "X-Store-Slug": MERCHANT_STORE },
    );
    expect(status).toBe(200);
    expect(planMock).toHaveBeenCalledTimes(1);
    expect(payload.reply).toBe("Planned answer from the model.");
    expect(payload.source).toBe("model");
    expect(typeof payload.conversationId).toBe("string");
    // The store scope reached the planner, not just the fallback.
    const input = planMock.mock.calls[0][0] as PlannerInput;
    expect(input.storeSlug).toBe(MERCHANT_STORE);
    expect(input.conversation.id).toBe(payload.conversationId);
  });

  it("persists the planner's returned state", async () => {
    const { POST } = await routeWithPlanner((input) => plannedResult(input, "Planned answer."));
    const cartToken = nextCartToken();
    const { payload } = await ask({ POST }, { message: "do you have headphones", cartToken });
    const { loadOrStartConversation } = await import("@/lib/assistant-conversations");
    const { resolveStore } = await import("@/lib/stores");
    const stored = loadOrStartConversation({ id: payload.conversationId!, cartToken, storeId: resolveStore().id });
    expect(stored.turnCount).toBe(1);
    expect(stored.transcript.at(-1)?.text).toBe("Planned answer.");
  });

  it("falls back to the rules engine with source rules when the planner returns null", async () => {
    const { POST, planMock } = await routeWithPlanner(() => null);
    const { status, payload } = await ask(
      { POST },
      { message: "what is your returns policy", cartToken: nextCartToken() },
    );
    expect(status).toBe(200);
    expect(planMock).toHaveBeenCalledTimes(1);
    expect(payload.source).toBe("rules");
    expect(payload.reply.length).toBeGreaterThan(0);
    expect(typeof payload.conversationId).toBe("string");
  });
});

/* ------------------------------ error paths -------------------------------- */

describe("existing request validation", () => {
  it("still 400s an empty message", async () => {
    const { POST } = await freshRoute();
    const { status, payload } = await ask({ POST }, { message: "   " });
    expect(status).toBe(400);
    expect(payload.error).toBe("Ask me something about products, shipping, returns or your order.");
  });

  it("still 429s once a cart exceeds its per-window budget", async () => {
    const { POST } = await freshRoute();
    const cartToken = nextCartToken();
    const statuses: number[] = [];
    for (let index = 0; index < 21; index += 1) {
      const response = await POST(post({ message: "hello", cartToken }));
      statuses.push(response.status);
    }
    expect(statuses.slice(0, 20).every((status) => status === 200)).toBe(true);
    expect(statuses[20]).toBe(429);
  });
});
