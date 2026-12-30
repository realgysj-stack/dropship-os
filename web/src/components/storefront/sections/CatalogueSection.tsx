import { useId, type ReactNode } from "react";
import { ProductCard } from "../../ProductCard";
import type { CatalogueProps } from "../contract";

const SORTS: { value: string; label: string }[] = [
  { value: "featured", label: "Featured" },
  { value: "price-asc", label: "Price: low to high" },
  { value: "price-desc", label: "Price: high to low" },
  { value: "rating", label: "Top rated" },
  { value: "newest", label: "Newest" },
];

/**
 * The full product listing. It renders whatever slice the renderer hands it and stays purely
 * presentational: search, sort and category state live in the renderer's controls object.
 */
export function CatalogueSection({
  store,
  products,
  categories,
  title,
  subtitle,
  showSearch,
  showSort,
  columns,
  channel,
  controls,
}: CatalogueProps) {
  const searchId = useId();
  const sortId = useId();
  const status = controls?.status ?? "ready";

  let body: ReactNode;
  if (status === "loading") {
    body = <p className="sf-loading">Loading items…</p>;
  } else if (status === "error") {
    body = (
      <>
        <p className="sf-error">We could not load these products.</p>
        {controls ? (
          <button type="button" className="sf-cta" onClick={controls.onRetry}>
            Try again
          </button>
        ) : null}
      </>
    );
  } else if (products.length === 0) {
    body = (
      <>
        <p className="sf-empty">
          {controls?.hasFilters
            ? "No products match your filters."
            : channel === "merch"
              ? "No merch listed yet."
              : channel === "dropshipping"
                ? "No dropshipping products listed yet."
                : "No products on the shelf yet."}
        </p>
        {controls?.hasFilters ? (
          <button type="button" className="sf-chip" onClick={controls.onClear}>
            Clear filters
          </button>
        ) : null}
      </>
    );
  } else {
    body = (
      <div className={`sf-products sf-products-${columns}`}>
        {products.map((product) => (
          <ProductCard key={product.id} product={product} shop={store.slug} />
        ))}
      </div>
    );
  }

  return (
    <section className="sf-sec sf-sec-catalogue">
      <div className="sf-wrap">
        {title || subtitle ? (
          <div className="sf-head">
            {title ? <h2 className="sf-title">{title}</h2> : null}
            {subtitle ? <p className="sf-sub">{subtitle}</p> : null}
          </div>
        ) : null}

        {controls ? (
          <div className="sf-tools">
            {showSearch ? (
              <label className="sf-search" htmlFor={searchId}>
                <span className="sr-only">Search products</span>
                <input
                  id={searchId}
                  className="sf-search-input"
                  type="search"
                  placeholder="Search products"
                  value={controls.query}
                  onChange={(event) => controls.onQuery(event.target.value)}
                />
              </label>
            ) : null}

            {showSort ? (
              <>
                <label className="sr-only" htmlFor={sortId}>
                  Sort products
                </label>
                <select
                  id={sortId}
                  className="sf-sort"
                  value={controls.sort}
                  onChange={(event) => controls.onSort(event.target.value)}
                >
                  {SORTS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </>
            ) : null}

            {categories.length > 0 ? (
              <div className="sf-chips">
                <button
                  type="button"
                  className={`sf-chip${controls.activeCategory ? "" : " is-active"}`}
                  aria-pressed={controls.activeCategory === ""}
                  onClick={() => controls.onCategory("")}
                >
                  All
                </button>
                {categories.map((category) => {
                  const active = controls.activeCategory === category.name;
                  return (
                    <button
                      key={category.name}
                      type="button"
                      className={`sf-chip${active ? " is-active" : ""}`}
                      aria-pressed={active}
                      onClick={() => controls.onCategory(category.name)}
                    >
                      {category.name}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : null}

        {controls?.summary ? (
          <p className="sf-count" aria-live="polite">
            {controls.summary}
          </p>
        ) : null}

        {body}
      </div>
    </section>
  );
}
