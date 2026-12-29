import {
  apiError,
  buildCart,
  cartResponse,
  cartScopeForToken,
  preflightResponse,
  readCartToken,
  readJsonBody,
  readStoreSlug,
  writeCartDiscount,
} from "@/lib/api";
import { resolveStore } from "@/lib/stores";
import { evaluateDiscount } from "@/lib/pricing";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

export async function POST(request: Request) {
  const token = readCartToken(request);
  if (!token) return apiError("An X-Cart-Token header is required.", 400);

  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;

  const rawCode = parsed.body.code;
  if (rawCode !== undefined && rawCode !== null && typeof rawCode !== "string") {
    return apiError("Check the highlighted fields.", 400, { code: "Enter a discount code." });
  }
  const code = typeof rawCode === "string" ? rawCode.trim() : "";
  if (code.length > 40) {
    return apiError("That code isn't valid.", 400, { code: "That code isn't valid." });
  }

  try {
    const scope = cartScopeForToken(token, resolveStore(readStoreSlug(request)).id, true);
    if (scope.crossStore) return apiError("This cart belongs to another store.", 409);
    const cartId = scope.cartId;
    if (cartId === null) return apiError("We couldn't load your cart. Please try again.", 500);

    // An empty code clears whatever was applied.
    if (!code) {
      writeCartDiscount(cartId, null);
      return cartResponse(buildCart(cartId));
    }

    const subtotalCents = buildCart(cartId).subtotalCents;
    const result = evaluateDiscount(code, subtotalCents);

    if (result.message || !result.code) {
      // Keep a working code when the shopper mistypes a new one; explain the rejection on the cart.
      return cartResponse(buildCart(cartId, result.message ?? "That code isn't valid."));
    }

    writeCartDiscount(cartId, result.code);
    return cartResponse(buildCart(cartId));
  } catch (error) {
    console.error("POST /api/cart/discount failed", { error });
    return apiError("We couldn't apply that code. Please try again.", 500);
  }
}
