import { apiError, json, preflightResponse, readJsonBody } from "@/lib/api";
import { bearerToken, resolveMerchantSession, updateMerchantListing } from "@/lib/merchants";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

/** Change the price or visibility of a listing that belongs to the signed-in merchant. */
export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const merchant = resolveMerchantSession(bearerToken(request));
  if (!merchant) return apiError("Sign in to your merchant account.", 401);
  try {
    const { id } = await ctx.params;
    const listingId = Number(id);
    if (!Number.isInteger(listingId) || listingId <= 0) return apiError("That listing does not exist.", 404);

    const parsed = await readJsonBody(request);
    if (!parsed.ok) return parsed.response;
    const patch: { priceCents?: number; visible?: boolean } = {};
    if (parsed.body.priceCents !== undefined) patch.priceCents = Number(parsed.body.priceCents);
    if (parsed.body.visible !== undefined) patch.visible = parsed.body.visible === true || parsed.body.visible === "true";

    const result = updateMerchantListing(merchant, listingId, patch);
    if (!result.ok) return apiError(result.error, 404);
    return json({ listing: result.value });
  } catch (error) {
    console.error("PATCH /api/merchants/listings failed", error);
    return apiError("We couldn't update that listing. Please try again.", 500);
  }
}
