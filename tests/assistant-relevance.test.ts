import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-assistant-relevance-"));
process.env.DATABASE_PATH = path.join(tmpDir, "assistant-relevance.db");

const { answerAssistant } = await import("@/lib/assistant");
const { listProducts, getCategories } = await import("@/lib/queries");

let catalogue = listProducts();
let categories = getCategories();

beforeAll(() => {
  // The seed runs on first database access.
  catalogue = listProducts();
  categories = getCategories();
  expect(catalogue.length).toBeGreaterThan(4);
});

function titlesOf(result: { products: { title: string }[] }): string[] {
  return result.products.map((product) => product.title);
}

describe("relevance: a named product is answered, not padded", () => {
  it("returns only the bottle when the shopper asks for a bottle", () => {
    const result = answerAssistant({ message: "look for a good bottle" });
    const titles = titlesOf(result);

    // The one real bottle in the catalogue, and nothing that merely shares its Travel category.
    expect(titles).toEqual(["Trail Hydration Bottle"]);
    expect(titles).not.toContain("Nomad Weekender");
    expect(titles).not.toContain("Voyage Packing Cubes");
    // The prose must not name the filler either.
    expect(result.reply).not.toContain("Nomad Weekender");
    expect(result.reply).not.toContain("Voyage Packing Cubes");
    expect(result.reply).toContain("Trail Hydration Bottle");
  });

  it("does not fall back to a whole department for a named item the store lacks", () => {
    const result = answerAssistant({ message: "kitchen knife" });
    expect(result.products).toHaveLength(0);
    expect(result.reply).toMatch(/nothing in our catalogue matches/i);
  });
});

describe("relevance: no match is answered honestly", () => {
  it("invents nothing, says what the store carries and offers a real next step", () => {
    const result = answerAssistant({ message: "yoga mat" });
    expect(result.products).toHaveLength(0);
    expect(result.reply).toMatch(/nothing in our catalogue matches/i);

    // A real category is named, and no catalogue title is quoted as if it matched.
    const categoryNames = categories.map((category) => category.name);
    expect(categoryNames.some((name) => result.reply.includes(name))).toBe(true);
    for (const product of catalogue) {
      expect(result.reply).not.toContain(product.title);
    }

    // The follow-up suggestions are real departments the shopper can actually browse.
    expect(result.suggestions.length).toBeGreaterThanOrEqual(2);
    for (const suggestion of result.suggestions) {
      expect(suggestion.startsWith("Shop ")).toBe(true);
      expect(categoryNames).toContain(suggestion.replace("Shop ", ""));
    }
  });
});

describe("relevance: broad requests still return a real set", () => {
  it("returns the whole travel department for a travel-gear request", () => {
    const result = answerAssistant({ message: "show me travel gear" });
    expect(result.products.length).toBeGreaterThan(1);
    for (const product of result.products) {
      expect(product.category).toBe("Travel");
    }
    expect(titlesOf(result)).toContain("Trail Hydration Bottle");
  });

  it("returns several genuinely best-rated products for a best-rated request", () => {
    const result = answerAssistant({ message: "what are your best rated products" });
    expect(result.products.length).toBeGreaterThan(1);

    // Every pick is defensible: each is among the catalogue's top three by rating.
    const topThree = [...catalogue]
      .sort((a, b) => (b.rating !== a.rating ? b.rating - a.rating : b.reviews - a.reviews))
      .slice(0, 3)
      .map((product) => product.slug);
    for (const product of result.products) {
      expect(topThree).toContain(product.slug);
    }
  });

  it("returns several in-stock options under a budget when only a price is given", () => {
    const result = answerAssistant({ message: "anything under $50" });
    expect(result.products.length).toBeGreaterThan(1);
    for (const product of result.products) {
      expect(product.priceCents).toBeLessThanOrEqual(5000);
    }
  });
});

describe("relevance: price ceilings hold", () => {
  it("never returns a product above the ceiling the shopper named", () => {
    for (const message of ["headphones under $100", "anything under $50", "a gift under $40"]) {
      const result = answerAssistant({ message });
      for (const product of result.products) {
        expect(product.priceCents).toBeLessThanOrEqual(
          message.endsWith("$100") ? 10000 : message.endsWith("$50") ? 5000 : 4000,
        );
      }
    }
  });
});

describe("relevance: specific product names still win", () => {
  it("returns the named product first", () => {
    const result = answerAssistant({ message: "aurora anc headphones" });
    expect(result.products.length).toBeGreaterThan(0);
    expect(result.products[0].slug).toBe("aurora-anc-headphones");
    expect(result.reply).toContain("Aurora ANC Headphones");
  });
});
