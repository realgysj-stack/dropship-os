import { getCategories, listProducts } from "@/lib/queries";
import { apiError, json, preflightResponse, readStoreSlug } from "@/lib/api";
import { getStoreBySlug, getStoreCategories, listStoreProducts } from "@/lib/stores";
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
  const search = (params.get("q") ?? "").trim().slice(0, 100) || undefined;

  try {
    // `?store=` scopes the shop to one merchant's listings at that merchant's prices;
    // without it the response is the master catalogue, which keeps the contract stable.
    const storeParam = ((params.get("store") ?? "").trim() || readStoreSlug(request) || "").toLowerCase();
    // A named store must exist and be open. Falling back to the master catalogue here would
    // serve master prices to a suspended shop's URL and hide the mistake.
    const store = storeParam ? getStoreBySlug(storeParam) : null;
    if (storeParam && (!store || store.status !== "active")) {
      return apiError("That store does not exist.", 404);
    }
    const scoped = store && !store.isMaster;
    const products = scoped
      ? listStoreProducts(store.id, { category, search, sort })
      : listProducts({ category, search, sort });
    return json({
      products: products.map(toApiProduct),
      categories: scoped ? getStoreCategories(store.id) : getCategories(),
      total: products.length,
      store: store ? { slug: store.slug, name: store.name, isMaster: store.isMaster } : null,
    });
  } catch (error) {
    console.error("GET /api/products failed", error);
    return apiError("We couldn't load the catalogue. Please try again.", 500);
  }
}
