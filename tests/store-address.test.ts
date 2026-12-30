import { describe, it, expect, beforeAll } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Public shop addressing: a shopper reaches a shop by its slug or by its readable store code,
 * never by the master store, which owns the catalogue but is not a shopfront. Item codes are the
 * shop's own, so they resolve against the shop named in the address and nothing else.
 */

let stores: typeof import("@/lib/stores");
let db: typeof import("@/lib/db").db;
let storeRoute: typeof import("@/app/api/stores/[address]/route");
let storeDirectory: typeof import("@/app/api/stores/route");
let productsRoute: typeof import("@/app/api/products/route");
let productRoute: typeof import("@/app/api/products/[slug]/route");
let resolveRoute: typeof import("@/app/api/resolve/[address]/route");
let resolveItemRoute: typeof import("@/app/api/resolve/[address]/[item]/route");

const STORE = "northline-supply";
const OTHER_STORE = "harbor-pine";

beforeAll(async () => {
  process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), "elberto-address-")), "test.db");
  db = (await import("@/lib/db")).db;
  stores = await import("@/lib/stores");
  storeRoute = await import("@/app/api/stores/[address]/route");
  storeDirectory = await import("@/app/api/stores/route");
  productsRoute = await import("@/app/api/products/route");
  productRoute = await import("@/app/api/products/[slug]/route");
  resolveRoute = await import("@/app/api/resolve/[address]/route");
  resolveItemRoute = await import("@/app/api/resolve/[address]/[item]/route");
});

const BASE = "http://localhost";

function get(path: string, headers: Record<string, string> = {}) {
  return new Request(`${BASE}${path}`, { method: "GET", headers });
}

async function body(res: Response) {
  return (await res.json()) as Record<string, any>;
}

function store(address: string, headers: Record<string, string> = {}) {
  return storeRoute.GET(get(`/api/stores/${address}`, headers), {
    params: Promise.resolve({ address }),
  });
}

function resolveStoreAddress(address: string) {
  return resolveRoute.GET(get(`/api/resolve/${address}`), { params: Promise.resolve({ address }) });
}

function resolveItem(address: string, item: string) {
  return resolveItemRoute.GET(get(`/api/resolve/${address}/${item}`), {
    params: Promise.resolve({ address, item }),
  });
}

function product(slug: string, headers: Record<string, string> = {}) {
  return productRoute.GET(get(`/api/products/${slug}`, headers), {
    params: Promise.resolve({ slug }),
  });
}

describe("the master store is not a public shop", () => {
  it("404s the master store's slug and code on every public route", async () => {
    const master = stores.getMasterStore();
    const code = stores.storeCode(master);

    for (const address of [master.slug, code, code.toLowerCase()]) {
      const meta = await store(address);
      expect(meta.status).toBe(404);
      expect((await body(meta)).error).toBe("That store does not exist.");

      const rewrite = await resolveStoreAddress(address);
      expect(rewrite.status).toBe(404);
      expect((await body(rewrite)).error).toBe("That store does not exist.");
    }

    expect((await productsRoute.GET(get(`/api/products?store=${master.slug}`))).status).toBe(404);
    expect(
      (await productsRoute.GET(get("/api/products", { "X-Store-Slug": master.slug }))).status,
    ).toBe(404);
    expect((await productsRoute.GET(get(`/api/products?store=${code}`))).status).toBe(404);
    expect((await product("trail-hydration-bottle", { "X-Store-Slug": master.slug })).status).toBe(404);
  });

  it("hides the master store and closed shops from the public directory", async () => {
    const hidden = stores.getStoreBySlug(OTHER_STORE)!;
    db().prepare("UPDATE stores SET status = 'suspended' WHERE id = ?").run(hidden.id);
    try {
      const res = await storeDirectory.GET();
      expect(res.status).toBe(200);
      const { stores: listed } = await body(res);
      const master = stores.getMasterStore();

      expect(listed.some((entry: any) => entry.slug === master.slug)).toBe(false);
      expect(listed.some((entry: any) => entry.slug === hidden.slug)).toBe(false);
      // Every live shop is there, ordered by name.
      const live = stores.listStores().filter((entry) => !entry.isMaster && entry.status === "active");
      expect(listed.map((entry: any) => entry.slug).sort()).toEqual(live.map((entry) => entry.slug).sort());
      const names = listed.map((entry: any) => String(entry.name).toLowerCase());
      expect(names).toEqual([...names].sort());
      for (const entry of listed) {
        expect(Object.keys(entry).sort()).toEqual(
          ["code", "currency", "itemCount", "name", "slug", "tagline", "themeColor"].sort(),
        );
      }
    } finally {
      db().prepare("UPDATE stores SET status = 'active' WHERE id = ?").run(hidden.id);
    }
  });

  it("counts only the products a shop actually sells", async () => {
    const store_ = stores.getStoreBySlug(STORE)!;
    const { stores: listed } = await body(await storeDirectory.GET());
    const entry = listed.find((item: any) => item.slug === STORE);
    expect(entry.itemCount).toBe(stores.listStoreProducts(store_.id).length);
    expect(entry.itemCount).toBeGreaterThan(0);
    expect(entry.code).toBe(stores.storeCode(store_));
  });
});

describe("shop addresses", () => {
  it("resolves a slug and a store code to the same identity, case-insensitively", async () => {
    const shop = stores.getStoreBySlug(STORE)!;
    const code = stores.storeCode(shop);
    const bySlug = await store(STORE);
    expect(bySlug.status).toBe(200);
    const payload = await body(bySlug);
    expect(payload.store).toEqual({
      slug: shop.slug,
      name: shop.name,
      tagline: shop.tagline,
      description: shop.description,
      themeColor: shop.themeColor,
      currency: shop.currency,
      code,
    });
    // Internal flags never leave the server.
    expect("isMaster" in payload.store).toBe(false);

    expect(await body(await store(code))).toEqual(payload);
    expect(await body(await store(code.toUpperCase()))).toEqual(payload);
    expect(await body(await store(STORE.toUpperCase()))).toEqual(payload);
  });

  it("404s unknown addresses and closed shops", async () => {
    for (const address of ["no-such-shop", "STORE-999999", "MASTER-STORE", ""]) {
      expect((await store(address)).status).toBe(404);
      expect((await resolveStoreAddress(address)).status).toBe(404);
    }

    const shop = stores.getStoreBySlug(OTHER_STORE)!;
    db().prepare("UPDATE stores SET status = 'suspended' WHERE id = ?").run(shop.id);
    try {
      expect((await store(OTHER_STORE)).status).toBe(404);
      expect((await resolveStoreAddress(stores.storeCode(shop))).status).toBe(404);
      expect((await productsRoute.GET(get(`/api/products?store=${OTHER_STORE}`))).status).toBe(404);
    } finally {
      db().prepare("UPDATE stores SET status = 'active' WHERE id = ?").run(shop.id);
    }
  });

  it("rewrites a shop address to its canonical storefront path", async () => {
    const shop = stores.getStoreBySlug(STORE)!;
    for (const address of [STORE, stores.storeCode(shop), stores.storeCode(shop).toLowerCase()]) {
      const res = await resolveStoreAddress(address);
      expect(res.status).toBe(200);
      expect(await body(res)).toEqual({ kind: "store", path: `/${STORE}` });
    }
  });
});

describe("item codes", () => {
  it("derives the item code from the shop code and the listing id", () => {
    const shop = stores.getStoreBySlug(STORE)!;
    const code = stores.storeCode(shop);
    expect(stores.storeItemCode(shop, 42)).toBe(`${code}-0042`);
    expect(stores.storeItemCode(shop, 1)).toBe(`${code}-0001`);
    // Beyond four digits the id simply grows rather than truncating.
    expect(stores.storeItemCode(shop, 123456)).toBe(`${code}-123456`);
  });

  it("resolves an item code to the canonical product path", async () => {
    const shop = stores.getStoreBySlug(STORE)!;
    const sold = stores.listStoreProducts(shop.id)[0];
    const listing = stores.getListing(shop.id, sold.id)!;
    const itemCode = stores.storeItemCode(shop, listing.id);
    expect(itemCode).toMatch(/^STORE-\d+-\d{4}$/);

    const expected = { kind: "item", path: `/${STORE}/${sold.slug}` };
    expect(await body(await resolveItem(STORE, itemCode))).toEqual(expected);
    // The shop may be addressed by code too, and the item code is case-insensitive.
    expect(await body(await resolveItem(stores.storeCode(shop), itemCode.toLowerCase()))).toEqual(expected);

    const payload = await body(await resolveItem(STORE, itemCode));
    expect(payload.path.startsWith("/")).toBe(true);
    expect(payload.path).not.toContain("://");
    expect(payload.path).not.toContain("?");
    expect(payload.path).not.toContain("#");
  });

  it("404s an item code that is not this shop's, or not a code at all", async () => {
    const shop = stores.getStoreBySlug(STORE)!;
    const other = stores.getStoreBySlug(OTHER_STORE)!;
    const otherListing = stores.listStoreListings(other.id).find((listing) => listing.visible)!;
    const foreignCode = stores.storeItemCode(other, otherListing.id);

    expect((await resolveItem(STORE, foreignCode)).status).toBe(404);
    expect((await resolveItem(STORE, "not-a-code")).status).toBe(404);
    expect((await resolveItem(STORE, `${stores.storeCode(shop)}-999999`)).status).toBe(404);
    // The master store's own item address is refused before the item is even read.
    const master = stores.getMasterStore();
    expect((await resolveItem(master.slug, stores.storeItemCode(shop, otherListing.id))).status).toBe(404);
  });
});

describe("the public catalogue always belongs to a shop", () => {
  it("refuses a catalogue request that names no shop", async () => {
    const res = await productsRoute.GET(get("/api/products"));
    expect(res.status).toBe(404);
    expect((await body(res)).error).toBe("That shop does not exist.");

    const detail = await product("trail-hydration-bottle");
    expect(detail.status).toBe(404);
    expect((await body(detail)).error).toBe("That shop does not exist.");
  });

  it("serves a shop's own listings at its own prices", async () => {
    const shop = stores.getStoreBySlug(STORE)!;
    const sold = stores.listStoreProducts(shop.id);
    const res = await productsRoute.GET(get(`/api/products?store=${STORE}`));
    expect(res.status).toBe(200);
    const payload = await body(res);

    expect(payload.total).toBe(sold.length);
    expect(payload.store).toEqual({ slug: shop.slug, name: shop.name });
    expect(payload.products.map((entry: any) => entry.id).sort()).toEqual(sold.map((entry) => entry.id).sort());
    for (const entry of payload.products) {
      const expected = sold.find((item) => item.id === entry.id)!;
      expect(entry.priceCents).toBe(expected.price);
    }

    // The header is equivalent to the query parameter, and a code works too.
    const byHeader = await productsRoute.GET(get("/api/products", { "X-Store-Slug": STORE }));
    expect(byHeader.status).toBe(200);
    expect((await body(byHeader)).products).toEqual(payload.products);
    const byCode = await productsRoute.GET(get(`/api/products?store=${stores.storeCode(shop)}`));
    expect(byCode.status).toBe(200);
    expect((await body(byCode)).products).toEqual(payload.products);

    const detail = await product(sold[0].slug, { "X-Store-Slug": STORE });
    expect(detail.status).toBe(200);
    expect((await body(detail)).product.priceCents).toBe(sold[0].price);
  });
});
