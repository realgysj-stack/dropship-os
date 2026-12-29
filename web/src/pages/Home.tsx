import { Link } from "../router";
import { listProducts } from "../lib/api";
import { useAsyncData } from "../lib/use-async-data";
import { ProductCard } from "../components/ProductCard";
import { ErrorNotice, Price, ProductGridSkeleton, Skeleton } from "../components/ui";

const values = [
  { title: "Free shipping over $75", body: "Flat $6.95 below that, tracked the whole way." },
  { title: "30-day returns", body: "Unworn and unopened, refunded in full." },
  { title: "Ships within 24h", body: "From the warehouse closest to you." },
  { title: "Vetted suppliers", body: "Sampled, used, then re-ordered before listing." },
];

export function HomePage() {
  const catalogue = useAsyncData((signal) => listProducts({ sort: "featured", signal }), []);
  const products = catalogue.data?.products ?? [];
  const categories = catalogue.data?.categories ?? [];
  const hero = products[0] ?? null;
  const featured = products.slice(0, 4);

  return (
    <div className="home">
      <section className="hero">
        <div className="shell hero-grid">
          <div className="hero-copy">
            <p className="eyebrow">Small catalogue, carefully kept</p>
            <h1 className="hero-title">
              Goods worth
              <br />
              keeping.
            </h1>
            <p className="hero-lede">
              Audio, home and travel pieces from makers we have tested ourselves. Nothing disposable, nothing
              drop-shipped blind, and no inflated list prices.
            </p>
            <div className="hero-actions">
              <Link to="/products" className="btn btn-solid btn-lg">
                Shop the catalogue
              </Link>
              <Link to="/policies/sourcing" className="btn btn-quiet btn-lg">
                How we source
              </Link>
            </div>
            <p className="hero-foot">Free shipping over $75 · 30-day returns · Tracked delivery</p>
          </div>

          <div className="hero-visual">
            {catalogue.status === "loading" && !hero ? (
              <div className="hero-frame">
                <Skeleton className="skeleton-hero" />
              </div>
            ) : hero ? (
              <figure className="hero-frame">
                <img src={hero.hero} alt={hero.title} width={900} height={1100} fetchPriority="high" decoding="async" />
                <figcaption className="hero-caption">
                  <span>
                    <span className="hero-caption-title">{hero.title}</span>
                    <span className="hero-caption-sub">{hero.subtitle}</span>
                  </span>
                  <Link to={`/products/${hero.slug}`} className="btn btn-outline btn-sm">
                    View
                  </Link>
                </figcaption>
              </figure>
            ) : (
              <div className="hero-frame hero-frame-empty">
                <p>Catalogue preview unavailable right now.</p>
                <Link to="/products" className="btn btn-outline btn-sm">
                  Browse products
                </Link>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="values" aria-label="Why shop with us">
        <div className="shell values-grid">
          {values.map((value) => (
            <div className="value" key={value.title}>
              <p className="value-title">{value.title}</p>
              <p className="value-body">{value.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="shell">
          <div className="section-head">
            <div>
              <p className="eyebrow">Featured</p>
              <h2 className="section-title">This month&rsquo;s picks</h2>
            </div>
            <Link to="/products" className="text-link text-link-block">
              View all products
            </Link>
          </div>

          {catalogue.status === "error" ? (
            <ErrorNotice
              title="We couldn't load the catalogue"
              message={catalogue.error ?? "Please try again in a moment."}
              onRetry={catalogue.reload}
            />
          ) : catalogue.status === "loading" && featured.length === 0 ? (
            <ProductGridSkeleton count={4} />
          ) : featured.length === 0 ? (
            <div className="empty">
              <h3 className="empty-title">The shelves are being restocked</h3>
              <p className="empty-body">New pieces are on the way. Check the full catalogue shortly.</p>
            </div>
          ) : (
            <div className="product-grid">
              {featured.map((product, index) => (
                <ProductCard product={product} key={product.id} priority={index === 0} />
              ))}
            </div>
          )}
        </div>
      </section>

      {categories.length > 0 ? (
        <section className="section section-tight">
          <div className="shell">
            <div className="section-head">
              <h2 className="section-title">Shop by room and ritual</h2>
            </div>
            <ul className="category-list">
              {categories.map((category) => (
                <li key={category.name}>
                  <Link to={`/products?category=${encodeURIComponent(category.name)}`} className="category-tile">
                    <span className="category-name">{category.name}</span>
                    <span className="category-count">
                      {category.count} {category.count === 1 ? "piece" : "pieces"}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>
      ) : null}

      <section className="section">
        <div className="shell editorial">
          <div className="editorial-copy">
            <p className="eyebrow">Our standard</p>
            <h2 className="editorial-title">If it feels disposable, it doesn&rsquo;t get listed.</h2>
            <p className="editorial-body">
              Every product is ordered to our office and used for at least two weeks before it goes live. Suppliers
              below a 90 reliability score are paused, and their lines re-routed. It keeps the catalogue short on
              purpose.
            </p>
            <Link to="/policies/sourcing" className="text-link text-link-block">
              Read how we source
            </Link>
          </div>
          {hero ? (
            <div className="editorial-panel">
              <p className="editorial-price-label">Editor&rsquo;s pick</p>
              <p className="editorial-price-title">{hero.title}</p>
              <Price priceCents={hero.priceCents} compareAtCents={hero.compareAtCents} size="lg" />
              <p className="editorial-price-body">{hero.subtitle}</p>
              <Link to={`/products/${hero.slug}`} className="btn btn-solid">
                See the details
              </Link>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
