import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-assistant-transcript-"));
process.env.DATABASE_PATH = path.join(tmpDir, "assistant-transcript.db");

const BASE_URL = "http://localhost/api/assistant";

async function freshRoute() {
  vi.resetModules();
  return await import("@/app/api/assistant/route");
}

function post(body: unknown): Request {
  return new Request(BASE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

type Reply = {
  reply: string;
  products: { id: number; title: string }[];
  conversationId?: string;
  cart?: { lines: { id: number; productId: number; qty: number }[]; totalCents: number };
};

async function ask(route: { POST: (r: Request) => Promise<Response> }, body: unknown) {
  const response = await route.POST(post(body));
  return { status: response.status, payload: (await response.json()) as Reply };
}

const { db } = await import("@/lib/db");

let counter = 0;
function cart(): string {
  counter += 1;
  const token = `transcript-cart-${counter}-${Date.now()}`;
  db().prepare("INSERT OR IGNORE INTO carts (token) VALUES (?)").run(token);
  return token;
}

function productId(slug: string): number {
  return (db().prepare("SELECT id FROM products WHERE slug = ?").get(slug) as { id: number }).id;
}

const BOTTLE = productId("trail-hydration-bottle");
const BAG = productId("nomad-weekender-bag");
const CUBES = productId("voyage-packing-cubes");

/** The exact failure a shopper sees: an add request answered with a description of the cart. */
function expectNoCartDump(reply: string): void {
  expect(reply).not.toContain("Your cart is empty");
  expect(reply).not.toContain("Your cart has");
  expect(reply.toLowerCase()).not.toContain("subtotal");
}

describe("the transcript that broke, replayed", () => {
  it("adds the bottle when the shopper says 'pick the bottle and add to my cart'", async () => {
    const { POST } = await freshRoute();
    const cartToken = cart();
    const search = await ask({ POST }, { message: "look for a good bottle", cartToken });
    expect(search.payload.products.map((p) => p.id)).toContain(BOTTLE);

    const added = await ask({ POST }, {
      message: "pick the bottle and add to my cart",
      cartToken,
      conversationId: search.payload.conversationId,
    });

    expectNoCartDump(added.payload.reply);
    expect(added.payload.cart?.lines.map((line) => line.productId)).toContain(BOTTLE);
  });

  it("asks which product when 'add to my cart' follows several shown items", async () => {
    const { POST } = await freshRoute();
    const cartToken = cart();
    const search = await ask({ POST }, { message: "recommend something", cartToken });
    expect(search.payload.products.length).toBeGreaterThanOrEqual(2);

    const added = await ask({ POST }, {
      message: "add to my cart",
      cartToken,
      conversationId: search.payload.conversationId,
    });

    expectNoCartDump(added.payload.reply);
    // Either it added one of the shown items or it asked which one; never an empty-cart dump.
    const addedLine = added.payload.cart?.lines.length ?? 0;
    if (addedLine === 0) expect(added.payload.reply).toMatch(/\?/);
  });

  it("adds every shown product when the shopper says 'add all of them to my cart'", async () => {
    const { POST } = await freshRoute();
    const cartToken = cart();
    const search = await ask({ POST }, { message: "recommend something", cartToken });
    const shown = search.payload.products.map((p) => p.id);
    expect(shown.length).toBeGreaterThanOrEqual(2);

    const added = await ask({ POST }, {
      message: "add all of them to my cart",
      cartToken,
      conversationId: search.payload.conversationId,
    });

    expectNoCartDump(added.payload.reply);
    const inCart = (added.payload.cart?.lines ?? []).map((line) => line.productId);
    for (const id of shown) expect(inCart).toContain(id);
  });

  it("asks what item when the cart is empty and nothing has been shown", async () => {
    const { POST } = await freshRoute();
    const cartToken = cart();

    const asked = await ask({ POST }, { message: "can i get an item to my cart", cartToken });

    expectNoCartDump(asked.payload.reply);
    expect(asked.payload.reply).toMatch(/\?|which|what/i);
  });

  it("answers a bare 'yes' to its own suggestion offer with real products", async () => {
    const { POST } = await freshRoute();
    const cartToken = cart();

    const first = await ask({ POST }, { message: "whats in my cart", cartToken });
    // An empty-cart answer is right here; the offer of a suggestion is what the "yes" answers.
    expect(first.payload.reply).toMatch(/suggest/i);

    const history = [
      { role: "user", text: "whats in my cart" },
      { role: "assistant", text: first.payload.reply },
    ];
    const yes = await ask({ POST }, {
      message: "yes",
      cartToken,
      conversationId: first.payload.conversationId,
      history,
    });

    expect(yes.payload.products.length).toBeGreaterThan(0);
    expect(yes.payload.reply).not.toMatch(/I can search the catalogue/i);
  });

  it("answers whether it is real conversationally instead of reciting capabilities", async () => {
    const { POST } = await freshRoute();
    const cartToken = cart();

    const reply = await ask({ POST }, { message: "are you real", cartToken });

    expect(reply.payload.reply).toMatch(/not a person|automated assistant/i);
    expect(reply.payload.reply).not.toMatch(/Happy to help with that\. I'm .* shopping assistant\. I answer/i);
  });
});
