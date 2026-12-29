import { describe, expect, it } from "vitest";
import { money, moneyExact, slugify, marginPercent, percent, compact } from "@/lib/format";

describe("money", () => {
  it("formats whole dollar amounts without decimals", () => {
    expect(money(12900)).toBe("$129");
  });
  it("keeps cents when present", () => {
    expect(money(12950)).toBe("$129.50");
  });
  it("always shows cents with moneyExact", () => {
    expect(moneyExact(12900)).toBe("$129.00");
  });
  it("handles zero", () => {
    expect(money(0)).toBe("$0");
  });
});

describe("slugify", () => {
  it("lowercases and hyphenates", () => {
    expect(slugify("Aurora ANC Headphones")).toBe("aurora-anc-headphones");
  });
  it("strips punctuation", () => {
    expect(slugify("Men's 24oz Bottle!")).toBe("mens-24oz-bottle");
  });
  it("collapses repeated separators", () => {
    expect(slugify("a   b -- c")).toBe("a-b-c");
  });
});

describe("margin", () => {
  it("computes gross margin percentage", () => {
    expect(marginPercent(10000, 4000)).toBeCloseTo(60, 5);
  });
  it("returns zero for a non-positive price", () => {
    expect(marginPercent(0, 100)).toBe(0);
  });
});

describe("number helpers", () => {
  it("signs positive percentages", () => {
    expect(percent(12.34)).toBe("+12.3%");
  });
  it("keeps the minus sign for negatives", () => {
    expect(percent(-5.5)).toBe("-5.5%");
  });
  it("compacts large numbers", () => {
    expect(compact(1400)).toBe("1.4K");
  });
});
