import { describe, it, expect, beforeAll } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let stores: typeof import("@/lib/stores");
let db: typeof import("@/lib/db").db;

beforeAll(async () => {
  process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), "elberto-stores-")), "test.db");
  db = (await import("@/lib/db")).db;
  stores = await import("@/lib/stores");
});

const count = (sql: string, ...args: (string | number)[]) => (db().prepare(sql).get(...args) as { n: number }).n;

describe("stores and listings", () => {
  it("has exactly one master store that owns the catalogue", () => {
    const all = stores.listStores();
    expect(all.filter((s) => s.isMaster)).toHaveLength(1);
    expect(stores.getMasterStore().slug).toBe("elberto-store");
    expect(stores.storeCode(stores.getMasterStore())).toBe("MASTER-STORE");
    expect(stores.createListing({ storeId: stores.getMasterStore().id, productId: 1, price: 100 }).ok).toBe(false);
  });

  it("seeds merchant storefronts that reference the same master products", () => {
    const seeded = stores.listStores().filter((s) => !s.isMaster);
    expect(seeded.length).toBeGreaterThanOrEqual(2);
    const northline = stores.getStoreBySlug("northline-supply")!;
    const listings = stores.listStoreListings(northline.id);
    expect(listings.length).toBeGreaterThan(0);
    // One product row per listing: a listing points at the catalogue, it never copies it.
    const distinctProducts = count("SELECT COUNT(DISTINCT product_id) AS n FROM store_listings WHERE store_id = ?", northline.id);
    expect(distinctProducts).toBe(listings.length);
    for (const listing of listings) {
      expect(listing.price).toBeGreaterThan(0);
      expect(listing.masterPrice).toBeGreaterThan(0);
    }
  });

  it("lists a master product without copying it or its stock", () => {
    const created = stores.createStore({ slug: "atlas-outdoor-test", name: "Atlas Outdoor" });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const product = db().prepare("SELECT id, inventory FROM products ORDER BY id LIMIT 1").get() as {
      id: number;
      inventory: number;
    };
    const before = count("SELECT COUNT(*) AS n FROM products");
    expect(stores.createListing({ storeId: created.id, productId: product.id, price: 4200 }).ok).toBe(true);

    expect(count("SELECT COUNT(*) AS n FROM products")).toBe(before);
    expect((db().prepare("SELECT inventory FROM products WHERE id = ?").get(product.id) as { inventory: number }).inventory).toBe(
      product.inventory,
    );
  });

  it("prices a store's product from its own listing", () => {
    const store = stores.getStoreBySlug("atlas-outdoor-test")!;
    const products = stores.listStoreProducts(store.id);
    expect(products).toHaveLength(1);
    expect(products[0].price).toBe(4200);
    expect(products[0].compareAt).toBeNull();
  });

  it("hides a product from one store without touching the master catalogue", () => {
    const store = stores.getStoreBySlug("atlas-outdoor-test")!;
    const listing = stores.listStoreListings(store.id)[0];
    const masterSlug = (db().prepare("SELECT slug FROM products WHERE id = ?").get(listing.productId) as { slug: string }).slug;
    const masterCount = count("SELECT COUNT(*) AS n FROM products");

    stores.setListingVisibility(listing.id, false);
    expect(stores.listStoreProducts(store.id)).toHaveLength(0);
    expect(stores.getStoreProductBySlug(store.id, masterSlug)).toBeNull();

    stores.setListingVisibility(listing.id, true);
    expect(stores.listStoreProducts(store.id)).toHaveLength(1);
    expect(count("SELECT COUNT(*) AS n FROM products")).toBe(masterCount);
  });

  it("refuses duplicate listings and non-positive prices", () => {
    const store = stores.getStoreBySlug("atlas-outdoor-test")!;
    const listing = stores.listStoreListings(store.id)[0];
    expect(stores.createListing({ storeId: store.id, productId: listing.productId, price: 9999 }).ok).toBe(false);
    expect(stores.createListing({ storeId: store.id, productId: listing.productId, price: 0 }).ok).toBe(false);
    expect(stores.createListing({ storeId: store.id, productId: listing.productId, price: 1.5 }).ok).toBe(false);
  });

  it("isolates storefronts from each other", () => {
    const mine = stores.getStoreBySlug("atlas-outdoor-test")!;
    const theirs = stores.getStoreBySlug("northline-supply")!;
    const mineListed = stores.listStoreListings(mine.id).map((l) => l.productId);
    const theirs_ = stores.listStoreListings(theirs.id).map((l) => l.productId);
    expect(mineListed.some((id) => theirs_.includes(id))).toBe(false);

    const unlisted = db()
      .prepare(
        "SELECT id, slug FROM products WHERE id NOT IN (SELECT product_id FROM store_listings WHERE store_id = ?) ORDER BY id LIMIT 1",
      )
      .get(theirs.id) as { id: number; slug: string } | undefined;
    if (unlisted) expect(stores.getStoreProductBySlug(theirs.id, unlisted.slug)).toBeNull();
  });

  it("rejects duplicate and malformed store slugs", () => {
    expect(stores.createStore({ slug: "northline-supply", name: "Again" }).ok).toBe(false);
    expect(stores.createStore({ slug: "Bad Slug", name: "Bad" }).ok).toBe(false);
    expect(stores.createStore({ slug: "x", name: "Too short" }).ok).toBe(false);
  });

  it("resolves the catalogue owner for internal callers but never for the public", () => {
    // Internal resolution: a named store wins, and the platform catalogue owner is the default
    // for the console and the assistant's no-storefront mode.
    expect(stores.resolveStore("does-not-exist").isMaster).toBe(true);
    expect(stores.resolveStore(null).isMaster).toBe(true);
    expect(stores.resolveStore("northline-supply").slug).toBe("northline-supply");
    // Public resolution never guesses: no address, an unknown address or the master store
    // itself resolves to no shop at all.
    expect(stores.resolvePublicStore(null)).toBeNull();
    expect(stores.resolvePublicStore("")).toBeNull();
    expect(stores.resolvePublicStore("does-not-exist")).toBeNull();
    expect(stores.resolvePublicStore(stores.getMasterStore().slug)).toBeNull();
    expect(stores.resolvePublicStore(stores.storeCode(stores.getMasterStore()))).toBeNull();
  });
});
