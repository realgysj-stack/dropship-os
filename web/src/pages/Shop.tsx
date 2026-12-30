import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "../router";
import { getStoreLayout, getStoreProfile, listProducts } from "../lib/api";
import { useAsyncData } from "../lib/use-async-data";
import { StorefrontRenderer } from "../components/storefront/StorefrontRenderer";
import type { CatalogueControls } from "../components/storefront/contract";
import type { StoreLayout } from "../lib/types";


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

  const shopIsOpen = profile.status === "ready";

  // Load the merchant's page before touching the catalogue. A store with no product section
  // should not make hidden catalogue requests or render a platform placeholder.
  const savedLayout = useAsyncData<StoreLayout | null>(
    (signal) => (shopIsOpen ? getStoreLayout(slug, signal) : Promise.resolve(null)),
    [slug, shopIsOpen],
  );
  const layout = savedLayout.data ?? null;
  const needsCatalogue = Boolean(
    layout?.sections.some(
      (section) => section.visible && ["featured", "catalogue", "categories"].includes(section.type),
    ),
  );
  // When channel-specific shelves exist, load both channels once and let each section filter.
  const hasChannelShelves = Boolean(
    layout?.sections.some(
      (section) => section.visible && ["featured", "catalogue"].includes(section.type)
        && (section.props.channel === "merch" || section.props.channel === "dropshipping"),
    ),
  );
  const catalogueChannel = hasChannelShelves ? undefined : channel;

  const catalogue = useAsyncData(
    (signal) =>
      shopIsOpen && needsCatalogue
        ? listProducts({
            category: category || undefined,
            sort,
            channel: catalogueChannel,
            q: debouncedQuery || undefined,
            signal,
          })
        : Promise.resolve(EMPTY_CATALOGUE),
    [slug, shopIsOpen, needsCatalogue, category, sort, catalogueChannel, debouncedQuery],
  );

  const store = profile.data;

  useEffect(() => {
    if (profile.status === "ready" && profile.data?.name) {
      document.title = profile.data.name;
    }
  }, [profile.status, profile.data?.name]);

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

  // A merchant storefront has no default hero, loading skeleton, error card, brand header,
  // channel selector or assistant. Until the owner's saved document is available, show nothing.
  if (profile.status !== "ready" || !store || savedLayout.status !== "ready" || !layout) return null;

  return (
    <>
      {layout.chrome.showChannelSwitcher && !hasChannelShelves ? (
        <div className="shop-channel-tabs shell" role="tablist" aria-label="Store sections">
          <button
            type="button"
            role="tab"
            aria-selected={channel === "merch"}
            className={`shop-channel-tab${channel === "merch" ? " is-active" : ""}`}
            onClick={() => onChannel("merch")}
          >
            Merch
            <span>Original designs from {store.name}</span>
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
      ) : null}
      <StorefrontRenderer
        layout={layout}
        store={store}
        products={products}
        categories={categories}
        mode="live"
        controls={controls}
      />
    </>
  );
}
