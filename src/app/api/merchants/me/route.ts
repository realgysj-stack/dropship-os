import { apiError, json, preflightResponse } from "@/lib/api";
import { bearerToken, merchantDashboard, resolveMerchantSession } from "@/lib/merchants";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

/**
 * The merchant's private workshop: own store, own licence, own analytics and own listings.
 * The store comes from the bearer token, so one merchant can never ask for another's
 * numbers. A staff cookie is not accepted here, which is what keeps the console out.
 */
export async function GET(request: Request) {
  const merchant = resolveMerchantSession(bearerToken(request));
  if (!merchant) return apiError("Sign in to your merchant account.", 401);
  try {
    return json(merchantDashboard(merchant));
  } catch (error) {
    console.error("GET /api/merchants/me failed", error);
    return apiError("We couldn't load your workshop. Please try again.", 500);
  }
}
