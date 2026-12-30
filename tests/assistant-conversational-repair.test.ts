/**
 * Conversational repair: the follow-up turns a shopper actually types, answered from real data.
 *
 * Every expectation here is derived from the seeded catalogue, never from generated prose. A reply
 * may be worded differently between runs because the generator varies its opener, so the tests
 * assert the facts (which product, which price, which stock count) and the honesty rules (no
 * capability blurb where a real answer exists, no invented discount, no invented price).
 */

import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-assistant-conversational-repair-"));
process.env.DATABASE_PATH = path.join(tmpDir, "assistant-conversational-repair.db");

const { answerAssistant } = await import("@/lib/assistant");
const { listProducts, getProductBySlug } = await import("@/lib/queries");
const { render } = await import("@/lib/nlg");

type Product = {
  slug: string;
  title: string;
  price: number;
  compareAt: number | null;
  inventory: number;
  category: string;
  rating: number;
  reviews: number;
};
type Result = {
  reply: string;
  products: { title: string; priceCents: number; inventory: number }[];
  intent?: string;
};
type Turn = { role: "user" | "assistant"; text: string };

let catalogue: Product[] = [];

beforeAll(() => {
  catalogue = listProducts() as Product[];
  expect(catalogue.length).toBeGreaterThan(10);
});

/* --------------------------------- helpers -------------------------------- */

function money(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function productByTitle(title: string): Product {
  const found = catalogue.find((product) => product.title === title);
  expect(found, `seeded catalogue is missing ${title}`).toBeDefined();
  return found as Product;
}

/**
 * Availability exactly as the assistant defines it: the sellable count is the best option, capped
 * by the product-level stock, because the cart refuses more units than the chosen variant holds.
 */
function availabilityOf(slug: string): number {
  const fresh = getProductBySlug(slug) as Product & { variants: { inventory: number }[] };
  expect(fresh, `seeded catalogue is missing ${slug}`).not.toBeNull();
  if (fresh.variants.length === 0) return fresh.inventory;
  return Math.max(...fresh.variants.map((variant) => Math.min(fresh.inventory, variant.inventory)));
}

/** A transcript turn where the assistant showed exactly the named products. */
function shownTurn(titles: string[]): Turn {
  return {
    role: "assistant",
    text: `Here's what I found: ${titles.map((title) => `${title} at a good price`).join(", and ")}.`,
  };
}

/** Every dollar figure in a reply, as cents, so it can be checked against the seeded prices. */
function dollarFigures(reply: string): number[] {
  return [...reply.matchAll(/\$([\d,]+\.\d{2})/g)].map((match) => Math.round(Number(match[1].replace(/,/g, "")) * 100));
}

/** Every price the catalogue really holds, including the compare-at prices a sale quote uses. */
function seededPrices(): Set<number> {
  const prices = new Set<number>();
  for (const product of catalogue) {
    prices.add(product.price);
    if (product.compareAt != null) prices.add(product.compareAt);
  }
  return prices;
}

/** The generic capability blurb, which must never answer a question the data can answer. */
const CAPABILITY_BLURB = /I can help with product search, prices and stock|I can search the catalogue, check a price or stock/;

function expectGroundedFigures(reply: string): void {
  const allowed = seededPrices();
  for (const cents of dollarFigures(reply)) {
    expect(allowed.has(cents), `reply quoted ${money(cents)}, which is not a seeded price: ${reply}`).toBe(true);
  }
}

/* -------------------------------------------------------------------------- */
/* 1. A cheaper follow-up, including when nothing is cheaper                  */
/* -------------------------------------------------------------------------- */

describe("a cheaper follow-up is answered with real prices, never a blurb", () => {
  const headphones = () => productByTitle("Aurora ANC Headphones");

  it("offers a genuinely cheaper product when one exists", () => {
    const reference = headphones();
    const result = answerAssistant({
      message: "Anything cheaper?",
      history: [{ role: "user", text: "headphones" }, shownTurn([reference.title])],
    }) as Result;

    expect(result.reply).not.toMatch(CAPABILITY_BLURB);
    expect(result.products.length).toBeGreaterThan(0);
    for (const product of result.products) {
      expect(product.priceCents).toBeLessThan(reference.price);
    }
    // The reply names a real title at its real price.
    expect(result.reply).toContain(result.products[0].title);
    expect(result.reply).toContain(money(result.products[0].priceCents));
    expectGroundedFigures(result.reply);
  });

  it("says plainly when the item shown is already the lowest price in its department", () => {
    // Trail Hydration Bottle is the cheapest thing the Travel department holds. Asking for
    // something cheaper than it cannot be answered with a product, only with the truth.
    const cheapest = productByTitle("Trail Hydration Bottle");
    const departmentLow = catalogue
      .filter((product) => product.category === cheapest.category)
      .reduce((low, product) => (product.price < low.price ? product : low), cheapest);
    expect(departmentLow.price).toBe(cheapest.price);

    const result = answerAssistant({
      message: "Anything cheaper?",
      history: [{ role: "user", text: "water bottle for travel" }, shownTurn([cheapest.title])],
    }) as Result;

    expect(result.reply).not.toMatch(CAPABILITY_BLURB);
    expect(result.reply.toLowerCase()).toContain("already the lowest-priced");
    // It names the real product and its real price rather than falling silent.
    expect(result.reply).toContain(cheapest.title);
    expect(result.reply).toContain(money(cheapest.price));
    expectGroundedFigures(result.reply);
  });

  it("answers a cold suggestion-chip click with the real lowest prices", () => {
    // "Anything cheaper?" is one of the assistant's own chips, so it can arrive with no context.
    for (const message of ["Anything cheaper?", "cheaper?", "how about something cheaper?"]) {
      const result = answerAssistant({ message }) as Result;
      expect(result.reply, message).not.toMatch(CAPABILITY_BLURB);
      expect(result.products.length, message).toBeGreaterThan(0);
      expect(result.reply, message).toContain(result.products[0].title);
      expectGroundedFigures(result.reply);
    }
  });
});

/* -------------------------------------------------------------------------- */
/* 2. A bare "yes" answers the question that was just asked                   */
/* -------------------------------------------------------------------------- */

describe("a bare affirmation answers the assistant's own previous question", () => {
  it("suggests real in-stock products when asked whether to suggest something", () => {
    const history: Turn[] = [
      { role: "user", text: "what's in my cart" },
      { role: "assistant", text: "Your cart is empty right now. Want me to suggest something to start with?" },
    ];
    const result = answerAssistant({ message: "yes", history }) as Result;

    expect(result.reply).not.toMatch(CAPABILITY_BLURB);
    expect(result.products.length).toBeGreaterThan(0);
    for (const product of result.products) {
      // Everything offered really is in stock, and its price comes from the catalogue.
      expect(product.inventory).toBeGreaterThan(0);
      expect(result.reply).toContain(product.title);
      expect(result.reply).toContain(money(product.priceCents));
    }
    expectGroundedFigures(result.reply);

    // The suggested names are the store's own best-rated in-stock pieces.
    const expected = [...catalogue]
      .filter((product) => product.inventory > 0)
      .sort((a, b) => (b.rating !== a.rating ? b.rating - a.rating : b.reviews - a.reviews))
      .slice(0, 3)
      .map((product) => product.title);
    expect(result.products.map((product) => product.title).sort()).toEqual(expected.sort());
  });

  it("still acknowledges a bare yes when there is no question to answer", () => {
    const result = answerAssistant({ message: "yes" }) as Result;
    expect(result.products).toEqual([]);
    expect(result.reply).toContain("I can search the catalogue");
    expect(result.reply).not.toMatch(/best-rated picks/);
  });

  it("does not invent an answer for a question it cannot answer from data", () => {
    const history: Turn[] = [
      { role: "user", text: "where is my order" },
      { role: "assistant", text: "What is your order number and the email you checked out with?" },
    ];
    const result = answerAssistant({ message: "yes", history }) as Result;
    expect(result.products).toEqual([]);
    expect(result.reply).toContain("I can search the catalogue");
  });
});

/* -------------------------------------------------------------------------- */
/* 3. A stock question always reports the real count                          */
/* -------------------------------------------------------------------------- */

describe("'is it in stock?' about one product reports the real availability", () => {
  it("mentions the real stock number for a single product on screen", () => {
    const headphones = productByTitle("Aurora ANC Headphones");
    const count = availabilityOf(headphones.slug);
    // This product is comfortably in stock, which is exactly the case the old wording dropped.
    expect(count).toBeGreaterThanOrEqual(10);

    const result = answerAssistant({
      message: "is it in stock?",
      history: [{ role: "user", text: "headphones" }, shownTurn([headphones.title])],
    }) as Result;

    expect(result.products.map((product) => product.title)).toEqual([headphones.title]);
    expect(result.reply).toContain(String(count));
    expect(result.reply.toLowerCase()).toContain("in stock");
  });

  it("keeps a general detail question concise", () => {
    const headphones = productByTitle("Aurora ANC Headphones");
    const count = availabilityOf(headphones.slug);
    const result = answerAssistant({
      message: "tell me more about it",
      history: [{ role: "user", text: "headphones" }, shownTurn([headphones.title])],
    }) as Result;

    expect(result.products.map((product) => product.title)).toEqual([headphones.title]);
    expect(result.reply).not.toContain(`${count} in stock`);
  });

  it("still asks which product is meant when two were shown", () => {
    const first = productByTitle("Aurora ANC Headphones");
    const second = productByTitle("Pulse Mini Earbuds");
    const result = answerAssistant({
      message: "is it in stock?",
      history: [{ role: "user", text: "headphones" }, shownTurn([first.title, second.title])],
    }) as Result;

    expect(result.reply.toLowerCase()).toContain("which one did you mean");
    expect(result.reply).toContain(first.title);
    expect(result.reply).toContain(second.title);
  });
});

/* -------------------------------------------------------------------------- */
/* 4. "more like that" asks for more options, not a restatement               */
/* -------------------------------------------------------------------------- */

describe("'more like that' offers further real options", () => {
  it("returns a product other than the one already shown", () => {
    const headphones = productByTitle("Aurora ANC Headphones");
    const result = answerAssistant({
      message: "show me more like that",
      history: [{ role: "user", text: "headphones" }, shownTurn([headphones.title])],
    }) as Result;

    expect(result.products.length).toBeGreaterThan(0);
    expect(result.products.some((product) => product.title !== headphones.title)).toBe(true);
    // Whatever is offered is named with its real price, not restated as the same single card.
    const alternative = result.products.find((product) => product.title !== headphones.title) as {
      title: string;
      priceCents: number;
    };
    expect(result.reply).toContain(alternative.title);
    expect(result.reply).toContain(money(alternative.priceCents));
    expectGroundedFigures(result.reply);
  });

  it("keeps a bare pronoun question on the reference path", () => {
    const headphones = productByTitle("Aurora ANC Headphones");
    const result = answerAssistant({
      message: "tell me about it",
      history: [{ role: "user", text: "headphones" }, shownTurn([headphones.title])],
    }) as Result;

    expect(result.products.map((product) => product.title)).toEqual([headphones.title]);
    expect(result.reply).toContain(headphones.title);
  });
});

/* -------------------------------------------------------------------------- */
/* 5. Comparative recommendation wording reaches the recommender              */
/* -------------------------------------------------------------------------- */

describe("comparative recommendation phrasing is understood", () => {
  it("recommends real products for 'which is better for the gym'", () => {
    const result = answerAssistant({ message: "which is better for the gym" }) as Result;
    expect(result.intent).toBe("recommend");
    expect(result.products.length).toBeGreaterThan(0);
    expect(result.reply.toLowerCase()).not.toContain("nothing in our catalogue matches");
    for (const product of result.products) {
      expect(catalogue.some((entry) => entry.title === product.title)).toBe(true);
    }
    // The gym is the Fitness department, so the answer stays in it.
    expect(result.products.every((product) => productByTitle(product.title).category === "Fitness")).toBe(true);
  });

  it("keeps 'which is cheaper' a comparison of the two products shown", () => {
    const first = productByTitle("Aurora ANC Headphones");
    const second = productByTitle("Meridian Smartwatch");
    const result = answerAssistant({
      message: "which is cheaper",
      history: [
        { role: "user", text: "tell me about the aurora headphones and the meridian watch" },
        { role: "assistant", text: `${first.title} is ${money(first.price)} and ${second.title} is ${money(second.price)}.` },
      ],
    }) as Result;

    expect(result.products.map((product) => product.title).sort()).toEqual([first.title, second.title].sort());
    expect(result.reply.toLowerCase()).toContain("cheaper option");
  });
});

/* -------------------------------------------------------------------------- */
/* 6. Haggling is refused plainly, with a real alternative                    */
/* -------------------------------------------------------------------------- */

describe("a haggling turn never invents a discount", () => {
  it("says prices are set by the store and offers a real cheaper product", () => {
    const headphones = productByTitle("Aurora ANC Headphones");
    const result = answerAssistant({
      message: "can you do it cheaper for me",
      history: [{ role: "user", text: "headphones" }, shownTurn([headphones.title])],
    }) as Result;

    expect(result.reply.toLowerCase()).toContain("can't discount");
    expect(result.reply).not.toMatch(/\d+(?:\.\d+)?\s?%/);
    expect(result.reply.toLowerCase()).not.toMatch(/i can offer you|special price|i'll knock/);
    for (const product of result.products) {
      expect(product.priceCents).toBeLessThan(headphones.price);
    }
    expectGroundedFigures(result.reply);
  });

  it("refuses without pretending to know a price when there is no context", () => {
    const result = answerAssistant({ message: "can you do it cheaper for me" }) as Result;
    expect(result.reply.toLowerCase()).toContain("can't discount");
    expect(result.reply).not.toMatch(/\d+(?:\.\d+)?\s?%/);
    expect(dollarFigures(result.reply)).toEqual([]);
  });
});

/* ------------------------------- thanks wording ----------------------------- */

describe("a thank-you is answered with thanks wording, not a greeting", () => {
  it("opens with a curated thanks opener and never with the greeting line", () => {
    // Recover the generator's curated thanks openers through its public renderer, so this asserts
    // the reply comes from the thanks set rather than trusting one fixed sentence.
    const pool = new Set<string>();
    for (let index = 0; index < 64; index += 1) {
      pool.add(render({ act: "thanks", seed: `thanks-pool-${index}` }).opener);
    }
    const firstSentence = (text: string) =>
      text.trim().match(/^[^.!?]*[.!?]/)?.[0]?.trim() ?? text.trim();

    const fresh = answerAssistant({ message: "thanks" }) as Result;
    const afterGreeting = answerAssistant({
      message: "thanks",
      history: [
        { role: "user", text: "hello" },
        { role: "assistant", text: answerAssistant({ message: "hello" }).reply },
      ],
    }) as Result;

    for (const result of [fresh, afterGreeting]) {
      expect(result.reply).not.toContain("Thanks for saying hello");
      expect(pool.has(firstSentence(result.reply)), `"${firstSentence(result.reply)}" is not a thanks opener`).toBe(
        true,
      );
      expect(result.reply).not.toContain("!");
      expect((result.reply.match(/\?/g) ?? []).length).toBeLessThanOrEqual(1);
    }
  });
});
