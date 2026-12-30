import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-assistant-continuation-"));
process.env.DATABASE_PATH = path.join(tmpDir, "assistant-continuation.db");

const BASE_URL = "http://localhost/api/assistant";

/** Same harness as tests/assistant-actions.test.ts: real route, real database, real cart reads. */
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
  products: { id: number; title: string }[];
  suggestions?: string[];
  source?: string;
  intent?: string;
  conversationId?: string;
  cart?: { lines: { id: number; productId: number; qty: number }[]; totalCents: number };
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
function nextCartToken(): string {
  cartCounter += 1;
  const token = `continuation-cart-${cartCounter}-${Date.now()}`;
  db().prepare("INSERT OR IGNORE INTO carts (token) VALUES (?)").run(token);
  return token;
}

/** The authoritative cart lines the database holds, read through the same builder the API uses. */
async function cartLines(token: string): Promise<{ id: number; productId: number; qty: number }[]> {
  const { cartScopeForToken, buildCart } = await import("@/lib/api");
  const { resolveStore } = await import("@/lib/stores");
  const scope = cartScopeForToken(token, resolveStore().id);
  return scope.cartId == null ? [] : buildCart(scope.cartId).lines;
}

type ProductRow = { id: number; title: string; slug: string };

function productBySlug(slug: string): ProductRow {
  return db()
    .prepare("SELECT id, title, slug FROM products WHERE slug = ?")
    .get(slug) as ProductRow;
}

const BOTTLE = productBySlug("trail-hydration-bottle");
const LAMP = productBySlug("lumen-desk-lamp");

/** A cart reply must never turn into a cart description when the shopper asked to add something. */
function expectNoCartDump(reply: string): void {
  expect(reply).not.toContain("Your cart has");
  expect(reply).not.toContain("Your cart is empty");
  expect(reply.toLowerCase()).not.toContain("subtotal");
  expect(reply.toLowerCase()).not.toContain("sales tax");
}

/* ------------------- objectless add: one product just added ------------------ */

describe("an add with no object after a single recent add", () => {
  it("asks about that exact product and changes nothing, exactly as the live transcript", async () => {
    const { POST } = await freshRoute();
    const cartToken = nextCartToken();

    // The live transcript: "pick the bottle and add it to my cart".
    const first = await ask({ POST }, { message: "pick the bottle and add it to my cart", cartToken });
    expect(first.payload.reply).toBe(`Added ${BOTTLE.title} to your cart.`);
    expect(await cartLines(cartToken)).toHaveLength(1);

    const followUp = await ask(
      { POST },
      { message: "add to my cart", cartToken, conversationId: first.payload.conversationId },
    );

    // No cart dump and no unconfirmed write: the one product in play is named back as a question.
    expectNoCartDump(followUp.payload.reply);
    expect(followUp.payload.reply).not.toContain("Added");
    expect(followUp.payload.reply).toContain("Do you mean another");
    expect(followUp.payload.reply).toContain(BOTTLE.title);
    expect(followUp.payload.cart).toBeUndefined();

    // The cart the database holds is untouched: same single line, same quantity.
    const stored = await cartLines(cartToken);
    expect(stored).toHaveLength(1);
    expect(stored[0].productId).toBe(BOTTLE.id);
    expect(stored[0].qty).toBe(1);
  });
});

/* --------------------- objectless add: nothing in play ---------------------- */

describe("an add with no object and nothing in play", () => {
  it("asks what to add, changes nothing and claims no success", async () => {
    const { POST } = await freshRoute();
    const cartToken = nextCartToken();

    const { payload } = await ask({ POST }, { message: "add to my cart", cartToken });

    expectNoCartDump(payload.reply);
    expect(payload.reply).toContain("What would you like me to add to your cart?");
    expect(payload.reply).not.toContain("Added");
    expect(payload.cart).toBeUndefined();
    expect(await cartLines(cartToken)).toHaveLength(0);
  });

  it("asks what to add for an objectless add that carries no conversation at all", async () => {
    const { POST } = await freshRoute();

    const { payload } = await ask({ POST }, { message: "please add that to my cart" });

    expect(payload.reply).not.toContain("Added");
    expect(await cartLines(nextCartToken())).toHaveLength(0);
  });
});

/* -------------------- objectless add: two products in play ------------------ */

describe("an add with no object and two recent products", () => {
  it("asks which one and names both real titles, changing nothing", async () => {
    const { POST } = await freshRoute();
    const cartToken = nextCartToken();

    const first = await ask({ POST }, { message: `add the ${BOTTLE.title} to my cart`, cartToken });
    expect(first.payload.reply).toBe(`Added ${BOTTLE.title} to your cart.`);
    const second = await ask(
      { POST },
      {
        message: `add the ${LAMP.title} to my cart`,
        cartToken,
        conversationId: first.payload.conversationId,
      },
    );
    expect(second.payload.reply).toBe(`Added ${LAMP.title} to your cart.`);

    const before = await cartLines(cartToken);
    expect(before).toHaveLength(2);

    const followUp = await ask(
      { POST },
      { message: "add to my cart", cartToken, conversationId: second.payload.conversationId },
    );

    expectNoCartDump(followUp.payload.reply);
    expect(followUp.payload.reply).toContain("I'm not sure which one you mean");
    expect(followUp.payload.reply).toContain(BOTTLE.title);
    expect(followUp.payload.reply).toContain(LAMP.title);
    expect(followUp.payload.reply).not.toContain("Added");
    expect(followUp.payload.cart).toBeUndefined();

    // Two lines before, the same two lines after: a question is not a write.
    const after = await cartLines(cartToken);
    expect(after.map((line) => [line.productId, line.qty])).toEqual(
      before.map((line) => [line.productId, line.qty]),
    );
  });
});

/* --------------------------- "the other one" ------------------------------- */

describe("a reference to the other one", () => {
  it("adds the candidate that was not just referenced and confirms it from the cart", async () => {
    const { POST } = await freshRoute();
    const cartToken = nextCartToken();

    // Two products in play, both discussed and neither bought yet.
    const first = await ask({ POST }, { message: `tell me about the ${BOTTLE.title}`, cartToken });
    expect(first.payload.reply).toContain(BOTTLE.title);
    const second = await ask(
      { POST },
      {
        message: `tell me about the ${LAMP.title}`,
        cartToken,
        conversationId: first.payload.conversationId,
      },
    );
    expect(second.payload.reply).toContain(LAMP.title);
    expect(await cartLines(cartToken)).toHaveLength(0);

    // The lamp is the product just referenced, so "the other one" is the bottle.
    const other = await ask(
      { POST },
      { message: "add the other one", cartToken, conversationId: second.payload.conversationId },
    );

    expect(other.payload.reply).toBe(`Added ${BOTTLE.title} to your cart.`);
    expect(other.payload.cart).toBeDefined();

    const stored = await cartLines(cartToken);
    expect(stored).toHaveLength(1);
    expect(stored[0].productId).toBe(BOTTLE.id);
    expect(stored[0].qty).toBe(1);
    // The reply's cart is the stored cart, not a description of it.
    expect(other.payload.cart?.lines.map((entry) => [entry.productId, entry.qty])).toEqual(
      stored.map((entry) => [entry.productId, entry.qty]),
    );
  });
});

/* ------------------------- "the small one" (no data) ----------------------- */

describe("a size reference the catalogue cannot support", () => {
  it("says it cannot tell instead of adding a guessed product", async () => {
    const { POST } = await freshRoute();
    const cartToken = nextCartToken();

    // Two products genuinely in play, so the honest answer can name them.
    const search = await ask({ POST }, { message: "recommend something", cartToken });
    expect(search.payload.products.length).toBeGreaterThanOrEqual(2);

    const { payload } = await ask(
      { POST },
      { message: "add the small one", cartToken, conversationId: search.payload.conversationId },
    );

    expect(payload.reply).toContain("I can't tell which one you mean");
    expect(payload.reply).toContain("doesn't list sizes");
    expect(payload.reply).not.toContain("Added");
    expect(payload.cart).toBeUndefined();
    // Nothing was added, and in particular not a guess at a real product.
    expect(await cartLines(cartToken)).toHaveLength(0);
  });

  it("does not add a guess when no product was shown at all", async () => {
    const { POST } = await freshRoute();
    const cartToken = nextCartToken();

    const { payload } = await ask({ POST }, { message: "add the small one to my cart", cartToken });

    expect(payload.reply).not.toContain("Added");
    expect(payload.cart).toBeUndefined();
    expect(await cartLines(cartToken)).toHaveLength(0);
  });
});
