import { Link } from "../router";
import { listProducts } from "../lib/api";
import { useAsyncData } from "../lib/use-async-data";
import { ProductCard } from "../components/ProductCard";
import { ErrorNotice, Price, ProductGridSkeleton, Skeleton } from "../components/ui";

const trust = [
  { title: "Free shipping over $75", body: "Flat $6.95 below that, tracked the whole way." },
  { title: "30-day returns", body: "Unworn and unopened, refunded in full." },
  { title: "Ships within 24h", body: "From the warehouse closest to you." },
  { title: "Vetted suppliers", body: "Sampled, used, then re-ordered before listing." },
];

const builderSteps = [
  {
    title: "Name your shop",
    body: "A name, an email, a password. The shop address is made from the name you choose.",
  },
  {
    title: "Pay the licence once",
    body: "One small one-off fee opens the doors. There is no subscription and no monthly rent.",
  },
  {
    title: "Shelve and share",
    body: "Pick pieces from the catalogue, set your own prices, then hand out a single link.",
  },
];

export function HomePage() {
  const catalogue = useAsyncData((signal) => listProducts({ sort: "featured", signal }), []);
  const products = catalogue.data?.products ?? [];
  const hero = products[0] ?? null;
  const featured = products.slice(0, 4);

  return (
    <div className="home">
      <section className="home-hero">
        <div className="shell home-hero-grid">
          <div className="hero-copy">
            <p className="eyebrow">Elberto — stories you can wear</p>
            <p className="tagline hero-tagline">Small runs, worn loudly.</p>
            <h1 className="hero-title">
              <span className="hero-title-line">Wear the</span>
              <span className="hero-title-line hero-title-accent">story.</span>
            </h1>
            <p className="hero-lede">
              Small-run gear and wearables from the Elberto universe: made to be used, shipped tracked, and priced
              without the theatre.
            </p>
            <div className="hero-actions">
              <Link to="/products" className="btn btn-solid btn-lg">
                Shop the drop
              </Link>
              <Link to="/policies/sourcing" className="text-link text-link-block">
                How it is made
              </Link>
            </div>
          </div>

          <div className="hero-visual">
            {catalogue.status === "loading" && !hero ? (
              <div className="hero-poster" aria-hidden="true">
                <Skeleton className="skeleton-hero" />
              </div>
            ) : hero ? (
              <figure className="hero-poster">
                <img
                  src={hero.hero}
                  alt={hero.title}
                  width={900}
                  height={1125}
                  fetchPriority="high"
                  decoding="async"
                />
                <figcaption className="hero-poster-caption">
                  <span>
                    <span className="hero-poster-title">{hero.title}</span>
                    <span className="hero-poster-sub">{hero.subtitle}</span>
                  </span>
                  <Link to={`/products/${hero.slug}`} className="btn btn-outline btn-sm">
                    View
                  </Link>
                </figcaption>
              </figure>
            ) : (
              <div className="hero-poster">
                <span className="hero-poster-art" aria-hidden="true">
                  <span className="hero-poster-glyph">E</span>
                </span>
                <span className="hero-poster-empty">
                  Catalogue preview is unavailable right now.
                  <Link to="/products" className="btn btn-outline btn-sm">
                    Browse products
                  </Link>
                </span>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="trust-strip" aria-label="Why shop with us">
        <div className="shell">
          <ul className="trust-list">
            {trust.map((item) => (
              <li className="trust-item" key={item.title}>
                <span className="trust-mark" aria-hidden="true" />
                <span>
                  <span className="trust-title">{item.title}</span>
                  <span className="trust-body">{item.body}</span>
                </span>
              </li>
            ))}
          </ul>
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

      <section className="builder" aria-labelledby="builder-title">
        <div className="shell">
          <div className="builder-head">
            <p className="eyebrow builder-eyebrow">Open your own shop</p>
            <h2 className="builder-title" id="builder-title">
              Your shop. Our shelf.
            </h2>
            <p className="builder-lede">
              Name it, pay one licence, and sell the Elberto catalogue from your own quiet corner of the internet. No
              theme to fight, no stock to hold, no monthly rent.
            </p>
          </div>

          <ol className="builder-steps">
            {builderSteps.map((step, index) => (
              <li className="step-card" key={step.title}>
                <span className="step-index" aria-hidden="true">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <p className="step-title">{step.title}</p>
                <p className="step-body">{step.body}</p>
              </li>
            ))}
          </ol>

          <div className="builder-cta">
            <Link to="/sell" className="btn btn-solid btn-lg">
              Open a shop
            </Link>
            <span className="builder-note">One licence. No monthly rent. Your own prices.</span>
          </div>
        </div>
      </section>
    </div>
  );
}
