import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-assistant-actions-"));
process.env.DATABASE_PATH = path.join(tmpDir, "assistant-actions.db");

const BASE_URL = "http://localhost/api/assistant";
const MERCHANT_STORE = "northline-supply";

/**
 * The route is imported dynamically so the database path above applies first, and re-imported per
 * test so the in-memory rate-limit counters start clean. The SQLite handle is a `globalThis`
 * singleton, so the seeded database is shared, exactly as the existing wiring tests do it.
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
/** Every test gets its own cart token, and the cart row must exist for a conversation to bind. */
function nextCartToken(): string {
  cartCounter += 1;
  const token = `actions-cart-${cartCounter}-${Date.now()}`;
  db().prepare("INSERT OR IGNORE INTO carts (token) VALUES (?)").run(token);
  return token;
}

/** The authoritative cart lines the database holds, read back through the same builder the API uses. */
async function cartLines(token: string, storeId?: number): Promise<{ id: number; productId: number; qty: number }[]> {
  const { cartScopeForToken, buildCart } = await import("@/lib/api");
  const { resolveStore } = await import("@/lib/stores");
  const scope = cartScopeForToken(token, storeId ?? resolveStore().id);
  return scope.cartId == null ? [] : buildCart(scope.cartId).lines;
}

type ProductRow = { id: number; title: string; slug: string; inventory: number };

function productBySlug(slug: string): ProductRow {
  return db()
    .prepare("SELECT id, title, slug, inventory FROM products WHERE slug = ?")
    .get(slug) as ProductRow;
}

const BOTTLE = productBySlug("trail-hydration-bottle");

/* ------------------------------- explicit adds ----------------------------- */

describe("deterministic cart adds", () => {
  it("adds a named product and reports the cart the database actually holds", async () => {
    const { POST } = await freshRoute();
    const cartToken = nextCartToken();

    const { status, payload } = await ask({ POST }, {
      message: `add the ${BOTTLE.title} to my cart`,
      cartToken,
    });

    expect(status).toBe(200);
    expect(payload.source).toBe("rules");
    expect(payload.intent).toBe("cart");
    expect(payload.reply).toBe(`Added ${BOTTLE.title} to your cart.`);
    expect(payload.cart?.lines).toHaveLength(1);
    expect(payload.cart?.lines[0].productId).toBe(BOTTLE.id);
    expect(payload.cart?.lines[0].qty).toBe(1);
    expect(payload.suggestions).toEqual([]);

    // The reply's cart is the stored cart, not a description of it.
    const stored = await cartLines(cartToken);
    expect(stored).toHaveLength(1);
    expect(stored[0].productId).toBe(BOTTLE.id);
    expect(stored[0].qty).toBe(1);
  });

  it("resolves a pronoun to the most recently shown product", async () => {
    const { POST } = await freshRoute();
    const cartToken = nextCartToken();

    const search = await ask({ POST }, { message: "recommend something", cartToken });
    expect(search.payload.products.length).toBeGreaterThan(0);
    const mostRecent = search.payload.products[search.payload.products.length - 1];

    const added = await ask({ POST }, {
      message: "add it",
      cartToken,
      conversationId: search.payload.conversationId,
    });

    expect(added.payload.reply).toContain("Added");
    expect(added.payload.cart?.lines).toHaveLength(1);
    expect(added.payload.cart?.lines[0].productId).toBe(mostRecent.id);

    const stored = await cartLines(cartToken);
    expect(stored).toHaveLength(1);
    expect(stored[0].productId).toBe(mostRecent.id);
  });

  it("resolves an ordinal against the stored display order", async () => {
    const { POST } = await freshRoute();
    const cartToken = nextCartToken();

    const search = await ask({ POST }, { message: "recommend something", cartToken });
    expect(search.payload.products.length).toBeGreaterThanOrEqual(2);
    const second = search.payload.products[1];

    const added = await ask({ POST }, {
      message: "add the second one",
      cartToken,
      conversationId: search.payload.conversationId,
    });

    expect(added.payload.cart?.lines).toHaveLength(1);
    expect(added.payload.cart?.lines[0].productId).toBe(second.id);

    const stored = await cartLines(cartToken);
    expect(stored).toHaveLength(1);
    expect(stored[0].productId).toBe(second.id);
  });

  it("resolves a single distinctive word from a title, as in the live transcript", async () => {
    const { POST } = await freshRoute();
    const cartToken = nextCartToken();

    const added = await ask({ POST }, {
      message: "pick the bottle and add it to my cart",
      cartToken,
    });

    expect(added.payload.cart?.lines).toHaveLength(1);
    expect(added.payload.cart?.lines[0].productId).toBe(BOTTLE.id);
    expect(await cartLines(cartToken)).toHaveLength(1);
  });
});

/* ------------------------------ non-add requests --------------------------- */

describe("what the action layer leaves alone", () => {
  it("still answers a cart question as a cart view and adds nothing", async () => {
    const { POST } = await freshRoute();
    const cartToken = nextCartToken();

    const { status, payload } = await ask({ POST }, { message: "what's in my cart", cartToken });

    expect(status).toBe(200);
    expect(payload.reply).toContain("Your cart is empty right now");
    expect(payload.cart).toBeUndefined();
    expect(await cartLines(cartToken)).toHaveLength(0);
  });

  it("does not fire for a bare add with nothing to add", async () => {
    const { POST } = await freshRoute();
    const cartToken = nextCartToken();

    const { status, payload } = await ask({ POST }, { message: "add", cartToken });

    expect(status).toBe(200);
    expect(payload.reply).not.toContain("Added");
    expect(await cartLines(cartToken)).toHaveLength(0);
  });
});

/* --------------------------------- refusals -------------------------------- */

describe("honest refusals", () => {
  it("asks which product when two are named instead of picking one", async () => {
    const { POST } = await freshRoute();
    const cartToken = nextCartToken();
    const headphones = productBySlug("aurora-anc-headphones");
    const lamp = productBySlug("lumen-desk-lamp");

    const { payload } = await ask({ POST }, {
      message: `add the ${headphones.title} and the ${lamp.title} to my cart`,
      cartToken,
    });

    expect(payload.reply).toContain("I'm not sure which one you mean");
    expect(payload.reply).toContain(headphones.title);
    expect(payload.reply).toContain(lamp.title);
    expect(payload.reply).not.toContain("Added");
    expect(payload.cart).toBeUndefined();
    expect(await cartLines(cartToken)).toHaveLength(0);
  });

  it("asks rather than inventing a product it cannot find", async () => {
    const { POST } = await freshRoute();
    const cartToken = nextCartToken();

    const { payload } = await ask({ POST }, {
      message: "add the espresso machine to my cart",
      cartToken,
    });

    expect(payload.reply).toContain("I couldn't tell which product you meant");
    expect(payload.reply).not.toContain("Added");
    expect(payload.cart).toBeUndefined();
    expect(await cartLines(cartToken)).toHaveLength(0);
  });

  it("reports the tool's own reason when the store refuses the add", async () => {
    const { POST } = await freshRoute();
    const cartToken = nextCartToken();
    db().prepare("UPDATE products SET inventory = 0 WHERE id = ?").run(BOTTLE.id);
    try {
      const { payload } = await ask({ POST }, {
        message: `add the ${BOTTLE.title} to my cart`,
        cartToken,
      });

      expect(payload.reply).toContain(`${BOTTLE.title} is out of stock.`);
      expect(payload.reply).toContain("Nothing was added to your cart.");
      expect(payload.reply).not.toContain("Added");
      expect(payload.cart).toBeUndefined();
      expect(await cartLines(cartToken)).toHaveLength(0);
    } finally {
      db().prepare("UPDATE products SET inventory = ? WHERE id = ?").run(BOTTLE.inventory, BOTTLE.id);
    }
  });

  it("says plainly that there is no cart when the request carries no token", async () => {
    const { POST } = await freshRoute();

    const { payload } = await ask({ POST }, { message: `add the ${BOTTLE.title} to my cart` });

    expect(payload.reply).toContain("hasn't got a cart yet");
    expect(payload.reply).toContain(BOTTLE.title);
    expect(payload.reply).not.toContain("Added");
    expect(payload.cart).toBeUndefined();
  });
});

/* -------------------------------- store scope ------------------------------ */

describe("store scoping", () => {
  it("never adds a product the storefront does not sell", async () => {
    const { POST } = await freshRoute();
    const { getStoreBySlug } = await import("@/lib/stores");
    const store = getStoreBySlug(MERCHANT_STORE)!;
    const unlisted = db()
      .prepare(
        `SELECT id, title FROM products
          WHERE status = 'active'
            AND id NOT IN (SELECT product_id FROM store_listings WHERE store_id = ? AND visible = 1)
          LIMIT 1`,
      )
      .get(store.id) as { id: number; title: string };
    const cartToken = nextCartToken();

    const { payload } = await ask(
      { POST },
      { message: `add the ${unlisted.title} to my cart`, cartToken },
      { "X-Store-Slug": MERCHANT_STORE },
    );

    expect(payload.reply).not.toContain("Added");
    // The product is not in this storefront's catalogue, so it is never resolved from a title.
    expect(payload.reply).toContain("I couldn't tell which product you meant");
    expect(payload.cart).toBeUndefined();
    expect(await cartLines(cartToken, store.id)).toHaveLength(0);
  });
});

/* ------------------------------- conversation ------------------------------ */

describe("conversation state", () => {
  it("persists the transcript of an action turn through the existing save path", async () => {
    const { POST } = await freshRoute();
    const cartToken = nextCartToken();
    const message = `add the ${BOTTLE.title} to my cart`;

    const { payload } = await ask({ POST }, { message, cartToken });
    expect(typeof payload.conversationId).toBe("string");

    const { loadOrStartConversation } = await import("@/lib/assistant-conversations");
    const { resolveStore } = await import("@/lib/stores");
    const stored = loadOrStartConversation({
      id: payload.conversationId!,
      cartToken,
      storeId: resolveStore().id,
    });

    expect(stored.turnCount).toBe(1);
    expect(stored.transcript.map((turn) => turn.role)).toEqual(["user", "assistant"]);
    expect(stored.transcript[0].text).toBe(message);
    expect(stored.transcript[1].text).toBe(payload.reply);
    // An action turn shows no products, so nothing new is remembered as "shown".
    expect(stored.shownIds).toEqual([]);
  });
});
