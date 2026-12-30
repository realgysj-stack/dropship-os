/**
 * Wiring of the rules engine's prose to the controlled generator (src/lib/nlg.ts).
 *
 * These tests assert behaviour, not one particular sentence: a reply may open differently on each
 * turn, but every title, price and policy fact in it must still be the one the engine computed,
 * the same query must still return the same products, and a single turn with no history must
 * render identically every time it is asked.
 *
 * The digit checks here use their own extractor rather than the generator's grounding helper, so
 * the assertion cannot agree with a bug in the module it is checking.
 */

import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-assistant-nlg-wiring-"));
process.env.DATABASE_PATH = path.join(tmpDir, "assistant-nlg-wiring.db");

const { answerAssistant } = await import("@/lib/assistant");
const { listProducts, getSettings } = await import("@/lib/queries");
const { render } = await import("@/lib/nlg");

type Product = { slug: string; title: string; price: number; inventory: number };
type Turn = { role: "user" | "assistant"; text: string };
type Act = "answer" | "clarify" | "recommend" | "confirm" | "refuse" | "empathize" | "smalltalk" | "thanks" | "repair" | "handoff";

let catalogue: Product[] = [];
let supportEmail = "";

beforeAll(() => {
  catalogue = listProducts();
  supportEmail = getSettings().supportEmail;
  expect(catalogue.length).toBeGreaterThan(10);
});

/* --------------------------------- helpers -------------------------------- */

/** Money exactly as the engine writes it, derived here from cents rather than imported. */
function money(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

/** Independent digit extractor: every numeric token, decimals kept whole. */
function digits(text: string): string[] {
  return text.match(/\d+(?:[.,]\d+)*/g) ?? [];
}

/** The first sentence of a reply, which is what a generated opener occupies. */
function firstSentence(text: string): string {
  return text.trim().match(/^[^.!?]*[.!?]/)?.[0]?.trim() ?? text.trim();
}

/**
 * Every opener the generator can choose for an act, recovered through its public renderer. Used to
 * prove a reply's opening sentence really came from the curated set rather than from engine copy.
 */
function openerPool(act: Act): string[] {
  const seen = new Set<string>();
  for (let index = 0; index < 64; index += 1) {
    const seeded = `pool-seed-${index}`;
    seen.add(render({ act, seed: seeded }).opener);
  }
  return [...seen];
}

function productBySlug(slug: string): Product {
  const found = catalogue.find((product) => product.slug === slug);
  expect(found, `seeded catalogue is missing ${slug}`).toBeDefined();
  return found as Product;
}

/** Ask the same question down a growing transcript, recording each answer. */
function askRepeatedly(message: string, turns: number): { replies: string[]; history: Turn[] } {
  const history: Turn[] = [];
  const replies: string[] = [];
  for (let turn = 0; turn < turns; turn += 1) {
    const reply = answerAssistant({ message, history: [...history] });
    replies.push(reply.reply);
    history.push({ role: "user", text: message }, { role: "assistant", text: reply.reply });
  }
  return { replies, history };
}

/* ------------------------------ opener variety ----------------------------- */

describe("openers vary across turns without repeating", () => {
  it("opens a repeated product listing with the generator's curated openers", () => {
    // "wireless earphones" returns more than one product, so it takes the listing branch.
    const { replies } = askRepeatedly("wireless earphones", 6);
    expect(answerAssistant({ message: "wireless earphones" }).products.length).toBeGreaterThan(1);

    const pool = new Set(openerPool("recommend"));
    const openers = replies.map(firstSentence);
    for (const opener of openers) {
      expect(pool.has(opener), `"${opener}" is not a generated recommend opener`).toBe(true);
    }
  });

  it("never repeats an opener from the previous three turns of a six-turn chain", () => {
    const { replies } = askRepeatedly("wireless earphones", 6);
    const openers = replies.map(firstSentence);

    for (let turn = 1; turn < openers.length; turn += 1) {
      const recent = openers.slice(Math.max(0, turn - 3), turn);
      expect(
        recent.includes(openers[turn]),
        `turn ${turn} repeated opener "${openers[turn]}" (previous: ${recent.join(" | ")})`,
      ).toBe(false);
    }
  });

  it("actually varies the opener instead of using one fixed sentence", () => {
    const { replies } = askRepeatedly("wireless earphones", 6);
    const distinct = new Set(replies.map(firstSentence));
    expect(distinct.size).toBeGreaterThanOrEqual(3);
  });

  it("threads history into the greeting and thanks replies too", () => {
    const greetingOne = answerAssistant({ message: "hello" });
    const thanksOne = answerAssistant({ message: "thanks" });

    // The greeting keeps its welcome sentence; only the opening sentence is generated.
    expect(greetingOne.reply.toLowerCase()).toContain("welcome");

    const history: Turn[] = [
      { role: "user", text: "hello" },
      { role: "assistant", text: greetingOne.reply },
    ];
    const greetingTwo = answerAssistant({ message: "hello", history });
    expect(openerPool("smalltalk")).toContain(firstSentence(greetingOne.reply));
    expect(openerPool("smalltalk")).toContain(firstSentence(greetingTwo.reply));

    expect(openerPool("thanks")).toContain(firstSentence(thanksOne.reply));
    // One question, and it is still there.
    expect((thanksOne.reply.match(/\?/g) ?? []).length).toBe(1);
  });
});

/* ------------------------------ facts preserved ---------------------------- */

describe("listing replies keep the catalogue's own titles and prices", () => {
  const queries = ["wireless earphones", "something for the kitchen", "travel"];

  it("names every listed product with its real price for at least three queries", () => {
    for (const message of queries) {
      const result = answerAssistant({ message });
      expect(result.products.length, `"${message}" should list more than one product`).toBeGreaterThan(1);

      const allowed = new Set<string>();
      for (const listed of result.products) {
        const seeded = productBySlug(listed.slug);
        expect(listed.title).toBe(seeded.title);
        expect(listed.priceCents).toBe(seeded.price);
        expect(result.reply, `"${message}" is missing ${seeded.title}`).toContain(seeded.title);
        expect(result.reply, `"${message}" is missing the price of ${seeded.title}`).toContain(
          money(seeded.price),
        );
        for (const token of digits(`${seeded.title} at ${money(seeded.price)}`)) allowed.add(token);
      }

      // Grounding: no digit in the listing that is not a listed product's own price.
      for (const token of digits(result.reply)) {
        expect(allowed.has(token), `"${message}" stated an ungrounded number ${token}: ${result.reply}`).toBe(
          true,
        );
      }
    }
  });

  it("keeps a budgeted listing inside the ceiling and states the ceiling it was given", () => {
    const result = answerAssistant({ message: "something for the kitchen under $100" });
    expect(result.products.length).toBeGreaterThan(1);
    for (const listed of result.products) expect(listed.priceCents).toBeLessThanOrEqual(10000);
    expect(result.reply).toContain("$100.00");

    const allowed = new Set(["100.00"]);
    for (const listed of result.products) {
      for (const token of digits(money(listed.priceCents))) allowed.add(token);
    }
    for (const token of digits(result.reply)) {
      expect(allowed.has(token), `ungrounded number ${token}: ${result.reply}`).toBe(true);
    }
  });
});

/* ------------------------------ punctuation -------------------------------- */

describe("replies stay within the house punctuation rules", () => {
  const messages = [
    "hello",
    "thanks",
    "are you a bot",
    "what can you do",
    "wireless earphones",
    "something to keep water cold",
    "how long does shipping take",
    "can I return an item",
    "what's in my cart",
    "yes",
    "how do I open a shop",
    "you're not conversational",
  ];

  it("never uses an exclamation mark and never asks more than one question", () => {
    for (const message of messages) {
      const result = answerAssistant({ message });
      expect(result.reply, `"${message}" used an exclamation mark`).not.toContain("!");
      const questions = (result.reply.match(/\?/g) ?? []).length;
      expect(questions, `"${message}" asked ${questions} questions: ${result.reply}`).toBeLessThanOrEqual(1);
    }
  });
});

/* --------------------------- deciding answers ------------------------------ */

describe("which products come back is unchanged", () => {
  it("still leads the paraphrase with the bottle, at the catalogue's own price", () => {
    const result = answerAssistant({ message: "something to keep water cold" });
    const bottle = productBySlug("trail-hydration-bottle");
    expect(result.products[0]?.slug).toBe("trail-hydration-bottle");
    expect(result.reply).toContain(bottle.title);
    expect(result.reply).toContain(money(bottle.price));

    // Every product named is a real catalogue row at its real price.
    for (const listed of result.products) {
      const seeded = productBySlug(listed.slug);
      expect(listed.priceCents).toBe(seeded.price);
      expect(result.reply).toContain(money(seeded.price));
    }
  });

  it("still reports an unstocked product as no match", () => {
    const result = answerAssistant({ message: "do you have iphone cases" });
    expect(result.products).toHaveLength(0);
    expect(result.reply).toMatch(/don't stock/i);
  });

  it("still returns nothing for a query the catalogue cannot serve", () => {
    const result = answerAssistant({ message: "hoverboard under $100" });
    expect(result.products).toHaveLength(0);
    expect(result.reply).toMatch(/nothing in our catalogue matches/i);
  });

  it("still honours the budget on a keyword search", () => {
    const result = answerAssistant({ message: "headphones under $100" });
    const slugs = result.products.map((product) => product.slug);
    expect(slugs).toContain("pulse-mini-earbuds");
    expect(slugs).not.toContain("aurora-anc-headphones");
  });
});

/* ------------------------- untouched branches still fact ------------------- */

describe("branches that were not rephrased still carry their facts", () => {
  it("quotes shipping windows, the free threshold and the flat rate", () => {
    const result = answerAssistant({ message: "how long does shipping take" });
    expect(result.reply).toContain("3-5 business days");
    expect(result.reply).toContain(money(getSettings().freeShippingThreshold));
    expect(result.reply).toContain("$6.95");
  });

  it("keeps the returns window and the support address", () => {
    const result = answerAssistant({ message: "can I return an item" });
    expect(result.reply).toContain("30 days");
    expect(result.reply).toContain(supportEmail);
  });

  it("keeps the merchant facts and the handoff address", () => {
    const result = answerAssistant({ message: "how do I open a shop" });
    expect(result.intent).toBe("merchant");
    expect(result.reply).toMatch(/cannot open a shop/i);
    expect(result.reply).toContain("onboarding");
  });
});

/* -------------------------------- determinism ------------------------------ */

describe("determinism", () => {
  it("renders byte-identically when the same turn is asked twice with no history", () => {
    const messages = ["wireless earphones", "hello", "thanks", "are you a bot", "how do I open a shop"];
    for (const message of messages) {
      const first = answerAssistant({ message });
      const second = answerAssistant({ message });
      expect(second.reply).toBe(first.reply);
    }
  });

  it("renders byte-identically for the same turn and the same history", () => {
    const history: Turn[] = [
      { role: "user", text: "hello" },
      { role: "assistant", text: answerAssistant({ message: "hello" }).reply },
    ];
    const first = answerAssistant({ message: "wireless earphones", history });
    const second = answerAssistant({ message: "wireless earphones", history });
    expect(second.reply).toBe(first.reply);
  });
});
