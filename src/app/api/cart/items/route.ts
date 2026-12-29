import { db, transaction } from "@/lib/db";
import {
  MAX_LINE_QTY,
  apiError,
  buildCart,
  cartIdForToken,
  cartResponse,
  json,
  preflightResponse,
  readCartToken,
  readJsonBody,
} from "@/lib/api";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

export async function POST(request: Request) {
  const token = readCartToken(request);
  if (!token) return apiError("An X-Cart-Token header is required.", 400);

  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;

  const fieldErrors: Record<string, string> = {};

  const productId = Number(body.productId);
  if (!Number.isInteger(productId) || productId <= 0) fieldErrors.productId = "Choose a product.";

  const rawVariantId = body.variantId;
  let variantId: number | null = null;
  if (rawVariantId !== undefined && rawVariantId !== null && rawVariantId !== "") {
    const candidate = Number(rawVariantId);
    if (!Number.isInteger(candidate) || candidate <= 0) fieldErrors.variantId = "Choose a valid variant.";
    else variantId = candidate;
  }

  const rawQty = body.qty === undefined || body.qty === null ? 1 : Number(body.qty);
  if (!Number.isInteger(rawQty) || rawQty < 1 || rawQty > MAX_LINE_QTY) {
    fieldErrors.qty = `Choose a quantity between 1 and ${MAX_LINE_QTY}.`;
  }
  if (Object.keys(fieldErrors).length) return apiError("Check the highlighted fields.", 400, fieldErrors);

  try {
    const product = db()
      .prepare("SELECT id, title, price_cents, inventory, status FROM products WHERE id = ?")
      .get(productId) as { id: number; title: string; price_cents: number; inventory: number; status: string } | undefined;
    if (!product || product.status !== "active") {
      return apiError("That product isn't available.", 400, { productId: "That product isn't available." });
    }

    let priceCents = product.price_cents;
    let available = product.inventory;
    if (variantId !== null) {
      const variant = db()
        .prepare("SELECT id, price_delta_cents, inventory FROM variants WHERE id = ? AND product_id = ?")
        .get(variantId, productId) as { id: number; price_delta_cents: number; inventory: number } | undefined;
      if (!variant) {
        return apiError("That variant isn't available.", 400, { variantId: "That variant isn't available." });
      }
      priceCents += variant.price_delta_cents;
      // A variant can never promise more units than the product itself holds.
      available = Math.min(product.inventory, variant.inventory);
    }

    if (available <= 0) return apiError(`${product.title} is out of stock.`, 400);

    const cartId = cartIdForToken(token, true);
    if (cartId === null) return apiError("We couldn't load your cart. Please try again.", 500);

    let added = true;
    let message = "";
    transaction((database) => {
      const existing = database
        .prepare("SELECT id, qty FROM cart_items WHERE cart_id = ? AND product_id = ? AND IFNULL(variant_id, 0) = ?")
        .get(cartId, productId, variantId ?? 0) as { id: number; qty: number } | undefined;
      const desired = (existing?.qty ?? 0) + rawQty;
      if (desired > available) {
        added = false;
        message = `Only ${available} of ${product.title} left in stock.`;
        return;
      }
      const nextQty = Math.min(desired, MAX_LINE_QTY);
      if (existing) {
        database
          .prepare("UPDATE cart_items SET qty = ?, unit_price_cents = ? WHERE id = ? AND cart_id = ?")
          .run(nextQty, priceCents, existing.id, cartId);
      } else {
        database
          .prepare("INSERT INTO cart_items (cart_id, product_id, variant_id, qty, unit_price_cents) VALUES (?, ?, ?, ?, ?)")
          .run(cartId, productId, variantId, nextQty, priceCents);
      }
      database.prepare("UPDATE carts SET updated_at = datetime('now') WHERE id = ?").run(cartId);
    });

    if (!added) return apiError(message, 400, { qty: message });
    return json({ cart: buildCart(cartId) });
  } catch (error) {
    console.error("POST /api/cart/items failed", { productId, variantId, error });
    return apiError("We couldn't add that to your cart. Please try again.", 500);
  }
}
