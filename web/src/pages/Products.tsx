import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "../router";
import { listProducts } from "../lib/api";
import { useAsyncData } from "../lib/use-async-data";
import { ProductCard } from "../components/ProductCard";
import { EmptyState, ErrorNotice, ProductGridSkeleton } from "../components/ui";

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

export function ProductsPage() {
  const searchParams = useSearchParams();
  const navigate = useNavigate();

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
  }, [urlCategory, urlSort]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 280);
    return () => window.clearTimeout(timer);
  }, [query]);

  const catalogue = useAsyncData(
    (signal) =>
      listProducts({
        category: category || undefined,
        sort,
        q: debouncedQuery || undefined,
        signal,
      }),
    [category, sort, debouncedQuery],
  );

  const categories = catalogue.data?.categories ?? [];
  const products = catalogue.data?.products ?? [];
  const total = catalogue.data?.total ?? products.length;
  const hasFilters = Boolean(category || debouncedQuery);

  const updateUrl = (nextCategory: string, nextSort: SortValue) => {
    const params = new URLSearchParams();
    if (nextCategory) params.set("category", nextCategory);
    if (nextSort !== "featured") params.set("sort", nextSort);
    const suffix = params.toString();
    navigate(`/products${suffix ? `?${suffix}` : ""}`, { replace: true });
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
    navigate("/products", { replace: true });
  };

  const summary = useMemo(() => {
    if (catalogue.status === "loading" && !catalogue.data) return "Loading products";
    const label = total === 1 ? "1 product" : `${total} products`;
    if (debouncedQuery && category) return `${label} matching “${debouncedQuery}” in ${category}`;
    if (debouncedQuery) return `${label} matching “${debouncedQuery}”`;
    if (category) return `${label} in ${category}`;
    return label;
  }, [catalogue.status, catalogue.data, total, debouncedQuery, category]);

  return (
    <div className="page">
      <div className="shell">
        <header className="page-head">
          <p className="eyebrow">The catalogue</p>
          <h1 className="page-title">Everything we make room for</h1>
          <p className="page-lede">
            A deliberately short list. Filter by room, sort by what matters, and every price already includes our
            margin — no invented discounts.
          </p>
        </header>

        <section className="filters" aria-label="Filter products">
          <div className="filter-search">
            <label className="filter-label" htmlFor="product-search">
              Search products
            </label>
            <div className="search-field">
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
                <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
                <path d="M16 16l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
              <input
                id="product-search"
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
            <label className="filter-label" htmlFor="product-sort">
              Sort by
            </label>
            <select id="product-sort" className="input select" value={sort} onChange={(event) => onSort(event.target.value)}>
              {SORTS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </section>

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

        <div className="results-bar">
          <p className="results-count" role="status" aria-live="polite">
            {summary}
          </p>
          {hasFilters ? (
            <button type="button" className="text-link text-link-block" onClick={clearFilters}>
              Clear filters
            </button>
          ) : null}
        </div>

        {catalogue.status === "error" ? (
          <ErrorNotice
            title="We couldn't load these products"
            message={catalogue.error ?? "Please try again in a moment."}
            onRetry={catalogue.reload}
          />
        ) : catalogue.status === "loading" && !catalogue.data ? (
          <ProductGridSkeleton count={6} note="Loading products" />
        ) : products.length === 0 ? (
          <EmptyState
            title="Nothing matches that yet"
            message="Try a broader term, another room, or clear the filters to see the full catalogue."
          >
            <button type="button" className="btn btn-solid" onClick={clearFilters}>
              Clear filters
            </button>
            <Link to="/policies/contact" className="btn btn-quiet">
              Ask us to source it
            </Link>
          </EmptyState>
        ) : (
          <div className={`product-grid${catalogue.status === "loading" ? " is-updating" : ""}`} aria-busy={catalogue.status === "loading"}>
            {products.map((product, index) => (
              <ProductCard product={product} key={product.id} priority={index < 2} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
