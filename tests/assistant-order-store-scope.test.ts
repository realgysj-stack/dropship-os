import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-order-scope-"));
process.env.DATABASE_PATH = path.join(tmpDir, "test.db");

const { POST } = await import("@/app/api/assistant/route");
const { db } = await import("@/lib/db");
const stores = await import("@/lib/stores");

const MASTER = stores.getMasterStore();
const NORTHLINE = stores.getStoreBySlug("northline-supply")!;
const NUMBER = "NW-88701";
const EMAIL = "grace@example.com";

beforeAll(() => {
  db().prepare(
    `INSERT INTO orders (number, email, customer_name, status, subtotal_cents, shipping_cents,
       discount_cents, tax_cents, total_cents, cost_cents, shipping_address, tracking_number, carrier,
       notes, created_at, store_id)
     VALUES (?, ?, ?, 'shipped', 12900, 495, 0, 1032, 14427, 5100, ?, ?, 'DHL Express', 'internal note',
       datetime('now', '-2 days'), ?)`,
  ).run(
    NUMBER, EMAIL, "Grace Hopper",
    JSON.stringify({ line1: "9 Private Road", city: "London", postal: "E2 7AA", country: "GB" }),
    "TRACK-88701", NORTHLINE.id,
  );
});

describe("POST /api/assistant order scope", () => {
  it("does not disclose another store's order", async () => {
    const request = new Request("http://localhost/api/assistant", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Store-Slug": MASTER.slug },
      body: JSON.stringify({ message: `${NUMBER} ${EMAIL}`, cartToken: "route-probe-cart-0001" }),
    });
    const response = await POST(request);
    const body = await response.text();
    expect(response.status).toBe(200);
    // A wrong email, a missing order and another store's order must look identical.
    expect(body).not.toContain("TRACK-88701");
    expect(body).not.toContain("DHL Express");
  });
});
