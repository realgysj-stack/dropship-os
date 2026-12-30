import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-assistant-scoping-"));
process.env.DATABASE_PATH = path.join(tmpDir, "assistant-scoping.db");

const { answerAssistant } = await import("@/lib/assistant");
const { loadOrStartConversation, saveConversation } = await import("@/lib/assistant-conversations");
const { db } = await import("@/lib/db");
const stores = await import("@/lib/stores");

const MASTER = stores.getMasterStore();
const NORTHLINE = stores.getStoreBySlug("northline-supply")!;

const CART_TOKEN = "scoping-cart-master-01";
const CONV_CART_TOKEN = "scoping-cart-conv-0001";

/** The cart's line, so a test can prove its title and price never appear in a reply. */
let lineTitle = "";
let linePriceCents = 0;

beforeAll(() => {
  const product = db()
    .prepare("SELECT id, title, price_cents FROM products WHERE slug = 'trail-hydration-bottle'")
    .get() as { id: number; title: string; price_cents: number } | undefined;
  expect(product).toBeTruthy();
  lineTitle = product!.title;
  linePriceCents = product!.price_cents;

  // The leak's setup: a cart that belongs to the master store, holding a real line.
  const cart = db()
    .prepare("INSERT INTO carts (token, store_id) VALUES (?, ?)")
    .run(CART_TOKEN, MASTER.id);
  const cartId = Number(cart.lastInsertRowid);
  db()
    .prepare("INSERT INTO cart_items (cart_id, product_id, qty, unit_price_cents) VALUES (?, ?, ?, ?)")
    .run(cartId, product!.id, 2, linePriceCents);

  db().prepare("INSERT INTO carts (token, store_id) VALUES (?, ?)").run(CONV_CART_TOKEN, MASTER.id);
});

describe("cart reads are store scoped", () => {
  it("discloses nothing about a cart that belongs to another store", () => {
    // A token minted under the master store is presented on the northline storefront. The cart is
    // another store's data, so no title, quantity, total or discount code may come back.
    const result = answerAssistant({
      message: "what's in my cart",
      cartToken: CART_TOKEN,
      storeSlug: NORTHLINE.slug,
    });

    expect(result.reply).not.toContain(lineTitle);
    expect(result.reply).not.toMatch(/\$\d/);
    expect(result.products).toEqual([]);
    // It must be honest: the shopper is told this cart is not this store's, not fed invented lines.
    expect(result.reply.toLowerCase()).toContain("different store");
  });

  it("still answers normally for the cart's own store", () => {
    const result = answerAssistant({
      message: "what's in my cart",
      cartToken: CART_TOKEN,
      storeSlug: MASTER.slug,
    });

    expect(result.reply).toContain(lineTitle);
    expect(result.reply).toContain("Your cart has");
    expect(result.reply).not.toContain("different store");
  });
});

describe("conversations are store scoped", () => {
  it("starts a fresh conversation instead of resuming another store's transcript and pending", () => {
    const started = loadOrStartConversation({ cartToken: CONV_CART_TOKEN, storeId: MASTER.id });
    expect(started.storeId).toBe(MASTER.id);
    saveConversation(started, {
      transcript: [
        { role: "user", text: "remove the trail hydration bottle" },
        { role: "assistant", text: "Remove it from your cart?" },
      ],
      turnCount: 1,
      pending: {
        kind: "confirmation",
        prompt: "Remove the trail hydration bottle from your cart?",
        options: ["Yes", "No"],
        action: { name: "remove_cart_item", arguments: { lineId: 1 } },
      },
    });

    // The same id and cart token are now presented under a different store.
    const resurfaced = loadOrStartConversation({
      id: started.id,
      cartToken: CONV_CART_TOKEN,
      storeId: NORTHLINE.id,
    });

    expect(resurfaced.id).not.toBe(started.id);
    expect(resurfaced.storeId).toBe(NORTHLINE.id);
    expect(resurfaced.transcript).toEqual([]);
    expect(resurfaced.pending).toBeNull();
    expect(resurfaced.turnCount).toBe(0);
  });

  it("still resumes a conversation within its own store", () => {
    const started = loadOrStartConversation({ cartToken: CONV_CART_TOKEN, storeId: NORTHLINE.id });
    saveConversation(started, { turnCount: 2, shownIds: [3, 5] });

    const resumed = loadOrStartConversation({
      id: started.id,
      cartToken: CONV_CART_TOKEN,
      storeId: NORTHLINE.id,
    });
    expect(resumed.id).toBe(started.id);
    expect(resumed.shownIds).toEqual([3, 5]);
    expect(resumed.turnCount).toBe(2);
  });
});
