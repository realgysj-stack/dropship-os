import { db } from "@/lib/db";
import {
  MAX_LINE_QTY,
  apiError,
  buildCart,
  cartResponse,
  cartScopeForToken,
  preflightResponse,
  readCartToken,
  readJsonBody,
  readStoreSlug,
} from "@/lib/api";
import { resolveNamedStore } from "@/lib/stores";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

const NOT_FOUND = "We couldn't find that item in your cart.";

type LineRow = { id: number; qty: number; product_id: number; variant_id: number | null; p_inv: number; v_inv: number | null };

function findLine(cartId: number, itemId: number): LineRow | undefined {
  return db()
    .prepare(
      `SELECT ci.id, ci.qty, ci.product_id, ci.variant_id, p.inventory AS p_inv, v.inventory AS v_inv
       FROM cart_items ci JOIN products p ON p.id = ci.product_id
       LEFT JOIN variants v ON v.id = ci.variant_id
       WHERE ci.id = ? AND ci.cart_id = ?`,
    )
    .get(itemId, cartId) as LineRow | undefined;
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const token = readCartToken(request);
  if (!token) return apiError("An X-Cart-Token header is required.", 400);

  const { id } = await context.params;
  const itemId = Number(id);
  if (!Number.isInteger(itemId) || itemId <= 0) return apiError(NOT_FOUND, 404);

  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;

  const rawQty = parsed.body.qty;
  if (rawQty === undefined || rawQty === null || rawQty === "") {
    return apiError("Check the highlighted fields.", 400, { qty: "Enter a quantity." });
  }
  const qty = Number(rawQty);
  if (!Number.isFinite(qty)) {
    return apiError("Check the highlighted fields.", 400, { qty: "Enter a quantity." });
  }

  try {
    const store = resolveNamedStore(readStoreSlug(request));
    if (!store) return apiError("That shop does not exist.", 404);
    const scope = cartScopeForToken(token, store.id);
    if (scope.crossStore) return apiError("This cart belongs to another store.", 409);
    const cartId = scope.cartId;
    if (cartId === null) return apiError(NOT_FOUND, 404);

    const line = findLine(cartId, itemId);
    if (!line) return apiError(NOT_FOUND, 404);

    // Stock a variant can draw on is capped by the product itself.
    const cap = line.v_inv == null ? line.p_inv : Math.min(line.p_inv, line.v_inv);
    const nextQty = qty <= 0 || cap <= 0 ? 0 : Math.min(Math.floor(qty), cap, MAX_LINE_QTY);

    if (nextQty <= 0) {
      db().prepare("DELETE FROM cart_items WHERE id = ? AND cart_id = ?").run(itemId, cartId);
    } else {
      db().prepare("UPDATE cart_items SET qty = ? WHERE id = ? AND cart_id = ?").run(nextQty, itemId, cartId);
    }
    db().prepare("UPDATE carts SET updated_at = datetime('now') WHERE id = ?").run(cartId);

    return cartResponse(buildCart(cartId));
  } catch (error) {
    console.error("PATCH /api/cart/items/[id] failed", { itemId, error });
    return apiError("We couldn't update your cart. Please try again.", 500);
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const token = readCartToken(request);
  if (!token) return apiError("An X-Cart-Token header is required.", 400);

  const { id } = await context.params;
  const itemId = Number(id);

  try {
    const store = resolveNamedStore(readStoreSlug(request));
    if (!store) return apiError("That shop does not exist.", 404);
    const scope = cartScopeForToken(token, store.id);
    if (scope.crossStore) return apiError("This cart belongs to another store.", 409);
    const cartId = scope.cartId;
    if (cartId === null) return cartResponse(buildCart(null));
    if (Number.isInteger(itemId) && itemId > 0) {
      db().prepare("DELETE FROM cart_items WHERE id = ? AND cart_id = ?").run(itemId, cartId);
      db().prepare("UPDATE carts SET updated_at = datetime('now') WHERE id = ?").run(cartId);
    }
    // Removing a line that is already gone is a no-op, so the cart comes back either way.
    return cartResponse(buildCart(cartId));
  } catch (error) {
    console.error("DELETE /api/cart/items/[id] failed", { itemId, error });
    return apiError("We couldn't update your cart. Please try again.", 500);
  }
}
