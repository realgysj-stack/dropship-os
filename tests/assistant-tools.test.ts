import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-tools-"));
process.env.DATABASE_PATH = path.join(tmpDir, "assistant-tools.db");

const { executeTool, TOOL_DEFINITIONS } = await import("@/lib/assistant-tools");
const { db } = await import("@/lib/db");
const stores = await import("@/lib/stores");
const { listProducts } = await import("@/lib/queries");

type Result = { ok: boolean; data?: any; error?: string; code?: string };

const asResult = (value: unknown) => value as Result;

const MASTER = stores.getMasterStore();
const NORTHLINE = stores.getStoreBySlug("northline-supply")!;
const NORTHLINE_LISTINGS = stores.listStoreListings(NORTHLINE.id);
const LISTED = NORTHLINE_LISTINGS[0];
const LISTED_SLUG = (db().prepare("SELECT slug FROM products WHERE id = ?").get(LISTED.productId) as { slug: string })
  .slug;
const UNLISTED_ID = (
  db()
    .prepare(
      "SELECT id FROM products WHERE status = 'active' AND id NOT IN (SELECT product_id FROM store_listings WHERE store_id = ?) LIMIT 1",
    )
    .get(NORTHLINE.id) as { id: number }
).id;
const UNLISTED_SLUG = (db().prepare("SELECT slug FROM products WHERE id = ?").get(UNLISTED_ID) as { slug: string }).slug;

let bulkProductId = 0;
let scarceProductId = 0;
let variantProductSlug = "";
let twoProductIds: [number, number] = [0, 0];

const tokens = {
  master: "tools-cart-master-0001",
  northline: "tools-cart-northline-01",
  clamp: "tools-cart-clamp-00001",
  scarce: "tools-cart-scarce-0001",
  discount: "tools-cart-discount-001",
  remove: "tools-cart-remove-0001",
  removeKeyed: "tools-cart-remove-keyed",
  readback: "tools-cart-readback-001",
  twoAdds: "tools-cart-two-adds-001",
};

/** Every key in a payload, so a leak like `costCents` or `supplierName` cannot hide. */
function allKeys(value: unknown, found: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const entry of value) allKeys(entry, found);
  } else if (value && typeof value === "object") {
    for (const [key, entry] of Object.entries(value)) {
      found.push(key);
      allKeys(entry, found);
    }
  }
  return found;
}

const SENSITIVE = /^(cost|costCents|supplier|supplierId|supplierName|supplierSku|margin|notes|address|email|customerName)$/i;

beforeAll(() => {
  const catalogue = listProducts();
  expect(catalogue.length).toBeGreaterThan(5);

  // A product with plenty of stock, so the per-line cap is what clamps the add.
  const bulk = db().prepare("SELECT id FROM products WHERE status = 'active' ORDER BY inventory DESC LIMIT 1").get() as {
    id: number;
  };
  bulkProductId = bulk.id;
  db().prepare("UPDATE products SET inventory = 60 WHERE id = ?").run(bulkProductId);

  // A product with almost no stock, so an update clamps to stock.
  const scarce = db()
    .prepare("SELECT id FROM products WHERE status = 'active' AND id != ? ORDER BY inventory DESC LIMIT 1")
    .get(bulkProductId) as { id: number };
  scarceProductId = scarce.id;
  db().prepare("UPDATE products SET inventory = 4 WHERE id = ?").run(scarceProductId);

  const withVariants = catalogue.find((product) => product.variants.length > 0);
  variantProductSlug = withVariants?.slug ?? catalogue[0].slug;

  const [first, second] = catalogue.slice(0, 2);
  twoProductIds = [first.id, second.id];
});

describe("tool definitions", () => {
  it("exports the full catalogue of eleven tools", () => {
    expect(TOOL_DEFINITIONS.map((tool) => tool.name).sort()).toEqual(
      [
        "add_to_cart",
        "apply_discount_code",
        "compare_products",
        "get_cart",
        "get_merchant_info",
        "get_policies",
        "get_product",
        "lookup_order",
        "remove_cart_item",
        "search_products",
        "update_cart_item_quantity",
      ].sort(),
    );
    for (const tool of TOOL_DEFINITIONS) {
      expect(tool.description.length).toBeGreaterThan(10);
      const params = tool.parameters as { type?: string; additionalProperties?: boolean };
      expect(params.type).toBe("object");
      expect(params.additionalProperties).toBe(false);
    }
  });

  it("never declares a price, stock, total or discount amount as an argument", () => {
    const forbidden = /^(price|priceCents|unitPrice|unitPriceCents|total|totalCents|stock|inventory|discount|discountAmount)$/i;
    for (const tool of TOOL_DEFINITIONS) {
      const params = tool.parameters as { properties?: Record<string, unknown> };
      for (const key of Object.keys(params.properties ?? {})) {
        expect(forbidden.test(key)).toBe(false);
      }
    }
  });
});

describe("argument validation", () => {
  it("rejects unknown keys, wrong types and missing required fields", async () => {
    const unknown = asResult(await executeTool("search_products", { query: "headphones", price: 100 }, {}));
    expect(unknown.ok).toBe(false);
    expect(unknown.code).toBe("invalid_arguments");
    expect(unknown.error).toContain("price");

    const wrongType = asResult(await executeTool("search_products", { query: 12 }, {}));
    expect(wrongType.code).toBe("invalid_arguments");

    const missing = asResult(await executeTool("get_product", {}, {}));
    expect(missing.code).toBe("invalid_arguments");
    expect(missing.error).toContain("slug");

    const smuggledPrice = asResult(await executeTool("add_to_cart", { productId: 1, qty: 1, priceCents: 1 }, {}));
    expect(smuggledPrice.code).toBe("invalid_arguments");
  });

  it("rejects bad ids, negative quantities, out-of-range limits and bad enums", async () => {
    const cases: [string, unknown][] = [
      ["add_to_cart", { productId: "abc", qty: 1 }],
      ["add_to_cart", { productId: -4, qty: 1 }],
      ["add_to_cart", { productId: 1, qty: 0 }],
      ["add_to_cart", { productId: 1, qty: 21 }],
      ["update_cart_item_quantity", { itemId: 1, qty: -1 }],
      ["update_cart_item_quantity", { itemId: 0, qty: 1 }],
      ["update_cart_item_quantity", { itemId: 1, qty: 21 }],
      ["remove_cart_item", { itemId: "first" }],
      ["compare_products", { productIds: "1" }],
      ["compare_products", { productIds: "1,1" }],
      ["search_products", { query: "x", limit: 40 }],
      ["search_products", { query: "x", sort: "cheapest" }],
      ["search_products", { query: "" }],
      ["get_policies", { slug: "coupon" }],
      ["lookup_order", { number: "12345", email: "a@b.co" }],
    ];
    for (const [name, args] of cases) {
      const result = asResult(await executeTool(name, args, {}));
      expect(result.ok, `${name} ${JSON.stringify(args)}`).toBe(false);
      expect(result.code).toBe("invalid_arguments");
    }
  });

  it("rejects non-object arguments and unknown tools without throwing", async () => {
    for (const args of [null, [], "query=headphones", 42]) {
      const result = asResult(await executeTool("search_products", args, {}));
      expect(result.ok).toBe(false);
      expect(result.code).toBe("invalid_arguments");
    }
    const unknown = asResult(await executeTool("delete_everything", {}, {}));
    expect(unknown.ok).toBe(false);
    expect(unknown.code).toBe("unknown_tool");
  });
});

describe("catalogue reads", () => {
  it("returns only real, within-budget products", async () => {
    const result = asResult(
      await executeTool("search_products", { query: "the", maxPriceCents: 10000, limit: 12 }, {}),
    );
    expect(result.ok).toBe(true);
    const products = result.data.products as { id: number; priceCents: number }[];
    expect(products.length).toBeGreaterThan(0);
    const catalogueIds = new Set(listProducts().map((product) => product.id));
    for (const product of products) {
      expect(product.priceCents).toBeLessThanOrEqual(10000);
      expect(catalogueIds.has(product.id)).toBe(true);
    }
  });

  it("ranks keyword matches and drops a budget it cannot meet", async () => {
    const matched = asResult(await executeTool("search_products", { query: "headphones" }, {}));
    expect(matched.ok).toBe(true);
    const titles = (matched.data.products as { title: string }[]).map((product) => product.title.toLowerCase());
    expect(titles.some((title) => title.includes("headphone"))).toBe(true);

    const tooCheap = asResult(await executeTool("search_products", { query: "headphones", maxPriceCents: 100 }, {}));
    expect(tooCheap.ok).toBe(true);
    expect((tooCheap.data.products as unknown[]).length).toBe(0);
  });

  it("never leaks cost, supplier, margin or notes from a product read", async () => {
    const result = asResult(await executeTool("get_product", { slug: variantProductSlug }, {}));
    expect(result.ok).toBe(true);
    const keys = allKeys(result.data);
    for (const key of keys) expect(SENSITIVE.test(key), key).toBe(false);
    expect(JSON.stringify(result.data)).not.toContain("supplier");
    expect((result.data.product.variants as unknown[]).length).toBeGreaterThan(0);
  });

  it("prices a store's product from its own listing and refuses an unlisted product", async () => {
    const master = asResult(await executeTool("get_product", { slug: LISTED_SLUG }, {}));
    expect(master.ok).toBe(true);
    const masterPrice = master.data.product.priceCents as number;

    const merchant = asResult(await executeTool("get_product", { slug: LISTED_SLUG }, { storeSlug: NORTHLINE.slug }));
    expect(merchant.ok).toBe(true);
    expect(merchant.data.product.priceCents).toBe(LISTED.price);
    expect(merchant.data.product.priceCents).not.toBe(masterPrice);

    const refused = asResult(await executeTool("get_product", { slug: UNLISTED_SLUG }, { storeSlug: NORTHLINE.slug }));
    expect(refused.ok).toBe(false);
    expect(refused.code).toBe("not_found");

    const missing = asResult(await executeTool("get_product", { slug: "not-a-real-product" }, {}));
    expect(missing.code).toBe("not_found");
  });

  it("searches only the store's own catalogue", async () => {
    const result = asResult(
      await executeTool("search_products", { query: "the", limit: 12 }, { storeSlug: NORTHLINE.slug }),
    );
    expect(result.ok).toBe(true);
    const listed = new Set(NORTHLINE_LISTINGS.map((listing) => listing.productId));
    const products = result.data.products as { id: number }[];
    expect(products.length).toBeGreaterThan(0);
    for (const product of products) expect(listed.has(product.id)).toBe(true);
  });

  it("compares two products with real arithmetic and refuses cross-store ids", async () => {
    const [firstId, secondId] = twoProductIds;
    const result = asResult(await executeTool("compare_products", { productIds: `${firstId}, ${secondId}` }, {}));
    expect(result.ok).toBe(true);
    const products = result.data.products as { id: number; priceCents: number }[];
    const cheaper = products.reduce((low, entry) => (entry.priceCents < low.priceCents ? entry : low));
    expect(result.data.cheaperProductId).toBe(cheaper.id);
    expect(result.data.priceDeltaCents).toBe(Math.abs(products[0].priceCents - products[1].priceCents));

    const crossStore = asResult(
      await executeTool("compare_products", { productIds: `${LISTED.productId},${UNLISTED_ID}` }, { storeSlug: NORTHLINE.slug }),
    );
    expect(crossStore.ok).toBe(false);
    expect(crossStore.code).toBe("not_found");
  });
});

describe("cart reads and writes", () => {
  it("says there is no cart when the session has no token", async () => {
    const result = asResult(await executeTool("get_cart", {}, {}));
    expect(result.ok).toBe(false);
    expect(result.code).toBe("cart_unavailable");
    expect(result.error).toMatch(/no cart/i);
  });

  it("prices an add from the store's listing and ignores any caller price", async () => {
    const smuggled = asResult(
      await executeTool(
        "add_to_cart",
        { productId: LISTED.productId, qty: 1, priceCents: 1 },
        { cartToken: tokens.northline, storeSlug: NORTHLINE.slug },
      ),
    );
    expect(smuggled.code).toBe("invalid_arguments");

    const result = asResult(
      await executeTool(
        "add_to_cart",
        { productId: LISTED.productId, qty: 1 },
        { cartToken: tokens.northline, storeSlug: NORTHLINE.slug },
      ),
    );
    expect(result.ok).toBe(true);
    expect(result.data.cart.lines[0].unitPriceCents).toBe(LISTED.price);
    expect(result.data.cart.lines[0].unitPriceCents).not.toBe(
      (db().prepare("SELECT price_cents FROM products WHERE id = ?").get(LISTED.productId) as { price_cents: number })
        .price_cents,
    );
  });

  it("reports the backend's own reason when an add is refused", async () => {
    const result = asResult(
      await executeTool(
        "add_to_cart",
        { productId: UNLISTED_ID, qty: 1 },
        { cartToken: tokens.northline, storeSlug: NORTHLINE.slug },
      ),
    );
    expect(result.ok).toBe(false);
    expect(result.code).toBe("backend_rejected");
    expect(result.error).toBe("That product isn't sold in this store.");
  });

  it("returns the cart read back from the database, not the intended one", async () => {
    const result = asResult(
      await executeTool("add_to_cart", { productId: bulkProductId, qty: 2 }, { cartToken: tokens.readback }),
    );
    expect(result.ok).toBe(true);
    const line = result.data.cart.lines[0];
    const stored = db().prepare("SELECT qty, unit_price_cents FROM cart_items WHERE id = ?").get(line.id) as {
      qty: number;
      unit_price_cents: number;
    };
    expect(line.qty).toBe(stored.qty);
    expect(line.unitPriceCents).toBe(stored.unit_price_cents);

    const reread = asResult(await executeTool("get_cart", {}, { cartToken: tokens.readback }));
    expect(reread.ok).toBe(true);
    expect(reread.data.cart.lines).toEqual(result.data.cart.lines);
    expect(reread.data.cart.totalCents).toBe(result.data.cart.totalCents);
  });

  it("reports the per-line cap the backend applied on add", async () => {
    const first = asResult(
      await executeTool("add_to_cart", { productId: bulkProductId, qty: 15 }, { cartToken: tokens.clamp }),
    );
    expect(first.ok).toBe(true);
    const second = asResult(
      await executeTool("add_to_cart", { productId: bulkProductId, qty: 10 }, { cartToken: tokens.clamp }),
    );
    expect(second.ok).toBe(true);
    expect(second.data.appliedQty).toBe(20);
    expect(second.data.clamped).toEqual({ requested: 25, applied: 20 });
  });

  it("reports a stock clamp on a quantity update and refuses zero as a deletion", async () => {
    const added = asResult(
      await executeTool("add_to_cart", { productId: scarceProductId, qty: 2 }, { cartToken: tokens.scarce }),
    );
    expect(added.ok).toBe(true);
    const itemId = added.data.cart.lines[0].id as number;

    const clamped = asResult(
      await executeTool(
        "update_cart_item_quantity",
        { itemId, qty: 10 },
        { cartToken: tokens.scarce },
      ),
    );
    expect(clamped.ok).toBe(true);
    expect(clamped.data.appliedQty).toBe(4);
    expect(clamped.data.clamped).toEqual({ requested: 10, applied: 4 });

    // Zero is a deletion, and deletion is only confirmed through remove_cart_item, so this tool
    // refuses it instead of silently dropping the line.
    const cleared = asResult(
      await executeTool("update_cart_item_quantity", { itemId, qty: 0 }, { cartToken: tokens.scarce }),
    );
    expect(cleared.ok).toBe(false);
    expect(cleared.code).toBe("invalid_arguments");
    expect(cleared.error).toContain("remove_cart_item");

    const survived = asResult(await executeTool("get_cart", {}, { cartToken: tokens.scarce }));
    expect(survived.ok).toBe(true);
    expect(survived.data.cart.lines.length).toBe(1);

    const removed = asResult(await executeTool("remove_cart_item", { itemId }, { cartToken: tokens.scarce }));
    expect(removed.ok).toBe(true);
    expect(removed.data.removed).toBe(true);
    expect(removed.data.cart.lines.length).toBe(0);
  });

  it("removes a line once and stays honest on a retry", async () => {
    const added = asResult(
      await executeTool("add_to_cart", { productId: bulkProductId, qty: 1 }, { cartToken: tokens.remove }),
    );
    expect(added.ok).toBe(true);
    const itemId = added.data.cart.lines[0].id as number;

    const first = asResult(await executeTool("remove_cart_item", { itemId }, { cartToken: tokens.remove }));
    expect(first.ok).toBe(true);
    expect(first.data.removed).toBe(true);
    expect(first.data.cart.lines.length).toBe(0);

    const again = asResult(await executeTool("remove_cart_item", { itemId }, { cartToken: tokens.remove }));
    expect(again.ok).toBe(true);
    expect(again.data.removed).toBe(false);
    expect(again.data.alreadyGone).toBe(true);
  });

  it("replays a keyed removal instead of acting twice", async () => {
    const added = asResult(
      await executeTool("add_to_cart", { productId: bulkProductId, qty: 1 }, { cartToken: tokens.removeKeyed }),
    );
    expect(added.ok).toBe(true);
    const itemId = added.data.cart.lines[0].id as number;
    const context = {
      cartToken: tokens.removeKeyed,
      conversationId: "conversation-abc",
      idempotencyKey: "remove-key-1",
    };

    const first = asResult(await executeTool("remove_cart_item", { itemId }, context));
    expect(first.ok).toBe(true);
    expect(first.data.removed).toBe(true);

    const replay = asResult(await executeTool("remove_cart_item", { itemId }, context));
    expect(replay).toEqual(first);

    const fresh = asResult(
      await executeTool("add_to_cart", { productId: bulkProductId, qty: 1 }, { cartToken: tokens.removeKeyed }),
    );
    // The replay never touched the cart a second time, so the new add produced a new line.
    expect(fresh.ok).toBe(true);
    expect(fresh.data.cart.lines.length).toBe(1);
  });

  it("does not replay one add as the answer to a different add in the same turn", async () => {
    // One turn can contain two adds with the same conversation and turn key. The key includes the
    // arguments, so the second add is a real write instead of a replay of the first.
    const context = {
      cartToken: tokens.twoAdds,
      conversationId: "conversation-two-adds",
      idempotencyKey: "turn-shared-key",
    };

    const first = asResult(await executeTool("add_to_cart", { productId: twoProductIds[0], qty: 1 }, context));
    expect(first.ok).toBe(true);
    const second = asResult(await executeTool("add_to_cart", { productId: twoProductIds[1], qty: 1 }, context));
    expect(second.ok).toBe(true);

    const cart = asResult(await executeTool("get_cart", {}, { cartToken: tokens.twoAdds }));
    const ids = cart.data.cart.lines.map((line: { productId: number }) => line.productId);
    expect(ids).toContain(twoProductIds[0]);
    expect(ids).toContain(twoProductIds[1]);
  });
});

describe("discounts", () => {
  it("never reports a rejected code as success", async () => {
    const added = asResult(
      await executeTool("add_to_cart", { productId: bulkProductId, qty: 1 }, { cartToken: tokens.discount }),
    );
    expect(added.ok).toBe(true);

    const rejected = asResult(
      await executeTool("apply_discount_code", { code: "NOPE" }, { cartToken: tokens.discount }),
    );
    expect(rejected.ok).toBe(false);
    expect(rejected.code).toBe("discount_rejected");
    expect(rejected.error).toBe("That code isn't valid.");
  });

  it("returns the applied code the store confirmed, and clears on empty", async () => {
    const applied = asResult(
      await executeTool("apply_discount_code", { code: "WELCOME10" }, { cartToken: tokens.discount }),
    );
    expect(applied.ok).toBe(true);
    expect(applied.data.cart.discountCode).toBe("WELCOME10");
    expect(applied.data.cart.discountCents).toBeGreaterThan(0);

    const cleared = asResult(
      await executeTool("apply_discount_code", { code: "" }, { cartToken: tokens.discount }),
    );
    expect(cleared.ok).toBe(true);
    expect(cleared.data.cart.discountCode).toBeNull();
  });
});

describe("policies and merchant facts", () => {
  it("reads a published policy through the existing policy API", async () => {
    const result = asResult(await executeTool("get_policies", { slug: "shipping" }, {}));
    expect(result.ok).toBe(true);
    expect(result.data.title).toBe("Shipping");
    expect(typeof result.data.updatedAt).toBe("string");
    const sections = result.data.sections as { heading: string; body: string }[];
    expect(sections.length).toBeGreaterThan(0);
    for (const section of sections) expect(section.body.length).toBeGreaterThan(0);
  });

  it("answers merchant questions only from verified facts", async () => {
    const result = asResult(await executeTool("get_merchant_info", { topic: "fees" }, {}));
    if (!result.ok) expect(result.code).toBe("unavailable");
    else expect(result.data.topic).toBe("fees");
  });
});

describe("order lookup", () => {
  const orderNumber = "NW-77001";
  const orderEmail = "ada@example.com";

  beforeAll(() => {
    const info = db()
      .prepare(
        `INSERT INTO orders (number, email, customer_name, status, subtotal_cents, shipping_cents,
           discount_cents, tax_cents, total_cents, cost_cents, shipping_address, tracking_number, carrier, notes, created_at)
         VALUES (?, ?, ?, 'shipped', 18900, 695, 0, 1512, 21107, 7300, ?, 'TRACK-99001', 'DHL Express', 'internal note', datetime('now', '-3 days'))`,
      )
      .run(
        orderNumber,
        orderEmail,
        "Ada Lovelace",
        JSON.stringify({ line1: "12 Secret Lane", city: "London", postal: "E1 6AN", country: "GB" }),
      );
    db()
      .prepare(
        `INSERT INTO order_items (order_id, product_id, title, variant, image, qty, unit_price_cents, cost_cents, fulfillment_status)
         VALUES (?, ?, 'Aurora ANC Headphones', 'Midnight', '', 1, 18900, 7300, 'fulfilled')`,
      )
      .run(Number(info.lastInsertRowid), LISTED.productId);
  });

  it("returns status, dates, totals, item titles and tracking only", async () => {
    const result = asResult(
      await executeTool("lookup_order", { number: orderNumber, email: orderEmail }, {}),
    );
    expect(result.ok).toBe(true);
    expect(result.data.status).toBe("shipped");
    expect(result.data.totals.totalCents).toBe(21107);
    expect(result.data.items[0].title).toBe("Aurora ANC Headphones");
    expect(result.data.tracking.number).toBe("TRACK-99001");

    for (const key of allKeys(result.data)) expect(SENSITIVE.test(key), key).toBe(false);
    const serialised = JSON.stringify(result.data);
    expect(serialised).not.toContain("Secret Lane");
    expect(serialised).not.toContain("Ada Lovelace");
    expect(serialised).not.toContain(orderEmail);
    expect(serialised).not.toContain("7300");
  });

  it("gives an identical answer for a wrong email and a missing order", async () => {
    const wrongEmail = asResult(
      await executeTool("lookup_order", { number: orderNumber, email: "someone@else.com" }, {}),
    );
    const missingOrder = asResult(
      await executeTool("lookup_order", { number: "NW-99999", email: orderEmail }, {}),
    );
    expect(wrongEmail.ok).toBe(false);
    expect(wrongEmail.code).toBe("order_not_found");
    expect(missingOrder).toEqual(wrongEmail);
  });
});

describe("robustness", () => {
  it("never throws on garbage input for any tool", async () => {
    const garbage: unknown[] = [null, undefined, [], "string", 0, { a: 1 }, { query: { nested: true } }, { qty: -1 }];
    for (const definition of TOOL_DEFINITIONS) {
      for (const args of garbage) {
        const result = asResult(await executeTool(definition.name, args, {}));
        expect(typeof result.ok).toBe("boolean");
        if (!result.ok) expect(typeof result.code).toBe("string");
      }
    }
    const noContext = asResult(await executeTool("get_cart", {}, undefined as never));
    expect(noContext.ok).toBe(false);
    expect(noContext.code).toBe("cart_unavailable");
  });
});
