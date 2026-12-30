import { apiError, json, preflightResponse, readStoreSlug } from "@/lib/api";
import { getStoreProductBySlug, resolvePublicStore } from "@/lib/stores";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

const BADGES = ["bestseller", "new", "sale", "limited"];

function badgeFor(tags: string[]): string | null {
  const hit = tags.find((tag) => BADGES.includes(tag.toLowerCase()));
  return hit ?? null;
}

export async function GET(request: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;

  try {
    // One product is always read through the shop that sells it, so its price is that shop's own
    // listing price. Without a real shop there is no product to show: the master catalogue is not
    // publicly addressable, so that case is a 404 like any unknown shop.
    const address = (new URL(request.url).searchParams.get("store") ?? "").trim() || readStoreSlug(request) || "";
    const store = resolvePublicStore(address);
    if (!store || store.status !== "active") return apiError("That shop does not exist.", 404);

    const product = getStoreProductBySlug(store.id, slug);
    if (!product) {
      return apiError("We couldn't find that product.", 404);
    }

    return json({
      product: {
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
        description: product.description,
        features: product.features,
        images: product.images,
        supplierName: product.supplierName,
        variants: product.variants.map((variant) => ({
          id: variant.id,
          name: variant.name,
          swatch: variant.swatch,
          priceDeltaCents: variant.priceDelta,
          inventory: variant.inventory,
        })),
      },
    });
  } catch (error) {
    console.error("GET /api/products/[slug] failed", { slug, error });
    return apiError("We couldn't load that product. Please try again.", 500);
  }
}
