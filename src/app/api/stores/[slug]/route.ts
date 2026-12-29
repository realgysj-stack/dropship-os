import { apiError, json, preflightResponse } from "@/lib/api";
import { getStoreBySlug, storeCode } from "@/lib/stores";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

/** Public identity of a storefront: branding and address, never costs or owner data. */
export async function GET(_request: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const store = getStoreBySlug(String(slug).toLowerCase());
  if (!store || store.status !== "active") return apiError("That store does not exist.", 404);
  return json({
    store: {
      slug: store.slug,
      name: store.name,
      tagline: store.tagline,
      description: store.description,
      themeColor: store.themeColor,
      currency: store.currency,
      isMaster: store.isMaster,
      code: storeCode(store),
    },
  });
}
