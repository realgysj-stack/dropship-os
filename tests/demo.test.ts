import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEMO_EMAIL_DOMAIN,
  demoCounts,
  isDemoEmail,
  seedingStatus,
  totalClassifiedRows,
} from "@/lib/demo";

describe("isDemoEmail", () => {
  it("matches the seeded customer domain", () => {
    expect(isDemoEmail("amelia.hart@example.com")).toBe(true);
  });

  it("ignores case and surrounding whitespace", () => {
    expect(isDemoEmail("  Noah.Bennett@Example.COM ")).toBe(true);
  });

  it("rejects lookalike domains", () => {
    expect(isDemoEmail("shopper@example.com.evil.test")).toBe(false);
    expect(isDemoEmail("shopper@sub.example.com")).toBe(false);
    expect(isDemoEmail("shopper@notexample.com")).toBe(false);
  });

  it("rejects addresses without a domain", () => {
    expect(isDemoEmail("example.com")).toBe(false);
    expect(isDemoEmail("@example.com")).toBe(false);
    expect(isDemoEmail("")).toBe(false);
    expect(isDemoEmail(null)).toBe(false);
    expect(isDemoEmail(undefined)).toBe(false);
  });

  it("keeps the documented domain stable", () => {
    expect(DEMO_EMAIL_DOMAIN).toBe("example.com");
  });
});

describe("demoCounts", () => {
  let database: Database.Database;

  beforeEach(() => {
    database = new Database(":memory:");
    database.exec(`
      CREATE TABLE customers (id INTEGER PRIMARY KEY, email TEXT NOT NULL);
      CREATE TABLE orders (id INTEGER PRIMARY KEY, email TEXT NOT NULL);
      CREATE TABLE order_items (id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL);
    `);
    database.prepare("INSERT INTO customers (email) VALUES (?), (?), (?)").run(
      "amelia.hart@example.com",
      "real.buyer@northwindsupply.com",
      "LIAM.OCONNOR@Example.com",
    );
    database.prepare("INSERT INTO orders (email) VALUES (?), (?), (?)").run(
      "amelia.hart@example.com",
      "real.buyer@northwindsupply.com",
      "real.buyer@northwindsupply.com",
    );
    database.prepare("INSERT INTO order_items (order_id) VALUES (1), (1), (2)").run();
  });

  afterEach(() => {
    database.close();
  });

  it("counts demo and total rows for each classified table", () => {
    expect(demoCounts(database)).toEqual([
      { table: "customers", label: "Customers", demo: 2, total: 3 },
      { table: "orders", label: "Orders", demo: 1, total: 3 },
      // Only items belonging to a demo order count as demo.
      { table: "order_items", label: "Order items", demo: 2, total: 3 },
    ]);
  });

  it("sums classified rows so an empty database is distinguishable", () => {
    expect(totalClassifiedRows(demoCounts(database))).toBe(9);

    const empty = new Database(":memory:");
    empty.exec(`
      CREATE TABLE customers (id INTEGER PRIMARY KEY, email TEXT NOT NULL);
      CREATE TABLE orders (id INTEGER PRIMARY KEY, email TEXT NOT NULL);
      CREATE TABLE order_items (id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL);
    `);
    expect(totalClassifiedRows(demoCounts(empty))).toBe(0);
    empty.close();
  });
});

describe("seedingStatus", () => {
  it("reports that a production build skips seeding", () => {
    const status = seedingStatus({ NEXT_PHASE: "phase-production-build" });
    expect(status.disabled).toBe(true);
    expect(status.reason).toContain("disabled");
  });

  it("leaves seeding available at runtime", () => {
    expect(seedingStatus({ NODE_ENV: "production" })).toEqual({ disabled: false, reason: null });
    expect(seedingStatus({})).toEqual({ disabled: false, reason: null });
  });
});
