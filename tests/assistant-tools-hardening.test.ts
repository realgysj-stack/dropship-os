import { beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-tools-hardening-"));
process.env.DATABASE_PATH = path.join(tmpDir, "assistant-tools-hardening.db");

const { executeTool } = await import("@/lib/assistant-tools");
const { db } = await import("@/lib/db");
const stores = await import("@/lib/stores");

type Result = { ok: boolean; data?: any; error?: string; code?: string };

const asResult = (value: unknown) => value as Result;

const MASTER = stores.getMasterStore();
const NORTHLINE = stores.getStoreBySlug("northline-supply")!;
const NORTHLINE_LISTINGS = stores.listStoreListings(NORTHLINE.id);
const LISTED = NORTHLINE_LISTINGS[0];

const tokens = {
  zero: "hardening-cart-zero-0001",
  owner: "hardening-cart-owner-001",
};

/** Every key in a payload, so a leak like `email` or `address` cannot hide. */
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

/**
 * Render captured console arguments the way a log aggregator would see them, including an Error's
 * message and stack (both non-enumerable, so plain JSON.stringify would hide a leak).
 */
function loggedText(calls: unknown[][]): string {
  return calls
    .map((call) =>
      JSON.stringify(call, (_key, value) => {
        if (value instanceof Error) {
          return { name: value.name, message: value.message, stack: value.stack };
        }
        return value;
      }),
    )
    .join("\n");
}

beforeAll(() => {
  expect(NORTHLINE.status).toBe("active");
  expect(NORTHLINE.id).not.toBe(MASTER.id);
  expect(LISTED).toBeTruthy();
});

describe("update_cart_item_quantity refuses zero", () => {
  it("neither removes the line nor reports success, and names the confirmed route", async () => {
    const added = asResult(
      await executeTool("add_to_cart", { productId: LISTED.productId, qty: 2 }, { cartToken: tokens.zero }),
    );
    expect(added.ok).toBe(true);
    const itemId = added.data.cart.lines[0].id as number;

    const zeroed = asResult(
      await executeTool("update_cart_item_quantity", { itemId, qty: 0 }, { cartToken: tokens.zero }),
    );
    // A deletion must never be reported as a successful quantity change.
    expect(zeroed.ok).toBe(false);
    expect(zeroed.code).toBe("invalid_arguments");
    expect(typeof zeroed.error).toBe("string");
    expect(zeroed.error).toContain("remove_cart_item");
    expect(zeroed.data).toBeUndefined();

    // The line is still there, with the quantity it had before.
    const survived = asResult(await executeTool("get_cart", {}, { cartToken: tokens.zero }));
    expect(survived.ok).toBe(true);
    expect(survived.data.cart.lines.length).toBe(1);
    expect(survived.data.cart.lines[0].id).toBe(itemId);
    expect(survived.data.cart.lines[0].qty).toBe(2);

    // The confirmed destructive path still does the removal.
    const removed = asResult(await executeTool("remove_cart_item", { itemId }, { cartToken: tokens.zero }));
    expect(removed.ok).toBe(true);
    expect(removed.data.removed).toBe(true);
    expect(removed.data.cart.lines.length).toBe(0);
  });

  it("keeps a positive quantity working, including the stock clamp and read-back", async () => {
    const added = asResult(
      await executeTool("add_to_cart", { productId: LISTED.productId, qty: 1 }, { cartToken: tokens.owner }),
    );
    expect(added.ok).toBe(true);
    const itemId = added.data.cart.lines[0].id as number;

    const updated = asResult(
      await executeTool("update_cart_item_quantity", { itemId, qty: 3 }, { cartToken: tokens.owner }),
    );
    expect(updated.ok).toBe(true);
    expect(updated.data.removed).toBe(false);
    // Whatever the store applied is read back from the database, never the intended state.
    const readBack = asResult(await executeTool("get_cart", {}, { cartToken: tokens.owner }));
    expect(readBack.ok).toBe(true);
    expect(updated.data.appliedQty).toBe(readBack.data.cart.lines[0].qty);
  });

  it("still rejects unknown keys and non-integer quantities", async () => {
    const added = asResult(
      await executeTool("add_to_cart", { productId: LISTED.productId, qty: 1 }, { cartToken: tokens.owner }),
    );
    expect(added.ok).toBe(true);
    const itemId = added.data.cart.lines[0].id as number;

    const extraKey = asResult(
      await executeTool(
        "update_cart_item_quantity",
        { itemId, qty: 2, price: 1 },
        { cartToken: tokens.owner },
      ),
    );
    expect(extraKey.ok).toBe(false);
    expect(extraKey.code).toBe("invalid_arguments");

    const fractional = asResult(
      await executeTool("update_cart_item_quantity", { itemId, qty: 1.5 }, { cartToken: tokens.owner }),
    );
    expect(fractional.ok).toBe(false);
    expect(fractional.code).toBe("invalid_arguments");

    const negative = asResult(
      await executeTool("update_cart_item_quantity", { itemId, qty: -1 }, { cartToken: tokens.owner }),
    );
    expect(negative.ok).toBe(false);
    expect(negative.code).toBe("invalid_arguments");
  });
});

describe("lookup_order is store-scoped", () => {
  const crossNumber = "NW-88001";
  const crossEmail = "grace@example.com";
  const ownNumber = "NW-88002";
  const ownEmail = "linus@example.com";

  beforeAll(() => {
    const insert = db().prepare(
      `INSERT INTO orders (number, email, customer_name, status, subtotal_cents, shipping_cents,
         discount_cents, tax_cents, total_cents, cost_cents, shipping_address, tracking_number, carrier,
         notes, created_at, store_id)
       VALUES (?, ?, ?, 'shipped', 12900, 495, 0, 1032, 14427, 5100, ?, ?, 'DHL Express', 'internal note',
         datetime('now', '-2 days'), ?)`,
    );

    // Placed in the merchant store, so only that storefront may read it.
    insert.run(
      crossNumber,
      crossEmail,
      "Grace Hopper",
      JSON.stringify({ line1: "9 Private Road", city: "London", postal: "E2 7AA", country: "GB" }),
      "TRACK-88101",
      NORTHLINE.id,
    );
    // Placed in the master store, which is where an unscoped read would also land.
    insert.run(
      ownNumber,
      ownEmail,
      "Linus Torvalds",
      JSON.stringify({ line1: "4 Kernel Way", city: "London", postal: "E3 8BB", country: "GB" }),
      "TRACK-88102",
      MASTER.id,
    );
  });

  it("gives another store the same not-found answer as a wrong email", async () => {
    // Store B (the master store) must not read store A's order even with the right number and email.
    const fromOtherStore = asResult(
      await executeTool("lookup_order", { number: crossNumber, email: crossEmail }, { storeSlug: MASTER.slug }),
    );
    expect(fromOtherStore.ok).toBe(false);
    expect(fromOtherStore.code).toBe("order_not_found");

    const wrongEmail = asResult(
      await executeTool("lookup_order", { number: crossNumber, email: "someone@else.com" }, { storeSlug: NORTHLINE.slug }),
    );
    const missingOrder = asResult(
      await executeTool("lookup_order", { number: "NW-99999", email: crossEmail }, { storeSlug: NORTHLINE.slug }),
    );

    // Anti-enumeration: all three failures are indistinguishable.
    expect(wrongEmail).toEqual(fromOtherStore);
    expect(missingOrder).toEqual(fromOtherStore);
    expect(JSON.stringify(fromOtherStore)).not.toContain("Grace");
    expect(JSON.stringify(fromOtherStore)).not.toContain(crossEmail);
  });

  it("still answers the owning store with status, dates and tracking only", async () => {
    const owned = asResult(
      await executeTool("lookup_order", { number: crossNumber, email: crossEmail }, { storeSlug: NORTHLINE.slug }),
    );
    expect(owned.ok).toBe(true);
    expect(owned.data.status).toBe("shipped");
    expect(owned.data.tracking.number).toBe("TRACK-88101");
    expect(owned.data.totals.totalCents).toBe(14427);

    for (const key of allKeys(owned.data)) expect(SENSITIVE.test(key), key).toBe(false);
    const serialised = JSON.stringify(owned.data);
    expect(serialised).not.toContain("Private Road");
    expect(serialised).not.toContain("Grace Hopper");
    expect(serialised).not.toContain(crossEmail);
    expect(serialised).not.toContain("5100");
  });

  it("keeps a master-store order readable from the master storefront", async () => {
    const owned = asResult(
      await executeTool("lookup_order", { number: ownNumber, email: ownEmail }, { storeSlug: MASTER.slug }),
    );
    expect(owned.ok).toBe(true);
    expect(owned.data.status).toBe("shipped");
    expect(owned.data.tracking.number).toBe("TRACK-88102");

    const fromMerchant = asResult(
      await executeTool("lookup_order", { number: ownNumber, email: ownEmail }, { storeSlug: NORTHLINE.slug }),
    );
    expect(fromMerchant.ok).toBe(false);
    expect(fromMerchant.code).toBe("order_not_found");
  });
});

describe("tool execution logging", () => {
  it("logs no error message or SQL, only a safe identity", async () => {
    const leakyMessage = 'SQLITE_ERROR: near "SELECT": syntax error while running SELECT store_id FROM orders';
    const context = {};
    // Reading this property is what makes the tool throw; the value is never used.
    Object.defineProperty(context, "cartToken", {
      get() {
        const error = new Error(leakyMessage);
        error.name = "SqliteError";
        throw error;
      },
    });

    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const result = asResult(
        await executeTool("add_to_cart", { productId: LISTED.productId, qty: 1 }, context),
      );
      expect(result.ok).toBe(false);
      expect(result.code).toBe("internal_error");
      expect(result.error).not.toContain("SQLITE");

      expect(spy).toHaveBeenCalled();
      const logged = loggedText(spy.mock.calls as unknown[][]);
      expect(logged).not.toContain("SQLITE");
      expect(logged).not.toContain("SELECT");
      expect(logged).not.toContain("syntax error");
      expect(logged).not.toContain(leakyMessage);
      expect(logged).not.toContain("store_id");
      // The raw error object itself is never handed to the logger.
      for (const call of spy.mock.calls) {
        expect(call[1] && typeof call[1] === "object" ? "error" in (call[1] as object) : false).toBe(false);
        expect(call[1]).not.toBeInstanceOf(Error);
      }
      // The safe identity that is allowed to stay.
      expect(logged).toContain("add_to_cart");
      expect(logged).toContain("SqliteError");
    } finally {
      spy.mockRestore();
    }
  });

  it("logs unknown for a thrown value that is not an error", async () => {
    const context = {};
    Object.defineProperty(context, "cartToken", {
      get() {
        throw "SELECT * FROM cart_items";
      },
    });

    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const result = asResult(
        await executeTool("add_to_cart", { productId: LISTED.productId, qty: 1 }, context),
      );
      expect(result.code).toBe("internal_error");
      const logged = loggedText(spy.mock.calls as unknown[][]);
      expect(logged).not.toContain("SELECT");
      expect(logged).not.toContain("cart_items");
      expect(logged).toContain("unknown");
    } finally {
      spy.mockRestore();
    }
  });
});
