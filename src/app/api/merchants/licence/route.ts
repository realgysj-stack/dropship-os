import { apiError, json, preflightResponse } from "@/lib/api";
import { bearerToken, payLicence, resolveMerchantSession } from "@/lib/merchants";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

/**
 * Pay the one-off shop licence. The fee is fixed server-side and the store is derived
 * from the token, so a client cannot choose what it pays or which shop it opens.
 * Idempotent: a repeat call returns the original receipt.
 */
export async function POST(request: Request) {
  const merchant = resolveMerchantSession(bearerToken(request));
  if (!merchant) return apiError("Sign in to your merchant account.", 401);
  try {
    const result = payLicence(merchant);
    if (!result.ok) return apiError(result.error, 400);
    return json({ licence: result.value });
  } catch (error) {
    console.error("POST /api/merchants/licence failed", error);
    return apiError("We couldn't record the licence payment. Please try again.", 500);
  }
}
