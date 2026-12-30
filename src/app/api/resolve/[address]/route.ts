import { apiError, json, preflightResponse } from "@/lib/api";
import { resolvePublicStore } from "@/lib/stores";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

/**
 * Rewrite a shop address to the storefront path it stands for.
 *
 * A storefront can be reached by slug or by store code, but only one canonical path should be
 * linked or indexed, so this answers where a code address belongs. The path is always relative
 * and URL-safe: no host and no query, so the caller decides the origin.
 */
export async function GET(_request: Request, ctx: { params: Promise<{ address: string }> }) {
  const { address } = await ctx.params;
  const store = resolvePublicStore(String(address));
  if (!store || store.status !== "active") return apiError("That store does not exist.", 404);
  return json({ kind: "store", path: `/${store.slug}` });
}
