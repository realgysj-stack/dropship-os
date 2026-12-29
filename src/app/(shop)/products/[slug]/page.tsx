import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, Leaf, PackageCheck, RefreshCcw } from "lucide-react";
import { getProductBySlug, getRelatedProducts } from "@/lib/queries";
import { money } from "@/lib/format";
import { Stars } from "@/components/stars";
import { AddToCart } from "@/components/add-to-cart";
import { ProductGallery } from "@/components/product-gallery";
import { ProductCard } from "@/components/product-card";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const product = getProductBySlug(slug);
  if (!product) return { title: "Product not found" };
  return { title: product.title, description: product.subtitle };
}

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const product = getProductBySlug(slug);
  if (!product || product.status === "archived") notFound();

  const related = getRelatedProducts(product);
  const onSale = product.compareAt != null && product.compareAt > product.price;
  const discount = onSale ? Math.round(((product.compareAt! - product.price) / product.compareAt!) * 100) : 0;

  return (
    <div className="shell py-8">
      <nav className="flex items-center gap-1.5 text-[12px] text-muted">
        <Link href="/" className="hover:text-ink">Home</Link>
        <ChevronRight className="size-3" />
        <Link href="/products" className="hover:text-ink">Shop</Link>
        <ChevronRight className="size-3" />
        <Link href={`/products?category=${encodeURIComponent(product.category)}`} className="hover:text-ink">
          {product.category}
        </Link>
        <ChevronRight className="size-3" />
        <span className="text-ink">{product.title}</span>
      </nav>

      <div className="mt-7 grid gap-10 lg:grid-cols-2 lg:gap-16">
        <ProductGallery images={product.images.length ? product.images : [product.hero]} title={product.title} />

        <div className="lg:pt-2">
          <div className="flex flex-wrap items-center gap-2">
            {onSale ? <span className="pill bg-ember text-white">Save {discount}%</span> : null}
            {product.tags.includes("bestseller") ? <span className="pill bg-moss-soft text-moss">Bestseller</span> : null}
            {product.tags.includes("new") ? <span className="pill bg-[#fbf0dc] text-[#8a5a12]">New</span> : null}
            <span className="pill bg-white text-muted">{product.category}</span>
          </div>

          <h1 className="mt-4 text-[clamp(1.9rem,3.5vw,2.7rem)] leading-[1.05]">{product.title}</h1>
          <p className="mt-2 text-[15px] text-muted">{product.subtitle}</p>

          <div className="mt-3 flex items-center gap-2 text-[13px]">
            <Stars rating={product.rating} size={14} />
            <span className="font-medium tabular">{product.rating.toFixed(1)}</span>
            <span className="text-muted">· {product.reviews.toLocaleString()} reviews</span>
          </div>

          <div className="mt-6 flex items-baseline gap-3">
            <span className="text-3xl font-medium tabular">{money(product.price)}</span>
            {onSale ? <span className="text-lg text-muted line-through tabular">{money(product.compareAt!)}</span> : null}
          </div>

          <div className="mt-8">
            <AddToCart product={product} />
          </div>

          <div className="mt-8 grid gap-x-6 gap-y-3 border-t border-line pt-6 text-[13px] sm:grid-cols-3">
            {[
              { icon: PackageCheck, label: "Ships in 24h", sub: "from nearest hub" },
              { icon: RefreshCcw, label: "30-day returns", sub: "free & easy" },
              { icon: Leaf, label: "Carbon neutral", sub: "on every order" },
            ].map(({ icon: Icon, label, sub }) => (
              <div key={label} className="flex items-start gap-2.5">
                <Icon className="mt-0.5 size-4 shrink-0 text-moss" />
                <div>
                  <p className="font-medium leading-tight">{label}</p>
                  <p className="text-muted">{sub}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-8 space-y-6 border-t border-line pt-6">
            <div>
              <p className="label">Why people buy it</p>
              <ul className="mt-2 space-y-2">
                {product.features.map((f) => (
                  <li key={f} className="flex items-start gap-2.5 text-[14px] text-ink-soft">
                    <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-ember" />
                    {f}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="label">The detail</p>
              <p className="mt-2 text-[14px] leading-relaxed text-ink-soft">{product.description}</p>
            </div>
            <div className="grid gap-4 rounded-2xl bg-paper-2 p-5 text-[13px] sm:grid-cols-2">
              <div>
                <p className="text-muted">Sourced from</p>
                <p className="mt-0.5 font-medium">{product.supplierName ?? "In-house"}</p>
              </div>
              <div>
                <p className="text-muted">Typical delivery</p>
                <p className="mt-0.5 font-medium">3-8 business days</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {related.length > 0 ? (
        <section className="mt-24">
          <div className="flex items-end justify-between">
            <h2 className="text-[clamp(1.6rem,2.8vw,2.2rem)]">You might also like</h2>
            <Link href="/products" className="link-underline text-sm font-medium">
              Shop all
            </Link>
          </div>
          <div className="mt-8 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
            {related.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
