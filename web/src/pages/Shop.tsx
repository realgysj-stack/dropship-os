import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "../router";
import { getStoreLayout, getStoreProfile, listProducts } from "../lib/api";
import { BRAND_NAME } from "../lib/brand";
import { useAsyncData } from "../lib/use-async-data";
import { StorefrontRenderer } from "../components/storefront/StorefrontRenderer";
import type { CatalogueControls } from "../components/storefront/contract";
import type { StoreLayout } from "../lib/types";
import { ProductGridSkeleton, Skeleton } from "../components/ui";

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

/** A single shop's storefront: exactly the page its owner saved, and nothing else. */
export function ShopPage({ slug }: { slug: string }) {
  const searchParams = useSearchParams();
  const navigate = useNavigate();

  const profile = useAsyncData((signal) => getStoreProfile(slug, signal), [slug]);

  const urlCategory = searchParams.get("category") ?? "";
  const urlSort = readSort(searchParams.get("sort"));
  const urlChannel = searchParams.get("channel") === "dropshipping" ? "dropshipping" : "merch";

  const [category, setCategory] = useState(urlCategory);
  const [sort, setSort] = useState<SortValue>(urlSort);
  const [channel, setChannel] = useState<"merch" | "dropshipping">(urlChannel);
  const [query, setQuery] = useState(searchParams.get("q") ?? "");
  const [debouncedQuery, setDebouncedQuery] = useState(query);

  // Keep local filters in step with browser back/forward and header links.
  useEffect(() => {
    setCategory(urlCategory);
    setSort(urlSort);
    setChannel(urlChannel);
  }, [urlCategory, urlSort, urlChannel, slug]);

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
            channel,
            q: debouncedQuery || undefined,
            signal,
          })
        : Promise.resolve(EMPTY_CATALOGUE),
    [slug, shopIsOpen, category, sort, channel, debouncedQuery],
  );

  // The merchant's own page. A shop that has never saved one has an empty page, so an empty
  // section list is a real answer and renders as a blank storefront rather than an error.
  const savedLayout = useAsyncData<StoreLayout | null>(
    (signal) => (shopIsOpen ? getStoreLayout(slug, signal) : Promise.resolve(null)),
    [slug, shopIsOpen],
  );

  const store = profile.data;
  const shopName = store?.name ?? slug;

  useEffect(() => {
    if (profile.status === "ready" && profile.data?.name) {
      document.title = `${profile.data.name} — ${BRAND_NAME}`;
    }
  }, [profile.status, profile.data?.name]);

  // The page is the merchant's own document and nothing else. There is no built-in template to
  // stand in for it: if it cannot be read we say so and offer a retry, rather than quietly
  // dressing the shop in a page its owner never wrote.
  const layout = useMemo(() => savedLayout.data ?? null, [savedLayout.data]);

  const categories = catalogue.data?.categories ?? [];
  const products = catalogue.data?.products ?? [];
  const total = catalogue.data?.total ?? products.length;
  const hasFilters = Boolean(category || debouncedQuery);

  const updateUrl = (nextCategory: string, nextSort: SortValue, nextChannel: "merch" | "dropshipping" = channel) => {
    const params = new URLSearchParams();
    params.set("channel", nextChannel);
    if (nextCategory) params.set("category", nextCategory);
    if (nextSort !== "featured") params.set("sort", nextSort);
    const suffix = params.toString();
    navigate(`/${slug}${suffix ? `?${suffix}` : ""}`, { replace: true });
  };

  const onChannel = (next: "merch" | "dropshipping") => {
    setChannel(next);
    setCategory("");
    setQuery("");
    setDebouncedQuery("");
    setSort("featured");
    updateUrl("", "featured", next);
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
    navigate(`/${slug}?channel=${channel}`, { replace: true });
  };

  const summary = useMemo(() => {
    if (catalogue.status === "loading" && !catalogue.data) return "Loading items";
    const label = total === 1 ? "1 item" : `${total} items`;
    if (debouncedQuery && category) return `${label} matching “${debouncedQuery}” in ${category}`;
    if (debouncedQuery) return `${label} matching “${debouncedQuery}”`;
    if (category) return `${label} in ${category}`;
    return label;
  }, [catalogue.status, catalogue.data, total, debouncedQuery, category]);

  // Everything the catalogue section needs to drive this page's filters and read its results.
  const controls: CatalogueControls = {
    query,
    onQuery: (value: string) => setQuery(value),
    sort,
    onSort,
    activeCategory: category,
    onCategory,
    summary,
    // Keep the shelf on screen while a new filter loads; only an empty first load shows the skeleton.
    status: catalogue.data ? "ready" : catalogue.status,
    hasFilters,
    onClear: clearFilters,
    onRetry: catalogue.reload,
  };

  if (profile.status !== "error" && (!store || (savedLayout.status === "loading" && !savedLayout.data))) {
    return (
      <div className="page shop-page">
        <section className="shop-hero">
          <div className="shell shop-hero-inner">
            <p className="eyebrow">Shop</p>
            <Skeleton className="skeleton-title shop-hero-name-skeleton" />
          </div>
        </section>
        <section className="section section-tight">
          <div className="shell">
            <ProductGridSkeleton count={4} note="Loading items" />
          </div>
        </section>
      </div>
    );
  }

  if (profile.status === "error" || !store) {
    return (
      <div className="page shop-page">
        <section className="shop-hero">
          <div className="shell shop-hero-inner">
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
          </div>
        </section>
      </div>
    );
  }

  if (!layout) {
    return (
      <div className="page shop-page">
        <section className="shop-hero">
          <div className="shell shop-hero-inner">
            <div className="shop-hero-missing">
              <p className="eyebrow">Shop page</p>
              <h1 className="shop-hero-name">{shopName}</h1>
              <p className="shop-hero-tagline">
                We couldn't open this shop's page just now. Nothing is lost — a second try usually opens it.
              </p>
              <div className="shop-hero-actions">
                <button type="button" className="btn btn-solid" onClick={savedLayout.reload}>
                  Try again
                </button>
                <Link to="/shops" className="btn btn-quiet">
                  Browse the shops
                </Link>
              </div>
            </div>
          </div>
        </section>
      </div>
    );
  }

  // A page without a hero has no visible top-level heading, so name the shop for screen readers.
  const hasHero = layout.sections.some((section) => section.visible && section.type === "hero");

  return (
    <div className="page shop-page">
      {hasHero ? null : <h1 className="sr-only">{shopName}</h1>}
      <div className="shop-channel-tabs shell" role="tablist" aria-label="Store sections">
        <button
          type="button"
          role="tab"
          aria-selected={channel === "merch"}
          className={`shop-channel-tab${channel === "merch" ? " is-active" : ""}`}
          onClick={() => onChannel("merch")}
        >
          Merch
          <span>Original designs from {shopName}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={channel === "dropshipping"}
          className={`shop-channel-tab${channel === "dropshipping" ? " is-active" : ""}`}
          onClick={() => onChannel("dropshipping")}
        >
          Shop
          <span>Curated products shipped by suppliers</span>
        </button>
      </div>
      <StorefrontRenderer
        layout={layout}
        store={store}
        products={products}
        categories={categories}
        mode="live"
        controls={controls}
      />
    </div>
  );
}
