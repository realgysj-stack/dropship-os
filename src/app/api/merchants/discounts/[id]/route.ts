import { apiError, json, noContent, preflightResponse, readJsonBody } from "@/lib/api";
import { bearerToken, resolveMerchantSession } from "@/lib/merchants";
import { deleteStoreDiscount, updateStoreDiscount } from "@/lib/merchant-settings";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

/** Another store's id is indistinguishable from a missing one: both are 404. */
function parseId(raw: string): number | null {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** Change the active flag, expiry, usage cap or value of one of the merchant's own codes. */
export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const merchant = resolveMerchantSession(bearerToken(request));
  if (!merchant) return apiError("Sign in to your merchant account.", 401);
  try {
    const { id: rawId } = await ctx.params;
    const id = parseId(rawId);
    if (id === null) return apiError("That code does not exist.", 404);

    const parsed = await readJsonBody(request);
    if (!parsed.ok) return parsed.response;
    const body = parsed.body;

    const patch: {
      active?: boolean;
      expiresAt?: string | null;
      maxUses?: number | null;
      value?: number;
    } = {};
    if (body.active !== undefined) patch.active = body.active as boolean;
    if (body.expiresAt !== undefined) patch.expiresAt = body.expiresAt as string | null;
    if (body.maxUses !== undefined) patch.maxUses = body.maxUses === null ? null : Number(body.maxUses);
    if (body.value !== undefined) patch.value = Number(body.value);

    const result = updateStoreDiscount(merchant, id, patch);
    if (!result.ok) {
      return apiError(result.error, result.notFound ? 404 : 400, result.fieldErrors);
    }
    return json({ discount: result.value });
  } catch (error) {
    console.error("PATCH /api/merchants/discounts/[id] failed", error);
    return apiError("We couldn't update that code. Please try again.", 500);
  }
}

/** Remove a code from the merchant's own shop. */
export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const merchant = resolveMerchantSession(bearerToken(request));
  if (!merchant) return apiError("Sign in to your merchant account.", 401);
  try {
    const { id: rawId } = await ctx.params;
    const id = parseId(rawId);
    if (id === null) return apiError("That code does not exist.", 404);
    const result = deleteStoreDiscount(merchant, id);
    if (!result.ok) return apiError(result.error, 404);
    return noContent();
  } catch (error) {
    console.error("DELETE /api/merchants/discounts/[id] failed", error);
    return apiError("We couldn't delete that code. Please try again.", 500);
  }
}
