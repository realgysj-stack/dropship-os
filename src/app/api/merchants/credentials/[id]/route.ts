import { apiError, noContent, preflightResponse } from "@/lib/api";
import { bearerToken, resolveMerchantSession } from "@/lib/merchants";
import { deleteStoreCredential } from "@/lib/credentials";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

/** Delete one supplier credential, only when the token's store owns it. */
export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const merchant = resolveMerchantSession(bearerToken(request));
  if (!merchant) return apiError("Sign in to your merchant account.", 401);
  try {
    const { id: rawId } = await ctx.params;
    const id = Number(rawId);
    if (!Number.isInteger(id) || id <= 0) return apiError("That credential does not exist.", 404);
    const result = deleteStoreCredential(merchant.storeId, id);
    if (!result.ok) return apiError(result.error, 404);
    return noContent();
  } catch (error) {
    console.error("DELETE /api/merchants/credentials/[id] failed", error);
    return apiError("We couldn't delete that credential. Please try again.", 500);
  }
}
