import Link from "next/link";
import { Search, SlidersHorizontal } from "lucide-react";
import { firstParam, getCategories, listProducts, type ProductQuery } from "@/lib/queries";
import { ProductCard } from "@/components/product-card";

export const dynamic = "force-dynamic";

export const metadata = { title: "Shop all" };

const SORTS: { key: NonNullable<ProductQuery["sort"]>; label: string }[] = [
  { key: "featured", label: "Featured" },
  { key: "newest", label: "Newest" },
  { key: "price-asc", label: "Price: low to high" },
  { key: "price-desc", label: "Price: high to low" },
  { key: "rating", label: "Top rated" },
];

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; sort?: string; q?: string }>;
}) {
  const params = await searchParams;
  const category = firstParam(params.category) ?? "All";
  const sort = (SORTS.find((s) => s.key === firstParam(params.sort))?.key ?? "featured") as NonNullable<ProductQuery["sort"]>;
  const q = firstParam(params.q) ?? "";

  const [products, categories] = [listProducts({ category, sort, search: q }), getCategories()];
  const total = getCategories().reduce((sum, c) => sum + c.count, 0);

  const buildHref = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams();
    if (category !== "All") next.set("category", category);
    if (sort !== "featured") next.set("sort", sort);
    if (q) next.set("q", q);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    const s = next.toString();
    return `/products${s ? `?${s}` : ""}`;
  };

  return (
    <div className="shell py-12">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="eyebrow">The collection</p>
          <h1 className="mt-2 text-[clamp(2.2rem,4.5vw,3.4rem)] leading-none">
            {category === "All" ? "Everything in stock" : category}
          </h1>
          <p className="mt-3 text-sm text-muted">
            {products.length} {products.length === 1 ? "product" : "products"}
            {q ? ` matching “${q}”` : ""} · free shipping over $75
          </p>
        </div>

        <form action="/products" className="flex w-full max-w-sm items-center gap-2">
          {category !== "All" ? <input type="hidden" name="category" value={category} /> : null}
          {sort !== "featured" && sort ? <input type="hidden" name="sort" value={sort} /> : null}
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input
              name="q"
              defaultValue={q}
              placeholder="Search products"
              className="field h-11 pl-10"
              aria-label="Search products"
            />
          </div>
          <button type="submit" className="btn btn-dark h-11">
            Search
          </button>
        </form>
      </div>

      <div className="mt-10 grid gap-10 lg:grid-cols-[220px_1fr]">
        <aside className="space-y-8">
          <div>
            <p className="label flex items-center gap-1.5">
              <SlidersHorizontal className="size-3" /> Category
            </p>
            <ul className="space-y-1">
              <li>
                <Link
                  href={buildHref({ category: undefined })}
                  className={`flex items-center justify-between rounded-lg px-2.5 py-2 text-[13px] transition ${
                    category === "All" ? "bg-ink text-white" : "text-ink-soft hover:bg-white"
                  }`}
                >
                  All products <span className="tabular opacity-60">{total}</span>
                </Link>
              </li>
              {categories.map((c) => (
                <li key={c.name}>
                  <Link
                    href={buildHref({ category: c.name })}
                    className={`flex items-center justify-between rounded-lg px-2.5 py-2 text-[13px] transition ${
                      category === c.name ? "bg-ink text-white" : "text-ink-soft hover:bg-white"
                    }`}
                  >
                    {c.name} <span className="tabular opacity-60">{c.count}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <p className="label">Sort</p>
            <ul className="space-y-1">
              {SORTS.map((s) => (
                <li key={s.key}>
                  <Link
                    href={buildHref({ sort: s.key === "featured" ? undefined : s.key })}
                    className={`block rounded-lg px-2.5 py-2 text-[13px] transition ${
                      sort === s.key ? "bg-white font-medium text-ink shadow-[0_1px_0_var(--color-line)]" : "text-muted hover:text-ink"
                    }`}
                  >
                    {s.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-2xl border border-line bg-white p-4">
            <p className="text-[13px] font-medium">Need help choosing?</p>
            <p className="mt-1 text-[12px] leading-relaxed text-muted">
              Our team answers sourcing questions within a day.
            </p>
            <Link href="/policies/contact" className="mt-3 inline-block text-[12px] font-medium underline underline-offset-4">
              Contact support
            </Link>
          </div>
        </aside>

        <div>
          {products.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-line-strong py-24 text-center">
              <p className="display text-2xl">Nothing matched that.</p>
              <p className="mt-2 text-sm text-muted">Try a different search or browse the full collection.</p>
              <Link href="/products" className="btn btn-dark mt-6">
                Clear filters
              </Link>
            </div>
          ) : (
            <div className="grid gap-x-6 gap-y-10 sm:grid-cols-2 xl:grid-cols-3">
              {products.map((p, i) => (
                <ProductCard key={p.id} product={p} priority={i < 3} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
