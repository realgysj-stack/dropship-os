import { apiError, buildCart, cartIdForToken, cartResponse, preflightResponse, readCartToken } from "@/lib/api";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

export async function GET(request: Request) {
  const token = readCartToken(request);
  if (!token) return apiError("An X-Cart-Token header is required.", 400);

  try {
    // An unknown token is simply an empty cart, never an error.
    const cartId = cartIdForToken(token);
    return cartResponse(buildCart(cartId));
  } catch (error) {
    console.error("GET /api/cart failed", error);
    return apiError("We couldn't load your cart. Please try again.", 500);
  }
}
