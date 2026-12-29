import { Link } from "../router";
import { discountPercent, stockState } from "../lib/format";
import type { Product } from "../lib/types";
import { Price, Stars } from "./ui";

export function ProductCard({ product, priority = false }: { product: Product; priority?: boolean }) {
  const stock = stockState(product.inventory);
  const off = discountPercent(product.priceCents, product.compareAtCents);

  return (
    <article className={`card${stock.purchasable ? "" : " card-out"}`}>
      <Link to={`/products/${product.slug}`} className="card-media" tabIndex={-1} aria-hidden="true">
        <img
          src={product.hero}
          alt=""
          loading={priority ? "eager" : "lazy"}
          decoding="async"
          width={600}
          height={750}
        />
        <span className="card-shade" />
      </Link>

      <div className="card-flags">
        {product.badge ? <span className="chip chip-solid">{product.badge}</span> : null}
        {off !== null ? <span className="chip chip-ember">−{off}%</span> : null}
        {!stock.purchasable ? <span className="chip chip-ink">Sold out</span> : null}
      </div>

      <div className="card-body">
        <p className="card-cat">{product.category}</p>
        <h3 className="card-title">
          <Link to={`/products/${product.slug}`}>{product.title}</Link>
        </h3>
        <p className="card-sub">{product.subtitle}</p>
        <div className="card-rating">
          <Stars rating={product.rating} reviews={product.reviews} />
          <span className="muted-sm">({product.reviews.toLocaleString("en-US")})</span>
        </div>
        <div className="card-foot">
          <Price priceCents={product.priceCents} compareAtCents={product.compareAtCents} />
          <span className={`stock stock-${stock.tone}`}>{stock.label}</span>
        </div>
      </div>
    </article>
  );
}
