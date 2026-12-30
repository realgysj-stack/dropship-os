import { describe, it, expect, beforeAll } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let merchants: typeof import("@/lib/merchants");
let db: typeof import("@/lib/db").db;
let signupRoute: typeof import("@/app/api/merchants/route");
let sessionRoute: typeof import("@/app/api/merchants/session/route");
let meRoute: typeof import("@/app/api/merchants/me/route");
let licenceRoute: typeof import("@/app/api/merchants/licence/route");
let catalogueRoute: typeof import("@/app/api/merchants/catalogue/route");
let listingRoute: typeof import("@/app/api/merchants/listings/[id]/route");
let storeRoute: typeof import("@/app/api/stores/[address]/route");
let merchRoute: typeof import("@/app/api/merchants/products/route");
let productsRoute: typeof import("@/app/api/products/route");

beforeAll(async () => {
  process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), "elberto-merchants-")), "test.db");
  db = (await import("@/lib/db")).db;
  merchants = await import("@/lib/merchants");
  signupRoute = await import("@/app/api/merchants/route");
  sessionRoute = await import("@/app/api/merchants/session/route");
  meRoute = await import("@/app/api/merchants/me/route");
  licenceRoute = await import("@/app/api/merchants/licence/route");
  catalogueRoute = await import("@/app/api/merchants/catalogue/route");
  listingRoute = await import("@/app/api/merchants/listings/[id]/route");
  storeRoute = await import("@/app/api/stores/[address]/route");
  merchRoute = await import("@/app/api/merchants/products/route");
  productsRoute = await import("@/app/api/products/route");

});

const BASE = "http://localhost";

function post(path: string, body: unknown, token?: string) {
  return new Request(`${BASE}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
}

function get(path: string, headers: Record<string, string> = {}) {
  return new Request(`${BASE}${path}`, { method: "GET", headers });
}

async function signup(storeName: string, email: string) {
  const response = await signupRoute.POST(post("/api/merchants", { storeName, email, password: "quiet-shop-1" }));
  expect(response.status).toBe(201);
  return (await response.json()) as {
    token: string;
    store: { id: number; slug: string; status: string };
    licence: { status: string; feeCents: number };
  };
}

async function pay(token: string) {
  const response = await licenceRoute.POST(post("/api/merchants/licence", {}, token));
  expect(response.status).toBe(200);
  return (await response.json()) as { licence: { status: string; reference: string; feeCents: number } };
}

describe("self-serve shops", () => {
  it("opens a shop for anyone, with no staff session, and holds it closed until the licence is paid", async () => {
    const created = await signup("Slow Sunday", "slow@example.com");
    expect(created.store.slug).toBe("slow-sunday");
    expect(created.store.status).toBe("pending_licence");
    expect(created.licence.status).toBe("unpaid");
    expect(created.licence.feeCents).toBeGreaterThan(0);

    // A pending shop is not publicly readable, so it cannot sell or be discovered.
    const before = await storeRoute.GET(get(`/api/stores/${created.store.slug}`), {
      params: Promise.resolve({ address: created.store.slug }),
    });
    expect(before.status).toBe(404);

    const paid = await pay(created.token);
    expect(paid.licence.status).toBe("paid");

    const after = await storeRoute.GET(get(`/api/stores/${created.store.slug}`), {
      params: Promise.resolve({ address: created.store.slug }),
    });
    expect(after.status).toBe(200);
    expect((await after.json()).store.name).toBe("Slow Sunday");
  });

  it("derives the shop address from the name and keeps it unique", async () => {
    const second = await signup("Slow Sunday", "slow-two@example.com");
    expect(second.store.slug).toBe("slow-sunday-2");
  });

  it("refuses a second account on the same email", async () => {
    const response = await signupRoute.POST(
      post("/api/merchants", { storeName: "Another Shop", email: "SLOW@example.com", password: "quiet-shop-1" }),
    );
    expect(response.status).toBe(422);
    expect((await response.json()).fieldErrors.email).toMatch(/already exists/i);
  });

  it("signs a merchant in and revokes the token on sign-out", async () => {
    const login = await sessionRoute.POST(
      post("/api/merchants/session", { email: "slow@example.com", password: "quiet-shop-1" }),
    );
    expect(login.status).toBe(200);
    const { token } = (await login.json()) as { token: string };

    const me = await meRoute.GET(get("/api/merchants/me", { authorization: `Bearer ${token}` }));
    expect(me.status).toBe(200);

    const out = await sessionRoute.DELETE(get("/api/merchants/session", { authorization: `Bearer ${token}` }));
    expect(out.status).toBe(204);
    // The storefront is cross-origin, so even an empty 204 must be readable there.
    expect(out.headers.get("access-control-allow-origin")).toBeTruthy();

    const after = await meRoute.GET(get("/api/merchants/me", { authorization: `Bearer ${token}` }));
    expect(after.status).toBe(401);
  });

  it("rejects a wrong password without revealing whether the account exists", async () => {
    const response = await sessionRoute.POST(
      post("/api/merchants/session", { email: "slow@example.com", password: "not-the-password" }),
    );
    expect(response.status).toBe(401);
  });

  it("refuses a malformed body and an oversized password before hashing", async () => {
    const malformed = await signupRoute.POST(
      new Request(`${BASE}/api/merchants`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "not json",
      }),
    );
    expect(malformed.status).toBe(400);

    const huge = await signupRoute.POST(
      post("/api/merchants", { storeName: "Huge Password", email: "huge@example.com", password: "x".repeat(5000) }),
    );
    expect(huge.status).toBe(422);
    expect(((await huge.json()) as { fieldErrors: Record<string, string> }).fieldErrors.password).toBeTruthy();
  });

  it("never treats a staff cookie as merchant authentication", async () => {
    const response = await meRoute.GET(get("/api/merchants/me", { cookie: "dos_session=made-up-staff-token" }));
    expect(response.status).toBe(401);
  });

  it("records the licence once and opens the shop only once", async () => {
    const created = await signup("Once Only", "once@example.com");
    const first = await pay(created.token);
    const second = await pay(created.token);
    expect(second.licence.reference).toBe(first.licence.reference);
    const rows = db().prepare("SELECT COUNT(*) AS n FROM store_licences WHERE store_id = ?").get(created.store.id) as {
      n: number;
    };
    expect(rows.n).toBe(1);
    const events = db()
      .prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'licence' AND message LIKE ?")
      .get(`%store ${created.store.id}`) as { n: number };
    expect(events.n).toBe(1);
  });

  it("blocks selling until the licence is paid", async () => {
    const created = await signup("Unlicensed Shelf", "unlicensed@example.com");
    const product = db().prepare("SELECT id FROM products ORDER BY id LIMIT 1").get() as { id: number };

    const refused = await catalogueRoute.POST(
      post("/api/merchants/catalogue", { productId: product.id, priceCents: 4200 }, created.token),
    );
    expect(refused.status).toBe(400);
    expect((await refused.json()).error).toMatch(/licence/i);

    await pay(created.token);
    const added = await catalogueRoute.POST(
      post("/api/merchants/catalogue", { productId: product.id, priceCents: 4200 }, created.token),
    );
    expect(added.status).toBe(201);
    expect((await added.json()).listing.id).toBeGreaterThan(0);
  });

  it("keeps one merchant out of another merchant's shop and analytics", async () => {
    const owner = await signup("Owner Shop", "owner@example.com");
    const stranger = await signup("Stranger Shop", "stranger@example.com");
    await pay(owner.token);
    await pay(stranger.token);

    const product = db().prepare("SELECT id FROM products ORDER BY id DESC LIMIT 1").get() as { id: number };
    const added = await catalogueRoute.POST(
      post("/api/merchants/catalogue", { productId: product.id, priceCents: 5100 }, owner.token),
    );
    const { listing } = (await added.json()) as { listing: { id: number } };

    // Another merchant's token cannot touch the listing, and cannot even see it.
    const tampered = await listingRoute.PATCH(
      new Request(`${BASE}/api/merchants/listings/${listing.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json", authorization: `Bearer ${stranger.token}` },
        body: JSON.stringify({ priceCents: 100 }),
      }),
      { params: Promise.resolve({ id: String(listing.id) }) },
    );
    expect(tampered.status).toBe(404);

    const strangerDash = (await (
      await meRoute.GET(get("/api/merchants/me", { authorization: `Bearer ${stranger.token}` }))
    ).json()) as { listings: { id: number }[]; store: { slug: string } };
    expect(strangerDash.store.slug).toBe("stranger-shop");
    expect(strangerDash.listings.map((row) => row.id)).not.toContain(listing.id);

    // Analytics read only the token's store, never a store id from the request.
    db()
      .prepare(
        `INSERT INTO orders (number, email, customer_name, status, payment_status, subtotal_cents, total_cents, store_id)
         VALUES (?, ?, ?, 'processing', 'paid', 5000, 5000, ?)`,
      )
      .run("OWN-1001", "buyer@example.com", "Buyer One", owner.store.id);

    const ownerDash = (await (
      await meRoute.GET(get("/api/merchants/me", { authorization: `Bearer ${owner.token}` }))
    ).json()) as { analytics: { revenueCents: number; orders: number } };
    expect(ownerDash.analytics.orders).toBe(1);
    expect(ownerDash.analytics.revenueCents).toBe(5000);

    const strangerAfter = (await (
      await meRoute.GET(get("/api/merchants/me", { authorization: `Bearer ${stranger.token}` }))
    ).json()) as { analytics: { revenueCents: number; orders: number } };
    expect(strangerAfter.analytics.orders).toBe(0);
    expect(strangerAfter.analytics.revenueCents).toBe(0);
  });

  it("lets a merchant reprice and hide only their own listing", async () => {
    const created = await signup("Reprice Shop", "reprice@example.com");
    await pay(created.token);
    const product = db().prepare("SELECT id FROM products ORDER BY id LIMIT 1").get() as { id: number };
    const added = await catalogueRoute.POST(
      post("/api/merchants/catalogue", { productId: product.id, priceCents: 3300 }, created.token),
    );
    const { listing } = (await added.json()) as { listing: { id: number } };

    const patch = (body: unknown) =>
      listingRoute.PATCH(
        new Request(`${BASE}/api/merchants/listings/${listing.id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json", authorization: `Bearer ${created.token}` },
          body: JSON.stringify(body),
        }),
        { params: Promise.resolve({ id: String(listing.id) }) },
      );

    expect((await patch({ priceCents: 3900 })).status).toBe(200);
    expect((await patch({ visible: false })).status).toBe(200);

    const row = db()
      .prepare("SELECT price_cents, visible FROM store_listings WHERE id = ?")
      .get(listing.id) as { price_cents: number; visible: number };
    expect(row.price_cents).toBe(3900);
    expect(row.visible).toBe(0);
  });

  it("ignores a client-supplied store id on every merchant call", async () => {
    const created = await signup("Spoof Target", "spoof@example.com");
    const other = await signup("Spoof Source", "spoof-two@example.com");
    await pay(created.token);

    // Extra fields are not read: the token's own (unpaid) shop is what gets refused.
    const response = await catalogueRoute.POST(
      post(
        "/api/merchants/catalogue",
        { productId: 1, priceCents: 2500, storeId: created.store.id },
        other.token,
      ),
    );
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/licence/i);
    expect(merchants.getLicence(created.store.id).status).toBe("paid");
    expect(merchants.getLicence(other.store.id).status).toBe("unpaid");
  });

  it("keeps creator merch private to its owner and separates it from supplier dropshipping", async () => {
    const owner = await signup("Creator Merch", "creator-merch@example.com");
    const other = await signup("Other Creator", "other-creator@example.com");
    await pay(owner.token);
    await pay(other.token);

    const created = await merchRoute.POST(post("/api/merchants/products", {
      title: "Creator Logo Hoodie",
      subtitle: "A branded hoodie for the community.",
      description: "Original creator merch.",
      category: "Apparel",
      priceCents: 3499,
      costCents: 1200,
      inventory: 25,
      imageUrl: "https://images.example.com/creator-hoodie.jpg",
    }, owner.token));
    expect(created.status).toBe(201);
    const createdBody = (await created.json()) as { product: { id: number; listingId: number } };
    expect(createdBody.product.id).toBeGreaterThan(0);

    const product = db().prepare(
      "SELECT owner_store_id, supplier_id, inventory FROM products WHERE id = ?"
    ).get(createdBody.product.id) as { owner_store_id: number; supplier_id: number | null; inventory: number };
    expect(product.owner_store_id).toBe(owner.store.id);
    expect(product.supplier_id).toBeNull();
    expect(product.inventory).toBe(25);

    const otherAttempt = await catalogueRoute.POST(post("/api/merchants/catalogue", {
      productId: createdBody.product.id,
      priceCents: 4000,
    }, other.token));
    expect(otherAttempt.status).toBe(400);
    expect((await otherAttempt.json()).error).toMatch(/not available/i);

    const supplier = db().prepare(
      "INSERT INTO suppliers (name, slug, country) VALUES (?, ?, ?)"
    ).run("Demo Supplier", "demo-supplier-channel", "United Kingdom");
    const supplierProduct = db().prepare(
      "INSERT INTO products (slug, title, category, price_cents, cost_cents, supplier_id, inventory, status) VALUES (?, ?, ?, ?, ?, ?, ?, 'active')"
    ).run("demo-supplier-product-channel", "Supplier Sample Product", "Accessories", 1800, 700, Number(supplier.lastInsertRowid), 40);
    const dropshipListing = await catalogueRoute.POST(post("/api/merchants/catalogue", {
      productId: Number(supplierProduct.lastInsertRowid),
      priceCents: 2999,
    }, owner.token));
    expect(dropshipListing.status).toBe(201);

    const dashboardResponse = await meRoute.GET(get("/api/merchants/me", { authorization: `Bearer ${owner.token}` }));
    const dashboard = (await dashboardResponse.json()) as {
      listings: { productId: number; channel: string; supplierName: string | null }[];
      catalogue: { id: number }[];
    };
    const merchListing = dashboard.listings.find((item) => item.productId === createdBody.product.id);
    const dropshipItem = dashboard.listings.find((item) => item.productId === Number(supplierProduct.lastInsertRowid));
    expect(merchListing?.channel).toBe("merch");
    expect(dropshipItem?.channel).toBe("dropshipping");
    expect(dropshipItem?.supplierName).toBe("Demo Supplier");
    expect(dashboard.catalogue.some((item) => item.id === createdBody.product.id)).toBe(false);

    const merchShelf = await productsRoute.GET(get(`/api/products?store=${owner.store.slug}&channel=merch`));
    const merchProducts = (await merchShelf.json()) as { products: { id: number; channel: string }[] };
    expect(merchProducts.products.some((item) => item.id === createdBody.product.id && item.channel === "merch")).toBe(true);
    expect(merchProducts.products.some((item) => item.id === Number(supplierProduct.lastInsertRowid))).toBe(false);

    const dropshipShelf = await productsRoute.GET(get(`/api/products?store=${owner.store.slug}&channel=dropshipping`));
    const dropshipProducts = (await dropshipShelf.json()) as { products: { id: number; channel: string }[] };
    expect(dropshipProducts.products.some((item) => item.id === Number(supplierProduct.lastInsertRowid) && item.channel === "dropshipping")).toBe(true);
    expect(dropshipProducts.products.some((item) => item.id === createdBody.product.id)).toBe(false);
  });

  it("validates and refuses unsafe merch image URLs", async () => {
    const owner = await signup("Safe Merch", "safe-merch@example.com");
    await pay(owner.token);
    const response = await merchRoute.POST(post("/api/merchants/products", {
      title: "Unsafe Item",
      category: "Merch",
      priceCents: 2500,
      costCents: 0,
      inventory: 1,
      imageUrl: "javascript:alert(1)",
    }, owner.token));
    expect(response.status).toBe(400);
    expect((await response.json()).fieldErrors.imageUrl).toBeTruthy();
  });

});
