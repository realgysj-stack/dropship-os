import { useEffect, useMemo, useState } from "react";
import { Link } from "../router";
import { currentStoreSlug, errorMessage, getProduct, getStoreProfile } from "../lib/api";
import { BRAND_NAME } from "../lib/brand";
import { shopHomePath } from "../lib/paths";
import { useCart } from "../lib/cart-context";
import { useAsyncData } from "../lib/use-async-data";
import { compactCount, discountPercent, money, stockState } from "../lib/format";
import type { ProductDetail, Variant } from "../lib/types";
import { Breadcrumb, ErrorNotice, PageLoading, Price, Stars } from "../components/ui";

const MAX_QTY = 20;

export function ProductPage({ slug, shop }: { slug: string; shop?: string | null }) {
  const shopSlug = shop ?? currentStoreSlug();
  const product = useAsyncData((signal) => getProduct(slug, signal), [slug, shopSlug]);
  const profile = useAsyncData(
    (signal) => (shopSlug ? getStoreProfile(shopSlug, signal) : Promise.resolve(null)),
    [shopSlug],
  );
  const shopName = profile.data?.name ?? (shopSlug ?? "");
  const { addItem } = useCart();

  useEffect(() => {
    if (!product.data) return;
    document.title = shopName ? `${product.data.title} — ${shopName}` : `${product.data.title} — ${BRAND_NAME}`;
  }, [product.data, shopName]);

  if (product.status === "error") {
    return (
      <div className="page page-pad">
        <div className="shell shell-narrow">
          <ErrorNotice
            title="We couldn't load this product"
            message={product.error ?? "Please try again in a moment."}
            onRetry={product.reload}
          />
          <p className="mt-6">
            <Link to={shopHomePath(shopSlug)} className="text-link text-link-block">
              {shopSlug ? "Back to the shop" : "Back to the shops"}
            </Link>
          </p>
        </div>
      </div>
    );
  }

  if (!product.data) {
    return (
      <div className="page">
        <div className="shell">
          <PageLoading label="Loading product" />
        </div>
      </div>
    );
  }

  return <ProductView key={product.data.slug} product={product.data} addItem={addItem} shopSlug={shopSlug ?? null} shopName={shopName} />;
}

function ProductView({
  product,
  addItem,
  shopSlug,
  shopName,
}: {
  product: ProductDetail;
  addItem: ReturnType<typeof useCart>["addItem"];
  shopSlug: string | null;
  shopName: string;
}) {
  const gallery = useMemo(() => {
    const list = [product.hero, ...(Array.isArray(product.images) ? product.images : [])].filter(Boolean);
    return Array.from(new Set(list));
  }, [product.hero, product.images]);

  const variants = Array.isArray(product.variants) ? product.variants : [];
  const [variantId, setVariantId] = useState<number | null>(variants[0]?.id ?? null);
  const [activeImage, setActiveImage] = useState(0);
  const [qty, setQty] = useState(1);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState(false);

  useEffect(() => {
    setActiveImage(0);
  }, [gallery.length]);

  const variant: Variant | null = variants.find((item) => item.id === variantId) ?? null;
  const inventory = variant ? variant.inventory : product.inventory;
  const stock = stockState(inventory);
  const unitPrice = product.priceCents + (variant?.priceDeltaCents ?? 0);
  const compareAt = product.compareAtCents === null ? null : product.compareAtCents + (variant?.priceDeltaCents ?? 0);
  const off = discountPercent(unitPrice, compareAt);
  const maxQty = Math.max(1, Math.min(MAX_QTY, inventory));
  const description = product.description ?? "";
  const features = Array.isArray(product.features) ? product.features : [];

  const changeQty = (next: number) => {
    setQty(Math.max(1, Math.min(maxQty, next)));
    setAdded(false);
  };

  const onAdd = async () => {
    if (!stock.purchasable) return;
    setPending(true);
    setError(null);
    setAdded(false);
    try {
      await addItem({ productId: product.id, variantId: variant?.id, qty });
      setAdded(true);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="page">
      <div className="shell">
        <Breadcrumb
          items={[
            { label: "Home", to: "/" },
            shopSlug
              ? { label: shopName || shopSlug, to: `/${shopSlug}?channel=${product.channel}` }
              : { label: "Shops", to: "/shops" },
            shopSlug
              ? { label: product.category, to: `/${shopSlug}?channel=${product.channel}&category=${encodeURIComponent(product.category)}` }
              : { label: product.category },
            { label: product.title },
          ]}
        />

        <div className="pdp">
          <div className="pdp-media">
            <div className="pdp-stage">
              {gallery.length > 0 ? (
                <img
                  key={gallery[activeImage] ?? gallery[0]}
                  src={gallery[activeImage] ?? gallery[0]}
                  alt={`${product.title}, view ${activeImage + 1} of ${gallery.length}`}
                  width={1000}
                  height={1250}
                  fetchPriority="high"
                  decoding="async"
                />
              ) : (
                <span className="media-placeholder">No image</span>
              )}
            </div>
            {gallery.length > 1 ? (
              <ul className="pdp-thumbs" aria-label="Product images">
                {gallery.map((src, index) => (
                  <li key={src}>
                    <button
                      type="button"
                      className={`thumb${index === activeImage ? " is-active" : ""}`}
                      onClick={() => setActiveImage(index)}
                      aria-label={`Show image ${index + 1}`}
                      aria-pressed={index === activeImage}
                    >
                      <img src={src} alt="" width={120} height={150} loading="lazy" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          <div className="pdp-info">
            <div className="pdp-flags">
              <span className="chip chip-outline">{product.category}</span>
              {product.badge ? <span className="chip chip-solid">{product.badge}</span> : null}
              {off !== null ? <span className="chip chip-ember">−{off}%</span> : null}
            </div>

            <h1 className="pdp-title">{product.title}</h1>
            <p className="pdp-sub">{product.subtitle}</p>

            <div className="pdp-rating">
              <Stars rating={product.rating} reviews={product.reviews} size={16} />
              <span className="muted-sm">
                {product.rating.toFixed(1)} · {compactCount(product.reviews)} reviews
              </span>
            </div>

            <div className="pdp-price-row">
              <Price priceCents={unitPrice} compareAtCents={compareAt} size="lg" />
              <span className={`stock stock-${stock.tone}`}>{stock.label}</span>
            </div>

            {variants.length > 0 ? (
              <fieldset className="variant-fieldset">
                <legend className="field-label">
                  Finish: <span className="variant-current">{variant?.name ?? variants[0]?.name}</span>
                </legend>
                <div className="variant-row">
                  {variants.map((option) => {
                    const optionStock = option.inventory <= 0;
                    return (
                      <label
                        key={option.id}
                        className={`variant${option.id === variantId ? " is-active" : ""}${
                          optionStock ? " is-disabled" : ""
                        }`}
                      >
                        <input
                          type="radio"
                          name="variant"
                          value={option.id}
                          checked={option.id === variantId}
                          onChange={() => {
                            setVariantId(option.id);
                            setQty(1);
                            setAdded(false);
                            setError(null);
                          }}
                        />
                        <span className="variant-swatch" style={{ background: option.swatch || "#d9d3c6" }} aria-hidden="true" />
                        <span className="variant-name">{option.name}</span>
                        {optionStock ? <span className="variant-note">Sold out</span> : null}
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            ) : null}

            <div className="pdp-buy">
              <div className="qty">
                <span className="field-label" id="qty-label">
                  Quantity
                </span>
                <div className="qty-control" role="group" aria-labelledby="qty-label">
                  <button
                    type="button"
                    className="qty-btn"
                    onClick={() => changeQty(qty - 1)}
                    disabled={qty <= 1 || !stock.purchasable}
                    aria-label="Decrease quantity"
                  >
                    −
                  </button>
                  <span className="qty-value" aria-live="polite">
                    {qty}
                  </span>
                  <button
                    type="button"
                    className="qty-btn"
                    onClick={() => changeQty(qty + 1)}
                    disabled={qty >= maxQty || !stock.purchasable}
                    aria-label="Increase quantity"
                  >
                    +
                  </button>
                </div>
              </div>

              <button
                type="button"
                className="btn btn-solid btn-lg btn-block"
                onClick={() => void onAdd()}
                disabled={!stock.purchasable || pending}
              >
                {!stock.purchasable ? "Sold out" : pending ? "Adding…" : `Add to cart · ${money(unitPrice * qty)}`}
              </button>
            </div>

            {error ? (
              <div className="alert alert-inline" role="alert">
                <p className="alert-body">{error}</p>
              </div>
            ) : null}

            {added ? (
              <div className="alert alert-success" role="status">
                <p className="alert-body">
                  Added to your cart.{" "}
                  <Link to="/cart" className="text-link">
                    View cart
                  </Link>{" "}
                  or{" "}
                  <Link to="/checkout" className="text-link">
                    check out
                  </Link>
                  .
                </p>
              </div>
            ) : null}

            <ul className="pdp-assurances">
              <li>Free shipping over {money(7500)}</li>
              <li>30-day returns, unused and boxed</li>
              <li>Dispatched within 24 hours</li>
            </ul>

            <div className="pdp-copy">
              <h2 className="pdp-h2">The details</h2>
              <p>{description}</p>
              {features.length > 0 ? (
                <ul className="feature-list">
                  {features.map((feature) => (
                    <li key={feature}>{feature}</li>
                  ))}
                </ul>
              ) : null}
              {product.supplierName ? <p className="pdp-supplier">Made by {product.supplierName}</p> : null}
            </div>

            <p className="pdp-policy">
              Questions about sizing or delivery? Read the{" "}
              <Link to="/policies/shipping" className="text-link">
                shipping policy
              </Link>{" "}
              or{" "}
              <Link to="/policies/returns" className="text-link">
                returns policy
              </Link>
              .
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
