import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Link, useNavigate, useSearchParams } from "../router";
import { getStoreProfile, listProducts } from "../lib/api";
import { BRAND_NAME } from "../lib/brand";
import { useAsyncData } from "../lib/use-async-data";
import { ProductCard } from "../components/ProductCard";
import { EmptyState, ErrorNotice, ProductGridSkeleton, Skeleton } from "../components/ui";

const SORTS = [
  { value: "featured", label: "Featured" },
  { value: "price-asc", label: "Price: low to high" },
  { value: "price-desc", label: "Price: high to low" },
  { value: "rating", label: "Top rated" },
  { value: "newest", label: "Newest" },
] as const;

type SortValue = (typeof SORTS)[number]["value"];

function readSort(value: string | null): SortValue {
  return SORTS.some((option) => option.value === value) ? (value as SortValue) : "featured";
}

const EMPTY_CATALOGUE = { products: [], categories: [], total: 0 };

/** A single shop's storefront: its own poster hero, then the pieces it has shelved. */
export function ShopPage({ slug }: { slug: string }) {
  const searchParams = useSearchParams();
  const navigate = useNavigate();

  const profile = useAsyncData((signal) => getStoreProfile(slug, signal), [slug]);

  const urlCategory = searchParams.get("category") ?? "";
  const urlSort = readSort(searchParams.get("sort"));

  const [category, setCategory] = useState(urlCategory);
  const [sort, setSort] = useState<SortValue>(urlSort);
  const [query, setQuery] = useState(searchParams.get("q") ?? "");
  const [debouncedQuery, setDebouncedQuery] = useState(query);

  // Keep local filters in step with browser back/forward and header links.
  useEffect(() => {
    setCategory(urlCategory);
    setSort(urlSort);
  }, [urlCategory, urlSort, slug]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 280);
    return () => window.clearTimeout(timer);
  }, [query]);

  const shopIsOpen = profile.status !== "error";
  const catalogue = useAsyncData(
    (signal) =>
      shopIsOpen
        ? listProducts({
            category: category || undefined,
            sort,
            q: debouncedQuery || undefined,
            signal,
          })
        : Promise.resolve(EMPTY_CATALOGUE),
    [slug, shopIsOpen, category, sort, debouncedQuery],
  );

  const store = profile.data;
  const shopName = store?.name ?? slug;

  useEffect(() => {
    if (profile.status === "ready" && profile.data?.name) {
      document.title = `${profile.data.name} — ${BRAND_NAME}`;
    }
  }, [profile.status, profile.data?.name]);

  const accent = { "--shop-accent": store?.themeColor || "#e11d2a" } as CSSProperties;
  const categories = catalogue.data?.categories ?? [];
  const products = catalogue.data?.products ?? [];
  const total = catalogue.data?.total ?? products.length;
  const hasFilters = Boolean(category || debouncedQuery);

  const updateUrl = (nextCategory: string, nextSort: SortValue) => {
    const params = new URLSearchParams();
    if (nextCategory) params.set("category", nextCategory);
    if (nextSort !== "featured") params.set("sort", nextSort);
    const suffix = params.toString();
    navigate(`/${slug}${suffix ? `?${suffix}` : ""}`, { replace: true });
  };

  const onCategory = (name: string) => {
    setCategory(name);
    updateUrl(name, sort);
  };

  const onSort = (value: string) => {
    const next = readSort(value);
    setSort(next);
    updateUrl(category, next);
  };

  const clearFilters = () => {
    setCategory("");
    setQuery("");
    setDebouncedQuery("");
    setSort("featured");
    navigate(`/${slug}`, { replace: true });
  };

  const summary = useMemo(() => {
    if (catalogue.status === "loading" && !catalogue.data) return "Loading items";
    const label = total === 1 ? "1 item" : `${total} items`;
    if (debouncedQuery && category) return `${label} matching “${debouncedQuery}” in ${category}`;
    if (debouncedQuery) return `${label} matching “${debouncedQuery}”`;
    if (category) return `${label} in ${category}`;
    return label;
  }, [catalogue.status, catalogue.data, total, debouncedQuery, category]);

  return (
    <div className="page shop-page">
      <section className="shop-hero" style={accent}>
        <div className="shell shop-hero-inner">
          {profile.status === "error" ? (
            <div className="shop-hero-missing">
              <p className="eyebrow">Shop not found</p>
              <h1 className="shop-hero-name">{slug}</h1>
              <p className="shop-hero-tagline">There is no shop at this address, or it has closed its doors.</p>
              <div className="shop-hero-actions">
                <Link to="/shops" className="btn btn-solid">
                  Browse the shops
                </Link>
                <button type="button" className="btn btn-quiet" onClick={profile.reload}>
                  Try again
                </button>
              </div>
            </div>
          ) : (
            <>
              <p className="eyebrow">Shop</p>
              {store ? (
                <h1 className="shop-hero-name">{store.name}</h1>
              ) : (
                <Skeleton className="skeleton-title shop-hero-name-skeleton" />
              )}
              {store?.tagline ? <p className="shop-hero-tagline">{store.tagline}</p> : null}
              {store?.description ? <p className="shop-hero-desc">{store.description}</p> : null}
              <p className="shop-hero-meta">
                <span className="shop-hero-slug">/{slug}</span>
                <span aria-hidden="true"> · </span>
                <Link to="/shops" className="text-link">
                  All shops
                </Link>
              </p>
            </>
          )}
        </div>
      </section>

      {profile.status === "error" ? null : (
        <section className="section section-tight" aria-labelledby="shop-all-title">
          <div className="shell">
            <div className="section-head">
              <div>
                <p className="eyebrow">The shelf</p>
                <h2 className="section-title" id="shop-all-title">
                  Shop all
                </h2>
              </div>
              <p className="results-count" role="status" aria-live="polite">
                {summary}
              </p>
            </div>

            <section className="filters" aria-label={`Filter what ${shopName} sells`}>
              <div className="filter-search">
                <label className="filter-label" htmlFor="shop-search">
                  Search this shop
                </label>
                <div className="search-field">
                  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
                    <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
                    <path d="M16 16l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                  </svg>
                  <input
                    id="shop-search"
                    className="input search-input"
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Headphones, lamp, bottle…"
                    autoComplete="off"
                  />
                </div>
              </div>

              <div className="filter-sort">
                <label className="filter-label" htmlFor="shop-sort">
                  Sort by
                </label>
                <select id="shop-sort" className="input select" value={sort} onChange={(event) => onSort(event.target.value)}>
                  {SORTS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
            </section>

            {categories.length > 0 ? (
              <div className="chip-row" role="group" aria-label="Filter by category">
                <button
                  type="button"
                  className={`chip chip-filter${category === "" ? " is-active" : ""}`}
                  aria-pressed={category === ""}
                  onClick={() => onCategory("")}
                >
                  All
                </button>
                {categories.map((option) => (
                  <button
                    key={option.name}
                    type="button"
                    className={`chip chip-filter${category === option.name ? " is-active" : ""}`}
                    aria-pressed={category === option.name}
                    onClick={() => onCategory(option.name)}
                  >
                    {option.name}
                    <span className="chip-count">{option.count}</span>
                  </button>
                ))}
              </div>
            ) : null}

            {catalogue.status === "error" ? (
              <ErrorNotice
                title="We couldn't load this shop's shelf"
                message={catalogue.error ?? "Please try again in a moment."}
                onRetry={catalogue.reload}
              />
            ) : catalogue.status === "loading" && !catalogue.data ? (
              <ProductGridSkeleton count={4} note="Loading items" />
            ) : products.length === 0 && !hasFilters ? (
              <EmptyState
                title={`${shopName} hasn't shelved anything yet`}
                message="The shop is open, but its shelves are still empty. Check back shortly."
              >
                <Link to="/shops" className="btn btn-solid">
                  Browse other shops
                </Link>
              </EmptyState>
            ) : products.length === 0 ? (
              <EmptyState
                title="Nothing matches that"
                message="Try a broader term, another category, or clear the filters to see the whole shelf."
              >
                <button type="button" className="btn btn-solid" onClick={clearFilters}>
                  Clear filters
                </button>
              </EmptyState>
            ) : (
              <div
                className={`product-grid${catalogue.status === "loading" ? " is-updating" : ""}`}
                aria-busy={catalogue.status === "loading"}
              >
                {products.map((product, index) => (
                  <ProductCard product={product} key={product.id} shop={slug} priority={index < 2} />
                ))}
              </div>
            )}

            {hasFilters ? (
              <p className="shop-all-reset">
                <button type="button" className="text-link text-link-block" onClick={clearFilters}>
                  Shop all of {shopName}
                </button>
              </p>
            ) : null}
          </div>
        </section>
      )}
    </div>
  );
}
