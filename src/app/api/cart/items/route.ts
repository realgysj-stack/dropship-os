import { db, transaction } from "@/lib/db";
import {
  MAX_LINE_QTY,
  apiError,
  buildCart,
  cartResponse,
  cartScopeForToken,
  json,
  preflightResponse,
  readCartToken,
  readJsonBody,
  readStoreSlug,
} from "@/lib/api";
import { getListing, resolveNamedStore } from "@/lib/stores";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

export async function POST(request: Request) {
  const token = readCartToken(request);
  if (!token) return apiError("An X-Cart-Token header is required.", 400);

  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;

  const fieldErrors: Record<string, string> = {};

  // Only a real number or a digit string names a row: Number() would turn true, [5] or "5px"
  // into an id the caller never meant.
  const asPositiveInt = (value: unknown): number => {
    if (typeof value === "number") return Number.isInteger(value) && value > 0 ? value : NaN;
    if (typeof value === "string" && /^\d{1,15}$/.test(value.trim())) return Number(value.trim());
    return NaN;
  };

  const productId = asPositiveInt(body.productId);
  if (!Number.isInteger(productId) || productId <= 0) fieldErrors.productId = "Choose a product.";

  const rawVariantId = body.variantId;
  let variantId: number | null = null;
  if (rawVariantId !== undefined && rawVariantId !== null && rawVariantId !== "") {
    const candidate = asPositiveInt(rawVariantId);
    if (!Number.isInteger(candidate) || candidate <= 0) fieldErrors.variantId = "Choose a valid variant.";
    else variantId = candidate;
  }

  const rawQty = body.qty === undefined || body.qty === null ? 1 : asPositiveInt(body.qty);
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

    // Price comes from the store's own listing. The master store sells the catalogue
    // directly, so it prices from the master product; a merchant never does. The shop must be
    // named by the request: there is no default shopfront to add to.
    const store = resolveNamedStore(readStoreSlug(request));
    if (!store) return apiError("That shop does not exist.", 404);
    const listing = store.isMaster ? null : getListing(store.id, productId);
    if (!store.isMaster && (!listing || !listing.visible)) {
      return apiError("That product isn't sold in this store.", 400, {
        productId: "That product isn't sold in this store.",
      });
    }

    let priceCents = listing ? listing.price : product.price_cents;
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

    if (!store.isMaster && store.status !== "active") {
      return apiError("This store is not currently selling.", 404);
    }
    const scope = cartScopeForToken(token, store.id, true);
    if (scope.crossStore) return apiError("This cart belongs to another store.", 409);
    const cartId = scope.cartId;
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
          .prepare("UPDATE cart_items SET qty = ?, unit_price_cents = ?, listing_id = ? WHERE id = ? AND cart_id = ?")
          .run(nextQty, priceCents, listing?.id ?? null, existing.id, cartId);
      } else {
        database
          .prepare(
            "INSERT INTO cart_items (cart_id, product_id, listing_id, variant_id, qty, unit_price_cents) VALUES (?, ?, ?, ?, ?, ?)",
          )
          .run(cartId, productId, listing?.id ?? null, variantId, nextQty, priceCents);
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
