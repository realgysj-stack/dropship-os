import { apiError, json, preflightResponse } from "@/lib/api";
import { getItemCodeProductSlug, resolvePublicStore } from "@/lib/stores";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

/**
 * Rewrite one of a shop's item codes to the canonical product path.
 *
 * The item code is the shop's own (`STORE-003-0042`), so it is resolved against the shop in the
 * address rather than searched for globally: a code from another shop, a hidden listing or a
 * product that is no longer on sale is a 404, never a redirect into someone else's catalogue.
 */
export async function GET(
  _request: Request,
  ctx: { params: Promise<{ address: string; item: string }> },
) {
  const { address, item } = await ctx.params;
  const store = resolvePublicStore(String(address));
  if (!store || store.status !== "active") return apiError("That store does not exist.", 404);
  const productSlug = getItemCodeProductSlug(store, String(item));
  if (!productSlug) return apiError("That item does not exist.", 404);
  return json({ kind: "item", path: `/${store.slug}/${productSlug}` });
}
