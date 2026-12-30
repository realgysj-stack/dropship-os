import { json, preflightResponse } from "@/lib/api";
import { listPublicStores, storeCode } from "@/lib/stores";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

/**
 * The public shop directory: every live shop, ordered by name, with how many products it sells.
 * The master store is not a shopfront, so it never appears here, and neither does a shop that is
 * suspended, pending its licence or otherwise not active.
 */
export async function GET() {
  const stores = listPublicStores().map((store) => ({
    slug: store.slug,
    name: store.name,
    tagline: store.tagline,
    themeColor: store.themeColor,
    currency: store.currency,
    code: storeCode(store),
    itemCount: store.itemCount,
  }));
  return json({ stores });
}
