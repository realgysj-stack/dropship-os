import { apiError, json, preflightResponse, readJsonBody } from "@/lib/api";
import { bearerToken, createMerchantProduct, resolveMerchantSession } from "@/lib/merchants";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

/** Create a shop-owned merch product; it never enters the shared supplier catalogue. */
export async function POST(request: Request) {
  const merchant = resolveMerchantSession(bearerToken(request));
  if (!merchant) return apiError("Sign in to your merchant account.", 401);

  try {
    const parsed = await readJsonBody(request);
    if (!parsed.ok) return parsed.response;
    const body = parsed.body;
    const result = createMerchantProduct(merchant, {
      title: typeof body.title === "string" ? body.title : "",
      subtitle: typeof body.subtitle === "string" ? body.subtitle : "",
      description: typeof body.description === "string" ? body.description : "",
      category: typeof body.category === "string" ? body.category : "",
      priceCents: Number(body.priceCents),
      costCents: Number(body.costCents ?? 0),
      inventory: Number(body.inventory),
      imageUrl: typeof body.imageUrl === "string" ? body.imageUrl : "",
    });
    if (!result.ok) return apiError(result.error, 400, result.fieldErrors);
    return json({ product: result.value }, 201);
  } catch (error) {
    console.error("POST /api/merchants/products failed", error);
    return apiError("We couldn't create that merch item. Please try again.", 500);
  }
}
