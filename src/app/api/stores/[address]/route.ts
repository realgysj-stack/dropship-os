import { apiError, json, preflightResponse } from "@/lib/api";
import { resolvePublicStore, storeCode } from "@/lib/stores";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

/**
 * Public identity of a storefront, addressed by slug or by store code: branding and address,
 * never costs or owner data. The master store owns the catalogue but is not a public shop, so it
 * answers 404 exactly like an unknown address.
 */
export async function GET(_request: Request, ctx: { params: Promise<{ address: string }> }) {
  const { address } = await ctx.params;
  const store = resolvePublicStore(String(address));
  if (!store || store.status !== "active") return apiError("That store does not exist.", 404);
  return json({
    store: {
      slug: store.slug,
      name: store.name,
      tagline: store.tagline,
      description: store.description,
      themeColor: store.themeColor,
      currency: store.currency,
      code: storeCode(store),
    },
  });
}
