"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db, transaction } from "@/lib/db";
import { CART_COOKIE, DISCOUNT_COOKIE, ensureCartId, readCartId } from "@/lib/cart";
import { getCartLines, getSettings } from "@/lib/queries";
import { evaluateDiscount, totalsFor } from "@/lib/pricing";
import { isSupportedCountry } from "@/lib/countries";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export async function cartTotals() {
  const cartId = await readCartId();
  if (!cartId) {
    const settings = getSettings();
    return { lines: [], subtotal: 0, itemCount: 0, shipping: 0, tax: 0, discount: 0, total: 0, code: null as string | null, message: null as string | null, freeShippingThreshold: settings.freeShippingThreshold };
  }
  const lines = getCartLines(cartId);
  const subtotal = lines.reduce((sum, l) => sum + l.unitPrice * l.qty, 0);
  const jar = await cookies();
  const rawCode = jar.get(DISCOUNT_COOKIE)?.value ?? null;
  const applied = evaluateDiscount(rawCode, subtotal);
  // Read-only during render: an expired or maxed-out code is ignored here and
  // cleared only inside a server action. Deleting the cookie during a server
  // component render throws in Next 16 and would 500 every page for that shopper.
  const money = totalsFor(subtotal, applied);
  return {
    lines,
    subtotal,
    itemCount: lines.reduce((sum, l) => sum + l.qty, 0),
    shipping: money.shipping,
    tax: money.tax,
    discount: money.discount,
    total: money.total,
    code: applied.code,
    message: applied.message,
    freeShippingThreshold: getSettings().freeShippingThreshold,
  };
}

export async function addToCartAction(formData: FormData) {
  const productId = Number(formData.get("productId"));
  const variantRaw = String(formData.get("variantId") ?? "").trim();
  const variantNumber = variantRaw ? Number(variantRaw) : null;
  if (variantNumber !== null && (!Number.isInteger(variantNumber) || variantNumber <= 0)) redirect("/products");
  const variantId = variantNumber;
  const rawQty = Number(formData.get("qty") ?? 1);
  const qty = Math.min(20, Math.max(1, Number.isFinite(rawQty) ? Math.trunc(rawQty) : 1));
  if (!Number.isInteger(productId) || productId <= 0) redirect("/products");

  const product = db().prepare("SELECT id, price_cents, inventory, status FROM products WHERE id = ?").get(productId) as
    | { id: number; price_cents: number; inventory: number; status: string }
    | undefined;
  if (!product || product.status !== "active") redirect("/products");

  let price = product.price_cents;
  let available = product.inventory;
  if (variantId) {
    const variant = db()
      .prepare("SELECT id, price_delta_cents, inventory FROM variants WHERE id = ? AND product_id = ?")
      .get(variantId, productId) as { id: number; price_delta_cents: number; inventory: number } | undefined;
    if (!variant) redirect("/products");
    price += variant.price_delta_cents;
    // A variant can never promise more units than the product itself holds.
    available = Math.min(product.inventory, variant.inventory);
  }

  const cartId = await ensureCartId();
  const existing = db()
    .prepare("SELECT id, qty FROM cart_items WHERE cart_id = ? AND product_id = ? AND IFNULL(variant_id, 0) = ?")
    .get(cartId, productId, variantId ?? 0) as { id: number; qty: number } | undefined;
  const nextQty = Math.min(available, (existing?.qty ?? 0) + qty, 20);
  if (nextQty <= 0) redirect("/cart?error=out-of-stock");

  if (existing) {
    db().prepare("UPDATE cart_items SET qty = ?, unit_price_cents = ? WHERE id = ?").run(nextQty, price, existing.id);
  } else {
    db()
      .prepare("INSERT INTO cart_items (cart_id, product_id, variant_id, qty, unit_price_cents) VALUES (?, ?, ?, ?, ?)")
      .run(cartId, productId, variantId, nextQty, price);
  }
  db().prepare("UPDATE carts SET updated_at = datetime('now') WHERE id = ?").run(cartId);
  revalidatePath("/cart");
  revalidatePath("/");
  redirect("/cart");
}

export async function updateCartQtyAction(formData: FormData) {
  const itemId = Number(formData.get("itemId"));
  const qty = Number(formData.get("qty"));
  const cartId = await readCartId();
  if (!cartId || !Number.isInteger(itemId)) redirect("/cart");
  const line = db()
    .prepare(
      `SELECT ci.id, ci.qty, ci.product_id, ci.variant_id, p.inventory AS p_inv, v.inventory AS v_inv
       FROM cart_items ci JOIN products p ON p.id = ci.product_id
       LEFT JOIN variants v ON v.id = ci.variant_id
       WHERE ci.id = ? AND ci.cart_id = ?`,
    )
    .get(itemId, cartId) as
    | { id: number; qty: number; product_id: number; variant_id: number | null; p_inv: number; v_inv: number | null }
    | undefined;
  if (!line) redirect("/cart");
  const cap = line.v_inv == null ? line.p_inv : Math.min(line.p_inv, line.v_inv);
  if (!Number.isFinite(qty) || qty <= 0 || cap <= 0) {
    db().prepare("DELETE FROM cart_items WHERE id = ? AND cart_id = ?").run(itemId, cartId);
    revalidatePath("/cart");
    redirect(cap <= 0 ? "/cart?error=out-of-stock" : "/cart");
  }
  db()
    .prepare("UPDATE cart_items SET qty = ? WHERE id = ? AND cart_id = ?")
    .run(Math.min(Math.floor(qty), cap, 20), itemId, cartId);
  revalidatePath("/cart");
  redirect("/cart");
}

export async function removeCartItemAction(formData: FormData) {
  const itemId = Number(formData.get("itemId"));
  const cartId = await readCartId();
  if (cartId && Number.isInteger(itemId)) {
    db().prepare("DELETE FROM cart_items WHERE id = ? AND cart_id = ?").run(itemId, cartId);
  }
  revalidatePath("/cart");
  redirect("/cart");
}

export async function applyDiscountAction(formData: FormData) {
  const code = String(formData.get("code") ?? "").trim();
  const jar = await cookies();
  if (!code) {
    jar.delete(DISCOUNT_COOKIE);
    revalidatePath("/cart");
    redirect("/cart");
  }
  const totals = await cartTotals();
  const result = evaluateDiscount(code, totals.subtotal);
  if (result.message || !result.code) {
    // Keep a working code when the shopper mistypes a new one.
    if (!jar.get(DISCOUNT_COOKIE)?.value) jar.delete(DISCOUNT_COOKIE);
    revalidatePath("/cart");
    redirect(`/cart?discount_error=${encodeURIComponent(result.message ?? "That code isn't valid.")}`);
  }
  jar.set(DISCOUNT_COOKIE, result.code, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 7 });
  revalidatePath("/cart");
  redirect("/cart?discount_applied=1");
}

export type CheckoutState = { error?: string; fieldErrors?: Record<string, string>; values?: Record<string, string> };

class OrderError extends Error {}

export async function placeOrderAction(_prev: CheckoutState, formData: FormData): Promise<CheckoutState> {
  const get = (k: string) => String(formData.get(k) ?? "").trim();
  const fullName = get("name");
  const email = get("email");
  const line1 = get("line1");
  const city = get("city");
  const region = get("region");
  const postal = get("postal");
  const country = get("country");
  const notes = get("notes").slice(0, 500);

  const values = { name: fullName, email, line1, city, region, postal, country, notes };

  const fieldErrors: Record<string, string> = {};
  if (fullName.length < 2) fieldErrors.name = "Enter your full name.";
  if (!EMAIL_RE.test(email)) fieldErrors.email = "Enter a valid email address.";
  if (line1.length < 3) fieldErrors.line1 = "Enter your street address.";
  if (city.length < 2) fieldErrors.city = "Enter your city.";
  if (postal.length < 3) fieldErrors.postal = "Enter your postal code.";
  if (!country || !isSupportedCountry(country)) fieldErrors.country = "Select a country we ship to.";
  if (Object.keys(fieldErrors).length) return { fieldErrors, values };

  const cartId = await readCartId();
  if (!cartId) return { error: "Your cart is empty.", values };

  const settings = getSettings();
  const jar = await cookies();
  const discountCode = jar.get(DISCOUNT_COOKIE)?.value ?? null;

  let orderNumber = "";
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

      const lines = rows.map((row) => ({
        id: row.id,
        productId: row.product_id,
        variantId: row.variant_id,
        variantName: row.variant_name ?? "",
        title: row.product_title,
        image: row.hero_image,
        qty: row.qty,
        // Charge the price the shopper approved on the cart page, not a newer catalogue price.
        unitPrice:
          Number.isInteger(row.unit_price_cents) && row.unit_price_cents > 0
            ? row.unit_price_cents
            : row.price_cents + (row.price_delta_cents ?? 0),
        cost: row.cost_cents,
        supplierId: row.supplier_id,
        inventory: row.variant_inventory == null ? row.product_inventory : Math.min(row.product_inventory, row.variant_inventory),
        active: row.status === "active",
      }));

      for (const line of lines) {
        if (!Number.isInteger(line.qty) || line.qty <= 0) {
          throw new OrderError("Your cart has an item with no quantity. Please update your cart.");
        }
        if (!line.active) throw new OrderError(`${line.title} is no longer available.`);
        if (line.qty > line.inventory) {
          throw new OrderError(`${line.title} only has ${Math.max(0, line.inventory)} left in stock.`);
        }
      }

      const subtotal = lines.reduce((sum, l) => sum + l.unitPrice * l.qty, 0);
      const applied = evaluateDiscount(discountCode, subtotal);
      // A code that expired or ran out between cart and checkout must not silently raise the price.
      if (discountCode && applied.message) throw new OrderError(applied.message);
      const money = totalsFor(subtotal, applied);

      const maxRow = database.prepare("SELECT MAX(CAST(SUBSTR(number, 4) AS INTEGER)) AS n FROM orders").get() as {
        n: number | null;
      };
      orderNumber = `NW-${Math.max(10500, (maxRow?.n ?? 10419) + 1)}`;

      const address = JSON.stringify({ line1, city, region, postal, country });
      const orderInfo = database
        .prepare(
          `INSERT INTO orders (number, email, customer_name, status, payment_status, subtotal_cents, shipping_cents,
            discount_cents, tax_cents, total_cents, cost_cents, currency, shipping_address, discount_code, notes)
           VALUES (?, ?, ?, 'processing', 'paid', ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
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
        );
      const orderId = Number(orderInfo.lastInsertRowid);

      const insertItem = database.prepare(
        `INSERT INTO order_items (order_id, product_id, supplier_id, title, variant, image, qty, unit_price_cents,
          cost_cents, fulfillment_status, supplier_order_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'unfulfilled', ?)`,
      );
      const decrementProduct = database.prepare(
        "UPDATE products SET inventory = inventory - ?, updated_at = datetime('now') WHERE id = ? AND inventory >= ?",
      );
      const decrementVariant = database.prepare("UPDATE variants SET inventory = inventory - ? WHERE id = ? AND inventory >= ?");

      let costTotal = 0;
      for (const line of lines) {
        const itemCost = line.cost * line.qty;
        costTotal += itemCost;
        insertItem.run(
          orderId,
          line.productId,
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
        database.prepare("UPDATE discounts SET uses = uses + 1 WHERE UPPER(code) = UPPER(?)").run(applied.code);
      }

      const cleared = database.prepare("DELETE FROM cart_items WHERE cart_id = ?").run(cartId);
      if (cleared.changes === 0) throw new OrderError("Your cart is empty.");

      database
        .prepare("INSERT INTO events (type, message, meta) VALUES ('order', ?, ?)")
        .run(`${orderNumber} · ${(money.total / 100).toFixed(2)} ${settings.currency}`, JSON.stringify({ orderId }));
    });
  } catch (error) {
    if (error instanceof OrderError) return { error: error.message };
    console.error("placeOrder failed", { cartId }, error);
    return { error: "We couldn't place that order. Please try again." };
  }

  jar.delete(DISCOUNT_COOKIE);
  revalidatePath("/admin");
  revalidatePath("/admin/orders");
  revalidatePath("/");
  redirect(`/order/${orderNumber}?email=${encodeURIComponent(email)}`);
}

export async function clearCartCookie() {
  const jar = await cookies();
  jar.delete(CART_COOKIE);
}
