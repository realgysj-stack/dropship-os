import { apiError, json, preflightResponse, readJsonBody } from "@/lib/api";
import { addMerchantListing, bearerToken, resolveMerchantSession } from "@/lib/merchants";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

/** Put a catalogue product in the merchant's own shop at the merchant's own price. */
export async function POST(request: Request) {
  const merchant = resolveMerchantSession(bearerToken(request));
  if (!merchant) return apiError("Sign in to your merchant account.", 401);
  try {
    const parsed = await readJsonBody(request);
    if (!parsed.ok) return parsed.response;
    const productId = Number(parsed.body.productId);
    const priceCents = Number(parsed.body.priceCents);
    const result = addMerchantListing(merchant, { productId, priceCents });
    if (!result.ok) return apiError(result.error, 400);
    return json({ listing: result.value }, 201);
  } catch (error) {
    console.error("POST /api/merchants/catalogue failed", error);
    return apiError("We couldn't add that product. Please try again.", 500);
  }
}
