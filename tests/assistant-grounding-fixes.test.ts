import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-assistant-grounding-"));
process.env.DATABASE_PATH = path.join(tmpDir, "assistant-grounding.db");

const { answerAssistant, parseBudget, parseBudgetCents } = await import("@/lib/assistant");
const { db } = await import("@/lib/db");
const { getProductBySlug, listProducts } = await import("@/lib/queries");
const { buildCart, writeCartDiscount } = await import("@/lib/api");
const { getStoreBySlug, listStoreProducts } = await import("@/lib/stores");

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

let catalogue = listProducts();

function productBySlug(slug: string) {
  const product = catalogue.find((entry) => entry.slug === slug);
  if (!product) throw new Error(`Missing seed product ${slug}`);
  return product;
}

beforeAll(() => {
  catalogue = listProducts();
  expect(catalogue.length).toBeGreaterThan(4);
});

/* ------------------------------ budget parsing ----------------------------- */

describe("budget parsing covers currencies, word numerals and loose phrasing", () => {
  it("keeps the existing dollar phrasings", () => {
    expect(parseBudgetCents("headphones under $100")).toBe(10000);
    expect(parseBudgetCents("$30 max")).toBe(3000);
    expect(parseBudgetCents("budget of $20")).toBe(2000);
  });

  it("accepts pound and euro ceilings without pretending they are dollars", () => {
    const pounds = parseBudget("a gift under £40");
    expect(pounds).toEqual({ cents: 4000, currency: "GBP" });

    const euros = parseBudget("something fun up to €30");
    expect(euros).toEqual({ cents: 3000, currency: "EUR" });

    // No conversion happens, so the reply must say so rather than silently quoting $40.
    const result = answerAssistant({ message: "a gift under £40" });
    expect(result.reply).toContain("US dollars");
  });

  it("reads word numerals and budget-without-of phrasing", () => {
    expect(parseBudgetCents("budget 50")).toBe(5000);
    expect(parseBudgetCents("around fifty dollars")).toBe(5000);
    expect(parseBudgetCents("under twenty five dollars")).toBe(2500);
    expect(parseBudgetCents("forty pounds or less")).toBe(4000);
  });
});

/* --------------------------- budget-only retrieval -------------------------- */

describe("a budget with no keyword still retrieves real products inside it", () => {
  it("never answers 'best under $50' with an item above the budget", () => {
    const result = answerAssistant({ message: "best under $50" });
    expect(result.products.length).toBeGreaterThan(0);
    for (const product of result.products) {
      expect(product.priceCents).toBeLessThanOrEqual(5000);
    }
    // The $149 weekender used to leak through the unfiltered best-rated fallback.
    expect(result.products.map((product) => product.slug)).not.toContain("nomad-weekender-bag");
    expect(result.reply).not.toContain("$149.00");
  });

  it("keeps a bare budget search grounded too", () => {
    const result = answerAssistant({ message: "anything under $50" });
    expect(result.products.length).toBeGreaterThan(0);
    for (const product of result.products) {
      expect(product.priceCents).toBeLessThanOrEqual(5000);
    }
  });
});

/* ------------------------------ gifts and occasions ------------------------- */

describe("gift and occasion questions reach real products", () => {
  const giftMessages = [
    "I'm looking for a gift under $50",
    "it's a birthday present under $50",
    "anniversary gift ideas",
  ];

  it("never claims the store does not stock gifts", () => {
    for (const message of giftMessages) {
      const result = answerAssistant({ message });
      expect(result.reply.toLowerCase()).not.toMatch(/don't stock|do not stock|nothing in our catalogue matches/);
    }
  });

  it("offers only real, in-budget products for a gift under $50", () => {
    const result = answerAssistant({ message: "I'm looking for a gift under $50" });
    expect(result.products.length).toBeGreaterThan(0);
    const bySlug = new Map(catalogue.map((product) => [product.slug, product]));
    for (const product of result.products) {
      const real = bySlug.get(product.slug);
      expect(real).toBeTruthy();
      expect(product.priceCents).toBe(real!.price);
      expect(product.priceCents).toBeLessThanOrEqual(5000);
    }
  });
});

/* ---------------------- conversational tokens are not SKUs ------------------ */

describe("bare conversational replies do not become product searches", () => {
  const conversational = ["yes", "no", "ok", "sure", "please", "I don't like those"];

  it("answers affirmatives and negations honestly instead of quoting them back", () => {
    for (const message of conversational) {
      const result = answerAssistant({ message });
      expect(result.products).toHaveLength(0);
      expect(result.reply.toLowerCase()).not.toMatch(/matches/);
      expect(result.reply.toLowerCase()).not.toContain("nothing in our catalogue");
      // One clarifying question, and nothing pretending to be a search result.
      expect(result.reply.trim().endsWith("?")).toBe(true);
    }
  });

  it("does not quote a meta complaint back as a missing product", () => {
    const result = answerAssistant({ message: "you're not conversational assistance" });
    expect(result.reply.toLowerCase()).not.toMatch(/matches/);
    expect(result.reply).not.toContain('"re conversational assistance"');
  });
});

/* --------------------------------- cart money ------------------------------- */

describe("cart answers report the same money as the cart API", () => {
  const token = "grounding-cart-token-1";

  it("mirrors buildCart for a cart with a discount and paid shipping", () => {
    const product = productBySlug("silk-sleep-mask"); // $29.00, below the $75 free-shipping line
    db().prepare("INSERT OR IGNORE INTO carts (token) VALUES (?)").run(token);
    const cart = db().prepare("SELECT id FROM carts WHERE token = ?").get(token) as { id: number };
    db().prepare("DELETE FROM cart_items WHERE cart_id = ?").run(cart.id);
    db()
      .prepare("INSERT INTO cart_items (cart_id, product_id, qty, unit_price_cents) VALUES (?, ?, ?, ?)")
      .run(cart.id, product.id, 1, product.price);

    db()
      .prepare(
        "INSERT OR REPLACE INTO discounts (code, type, value, min_subtotal_cents, max_uses, uses, active, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run("GROUNG10", "percent", 10, 0, null, 0, 1, null);
    writeCartDiscount(cart.id, "GROUNG10");

    const expected = buildCart(cart.id);
    expect(expected.discountCents).toBeGreaterThan(0);
    expect(expected.shippingCents).toBeGreaterThan(0);

    const result = answerAssistant({ message: "what's in my cart", cartToken: token });
    expect(result.reply).toContain(product.title);
    expect(result.reply).toContain(money(expected.subtotalCents));
    expect(result.reply).toContain(money(expected.discountCents));
    expect(result.reply).toContain(money(expected.shippingCents));
    expect(result.reply).toContain(money(expected.taxCents));
    expect(result.reply).toContain(money(expected.totalCents));
    expect(result.reply).toContain("GROUNG10");
  });
});

/* ---------------------------- variant-aware stock --------------------------- */

describe("stock claims respect variant stock", () => {
  it("does not describe a product as in stock when its only options are sold out", () => {
    const product = productBySlug("meridian-smartwatch");
    const fresh = getProductBySlug(product.slug);
    expect(fresh?.variants.length).toBeGreaterThan(0);

    db().prepare("UPDATE variants SET inventory = 0 WHERE product_id = ?").run(product.id);
    // The product-level number is untouched and still healthy, which is exactly the trap.
    const row = db().prepare("SELECT inventory FROM products WHERE id = ?").get(product.id) as { inventory: number };
    expect(row.inventory).toBeGreaterThan(0);

    const result = answerAssistant({ message: "how much is the meridian smartwatch" });
    expect(result.products[0]?.slug).toBe("meridian-smartwatch");
    expect(result.reply).toContain("out of stock");
    expect(result.reply).not.toMatch(/\bin stock\b/);
  });
});

/* ------------------------------- store scoping ------------------------------ */

describe("store scoping reads listings, prices and store identity", () => {
  const slug = "harbor-pine";

  it("prices from the merchant listing instead of the master catalogue", () => {
    const store = getStoreBySlug(slug);
    expect(store).toBeTruthy();
    const listed = listStoreProducts(store!.id).find((product) => product.slug === "trail-hydration-bottle");
    expect(listed).toBeTruthy();
    const masterPrice = productBySlug("trail-hydration-bottle").price;
    expect(listed!.price).not.toBe(masterPrice);

    const result = answerAssistant({ message: "how much is the trail hydration bottle", storeSlug: slug });
    expect(result.products[0]?.priceCents).toBe(listed!.price);
    expect(result.reply).toContain(money(listed!.price));
    expect(result.reply).not.toContain(money(masterPrice));
  });

  it("names the merchant store, not the global settings store", () => {
    const result = answerAssistant({ message: "hello", storeSlug: slug });
    expect(result.reply).toContain("Harbor & Pine");
  });

  it("never offers an unlisted product on a merchant storefront", () => {
    // Headphones are in the master catalogue but not listed by this store.
    const scoped = answerAssistant({ message: "headphones", storeSlug: slug });
    expect(scoped.products).toHaveLength(0);
    expect(scoped.products.map((product) => product.slug)).not.toContain("pulse-mini-earbuds");

    const master = answerAssistant({ message: "headphones" });
    expect(master.products.length).toBeGreaterThan(0);
  });

  it("behaves exactly as before when no slug is given", () => {
    const plain = answerAssistant({ message: "how much is the trail hydration bottle" });
    expect(plain.products[0]?.priceCents).toBe(productBySlug("trail-hydration-bottle").price);
  });
});
