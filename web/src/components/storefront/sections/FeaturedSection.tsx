import { ProductCard } from "../../ProductCard";
import type { FeaturedProps } from "../contract";

/** A hand-picked row of products pulled from the top of the catalogue. */
export function FeaturedSection({ store, products, title, subtitle, count, columns, channel }: FeaturedProps) {
  const shown = products.slice(0, count);

  return (
    <section className="sf-sec sf-sec-featured">
      <div className="sf-wrap">
        {title || subtitle ? (
          <div className="sf-head">
            {title ? <h2 className="sf-title">{title}</h2> : null}
            {subtitle ? <p className="sf-sub">{subtitle}</p> : null}
          </div>
        ) : null}

        {shown.length > 0 ? (
          <div className={`sf-products sf-products-${columns}`}>
            {shown.map((product) => (
              <ProductCard key={product.id} product={product} shop={store.slug} />
            ))}
          </div>
        ) : (
          <p className="sf-empty">{channel === "merch" ? "No merch listed yet." : channel === "dropshipping" ? "No dropshipping products listed yet." : "No products on the shelf yet."}</p>
        )}
      </div>
    </section>
  );
}
