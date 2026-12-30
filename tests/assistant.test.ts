import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-assistant-"));
process.env.DATABASE_PATH = path.join(tmpDir, "assistant.db");

const {
  answerAssistant,
  parseBudgetCents,
  detectIntent,
  toAssistantProduct,
  extractKeywords,
} = await import("@/lib/assistant");
const { db } = await import("@/lib/db");
const { listProducts, getSettings, getCategories } = await import("@/lib/queries");
const { POST, OPTIONS } = await import("@/app/api/assistant/route");

const CART_TOKEN = "assistant-test-cart-token";
const UNKNOWN_TOKEN = "assistant-test-no-such-cart";

let catalogue = listProducts();
let settings = getSettings();
let categories = getCategories();
let auroraId = 0;

beforeAll(() => {
  catalogue = listProducts();
  settings = getSettings();
  categories = getCategories();
  const aurora = catalogue.find((product) => product.slug === "aurora-anc-headphones");
  expect(aurora).toBeTruthy();
  auroraId = aurora!.id;
  db().prepare("INSERT OR IGNORE INTO carts (token) VALUES (?)").run(CART_TOKEN);
  const cart = db().prepare("SELECT id FROM carts WHERE token = ?").get(CART_TOKEN) as { id: number };
  db().prepare("DELETE FROM cart_items WHERE cart_id = ?").run(cart.id);
  db()
    .prepare("INSERT INTO cart_items (cart_id, product_id, qty, unit_price_cents) VALUES (?, ?, ?, ?)")
    .run(cart.id, auroraId, 1, aurora!.price);
});

function assertWellFormed(result: { reply: string; products: unknown[]; suggestions: string[] }) {
  expect(typeof result.reply).toBe("string");
  expect(result.reply.length).toBeGreaterThan(0);
  expect(result.suggestions.length).toBeGreaterThanOrEqual(2);
  expect(result.suggestions.length).toBeLessThanOrEqual(3);
  for (const suggestion of result.suggestions) {
    expect(typeof suggestion).toBe("string");
    expect(suggestion.trim().length).toBeGreaterThan(0);
  }
  // No emoji anywhere in shopper-facing copy.
  expect(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(result.reply)).toBe(false);
}

describe("budget parsing", () => {
  it("reads an upper limit from common phrasings", () => {
    expect(parseBudgetCents("headphones under $100")).toBe(10000);
    expect(parseBudgetCents("something less than $50")).toBe(5000);
    expect(parseBudgetCents("$30 max")).toBe(3000);
    expect(parseBudgetCents("budget of $20")).toBe(2000);
    expect(parseBudgetCents("up to 45 dollars")).toBe(4500);
  });

  it("ignores messages without a ceiling", () => {
    expect(parseBudgetCents("the meridian smartwatch")).toBeNull();
    expect(parseBudgetCents("what's in my cart")).toBeNull();
  });
});

describe("intent detection", () => {
  it("routes each shopper question to the right intent", () => {
    expect(detectIntent("hello")).toBe("greeting");
    expect(detectIntent("thanks, that helps")).toBe("thanks");
    expect(detectIntent("what's in my cart")).toBe("cart");
    expect(detectIntent("where is my order")).toBe("order_tracking");
    expect(detectIntent("can I return an item")).toBe("returns");
    expect(detectIntent("how long does shipping take")).toBe("shipping");
    expect(detectIntent("do you have a discount code")).toBe("discount");
    expect(detectIntent("how much is the aurora anc headphones")).toBe("price_stock");
    expect(detectIntent("what are your best rated products")).toBe("recommend");
    expect(detectIntent("headphones under $100")).toBe("search");
  });
});

describe("product search", () => {
  it("honours a budget and only returns products inside it", () => {
    const result = answerAssistant({ message: "headphones under $100" });
    assertWellFormed(result);
    expect(result.products.length).toBeGreaterThan(0);
    for (const product of result.products) {
      expect(product.priceCents).toBeLessThanOrEqual(10000);
    }
    const slugs = result.products.map((product) => product.slug);
    expect(slugs).toContain("pulse-mini-earbuds");
    expect(slugs).not.toContain("aurora-anc-headphones");
    expect(result.reply).toContain("$79.00");
  });

  it("turns a room into a real category", () => {
    const result = answerAssistant({ message: "something for the kitchen" });
    assertWellFormed(result);
    expect(result.products.length).toBeGreaterThan(0);
    for (const product of result.products) {
      expect(product.category).toBe("Home");
    }
  });

  it("says so when nothing matches and suggests categories that exist", () => {
    const result = answerAssistant({ message: "hoverboard under $100" });
    assertWellFormed(result);
    expect(result.products).toHaveLength(0);
    expect(result.reply).toMatch(/nothing in our catalogue matches/i);
    const names = new Set(categories.map((category) => category.name));
    for (const suggestion of result.suggestions) {
      expect(suggestion.startsWith("Shop ")).toBe(true);
      expect(names.has(suggestion.replace("Shop ", ""))).toBe(true);
    }
  });

  it("reports an unstocked product as not stocked", () => {
    const result = answerAssistant({ message: "do you have iphone cases" });
    assertWellFormed(result);
    expect(result.products).toHaveLength(0);
    expect(result.reply).toMatch(/don't stock/i);
    expect(result.reply).toContain("iphone cases");
  });

  it("names a product's real price and stock", () => {
    const result = answerAssistant({ message: "how much is the aurora anc headphones" });
    assertWellFormed(result);
    expect(result.products).toHaveLength(1);
    expect(result.products[0].slug).toBe("aurora-anc-headphones");
    expect(result.reply).toContain("$129.00");
    expect(result.reply).toMatch(/in stock|out of stock/);
  });

  it("ranks recommendations by real ratings", () => {
    const result = answerAssistant({ message: "what are your best rated products" });
    assertWellFormed(result);
    expect(result.products.length).toBe(3);
    const ratings = result.products.map((product) => product.rating);
    expect([...ratings].sort((a, b) => b - a)).toEqual(ratings);
    expect(result.reply).toContain(result.products[0].title);
  });
});

describe("policy answers", () => {
  it("summarises shipping from settings and the policy copy", () => {
    const result = answerAssistant({ message: "how long does shipping take" });
    assertWellFormed(result);
    expect(result.products).toHaveLength(0);
    expect(result.reply).toContain("3-5 business days");
    expect(result.reply).toContain(`$${(settings.freeShippingThreshold / 100).toFixed(2)}`);
    expect(result.reply).toContain("$6.95");
  });

  it("summarises the returns window and support channel", () => {
    const result = answerAssistant({ message: "can I return an item" });
    assertWellFormed(result);
    expect(result.reply).toContain("30 days");
    expect(result.reply).toContain(settings.supportEmail);
  });

  it("answers order tracking and discount questions without inventing policy", () => {
    const tracking = answerAssistant({ message: "where is my order" });
    assertWellFormed(tracking);
    expect(tracking.reply).toMatch(/track order/i);

    const discount = answerAssistant({ message: "do you have a discount code" });
    assertWellFormed(discount);
    expect(discount.reply).toMatch(/cart|checkout/i);
    expect(discount.reply).toContain(settings.supportEmail);
  });
});

describe("cart summary", () => {
  it("lists real cart lines and subtotals with a token", () => {
    const result = answerAssistant({ message: "what's in my cart", cartToken: CART_TOKEN });
    assertWellFormed(result);
    expect(result.products).toHaveLength(1);
    expect(result.products[0].slug).toBe("aurora-anc-headphones");
    expect(result.reply).toContain("Aurora ANC Headphones");
    expect(result.reply).toContain("$129.00");
    expect(result.reply).toMatch(/free standard shipping/i);
  });

  it("explains that it cannot see a cart without a token", () => {
    const result = answerAssistant({ message: "what's in my cart" });
    assertWellFormed(result);
    expect(result.products).toHaveLength(0);
    expect(result.reply).toMatch(/cart token/i);
  });

  it("treats an unknown token as an empty cart", () => {
    const result = answerAssistant({ message: "what's in my cart", cartToken: UNKNOWN_TOKEN });
    assertWellFormed(result);
    expect(result.products).toHaveLength(0);
    expect(result.reply).toMatch(/empty/i);
  });
});

describe("grounding", () => {
  const messages = [
    "headphones under $100",
    "something for the kitchen",
    "what are your best rated products",
    "how much is the aurora anc headphones",
    "anything under $50",
    "show me travel gear",
    "is the meridian smartwatch in stock",
    "what's in my cart",
  ];

  it("never returns a product, price or compare-at that is not in the catalogue", () => {
    const byId = new Map(catalogue.map((product) => [product.id, product]));
    for (const message of messages) {
      const result = answerAssistant({ message, cartToken: CART_TOKEN });
      const ids = result.products.map((product) => product.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const product of result.products) {
        const real = byId.get(product.id);
        expect(real).toBeTruthy();
        expect(product.slug).toBe(real!.slug);
        expect(product.title).toBe(real!.title);
        expect(product.priceCents).toBe(real!.price);
        expect(product.compareAtCents).toBe(real!.compareAt);
        expect(product.inventory).toBe(real!.inventory);
        expect(product.category).toBe(real!.category);
      }
    }
  });

  it("maps a catalogue row to the public product shape", () => {
    const source = catalogue[0];
    const shaped = toAssistantProduct(source);
    expect(Object.keys(shaped).sort()).toEqual(
      [
        "badge",
        "category",
        "compareAtCents",
        "hero",
        "id",
        "inventory",
        "priceCents",
        "rating",
        "reviews",
        "slug",
        "subtitle",
        "title",
      ].sort(),
    );
    expect(shaped.priceCents).toBe(source.price);
    expect(shaped.badge === null || typeof shaped.badge === "string").toBe(true);
  });

  it("extracts content keywords without filler", () => {
    expect(extractKeywords("I am looking for headphones under $100")).toEqual(["headphones"]);
  });
});

describe("POST /api/assistant", () => {
  function post(body: unknown): Request {
    return new Request("http://localhost/api/assistant", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  it("rejects an empty message with a 400 and an error string", async () => {
    for (const body of [{ message: "   " }, { message: "" }, { message: 42 }, {}]) {
      const response = await POST(post(body));
      expect(response.status).toBe(400);
      const payload = (await response.json()) as { error?: string };
      expect(typeof payload.error).toBe("string");
      expect(payload.error!.length).toBeGreaterThan(0);
    }
  });

  it("rejects a body that is not JSON", async () => {
    const response = await POST(
      new Request("http://localhost/api/assistant", { method: "POST", body: "not json" }),
    );
    expect(response.status).toBe(400);
  });

  it("returns a full answer with CORS headers", async () => {
    const response = await POST(post({ message: "headphones under $100" }));
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe("https://realgysj-stack.github.io");
    const payload = (await response.json()) as { reply: string; products: unknown[]; suggestions: string[] };
    expect(payload.reply).toContain("$79.00");
    expect(payload.products.length).toBeGreaterThan(0);
    expect(payload.suggestions.length).toBeGreaterThanOrEqual(2);
  });

  it("accepts the cart token from the header", async () => {
    const response = await POST(
      new Request("http://localhost/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Cart-Token": CART_TOKEN },
        body: JSON.stringify({ message: "what's in my cart" }),
      }),
    );
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { reply: string };
    expect(payload.reply).toContain("Aurora ANC Headphones");
  });

  it("caps very long messages instead of failing", async () => {
    const response = await POST(post({ message: "headphones ".repeat(80) }));
    expect(response.status).toBe(200);
  });

  it("answers preflight with 204 and the contract CORS headers", async () => {
    const response = await OPTIONS();
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe("https://realgysj-stack.github.io");
    expect(response.headers.get("access-control-allow-methods")).toBe("POST, OPTIONS");
    expect(response.headers.get("access-control-allow-headers")).toBe("Content-Type, X-Cart-Token, X-Store-Slug");
  });
});
