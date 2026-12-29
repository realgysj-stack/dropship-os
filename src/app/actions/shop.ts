"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db, transaction } from "@/lib/db";
import { CART_COOKIE, DISCOUNT_COOKIE, ensureCartId, readCartId } from "@/lib/cart";
import { getCartLines, getSettings } from "@/lib/queries";
import { evaluateDiscount, quote } from "@/lib/pricing";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export async function cartTotals() {
  const cartId = await readCartId();
  if (!cartId) return { lines: [], subtotal: 0, itemCount: 0, shipping: 0, tax: 0, discount: 0, total: 0, code: null as string | null, message: null as string | null };
  const lines = getCartLines(cartId);
  const subtotal = lines.reduce((sum, l) => sum + l.unitPrice * l.qty, 0);
  const jar = await cookies();
  const rawCode = jar.get(DISCOUNT_COOKIE)?.value ?? null;
  const applied = evaluateDiscount(rawCode, subtotal);
  const { shipping, taxRate } = quote(subtotal - applied.amount);
  const tax = Math.round((subtotal - applied.amount) * (taxRate / 100));
  return {
    lines,
    subtotal,
    itemCount: lines.reduce((sum, l) => sum + l.qty, 0),
    shipping,
    tax,
    discount: applied.amount,
    total: Math.max(0, subtotal - applied.amount + shipping + tax),
    code: applied.code,
    message: applied.message,
  };
}

export async function addToCartAction(formData: FormData) {
  const productId = Number(formData.get("productId"));
  const variantRaw = formData.get("variantId");
  const variantId = variantRaw ? Number(variantRaw) : null;
  const qty = Math.max(1, Math.min(20, Number(formData.get("qty") ?? 1) || 1));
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
    available = variant.inventory;
  }

  const cartId = await ensureCartId();
  const existing = db()
    .prepare("SELECT id, qty FROM cart_items WHERE cart_id = ? AND product_id = ? AND IFNULL(variant_id, 0) = ?")
    .get(cartId, productId, variantId ?? 0) as { id: number; qty: number } | undefined;
  const nextQty = Math.min(available, (existing?.qty ?? 0) + qty);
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
  if (!Number.isFinite(qty) || qty <= 0) {
    db().prepare("DELETE FROM cart_items WHERE id = ? AND cart_id = ?").run(itemId, cartId);
  } else {
    db().prepare("UPDATE cart_items SET qty = ? WHERE id = ? AND cart_id = ?").run(Math.min(Math.floor(qty), cap, 20), itemId, cartId);
  }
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
    jar.delete(DISCOUNT_COOKIE);
    revalidatePath("/cart");
    redirect(`/cart?discount_error=${encodeURIComponent(result.message ?? "That code isn't valid.")}`);
  }
  jar.set(DISCOUNT_COOKIE, result.code, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 7 });
  revalidatePath("/cart");
  redirect("/cart?discount_applied=1");
}

export type CheckoutState = { error?: string; fieldErrors?: Record<string, string> };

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

  const fieldErrors: Record<string, string> = {};
  if (fullName.length < 2) fieldErrors.name = "Enter your full name.";
  if (!EMAIL_RE.test(email)) fieldErrors.email = "Enter a valid email address.";
  if (line1.length < 3) fieldErrors.line1 = "Enter your street address.";
  if (city.length < 2) fieldErrors.city = "Enter your city.";
  if (postal.length < 3) fieldErrors.postal = "Enter your postal code.";
  if (!country) fieldErrors.country = "Select a country.";
  if (Object.keys(fieldErrors).length) return { fieldErrors };

  const cartId = await readCartId();
  if (!cartId) return { error: "Your cart is empty." };
  const lines = getCartLines(cartId);
  if (!lines.length) return { error: "Your cart is empty." };

  for (const line of lines) {
    if (line.qty > line.inventory) return { error: `${line.title} only has ${line.inventory} left in stock.` };
  }

  const settings = getSettings();
  const jar = await cookies();
  const discountCode = jar.get(DISCOUNT_COOKIE)?.value ?? null;

  let orderNumber = "";
  try {
    transaction((database) => {
      const subtotal = lines.reduce((sum, l) => sum + l.unitPrice * l.qty, 0);
      const applied = evaluateDiscount(discountCode, subtotal);
      const base = subtotal - applied.amount;
      const shipping = base >= settings.freeShippingThreshold || base === 0 ? 0 : 695;
      const tax = Math.round(base * (settings.taxRate / 100));
      const total = Math.max(0, base + shipping + tax);

      const maxRow = database.prepare("SELECT MAX(CAST(SUBSTR(number, 4) AS INTEGER)) AS n FROM orders").get() as {
        n: number | null;
      };
      orderNumber = `NW-${Math.max(10500, (maxRow?.n ?? 10419) + 1)}`;

      const address = JSON.stringify({ line1, city, region, postal, country });
      const orderInfo = database
        .prepare(
          `INSERT INTO orders (number, email, customer_name, status, payment_status, subtotal_cents, shipping_cents,
            discount_cents, tax_cents, total_cents, cost_cents, currency, shipping_address, discount_code, notes)
           VALUES (?, ?, ?, 'processing', 'paid', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          orderNumber,
          email,
          fullName,
          subtotal,
          shipping,
          applied.amount,
          tax,
          total,
          lines.reduce((sum, l) => sum + 0, 0),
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

      let costTotal = 0;
      for (const line of lines) {
        const product = database
          .prepare("SELECT p.cost_cents, p.supplier_id, p.title, p.hero_image FROM products p WHERE p.id = ?")
          .get(line.productId) as { cost_cents: number; supplier_id: number | null; title: string; hero_image: string } | undefined;
        if (!product) throw new Error("Product unavailable");
        const itemCost = product.cost_cents * line.qty;
        costTotal += itemCost;
        insertItem.run(
          orderId,
          line.productId,
          product.supplier_id,
          product.title,
          line.variantName,
          product.hero_image,
          line.qty,
          line.unitPrice,
          itemCost,
          settings.autoRouteSuppliers ? `SO-${Math.floor(Math.random() * 900000 + 100000)}` : null,
        );
        if (line.variantId) {
          database.prepare("UPDATE variants SET inventory = MAX(0, inventory - ?) WHERE id = ?").run(line.qty, line.variantId);
        }
        database
          .prepare("UPDATE products SET inventory = MAX(0, inventory - ?), updated_at = datetime('now') WHERE id = ?")
          .run(line.qty, line.productId);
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

      database.prepare("DELETE FROM cart_items WHERE cart_id = ?").run(cartId);
      database
        .prepare("INSERT INTO events (type, message, meta) VALUES ('order', ?, ?)")
        .run(`${orderNumber} placed by ${fullName} · ${(total / 100).toFixed(2)} ${settings.currency}`, JSON.stringify({ orderId }));
    });
  } catch (error) {
    return { error: error instanceof Error ? error.message : "We couldn't place that order. Please try again." };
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
