import { beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-test-"));
process.env.DATABASE_PATH = path.join(tmpDir, "test.db");

const { quote, evaluateDiscount, totalsFor } = await import("@/lib/pricing");
const { db } = await import("@/lib/db");

describe("shipping quote", () => {
  it("charges flat shipping below the free threshold", () => {
    expect(quote(5000).shipping).toBe(695);
  });
  it("is free at and above the threshold", () => {
    expect(quote(7500).shipping).toBe(0);
    expect(quote(20000).shipping).toBe(0);
  });
  it("never charges shipping on an empty basket", () => {
    expect(quote(0).shipping).toBe(0);
  });
});

describe("discount evaluation", () => {
  beforeEach(() => {
    db().prepare("DELETE FROM discounts").run();
    db()
      .prepare("INSERT INTO discounts (code, type, value, min_subtotal_cents, max_uses, uses, active) VALUES ('TEN', 'percent', 10, 0, NULL, 0, 1)")
      .run();
    db()
      .prepare("INSERT INTO discounts (code, type, value, min_subtotal_cents, max_uses, uses, active) VALUES ('MIN50', 'percent', 20, 5000, NULL, 0, 1)")
      .run();
    db()
      .prepare("INSERT INTO discounts (code, type, value, min_subtotal_cents, max_uses, uses, active) VALUES ('DEAD', 'percent', 10, 0, NULL, 0, 0)")
      .run();
    db()
      .prepare("INSERT INTO discounts (code, type, value, min_subtotal_cents, max_uses, uses, active) VALUES ('USED', 'percent', 10, 0, 2, 2, 1)")
      .run();
  });

  it("returns no discount for an empty code", () => {
    const result = evaluateDiscount(null, 10000);
    expect(result.amount).toBe(0);
    expect(result.message).toBeNull();
  });

  it("computes a percentage discount", () => {
    const result = evaluateDiscount("TEN", 10000);
    expect(result.amount).toBe(1000);
    expect(result.code).toBe("TEN");
  });

  it("is case insensitive", () => {
    expect(evaluateDiscount("ten", 10000).amount).toBe(1000);
  });

  it("rejects unknown codes", () => {
    const result = evaluateDiscount("NOPE", 10000);
    expect(result.amount).toBe(0);
    expect(result.message).toBeTruthy();
  });

  it("enforces the minimum spend", () => {
    const result = evaluateDiscount("MIN50", 4000);
    expect(result.amount).toBe(0);
    expect(result.message).toMatch(/Spend/);
  });

  it("rejects paused codes", () => {
    expect(evaluateDiscount("DEAD", 10000).amount).toBe(0);
  });

  it("rejects codes that hit their usage cap", () => {
    expect(evaluateDiscount("USED", 10000).amount).toBe(0);
  });

  it("waives shipping without discounting the merchandise subtotal", () => {
    db().prepare("INSERT INTO discounts (code, type, value, min_subtotal_cents, active) VALUES ('SHIP', 'shipping', 1, 0, 1)").run();
    const result = evaluateDiscount("SHIP", 5000);
    expect(result.amount).toBe(0);
    expect(result.kind).toBe("shipping");
    // The shipping line is what disappears; the taxable merchandise base stays at 5000.
    const totals = totalsFor(5000, result);
    expect(totals.shipping).toBe(0);
    expect(totals.tax).toBe(400);
    expect(totals.total).toBe(5400);
  });

  it("never lets a discount push the total above the undiscounted total", () => {
    db().prepare("INSERT INTO discounts (code, type, value, min_subtotal_cents, active) VALUES ('SMALL', 'percent', 2, 0, 1)").run();
    const plain = totalsFor(7600, evaluateDiscount(null, 7600));
    const discounted = totalsFor(7600, evaluateDiscount("SMALL", 7600));
    expect(discounted.total).toBeLessThan(plain.total);
    expect(discounted.shipping).toBe(0);
  });

  it("clamps a percent discount to the subtotal", () => {
    db().prepare("DELETE FROM discounts WHERE code = 'BOOM'").run();
    db().prepare("INSERT INTO discounts (code, type, value, min_subtotal_cents, active) VALUES ('BOOM', 'percent', 150, 0, 1)").run();
    expect(evaluateDiscount("BOOM", 10000).amount).toBe(10000);
  });
});

describe("tax rounding", () => {
  it("rounds a half cent up at a fractional rate", () => {
    const original = db().prepare("SELECT value FROM settings WHERE key = 'store'").get() as { value: string } | undefined;
    db()
      .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('store', ?)")
      .run(JSON.stringify({ taxRate: 7.25, freeShippingThreshold: 7500 }));
    try {
      const totals = totalsFor(200, evaluateDiscount(null, 200));
      expect(totals.tax).toBe(15);
      expect(totals.total).toBe(910);
    } finally {
      if (original) db().prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('store', ?)").run(original.value);
      else db().prepare("DELETE FROM settings WHERE key = 'store'").run();
    }
  });
});
