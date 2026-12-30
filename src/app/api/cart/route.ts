import {
  apiError,
  buildCart,
  cartResponse,
  cartScopeForToken,
  preflightResponse,
  readCartToken,
  readStoreSlug,
} from "@/lib/api";
import { resolveNamedStore } from "@/lib/stores";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

export async function GET(request: Request) {
  const token = readCartToken(request);
  if (!token) return apiError("An X-Cart-Token header is required.", 400);

  try {
    // A cart belongs to the shop it was created in, and that shop must be named: there is no
    // default shopfront to fall back to, so a request without one is refused.
    const store = resolveNamedStore(readStoreSlug(request));
    if (!store) return apiError("That shop does not exist.", 404);
    // An unknown token is simply an empty cart, never an error. A token that belongs to
    // another storefront is a scoping error, not an empty cart.
    const scope = cartScopeForToken(token, store.id);
    if (scope.crossStore) return apiError("This cart belongs to another store.", 409);
    return cartResponse(buildCart(scope.cartId));
  } catch (error) {
    console.error("GET /api/cart failed", error);
    return apiError("We couldn't load your cart. Please try again.", 500);
  }
}
