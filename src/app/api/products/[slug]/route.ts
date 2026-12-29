import { getProductBySlug } from "@/lib/queries";
import { apiError, json, preflightResponse } from "@/lib/api";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

const BADGES = ["bestseller", "new", "sale", "limited"];

function badgeFor(tags: string[]): string | null {
  const hit = tags.find((tag) => BADGES.includes(tag.toLowerCase()));
  return hit ?? null;
}

export async function GET(_request: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;

  try {
    const product = getProductBySlug(slug);
    if (!product || product.status === "archived") {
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
