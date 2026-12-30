import { useEffect } from "react";
import { Link, useNavigate, useSearchParams } from "../router";
import { listStores } from "../lib/api";
import { BRAND_NAME, BRAND_TAGLINE } from "../lib/brand";
import { isReservedSegment, isShopSlug } from "../lib/paths";
import { useAsyncData } from "../lib/use-async-data";
import { ShopCard } from "../components/ShopCard";
import { ErrorNotice, Skeleton } from "../components/ui";

/** What the network takes care of, so a shopkeeper only has to choose and price. */
const networkPoints = [
  { title: "One catalogue", body: "Stock, photography and descriptions are kept by us." },
  { title: "Your prices", body: "Shelve what you like and set the margin you want." },
  { title: "No monthly rent", body: "A single licence opens the doors. Nothing recurring." },
  { title: "We ship it", body: "Orders route to the warehouse closest to your customer." },
];

const steps = [
  {
    title: "Name your shop",
    body: "A name, an email, a password. Your shop address is made from the name you choose.",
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
  const directory = useAsyncData((signal) => listStores(signal), []);
  const stores = directory.data ?? [];
  const strip = stores.slice(0, 4);

  // Older share links pointed at `/?store=<slug>`. Send them to the shop's real address.
  const params = useSearchParams();
  const navigate = useNavigate();
  const legacy = (params.get("store") ?? "").trim().toLowerCase();
  const redirecting = Boolean(legacy && isShopSlug(legacy) && !isReservedSegment(legacy));

  useEffect(() => {
    if (redirecting) navigate(`/${legacy}`, { replace: true });
  }, [redirecting, legacy, navigate]);

  if (redirecting) {
    return (
      <div className="page">
        <div className="shell shell-narrow">
          <div className="resolve-state" role="status">
            <span className="spinner" aria-hidden="true" />
            <span>Opening that shop</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="home">
      <section className="home-hero">
        <div className="shell home-hero-grid">
          <div className="hero-copy">
            <p className="eyebrow">Elberto Shops — the network</p>
            <p className="tagline hero-tagline">{BRAND_TAGLINE}</p>
            <h1 className="hero-title">
              <span className="hero-title-line">Run a shop,</span>
              <span className="hero-title-line hero-title-accent">not a website.</span>
            </h1>
            <p className="hero-lede">
              {BRAND_NAME} is a network of independent shopfronts built on one carefully kept catalogue. Put your name
              on the door, choose your pieces, set your prices. Stock, shipping and support already work.
            </p>
            <div className="hero-actions">
              <Link to="/sell" className="btn btn-solid btn-lg">
                Open a shop
              </Link>
              <Link to="/shops" className="text-link text-link-block">
                Browse live shops
              </Link>
            </div>
          </div>

          <div className="hero-visual">
            <div className="hero-poster">
              <span className="hero-poster-art" aria-hidden="true">
                <span className="hero-poster-glyph">E</span>
              </span>
              <span className="hero-poster-caption">
                <span>
                  <span className="hero-poster-title">Your shop. One link.</span>
                  <span className="hero-poster-sub">Every shopfront in the network runs on the same short catalogue.</span>
                </span>
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="trust-strip" aria-label="What the network handles">
        <div className="shell">
          <ul className="trust-list">
            {networkPoints.map((point) => (
              <li className="trust-item" key={point.title}>
                <span className="trust-mark" aria-hidden="true" />
                <span>
                  <span className="trust-title">{point.title}</span>
                  <span className="trust-body">{point.body}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="section" aria-labelledby="live-shops-title">
        <div className="shell">
          <div className="section-head">
            <div>
              <p className="eyebrow">Open now</p>
              <h2 className="section-title" id="live-shops-title">
                Shops in the network
              </h2>
            </div>
            <Link to="/shops" className="text-link text-link-block">
              See every shop
            </Link>
          </div>

          {directory.status === "error" ? (
            <ErrorNotice
              title="We couldn't load the shop directory"
              message={directory.error ?? "Please try again in a moment."}
              onRetry={directory.reload}
            />
          ) : directory.status === "loading" && strip.length === 0 ? (
            <div className="shop-grid" aria-hidden="true">
              {Array.from({ length: 3 }, (_, index) => (
                <div className="shop-card shop-card-skeleton" key={index}>
                  <Skeleton className="skeleton-line" style={{ width: "55%" }} />
                  <Skeleton className="skeleton-line" style={{ width: "80%" }} />
                </div>
              ))}
            </div>
          ) : strip.length === 0 ? (
            <div className="shops-empty">
              <p className="shops-empty-title">No shops open yet</p>
              <p className="shops-empty-body">
                The network is brand new. Be the first shopfront on the street — it takes a name and a licence.
              </p>
              <Link to="/sell" className="btn btn-outline">
                Open the first shop
              </Link>
            </div>
          ) : (
            <div className="shop-grid">
              {strip.map((store) => (
                <ShopCard store={store} key={store.slug} featured />
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="section">
        <div className="shell editorial">
          <div className="editorial-copy">
            <p className="eyebrow">What this is</p>
            <h2 className="editorial-title">A street of shopfronts, not a marketplace of noise.</h2>
            <p className="editorial-body">
              Every shop in {BRAND_NAME} sells from the same short list of considered goods. That means one set of
              photographs, one set of shipping promises, and no race to the bottom on price. What changes from shop to
              shop is who is running it — and what they choose to put on the shelf.
            </p>
            <Link to="/shops" className="text-link text-link-block">
              Meet the shopkeepers
            </Link>
          </div>
          <div className="editorial-panel">
            <p className="editorial-price-label">For shopkeepers</p>
            <p className="editorial-price-title">Your own address, in about a minute.</p>
            <p className="editorial-price-body">
              A shop opens at elbertoshops.com/your-name. No theme to fight, no stock to hold, no plugins to update.
            </p>
            <Link to="/sell" className="btn btn-solid">
              Open a shop
            </Link>
          </div>
        </div>
      </section>

      <section className="builder" aria-labelledby="builder-title">
        <div className="shell">
          <div className="builder-head">
            <p className="eyebrow builder-eyebrow">Three lazy steps</p>
            <h2 className="builder-title" id="builder-title">
              Your shop. Our shelf.
            </h2>
            <p className="builder-lede">
              Name it, pay one licence, and sell the Elberto catalogue from your own quiet corner of the internet.
            </p>
          </div>

          <ol className="builder-steps">
            {steps.map((step, index) => (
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
            <Link to="/shops" className="btn btn-quiet">
              Browse live shops
            </Link>
            <span className="builder-note">One licence. No monthly rent. Your own prices.</span>
          </div>
        </div>
      </section>
    </div>
  );
}
