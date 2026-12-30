import { apiError, json, preflightResponse } from "@/lib/api";
import { resolvePublicStore } from "@/lib/stores";
import { readStoreLayout } from "@/lib/store-layout";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

/**
 * The public page for a storefront, addressed by slug or store code. Only presentational props
 * are stored, so this exposes nothing about the owner or the shop's costs. The master store and
 * a closed shop answer 404 exactly like an unknown address.
 */
export async function GET(_request: Request, ctx: { params: Promise<{ address: string }> }) {
  const { address } = await ctx.params;
  const store = resolvePublicStore(String(address));
  if (!store || store.status !== "active") return apiError("That store does not exist.", 404);
  try {
    return json({ layout: readStoreLayout(store.id) });
  } catch (error) {
    console.error("GET /api/stores/[address]/layout failed", error);
    return apiError("We couldn't load this shop's page.", 500);
  }
}
