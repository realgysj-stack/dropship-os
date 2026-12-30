import { apiError, json, preflightResponse, readStoreSlug } from "@/lib/api";
import { getStoreCategories, listStoreProducts, resolvePublicStore } from "@/lib/stores";
import type { Product } from "@/lib/types";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

const SORTS = ["featured", "price-asc", "price-desc", "rating", "newest"] as const;
type Sort = (typeof SORTS)[number];

const BADGES = ["bestseller", "new", "sale", "limited"];

function badgeFor(tags: string[]): string | null {
  const hit = tags.find((tag) => BADGES.includes(tag.toLowerCase()));
  return hit ?? null;
}

function toApiProduct(product: Product) {
  return {
    id: product.id,
    slug: product.slug,
    title: product.title,
    subtitle: product.subtitle,
    hero: product.hero,
    priceCents: product.price,
    compareAtCents: product.compareAt,
    rating: product.rating,
    reviews: product.reviews,
    inventory: product.inventory,
    category: product.category,
    channel: product.supplierId == null ? "merch" : "dropshipping",
    badge: badgeFor(product.tags),
  };
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;

  const rawSort = (params.get("sort") ?? "").trim();
  if (rawSort && !(SORTS as readonly string[]).includes(rawSort)) {
    return apiError("Choose a valid sort order.", 400, { sort: `Sort must be one of ${SORTS.join(", ")}.` });
  }
  const sort = (rawSort || "featured") as Sort;

  const category = (params.get("category") ?? "").trim() || undefined;
  const rawChannel = (params.get("channel") ?? "").trim();
  if (rawChannel && rawChannel !== "merch" && rawChannel !== "dropshipping") {
    return apiError("Choose Merch or Dropshipping.", 400, { channel: "Channel must be merch or dropshipping." });
  }
  const channel = rawChannel ? (rawChannel as "merch" | "dropshipping") : undefined;
  const search = (params.get("q") ?? "").trim().slice(0, 100) || undefined;

  try {
    // Every public catalogue read belongs to one shop, named by `?store=` or `X-Store-Slug` as a
    // slug or a store code. The master store owns the catalogue but is not a public shop, so a
    // request that names nothing — or names the master store, an unknown shop or a closed one —
    // is a 404 rather than the master catalogue.
    const address = (params.get("store") ?? "").trim() || readStoreSlug(request) || "";
    const store = resolvePublicStore(address);
    if (!store || store.status !== "active") return apiError("That shop does not exist.", 404);

    const products = listStoreProducts(store.id, { category, search, sort, channel });
    return json({
      products: products.map(toApiProduct),
      categories: getStoreCategories(store.id, channel),
      total: products.length,
      store: { slug: store.slug, name: store.name },
    });
  } catch (error) {
    console.error("GET /api/products failed", error);
    return apiError("We couldn't load the catalogue. Please try again.", 500);
  }
}
