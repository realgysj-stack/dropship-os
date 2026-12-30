import { transaction } from "@/lib/db";
import { getSettings } from "@/lib/queries";
import { evaluateDiscount, totalsFor } from "@/lib/pricing";
import { isSupportedCountry } from "@/lib/countries";
import {
  apiError,
  buildCart,
  cartScopeForToken,
  json,
  preflightResponse,
  readCartToken,
  readCartDiscount,
  readJsonBody,
  readStoreSlug,
  writeCartDiscount,
  OrderError,
} from "@/lib/api";
import { getListing, resolveNamedStore, storeCode } from "@/lib/stores";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export async function POST(request: Request) {
  const token = readCartToken(request);
  if (!token) return apiError("An X-Cart-Token header is required.", 400);

  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;

  const rawCustomer = parsed.body.customer;
  if (!rawCustomer || typeof rawCustomer !== "object" || Array.isArray(rawCustomer)) {
    return apiError("Check the highlighted fields.", 400, { customer: "Enter your delivery details." });
  }
  const customer = rawCustomer as Record<string, unknown>;
  const get = (key: string) => {
    const value = customer[key];
    return typeof value === "string" ? value.trim() : "";
  };

  const fullName = get("name");
  const email = get("email");
  const line1 = get("line1");
  const city = get("city");
  const region = get("region");
  const postal = get("postal");
  const country = get("country");
  const notes = get("notes").slice(0, 500);

  const fieldErrors: Record<string, string> = {};
  // Lengths are checked as well as shapes: an oversized field would otherwise be stored and
  // echoed back on every order view.
  if (fullName.length < 2) fieldErrors.name = "Enter your full name.";
  else if (fullName.length > 120) fieldErrors.name = "Use 120 characters or fewer.";
  if (!EMAIL_RE.test(email)) fieldErrors.email = "Enter a valid email address.";
  else if (email.length > 254) fieldErrors.email = "Use 254 characters or fewer.";
  if (line1.length < 3) fieldErrors.line1 = "Enter your street address.";
  else if (line1.length > 200) fieldErrors.line1 = "Use 200 characters or fewer.";
  if (city.length < 2) fieldErrors.city = "Enter your city.";
  else if (city.length > 100) fieldErrors.city = "Use 100 characters or fewer.";
  if (region.length > 100) fieldErrors.region = "Use 100 characters or fewer.";
  if (postal.length < 3) fieldErrors.postal = "Enter your postal code.";
  else if (postal.length > 20) fieldErrors.postal = "Use 20 characters or fewer.";
  if (!country || !isSupportedCountry(country)) fieldErrors.country = "Select a country we ship to.";
  if (Object.keys(fieldErrors).length) return apiError("Check the highlighted fields.", 400, fieldErrors);

  try {
    // The store is resolved server-side from the storefront that sent the request. It is
    // never read from the body, so an order cannot be attributed to a store the shopper
    // was not actually buying from. An order belongs to the shop it was placed in, so a
    // request that names no shop is refused rather than filled from a default one.
    const store = resolveNamedStore(readStoreSlug(request));
    if (!store) return apiError("That shop does not exist.", 404);
    if (!store.isMaster && store.status !== "active") {
      return apiError("This store is not currently selling.", 404);
    }
    const scope = cartScopeForToken(token, store.id);
    if (scope.crossStore) return apiError("This cart belongs to another store.", 409);
    const cartId = scope.cartId;
    if (cartId === null) return apiError("Your cart is empty.", 409);

    const settings = getSettings();
    const discountCode = readCartDiscount(cartId);

    let orderNumber = "";
    let orderTotal = 0;

    try {
      transaction((database) => {
        // Everything below reads fresh rows inside the transaction: a concurrent submit cannot
        // double-order the same cart, and prices are always the current catalogue prices.
        const rows = database
          .prepare(
            `SELECT ci.id, ci.product_id, ci.variant_id, ci.qty, ci.unit_price_cents,
                    p.price_cents, p.cost_cents, p.supplier_id, p.title AS product_title,
                    p.hero_image, p.status, p.inventory AS product_inventory,
                    v.name AS variant_name, v.inventory AS variant_inventory, v.price_delta_cents
             FROM cart_items ci
             JOIN products p ON p.id = ci.product_id
             LEFT JOIN variants v ON v.id = ci.variant_id
             WHERE ci.cart_id = ? ORDER BY ci.id`,
          )
          .all(cartId) as {
          id: number;
          product_id: number;
          variant_id: number | null;
          qty: number;
          unit_price_cents: number;
          price_cents: number;
          cost_cents: number;
          supplier_id: number | null;
          product_title: string;
          hero_image: string;
          status: string;
          product_inventory: number;
          variant_name: string | null;
          variant_inventory: number | null;
          price_delta_cents: number | null;
        }[];
        if (!rows.length) throw new OrderError("Your cart is empty.");

        // Every line must still be sold by this store. The master store sells the whole
        // catalogue directly; a merchant sells only what it has listed.
        const listingFor = new Map<number, { id: number; price: number } | null>();
        for (const row of rows) {
          if (store.isMaster) {
            listingFor.set(row.product_id, null);
            continue;
          }
          const listing = getListing(store.id, row.product_id);
          if (!listing || !listing.visible) {
            throw new OrderError(`${row.product_title} is no longer sold in this store.`);
          }
          listingFor.set(row.product_id, { id: listing.id, price: listing.price });
        }

        const lines = rows.map((row) => {
          // The store that sells the item owns its price. A cart created elsewhere can carry the
          // master catalogue price, so on a merchant storefront the listing price is authoritative:
          // trusting the stored line price would let that cart underpay this merchant.
          const listing = listingFor.get(row.product_id) ?? null;
          const storePrice =
            (listing ? listing.price : row.price_cents) + (row.price_delta_cents ?? 0);
          return {
            id: row.id,
            productId: row.product_id,
            variantId: row.variant_id,
            variantName: row.variant_name ?? "",
            title: row.product_title,
            image: row.hero_image,
            qty: row.qty,
            // The master store has no listing, so its cart price is the approved price unless missing.
            unitPrice:
              listing == null && Number.isInteger(row.unit_price_cents) && row.unit_price_cents > 0
                ? row.unit_price_cents
                : storePrice,
            cost: row.cost_cents,
            supplierId: row.supplier_id,
            inventory:
              row.variant_inventory == null
                ? row.product_inventory
                : Math.min(row.product_inventory, row.variant_inventory),
            active: row.status === "active",
          };
        });

        for (const line of lines) {
          if (!Number.isInteger(line.qty) || line.qty <= 0) {
            throw new OrderError("Your cart has an item with no quantity. Please update your cart.");
          }
          if (!line.active) throw new OrderError(`${line.title} is no longer available.`);
          if (line.qty > line.inventory) {
            throw new OrderError(`${line.title} only has ${Math.max(0, line.inventory)} left in stock.`);
          }
        }

        const subtotal = lines.reduce((sum, line) => sum + line.unitPrice * line.qty, 0);
        // Re-validate against the shop that is actually selling: a code from another
        // storefront is unknown here and is refused rather than silently ignored.
        const applied = evaluateDiscount(discountCode, subtotal, store.id);
        // A code that expired or ran out between cart and checkout must not silently raise the price.
        if (discountCode && applied.message) throw new OrderError(applied.message);
        const money = totalsFor(subtotal, applied, store.id);

        const maxRow = database.prepare("SELECT MAX(CAST(SUBSTR(number, 4) AS INTEGER)) AS n FROM orders").get() as {
          n: number | null;
        };
        orderNumber = `NW-${Math.max(10500, (maxRow?.n ?? 10419) + 1)}`;
        orderTotal = money.total;

        const address = JSON.stringify({ line1, city, region, postal, country });
        const orderInfo = database
          .prepare(
            `INSERT INTO orders (number, email, customer_name, status, payment_status, subtotal_cents, shipping_cents,
              discount_cents, tax_cents, total_cents, cost_cents, currency, shipping_address, discount_code, notes, store_id)
             VALUES (?, ?, ?, 'processing', 'paid', ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`,
          )
          .run(
            orderNumber,
            email,
            fullName,
            subtotal,
            money.shipping,
            money.discount,
            money.tax,
            money.total,
            settings.currency,
            address,
            applied.code,
            notes,
            store.id,
          );
        const orderId = Number(orderInfo.lastInsertRowid);

        // A reference that is unique inside the store that generated the sale, so the
        // platform owner can tell STORE-002 orders apart at a glance.
        const storeRef = `${storeCode(store)}-${String(orderId).padStart(6, "0")}`;
        database.prepare("UPDATE orders SET store_ref = ? WHERE id = ?").run(storeRef, orderId);

        const insertItem = database.prepare(
          `INSERT INTO order_items (order_id, product_id, store_id, listing_id, variant_id, supplier_id, title, variant,
            image, qty, unit_price_cents, cost_cents, fulfillment_status, supplier_order_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unfulfilled', ?)`,
        );
        const decrementProduct = database.prepare(
          "UPDATE products SET inventory = inventory - ?, updated_at = datetime('now') WHERE id = ? AND inventory >= ?",
        );
        const decrementVariant = database.prepare(
          "UPDATE variants SET inventory = inventory - ? WHERE id = ? AND inventory >= ?",
        );

        let costTotal = 0;
        for (const line of lines) {
          const itemCost = line.cost * line.qty;
          costTotal += itemCost;
          insertItem.run(
            orderId,
            line.productId,
            store.id,
            listingFor.get(line.productId)?.id ?? null,
            line.variantId,
            line.supplierId,
            line.title,
            line.variantName,
            line.image,
            line.qty,
            line.unitPrice,
            itemCost,
            settings.autoRouteSuppliers ? `SO-${Math.floor(Math.random() * 900000 + 100000)}` : null,
          );
          if (line.variantId) {
            const variantResult = decrementVariant.run(line.qty, line.variantId, line.qty);
            if (variantResult.changes !== 1) throw new OrderError(`${line.title} just sold out. Please try again.`);
          }
          const productResult = decrementProduct.run(line.qty, line.productId, line.qty);
          if (productResult.changes !== 1) throw new OrderError(`${line.title} just sold out. Please try again.`);
        }

        database.prepare("UPDATE orders SET cost_cents = ? WHERE id = ?").run(costTotal, orderId);

        database
          .prepare(
            `INSERT INTO customers (email, name, country) VALUES (?, ?, ?)
             ON CONFLICT(email) DO UPDATE SET name = excluded.name, country = excluded.country`,
          )
          .run(email, fullName, country);

        if (applied.code) {
          // Guarded increment: a code that hit max_uses between the cart read and here must
          // not be redeemed past its cap by two concurrent checkouts. A merchant's own code is
          // redeemed in `store_discounts`, scoped to this store; a platform code stays global.
          const redeemed =
            applied.source === "store"
              ? database
                  .prepare(
                    `UPDATE store_discounts SET uses = uses + 1
                     WHERE store_id = ? AND UPPER(code) = UPPER(?) AND (max_uses IS NULL OR uses < max_uses)`,
                  )
                  .run(store.id, applied.code)
              : database
                  .prepare(
                    "UPDATE discounts SET uses = uses + 1 WHERE UPPER(code) = UPPER(?) AND (max_uses IS NULL OR uses < max_uses)",
                  )
                  .run(applied.code);
          if (redeemed.changes !== 1) throw new OrderError("That discount code has just run out.");
        }

        const cleared = database.prepare("DELETE FROM cart_items WHERE cart_id = ?").run(cartId);
        if (cleared.changes === 0) throw new OrderError("Your cart is empty.");

        database
          .prepare("INSERT INTO events (type, message, meta) VALUES ('order', ?, ?)")
          .run(
            `${orderNumber} · ${(money.total / 100).toFixed(2)} ${settings.currency}`,
            JSON.stringify({ orderId }),
          );
      });
    } catch (error) {
      if (error instanceof OrderError) return apiError(error.message, 409);
      console.error("POST /api/checkout failed", { cartId, error });
      return apiError("We couldn't place that order. Please try again.", 500);
    }

    // The order is committed. Anything that fails here must not turn a placed order into a
    // 500 that invites the shopper to pay twice.
    let cart = null;
    try {
      writeCartDiscount(cartId, null);
      cart = buildCart(cartId);
    } catch (error) {
      console.error("POST /api/checkout post-commit cleanup failed", { cartId, error });
    }

    return json({
      order: { number: orderNumber, totalCents: orderTotal, email },
      cart,
    });
  } catch (error) {
    console.error("POST /api/checkout failed", error);
    return apiError("We couldn't place that order. Please try again.", 500);
  }
}
