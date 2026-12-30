import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-assistant-ellipsis-grounding-"));
process.env.DATABASE_PATH = path.join(tmpDir, "assistant-ellipsis-grounding.db");

const { answerAssistant, MAX_MESSAGE_CHARS } = await import("@/lib/assistant");
const { listProducts } = await import("@/lib/queries");

let catalogue = listProducts();

beforeAll(() => {
  catalogue = listProducts();
  expect(catalogue.length).toBeGreaterThan(10);
});

type Turn = { role: "user" | "assistant"; text: string };

/** A real seeded product, so every expectation below is checked against actual data. */
function seeded(title: string) {
  const product = catalogue.find((entry) => entry.title === title);
  expect(product, `seeded catalogue is missing ${title}`).toBeDefined();
  return product!;
}

function money(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

/** An assistant turn that displayed products, in display order. */
function shownReply(titles: string[]): string {
  return `Here's what I found: ${titles.map((title) => `${title} at a good price`).join(", and ")}.`;
}

/** The transcript of one exchange: a shopper request and the listing it produced. */
function afterListing(request: string, titles: string[]): Turn[] {
  return [
    { role: "user", text: request },
    { role: "assistant", text: shownReply(titles) },
  ];
}

const CAPABILITY_BLURB = /I can help with product search|I can search this catalogue|stick to what this catalogue/i;

/* -------------------------------------------------------------------------- */
/* A. Colour and size questions are attribute gaps, not missing products      */
/* -------------------------------------------------------------------------- */

describe("a colour question after a product was shown", () => {
  const headphones = seeded("Aurora ANC Headphones");

  it("says the catalogue has no colour detail instead of claiming the store does not stock it", () => {
    for (const message of ["do you have it in blue?", "any in black?"]) {
      const result = answerAssistant({ message, history: afterListing("show me headphones", [headphones.title]) });

      // The two defect replies were "I can't find "blue" in our catalogue, so we don't stock it"
      // and "Nothing in our catalogue matches "black"".
      expect(result.reply.toLowerCase()).not.toContain("don't stock");
      expect(result.reply.toLowerCase()).not.toContain("nothing in our catalogue matches");
      // The colour is never quoted back as though it were a SKU.
      expect(result.reply).not.toContain('"blue"');
      expect(result.reply).not.toContain('"black"');
      // It states plainly that the catalogue holds no colour detail and points at the page.
      expect(result.reply).toMatch(/colour/i);
      expect(result.reply).toMatch(/product page/i);
      // The product it names is the real seeded one, at its real price, with a real page link.
      expect(result.products).toHaveLength(1);
      expect(result.products[0].title).toBe(headphones.title);
      expect(result.products[0].priceCents).toBe(headphones.price);
      expect(result.actions?.some((action) => action.value === `/products/${headphones.slug}`)).toBe(true);
      // One question at most, and no invented variant.
      expect(result.reply.match(/\?/g) ?? []).toHaveLength(0);
      expect(result.reply).not.toMatch(/\b(midnight|sandstone|graphite|silver|blue|black)\b/i);
    }
  });

  it("never invents a colour when the conversation identifies no product", () => {
    const result = answerAssistant({ message: "do you have it in blue?" });
    expect(result.products).toHaveLength(0);
    expect(result.reply.toLowerCase()).not.toContain("don't stock");
    expect(result.reply).toMatch(/colour/i);
    expect(result.reply).not.toMatch(/\bblue\b/i);
  });
});

/* -------------------------------------------------------------------------- */
/* B1. Elliptical cheaper continuations reuse the cheaper machinery           */
/* -------------------------------------------------------------------------- */

describe("a cheaper follow-up phrased as a continuation", () => {
  const headphones = seeded("Aurora ANC Headphones");

  it("finds a genuinely cheaper real product, or says honestly that there is none", () => {
    for (const message of ["and cheaper ones?", "cheaper?", "how about something cheaper?"]) {
      const result = answerAssistant({ message, history: afterListing("show me headphones", [headphones.title]) });

      // Never the capability blurb, which is where the elliptical forms used to end up.
      expect(result.reply).not.toMatch(CAPABILITY_BLURB);
      expect(result.reply.toLowerCase()).not.toContain("nothing in our catalogue matches");

      if (result.products.length > 0) {
        // Real products, all genuinely cheaper than what was shown, at their seeded prices.
        for (const product of result.products) {
          const real = catalogue.find((entry) => entry.id === product.id);
          expect(real, `unknown product ${product.title}`).toBeDefined();
          expect(product.priceCents).toBe(real!.price);
          expect(product.priceCents).toBeLessThan(headphones.price);
          expect(result.reply).toContain(money(product.priceCents));
        }
      } else {
        // The honest fallback names the real lowest price rather than inventing one.
        expect(result.reply).toMatch(/lowest-priced|nothing cheaper/i);
        expect(result.reply).toContain(money(headphones.price));
      }
    }
  });

  it("answers the bare form with the real cheaper product from the shown context", () => {
    const result = answerAssistant({ message: "cheaper?", history: afterListing("show me headphones", [headphones.title]) });
    expect(result.products.length).toBeGreaterThan(0);
    const cheaper = result.products[0];
    expect(cheaper.priceCents).toBeLessThan(headphones.price);
    expect(result.reply).toContain(money(cheaper.priceCents));
  });
});

/* -------------------------------------------------------------------------- */
/* B2. "the other one" and "the small one"                                    */
/* -------------------------------------------------------------------------- */

describe("referring to one of two shown products", () => {
  const first = seeded("Aurora ANC Headphones");
  const second = seeded("Pulse Mini Earbuds");

  it("resolves \"the other one\" to the second real product when two were shown", () => {
    const result = answerAssistant({
      message: "what about the other one?",
      history: afterListing("show me audio", [first.title, second.title]),
    });
    expect(result.products).toHaveLength(1);
    expect(result.products[0].title).toBe(second.title);
    expect(result.products[0].priceCents).toBe(second.price);
    expect(result.reply).toContain(second.title);
    expect(result.reply).toContain(money(second.price));
    expect(result.reply).not.toContain("Nothing in our catalogue matches");
  });

  it("does not guess at \"the small one\" when the catalogue has no size data", () => {
    const result = answerAssistant({
      message: "the small one",
      history: afterListing("show me audio", [first.title, second.title]),
    });
    // No card, because a card would claim "this is the small one".
    expect(result.products).toHaveLength(0);
    expect(result.reply).toMatch(/doesn't list sizes/i);
    expect(result.reply.toLowerCase()).not.toContain("don't stock");
    expect(result.reply.toLowerCase()).not.toContain("nothing in our catalogue matches");
    // It names the products genuinely in play, without calling either of them small.
    expect(result.reply).toContain(first.title);
    expect(result.reply).toContain(second.title);
    expect(result.reply).not.toMatch(/\b(is|are) the small one\b/i);
  });
});

/* -------------------------------------------------------------------------- */
/* B3. A bare budget mid-conversation stays inside the browse context         */
/* -------------------------------------------------------------------------- */

describe("a budget-only follow-up inside a category conversation", () => {
  it("returns only products in the category at or under the ceiling", () => {
    const shown = seeded("Nomad Weekender");
    const result = answerAssistant({
      message: "how about under 50?",
      history: afterListing("show me travel", [shown.title]),
    });

    expect(result.products.length).toBeGreaterThan(0);
    for (const product of result.products) {
      const real = catalogue.find((entry) => entry.id === product.id);
      expect(real, `unknown product ${product.title}`).toBeDefined();
      expect(product.category).toBe("Travel");
      expect(product.priceCents).toBe(real!.price);
      expect(product.priceCents).toBeLessThanOrEqual(5000);
      expect(result.reply).toContain(money(product.priceCents));
    }
    // Unrelated departments must not appear, which is what the defect did.
    for (const unrelated of catalogue.filter((entry) => entry.category !== "Travel")) {
      expect(result.products.map((product) => product.title)).not.toContain(unrelated.title);
    }
  });

  it("says so honestly when nothing in the browsed category fits the ceiling", () => {
    const shown = seeded("Aurora ANC Headphones");
    const result = answerAssistant({
      message: "how about under 50?",
      history: afterListing("show me audio", [shown.title]),
    });

    // Both Audio products are over $50, so there is no honest product card to offer.
    expect(result.products).toHaveLength(0);
    expect(result.reply).toMatch(/nothing in Audio is under \$50\.00/i);
    for (const unrelated of catalogue.filter((entry) => entry.category !== "Audio")) {
      expect(result.reply).not.toContain(unrelated.title);
    }
  });

  it("leaves a budget with no conversation context unchanged", () => {
    const result = answerAssistant({ message: "how about under 50?" });
    expect(result.products.length).toBeGreaterThan(0);
    for (const product of result.products) {
      expect(product.priceCents).toBeLessThanOrEqual(5000);
    }
  });
});

/* -------------------------------------------------------------------------- */
/* C1. A long message is never reflected back                                 */
/* -------------------------------------------------------------------------- */

describe("an over-long message", () => {
  it("produces a short reply that never echoes the input", () => {
    const message = "a".repeat(4000);
    const result = answerAssistant({ message });

    expect(result.reply.length).toBeLessThan(600);
    expect(result.reply).not.toContain(message);
    expect(result.reply).not.toContain(message.slice(0, 600));
    // No run of the repeated character longer than the engine's own clamp.
    const runs = result.reply.match(/a+/g) ?? [];
    expect(runs.every((run) => run.length <= MAX_MESSAGE_CHARS)).toBe(true);
  });

  it("clamps a long natural-language paste without quoting it back", () => {
    const message = Array.from({ length: 200 }, () => "looking for something").join(" ");
    const result = answerAssistant({ message });
    expect(result.reply.length).toBeLessThan(600);
    expect(result.reply).not.toContain(message);
    expect(result.reply).not.toMatch(/looking for something looking for/i);
  });
});

/* -------------------------------------------------------------------------- */
/* C2. Purchase-history phrasing is not a product name                        */
/* -------------------------------------------------------------------------- */

describe("a question about a past purchase", () => {
  it("asks for an order number and email instead of treating the phrase as a SKU", () => {
    for (const message of [
      "whats the price of the thing i bought last time",
      "my last order",
      "the thing i ordered before",
    ]) {
      const result = answerAssistant({ message });
      expect(result.reply.toLowerCase()).not.toContain("don't stock");
      expect(result.reply.toLowerCase()).not.toContain("nothing in our catalogue matches");
      expect(result.reply).toMatch(/order number/i);
      expect(result.reply).toMatch(/email/i);
      // No invented order and no invented price.
      expect(result.reply).not.toMatch(/NW-\d/);
      expect(result.reply).not.toMatch(/\$\d+\.\d{2}/);
      expect(result.products).toHaveLength(0);
      expect(result.reply.match(/\?/g) ?? []).toHaveLength(0);
    }
  });
});

/* -------------------------------------------------------------------------- */
/* D. Two read-only questions joined by "and" are both answered               */
/* -------------------------------------------------------------------------- */

describe("a shipping question and a price question in one message", () => {
  const bottle = seeded("Trail Hydration Bottle");

  it("answers both halves with real policy text and a real price", () => {
    const result = answerAssistant({ message: "do you ship to the uk and how much is the bottle" });

    expect(result.reply).toMatch(/business days/i);
    expect(result.reply).toContain("Trail Hydration Bottle");
    expect(result.reply).toContain(money(bottle.price));
    expect(result.products).toHaveLength(1);
    expect(result.products[0].title).toBe(bottle.title);
    expect(result.products[0].priceCents).toBe(bottle.price);
    expect(result.reply.match(/\?/g) ?? []).toHaveLength(0);
  });

  it("never merges a cart request with a policy answer", () => {
    const result = answerAssistant({ message: "add the bottle to my cart and do you ship to the uk" });
    expect(result.intent).toBe("cart");
    expect(result.reply).not.toMatch(/business days/i);
    expect(result.products).toHaveLength(0);
  });
});
