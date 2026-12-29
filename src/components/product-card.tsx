import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { Product } from "@/lib/types";
import { money } from "@/lib/format";
import { Stars } from "./stars";

export function ProductCard({ product, priority = false }: { product: Product; priority?: boolean }) {
  const onSale = product.compareAt != null && product.compareAt > product.price;
  const badge = onSale ? "Sale" : product.tags.includes("new") ? "New" : product.tags.includes("bestseller") ? "Bestseller" : null;

  return (
    <Link href={`/products/${product.slug}`} className="group block">
      <div className="product-media rounded-2xl border border-line">
        {product.hero ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={product.hero} alt={product.title} loading={priority ? "eager" : "lazy"} />
        ) : null}
        {badge && product.inventory > 0 ? (
          <span className="pill absolute left-3 top-3 bg-white/90 text-ink backdrop-blur">{badge}</span>
        ) : null}
        {product.inventory === 0 ? (
          <span className="pill absolute left-3 top-3 bg-ink text-white">Sold out</span>
        ) : null}
        <span className="absolute right-3 top-3 grid size-9 translate-y-1 place-items-center rounded-full bg-white/90 text-ink opacity-0 backdrop-blur transition-all duration-300 group-hover:translate-y-0 group-hover:opacity-100">
          <ArrowUpRight className="size-4" />
        </span>
      </div>
      <div className="mt-4 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[15px] font-medium leading-snug">{product.title}</h3>
          <p className="mt-0.5 line-clamp-1 text-[13px] text-muted">{product.subtitle}</p>
        </div>
        <div className="text-right">
          <p className="text-[15px] font-medium tabular">{money(product.price)}</p>
          {onSale ? <p className="text-[12px] text-muted line-through tabular">{money(product.compareAt!)}</p> : null}
        </div>
      </div>
      <div className="mt-1.5 flex items-center gap-1.5 text-[12px] text-muted">
        <Stars rating={product.rating} />
        <span className="tabular">{product.rating.toFixed(1)}</span>
        <span className="text-line-strong">·</span>
        <span>{product.reviews.toLocaleString()} reviews</span>
      </div>
    </Link>
  );
}
