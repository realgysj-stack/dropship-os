import { describe, it, expect, beforeAll } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let cartPost: (request: Request) => Promise<Response>;
let checkoutPost: (request: Request) => Promise<Response>;
let stores: typeof import("@/lib/stores");
let cartGet: (request: Request) => Promise<Response>;
let productsGet: (request: Request) => Promise<Response>;
let db: typeof import("@/lib/db").db;

const STORE = "northline-supply";

async function json(res: Response) {
  return (await res.json()) as Record<string, any>;
}

function addItem(token: string, body: Record<string, unknown>, store?: string) {
  return cartPost(
    new Request("http://localhost/api/cart/items", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Cart-Token": token, ...(store ? { "X-Store-Slug": store } : {}) },
      body: JSON.stringify(body),
    }),
  );
}

function checkout(token: string, store?: string) {
  return checkoutPost(
    new Request("http://localhost/api/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Cart-Token": token, ...(store ? { "X-Store-Slug": store } : {}) },
      body: JSON.stringify({
        customer: {
          name: "Ada Lovelace",
          email: "ada@example.com",
          line1: "12 Analytical Way",
          city: "London",
          region: "Greater London",
          postal: "E1 6AN",
          country: "GB",
        },
      }),
    }),
  );
}

let listedProductId = 0;
let unlistedProductId = 0;
let storeId = 0;
let listingPrice = 0;
let masterPrice = 0;
let masterStock = 0;

beforeAll(async () => {
  process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), "elberto-checkout-")), "test.db");
  db = (await import("@/lib/db")).db;
  stores = await import("@/lib/stores");
  cartPost = (await import("@/app/api/cart/items/route")).POST;
  cartGet = (await import("@/app/api/cart/route")).GET;
  productsGet = (await import("@/app/api/products/route")).GET;
  checkoutPost = (await import("@/app/api/checkout/route")).POST;

  const store = stores.getStoreBySlug(STORE)!;
  storeId = store.id;
  const listing = stores.listStoreListings(store.id)[0];
  listedProductId = listing.productId;
  listingPrice = listing.price;
  const product = db().prepare("SELECT price_cents, inventory FROM products WHERE id = ?").get(listedProductId) as {
    price_cents: number;
    inventory: number;
  };
  masterPrice = product.price_cents;
  masterStock = product.inventory;

  const unlisted = db()
    .prepare("SELECT id FROM products WHERE id NOT IN (SELECT product_id FROM store_listings WHERE store_id = ?) LIMIT 1")
    .get(store.id) as { id: number };
  unlistedProductId = unlisted.id;
});

describe("store-scoped cart", () => {
  it("prices a merchant cart line from the store's listing, not the master price", async () => {
    expect(listingPrice).not.toBe(masterPrice);
    const res = await addItem("cart-store-price-1", { productId: listedProductId, qty: 1 }, STORE);
    expect(res.status).toBe(200);
    const body = await json(res);
    const line = body.cart.lines[0];
    expect(line.unitPriceCents).toBe(listingPrice);
  });

  it("refuses a product the store does not sell", async () => {
    const res = await addItem("cart-store-unlisted-1", { productId: unlistedProductId, qty: 1 }, STORE);
    expect(res.status).toBe(400);
  });

  it("keeps a cart bound to the store it was started on", async () => {
    const token = "cart-store-bound-1";
    expect((await addItem(token, { productId: listedProductId, qty: 1 }, STORE)).status).toBe(200);
    // The same token presented on another storefront must not inherit these lines.
    const other = stores.listStores().find((s) => !s.isMaster && s.slug !== STORE)!;
    const res = await addItem(token, { productId: listedProductId, qty: 1 }, other.slug);
    expect(res.status).not.toBe(200);
    const cart = db().prepare("SELECT store_id FROM carts WHERE token = ?").get(token) as { store_id: number };
    expect(cart.store_id).toBe(storeId);
  });

  it("refuses a cart request that names no shop", async () => {
    // A cart belongs to the shop it was created in. With no shop there is nothing to price
    // against, and the master catalogue is not a public fallback.
    const res = await addItem("cart-master-price-1", { productId: listedProductId, qty: 1 });
    expect(res.status).toBe(404);
    expect((await json(res)).error).toBe("That shop does not exist.");
    expect(db().prepare("SELECT COUNT(*) AS n FROM carts WHERE token = ?").get("cart-master-price-1")).toEqual({ n: 0 });
  });
});

describe("store-attributed orders", () => {
  it("stamps the store, store reference and listing on the order", async () => {
    const token = "cart-store-order-1";
    expect((await addItem(token, { productId: listedProductId, qty: 2 }, STORE)).status).toBe(200);

    const res = await checkout(token, STORE);
    expect(res.status).toBe(200);
    const body = await json(res);

    const order = db()
      .prepare("SELECT id, store_id, store_ref, total_cents FROM orders WHERE number = ?")
      .get(body.order.number) as { id: number; store_id: number; store_ref: string; total_cents: number };
    expect(order.store_id).toBe(storeId);
    expect(order.store_ref).toBe(`${stores.storeCode(stores.getStoreById(storeId)!)}-${String(order.id).padStart(6, "0")}`);

    const item = db()
      .prepare("SELECT store_id, listing_id, product_id, qty FROM order_items WHERE order_id = ?")
      .get(order.id) as { store_id: number; listing_id: number; product_id: number; qty: number };
    expect(item.store_id).toBe(storeId);
    expect(item.product_id).toBe(listedProductId);
    expect(item.listing_id).toBeGreaterThan(0);
    expect(item.qty).toBe(2);
  });

  it("decrements the one shared inventory record", async () => {
    const stock = db().prepare("SELECT inventory FROM products WHERE id = ?").get(listedProductId) as { inventory: number };
    expect(stock.inventory).toBe(masterStock - 2);
    // No per-store stock copy exists at all.
    expect(db().prepare("SELECT COUNT(*) AS n FROM store_listings WHERE product_id = ? AND price_cents = ?").get(listedProductId, 0)).toEqual({ n: 0 });
  });

  it("refuses checkout for a cart with no shop behind it", async () => {
    const token = "cart-master-order-1";
    expect((await addItem(token, { productId: listedProductId, qty: 1 })).status).toBe(404);
    const res = await checkout(token);
    expect(res.status).toBe(404);
    expect((await json(res)).error).toBe("That shop does not exist.");
    // Nothing was ordered, so no order carries a master-store attribution.
    const masterOrders = db()
      .prepare("SELECT COUNT(*) AS n FROM orders WHERE store_id = ?")
      .get(stores.getMasterStore().id) as { n: number };
    expect(masterOrders.n).toBe(0);
  });

  it("refuses checkout when the listing was removed after the item was added", async () => {
    const token = "cart-store-removed-1";
    expect((await addItem(token, { productId: listedProductId, qty: 1 }, STORE)).status).toBe(200);
    const listing = stores.getListing(storeId, listedProductId)!;
    stores.setListingVisibility(listing.id, false);
    const res = await checkout(token, STORE);
    expect(res.status).toBe(409);
    stores.setListingVisibility(listing.id, true);
  });
});

describe("store scoping is enforced on every cart path", () => {
  it("answers 409 when another store reads the cart", async () => {
    const token = "cart-store-read-1";
    expect((await addItem(token, { productId: listedProductId, qty: 1 }, STORE)).status).toBe(200);
    const other = stores.listStores().find((s) => !s.isMaster && s.slug !== STORE)!;
    const res = await cartGet(
      new Request("http://localhost/api/cart", {
        headers: { "X-Cart-Token": token, "X-Store-Slug": other.slug },
      }),
    );
    expect(res.status).toBe(409);
    const own = await cartGet(
      new Request("http://localhost/api/cart", { headers: { "X-Cart-Token": token, "X-Store-Slug": STORE } }),
    );
    expect(own.status).toBe(200);
  });
});

describe("store metadata and catalogue scoping", () => {
  it("serves only a store's listed products at its prices", async () => {
    const res = await productsGet(new Request(`http://localhost/api/products?store=${STORE}`));
    expect(res.status).toBe(200);
    const body = await json(res);
    const listed = stores.listStoreListings(storeId).map((l) => l.productId);
    expect(body.products.length).toBe(listed.filter((id) => body.products.some((p: any) => p.id === id)).length);
    const line = body.products.find((p: any) => p.id === listedProductId);
    expect(line.priceCents).toBe(listingPrice);
    expect(body.store.slug).toBe(STORE);
  });

  it("404s an unknown store instead of serving the master catalogue", async () => {
    const res = await productsGet(new Request("http://localhost/api/products?store=no-such-shop"));
    expect(res.status).toBe(404);
  });

  it("404s a suspended store", async () => {
    const store = stores.getStoreBySlug(STORE)!;
    db().prepare("UPDATE stores SET status = 'suspended' WHERE id = ?").run(store.id);
    expect((await productsGet(new Request(`http://localhost/api/products?store=${STORE}`))).status).toBe(404);
    expect((await addItem("cart-suspended-1", { productId: listedProductId, qty: 1 }, STORE)).status).toBe(404);
    db().prepare("UPDATE stores SET status = 'active' WHERE id = ?").run(store.id);
    expect((await productsGet(new Request(`http://localhost/api/products?store=${STORE}`))).status).toBe(200);
  });
});

describe("store-scoped discounts and shipping", () => {
  let discountPost: (request: Request) => Promise<Response>;

  beforeAll(async () => {
    discountPost = (await import("@/app/api/cart/discount/route")).POST;
  });

  function applyDiscount(token: string, code: string, store: string) {
    return discountPost(
      new Request("http://localhost/api/cart/discount", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Cart-Token": token, "X-Store-Slug": store },
        body: JSON.stringify({ code }),
      }),
    );
  }

  function insertStoreDiscount(code: string, type: string, value: number, maxUses: number | null = null) {
    return Number(
      db()
        .prepare(
          "INSERT INTO store_discounts (store_id, code, type, value, max_uses) VALUES (?, ?, ?, ?, ?)",
        )
        .run(storeId, code, type, value, maxUses).lastInsertRowid,
    );
  }

  it("applies the shop's own code to its cart", async () => {
    const id = insertStoreDiscount("SHOP10", "percent", 10);
    try {
      const token = "cart-store-discount-1";
      expect((await addItem(token, { productId: listedProductId, qty: 1 }, STORE)).status).toBe(200);
      const res = await applyDiscount(token, "shop10", STORE);
      expect(res.status).toBe(200);
      const body = await json(res);
      expect(body.cart.discountCode).toBe("SHOP10");
      expect(body.cart.discountCents).toBe(Math.round(listingPrice * 0.1));
    } finally {
      db().prepare("DELETE FROM store_discounts WHERE id = ?").run(id);
    }
  });

  it("refuses a code that belongs to another shop", async () => {
    const id = insertStoreDiscount("MINEONLY", "percent", 15);
    try {
      const other = stores.listStores().find((s) => !s.isMaster && s.slug !== STORE)!;
      const token = "cart-cross-discount-1";
      expect((await addItem(token, { productId: listedProductId, qty: 1 }, other.slug)).status).toBe(200);
      const res = await applyDiscount(token, "MINEONLY", other.slug);
      expect(res.status).toBe(200);
      const body = await json(res);
      // The cart response explains the refusal and applies no money off.
      expect(body.cart.discountCents).toBe(0);
      expect(body.cart.discountCode).toBeNull();
      expect(body.cart.discountMessage).toBe("That code isn't valid.");
    } finally {
      db().prepare("DELETE FROM store_discounts WHERE id = ?").run(id);
    }
  });

  it("redeems a store code exactly once at checkout", async () => {
    const id = insertStoreDiscount("ONCEONLY", "percent", 10, 1);
    try {
      const token = "cart-store-discount-checkout-1";
      expect((await addItem(token, { productId: listedProductId, qty: 2 }, STORE)).status).toBe(200);
      expect((await applyDiscount(token, "ONCEONLY", STORE)).status).toBe(200);

      const res = await checkout(token, STORE);
      expect(res.status).toBe(200);
      const body = await json(res);

      const order = db()
        .prepare("SELECT discount_cents, discount_code, store_id FROM orders WHERE number = ?")
        .get(body.order.number) as { discount_cents: number; discount_code: string; store_id: number };
      expect(order.store_id).toBe(storeId);
      expect(order.discount_code).toBe("ONCEONLY");
      expect(order.discount_cents).toBeGreaterThan(0);

      const row = db().prepare("SELECT uses FROM store_discounts WHERE id = ?").get(id) as { uses: number };
      expect(row.uses).toBe(1);

      // The platform-wide table was not touched by a merchant's code.
      const global = db().prepare("SELECT COUNT(*) AS n FROM discounts WHERE code = 'ONCEONLY'").get() as { n: number };
      expect(global.n).toBe(0);
    } finally {
      db().prepare("DELETE FROM store_discounts WHERE id = ?").run(id);
    }
  });

  it("quotes shipping from the store's own settings", async () => {
    db()
      .prepare(
        "INSERT OR REPLACE INTO store_settings (store_id, flat_rate_cents, free_shipping_threshold_cents) VALUES (?, 250, 100000)",
      )
      .run(storeId);
    try {
      const token = "cart-store-shipping-1";
      expect((await addItem(token, { productId: listedProductId, qty: 1 }, STORE)).status).toBe(200);
      const cart = await json(await cartGet(new Request("http://localhost/api/cart", {
        headers: { "X-Cart-Token": token, "X-Store-Slug": STORE },
      })));
      expect(cart.cart.shippingCents).toBe(250);
      expect(cart.cart.freeShippingThresholdCents).toBe(100000);
    } finally {
      db().prepare("DELETE FROM store_settings WHERE store_id = ?").run(storeId);
    }
  });

  it("frees shipping at the store's own threshold", async () => {
    db()
      .prepare(
        "INSERT OR REPLACE INTO store_settings (store_id, flat_rate_cents, free_shipping_threshold_cents) VALUES (?, 250, 1)",
      )
      .run(storeId);
    try {
      const token = "cart-store-shipping-free-1";
      expect((await addItem(token, { productId: listedProductId, qty: 1 }, STORE)).status).toBe(200);
      const cart = await json(await cartGet(new Request("http://localhost/api/cart", {
        headers: { "X-Cart-Token": token, "X-Store-Slug": STORE },
      })));
      expect(cart.cart.shippingCents).toBe(0);
      expect(cart.cart.freeShippingThresholdCents).toBe(1);
    } finally {
      db().prepare("DELETE FROM store_settings WHERE store_id = ?").run(storeId);
    }
  });
});
