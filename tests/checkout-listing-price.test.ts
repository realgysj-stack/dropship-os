import { describe, it, expect, beforeAll, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const hoisted = vi.hoisted(() => ({ jar: new Map<string, string>() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (hoisted.jar.has(k) ? { name: k, value: hoisted.jar.get(k)! } : undefined),
    set: (k: string, v: string) => { hoisted.jar.set(k, v); },
    delete: (k: string) => { hoisted.jar.delete(k); },
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { const e = new Error("NEXT_REDIRECT"); (e as any).digest = url; throw e; } }));
process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), "dropship-listing-price-")), "t.db");

let db: typeof import("@/lib/db").db;
let checkoutPost: (r: Request) => Promise<Response>;
const STORE = "northline-supply";

beforeAll(async () => {
  db = (await import("@/lib/db")).db;
  checkoutPost = (await import("@/app/api/checkout/route")).POST;
});

describe("checkout must charge the selling store's listing price", () => {
  it("charges the merchant listing price, not the master price carried in a legacy cart", async () => {
    const stores = await import("@/lib/stores");
    const store = stores.getStoreBySlug(STORE)!;
    const listing = stores.listStoreListings(store.id)[0];
    const master = db().prepare("SELECT price_cents FROM products WHERE id = ?").get(listing.productId) as { price_cents: number };
    expect(master.price_cents).not.toBe(listing.price);

    // 1. shopper adds the item on the server-rendered master storefront
    const shop = await import("@/app/actions/shop");
    const fd = new FormData();
    fd.set("productId", String(listing.productId));
    fd.set("qty", "1");
    try { await shop.addToCartAction(fd); } catch (e: any) { if (!String(e?.digest ?? "").includes("/cart")) throw e; }
    const token = hoisted.jar.get("dos_cart")!;

    // 2. the same cart token is checked out on the merchant storefront
    const res = await checkoutPost(new Request("http://localhost/api/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Cart-Token": token, "X-Store-Slug": STORE },
      body: JSON.stringify({ customer: { name: "Ada Lovelace", email: "ada@example.com", line1: "12 Analytical Way", city: "London", region: "GL", postal: "E1 6AN", country: "GB" } }),
    }));
    expect(res.status).toBe(200);
    const order = db().prepare("SELECT subtotal_cents, total_cents, store_id FROM orders ORDER BY id DESC LIMIT 1").get() as any;
    expect(order.subtotal_cents).toBe(listing.price);
  });
});
