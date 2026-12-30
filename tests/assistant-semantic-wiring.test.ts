import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-assistant-semantic-wiring-"));
process.env.DATABASE_PATH = path.join(tmpDir, "assistant-semantic-wiring.db");

const { answerAssistant } = await import("@/lib/assistant");
const { listProducts } = await import("@/lib/queries");
const stores = await import("@/lib/stores");

let catalogue = listProducts();

beforeAll(() => {
  // The seed runs on first database access.
  catalogue = listProducts();
  expect(catalogue.length).toBeGreaterThan(10);
});

type Turn = { role: "user" | "assistant"; text: string };

function titlesOf(result: { products: { title: string }[] }): string[] {
  return result.products.map((product) => product.title);
}

function titleExists(title: string): string {
  const product = catalogue.find((entry) => entry.title === title);
  expect(product, `seeded catalogue is missing ${title}`).toBeDefined();
  return title;
}

/**
 * A reply that stands in for an assistant turn that displayed products. Display order is the order
 * the titles appear in the text, which is what an ordinal has to index.
 */
function shownReply(titles: string[]): string {
  return `Here's what I found: ${titles.map((title) => `${title} at a good price`).join(", and ")}.`;
}

/* -------------------------------------------------------------------------- */
/* Paraphrase retrieval                                                       */
/* -------------------------------------------------------------------------- */

describe("semantic wiring: a paraphrase with no exact product keyword finds the product", () => {
  /*
   * Each query below shares no word with the title of the product it must return, so the hand-built
   * keyword matcher alone cannot reach it: what gets there is the semantic retrieval fused into the
   * ranking. Expectations are checked against the seeded catalogue, not assumed.
   */
  const paraphrases: Array<{ message: string; expected: string[]; why: string }> = [
    {
      message: "something to keep water cold",
      expected: ["Trail Hydration Bottle"],
      why: "an insulated bottle, described without the words bottle or hydration",
    },
    {
      message: "bag for a weekend trip",
      expected: ["Nomad Weekender"],
      why: "the weekender, described by use rather than by name",
    },
    {
      message: "wireless earphones",
      // Earphones is neither title's word: either audio item is the right answer, and both really
      // do come back. The headphones lead on their stronger description match.
      expected: ["Pulse Mini Earbuds", "Aurora ANC Headphones"],
      why: "the catalogue says earbuds and headphones, never earphones",
    },
    {
      message: "pack light for a trip",
      expected: ["Voyage Packing Cubes"],
      why: "packing, said as pack light",
    },
    {
      message: "something for my sore muscles",
      expected: ["Recover Massage Gun"],
      why: "a massage gun, described by the problem it solves",
    },
    {
      message: "something for a long flight",
      expected: ["Aurora ANC Headphones"],
      why: "noise cancelling for a flight, with neither word used",
    },
    {
      message: "pour over coffee",
      expected: ["Brew Precision Kettle"],
      why: "a pour-over kettle, no shared keyword",
    },
    {
      message: "something to soothe tired muscles",
      expected: ["Recover Massage Gun"],
      why: "the same recovery product, phrased another way",
    },
    {
      message: "weekend away bag",
      expected: ["Nomad Weekender"],
      why: "a second route to the weekender",
    },
  ];

  for (const { message, expected, why } of paraphrases) {
    it(`finds ${expected.join(" or ")} for "${message}"`, () => {
      const valid = expected.map(titleExists);
      const result = answerAssistant({ message });
      const titles = titlesOf(result);
      const lead = titles[0];

      // The right product comes back, and it leads: a paraphrase must not be relegated behind an
      // unrelated item that happened to share a category.
      expect(valid).toContain(lead);
      expect(result.reply).toContain(lead);
      // The reason this case needs the semantic path: no word of the winning title is in the query.
      const words = message.toLowerCase().split(/\W+/).filter((word) => word.length > 3);
      const titleWords = lead.toLowerCase().split(/\W+/);
      expect(words.some((word) => titleWords.includes(word)), why).toBe(false);
    });
  }

  it("still answers honestly when a paraphrase matches nothing in the catalogue", () => {
    // A book or magazine: the catalogue has no such product, and the semantic layer must not invent
    // one by forcing the nearest vector.
    const result = answerAssistant({ message: "something to read on a plane" });
    expect(result.products).toHaveLength(0);
    expect(result.reply).toMatch(/nothing in our catalogue matches/i);
    for (const product of catalogue) {
      expect(result.reply).not.toContain(product.title);
    }
  });

  it("keeps a price ceiling on a semantic match", () => {
    // Wireless earphones are the paraphrase; the ceiling still rules the catalogue, so the $129
    // headphones cannot answer a $100 budget.
    const result = answerAssistant({ message: "wireless earphones under $100" });
    expect(result.products.length).toBeGreaterThan(0);
    for (const product of result.products) {
      expect(product.priceCents).toBeLessThanOrEqual(10000);
    }
    expect(titlesOf(result)).not.toContain("Aurora ANC Headphones");

    // And when the only product the paraphrase would find is over the ceiling, the answer is an
    // honest no-match rather than the item above budget.
    const tooDear = answerAssistant({ message: "bag for a weekend trip under $50" });
    expect(tooDear.products).toHaveLength(0);
    expect(tooDear.reply).toMatch(/nothing in our catalogue matches/i);
    expect(tooDear.reply).not.toContain("Nomad Weekender");
  });

  it("keeps store scoping: a semantic match never offers an unlisted product", () => {
    const merchant = stores.getStoreBySlug("northline-supply");
    expect(merchant).toBeTruthy();
    const listed = new Set(stores.listStoreProducts(merchant!.id).map((product) => product.slug));
    // The merchant lists the weekender but not the audio products, which is what makes this test
    // able to tell store data from catalogue data.
    expect(listed.has("nomad-weekender-bag")).toBe(true);
    expect(listed.has("pulse-mini-earbuds")).toBe(false);

    const master = answerAssistant({ message: "bag for a weekend trip" });
    expect(titlesOf(master)).toContain("Nomad Weekender");

    // The same paraphrase on the merchant storefront resolves inside that store's own list, at
    // that store's own price.
    const scoped = answerAssistant({ message: "bag for a weekend trip", storeSlug: merchant!.slug });
    expect(titlesOf(scoped)).toEqual(["Nomad Weekender"]);
    const listing = stores.listStoreProducts(merchant!.id).find((product) => product.slug === "nomad-weekender-bag")!;
    expect(scoped.products[0].priceCents).toBe(listing.price);

    // And a paraphrase for something this store does not sell comes back empty rather than
    // reaching into the master catalogue.
    const audio = answerAssistant({ message: "wireless earphones", storeSlug: merchant!.slug });
    expect(audio.products).toHaveLength(0);
    for (const product of audio.products) {
      expect(listed.has(product.slug)).toBe(true);
    }
  });
});

/* -------------------------------------------------------------------------- */
/* Reference resolution                                                       */
/* -------------------------------------------------------------------------- */

describe("semantic wiring: ordinals index what was actually shown", () => {
  it("resolves an ordinal against the previous turn's display order", () => {
    // The display order is deliberately not catalogue order: the weekender is shown first.
    const history: Turn[] = [
      { role: "user", text: "travel gear" },
      { role: "assistant", text: shownReply(["Nomad Weekender", "Voyage Packing Cubes", "Trail Hydration Bottle"]) },
    ];
    const result = answerAssistant({ message: "the first one", history });

    expect(titlesOf(result)).toEqual(["Nomad Weekender"]);
    expect(result.reply).toMatch(/rated/i);
  });

  it("resolves the second card even when another product outranks it in a fresh search", () => {
    const history: Turn[] = [
      { role: "user", text: "headphones" },
      { role: "assistant", text: shownReply(["Aurora ANC Headphones", "Pulse Mini Earbuds"]) },
    ];
    const result = answerAssistant({ message: "the second one", history });

    expect(titlesOf(result)).toEqual(["Pulse Mini Earbuds"]);
    expect(result.reply).toContain("$79.00");
  });

  it("still resolves after an intervening turn that showed nothing", () => {
    const history: Turn[] = [
      { role: "user", text: "headphones" },
      { role: "assistant", text: shownReply(["Aurora ANC Headphones", "Pulse Mini Earbuds"]) },
      { role: "user", text: "do you ship to the uk" },
      { role: "assistant", text: "Yes, we ship worldwide. Standard delivery takes 5-8 working days." },
    ];
    const result = answerAssistant({ message: "the second one", history });

    expect(titlesOf(result)).toEqual(["Pulse Mini Earbuds"]);
  });

  it("asks rather than guessing when the ordinal is out of range", () => {
    const history: Turn[] = [
      { role: "user", text: "headphones" },
      { role: "assistant", text: shownReply(["Aurora ANC Headphones", "Pulse Mini Earbuds"]) },
    ];
    const result = answerAssistant({ message: "the fifth one", history });

    // Nothing is invented, and the question names products that were really shown.
    expect(result.products).toHaveLength(0);
    expect(result.reply).toMatch(/which one/i);
    expect(result.reply).toContain("Aurora ANC Headphones");
    expect(result.reply).toContain("Pulse Mini Earbuds");
  });

  it("asks when an ordinal arrives with nothing shown yet", () => {
    const result = answerAssistant({ message: "the second one" });
    expect(result.products).toHaveLength(0);
    expect(result.reply).toMatch(/haven't shown you any products/i);
  });
});

describe("semantic wiring: pronouns resolve by salience, never by invention", () => {
  it("resolves a pronoun to the one product just shown", () => {
    const history: Turn[] = [
      { role: "assistant", text: "Trail Hydration Bottle is $34.00, rated 4.6 from 3,221 reviews." },
    ];
    const result = answerAssistant({ message: "how much is it", history });

    expect(titlesOf(result)).toEqual(["Trail Hydration Bottle"]);
    expect(result.reply).toContain("$34.00");
    expect(result.reply).toMatch(/rated/i);
  });

  it("asks instead of picking an unrelated product when nothing was shown", () => {
    const bare = answerAssistant({ message: "how much is it" });
    expect(bare.products).toHaveLength(0);
    expect(bare.reply).toMatch(/haven't shown you any products/i);

    // A conversation that exists but never displayed a product is the same case.
    const history: Turn[] = [
      { role: "user", text: "hello" },
      { role: "assistant", text: "Hi. What can I help you find today?" },
    ];
    const afterChat = answerAssistant({ message: "how much is it", history });
    expect(afterChat.products).toHaveLength(0);
    expect(afterChat.reply).toMatch(/haven't shown you any products/i);
  });
});

/* -------------------------------------------------------------------------- */
/* Clarification versus clear requests                                        */
/* -------------------------------------------------------------------------- */

describe("semantic wiring: clarification only when the reading is ambiguous", () => {
  it("asks which product is meant when two were shown side by side", () => {
    const history: Turn[] = [
      { role: "user", text: "headphones" },
      { role: "assistant", text: shownReply(["Aurora ANC Headphones", "Pulse Mini Earbuds"]) },
    ];
    const result = answerAssistant({ message: "tell me about it", history });

    // Both candidates are equal in salience, so the honest answer is a question with real options.
    expect(result.products).toHaveLength(0);
    expect(result.reply).toMatch(/which one/i);
    expect(result.reply).toContain("Aurora ANC Headphones");
    expect(result.reply).toContain("Pulse Mini Earbuds");
    expect(result.reply.trim().endsWith("?")).toBe(true);
  });

  it("does not deflect a clear request into a clarification", () => {
    const history: Turn[] = [
      { role: "user", text: "headphones" },
      { role: "assistant", text: shownReply(["Aurora ANC Headphones", "Pulse Mini Earbuds"]) },
    ];
    const scoped = answerAssistant({ message: "show me headphones under $100", history });

    expect(scoped.products.length).toBeGreaterThan(0);
    expect(scoped.reply).not.toMatch(/which one|did you mean|not sure/i);
    for (const product of scoped.products) {
      expect(product.priceCents).toBeLessThanOrEqual(10000);
    }
  });

  it("answers a clear paraphrase without asking anything", () => {
    const result = answerAssistant({ message: "something to keep water cold" });
    expect(result.products.length).toBeGreaterThan(0);
    expect(result.reply).not.toMatch(/which one|did you mean|not sure/i);
  });
});
