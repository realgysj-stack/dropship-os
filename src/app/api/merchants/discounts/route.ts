import { apiError, json, preflightResponse, readJsonBody } from "@/lib/api";
import { bearerToken, resolveMerchantSession } from "@/lib/merchants";
import { createStoreDiscount, listStoreDiscounts } from "@/lib/merchant-settings";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

/** Every discount code in the signed-in merchant's own shop. */
export async function GET(request: Request) {
  const merchant = resolveMerchantSession(bearerToken(request));
  if (!merchant) return apiError("Sign in to your merchant account.", 401);
  try {
    return json({ discounts: listStoreDiscounts(merchant.storeId) });
  } catch (error) {
    console.error("GET /api/merchants/discounts failed", error);
    return apiError("We couldn't load your discount codes. Please try again.", 500);
  }
}

/** Create a code in the merchant's own shop. The store comes from the token, never the body. */
export async function POST(request: Request) {
  const merchant = resolveMerchantSession(bearerToken(request));
  if (!merchant) return apiError("Sign in to your merchant account.", 401);
  try {
    const parsed = await readJsonBody(request);
    if (!parsed.ok) return parsed.response;
    const body = parsed.body;
    const result = createStoreDiscount(merchant, {
      code: typeof body.code === "string" ? body.code : "",
      type: typeof body.type === "string" ? body.type : "percent",
      value: Number(body.value),
      minSubtotalCents:
        body.minSubtotalCents === undefined || body.minSubtotalCents === null ? undefined : Number(body.minSubtotalCents),
      maxUses: body.maxUses === undefined || body.maxUses === null ? null : Number(body.maxUses),
      expiresAt: body.expiresAt === undefined ? null : (body.expiresAt as string | null),
    });
    if (!result.ok) return apiError(result.error, 400, result.fieldErrors);
    return json({ discount: result.value }, 201);
  } catch (error) {
    console.error("POST /api/merchants/discounts failed", error);
    return apiError("We couldn't create that code. Please try again.", 500);
  }
}
