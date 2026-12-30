import { useState, type FormEvent } from "react";
import { Link } from "../router";
import { useCart } from "../lib/cart-context";
import { currentStoreSlug, errorMessage } from "../lib/api";
import { productPath, shopHomePath } from "../lib/paths";
import { money } from "../lib/format";
import { EmptyState, ErrorNotice, Skeleton } from "../components/ui";

export function CartPage() {
  const { cart, status, error, refresh, setQuantity, removeItem, applyDiscount } = useCart();
  const [busyLine, setBusyLine] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [discountBusy, setDiscountBusy] = useState(false);

  const lines = cart?.lines ?? [];
  const freeThreshold = cart?.freeShippingThresholdCents ?? 7500;
  const subtotal = cart?.subtotalCents ?? 0;
  const remaining = Math.max(0, freeThreshold - subtotal);
  const progress = freeThreshold > 0 ? Math.min(100, Math.round((subtotal / freeThreshold) * 100)) : 100;

  const changeQty = async (id: string | number, qty: number) => {
    setBusyLine(String(id));
    setActionError(null);
    try {
      await setQuantity(id, qty);
    } catch (caught) {
      setActionError(errorMessage(caught));
    } finally {
      setBusyLine(null);
    }
  };

  const remove = async (id: string | number) => {
    setBusyLine(String(id));
    setActionError(null);
    try {
      await removeItem(id);
    } catch (caught) {
      setActionError(errorMessage(caught));
    } finally {
      setBusyLine(null);
    }
  };

  const onDiscount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (discountBusy) return;
    setDiscountBusy(true);
    setActionError(null);
    try {
      await applyDiscount(code.trim());
      setCode("");
    } catch (caught) {
      setActionError(errorMessage(caught));
    } finally {
      setDiscountBusy(false);
    }
  };

  const clearDiscount = async () => {
    setDiscountBusy(true);
    setActionError(null);
    try {
      await applyDiscount("");
    } catch (caught) {
      setActionError(errorMessage(caught));
    } finally {
      setDiscountBusy(false);
    }
  };

  if (status === "loading" && !cart) {
    return (
      <div className="page page-pad">
        <div className="shell">
          <h1 className="page-title">Your cart</h1>
          <div className="cart-layout" aria-busy="true">
            <div className="cart-lines">
              {[0, 1].map((index) => (
                <div className="cart-line" key={index}>
                  <Skeleton className="skeleton-thumb" />
                  <div className="cart-line-body">
                    <Skeleton className="skeleton-line" style={{ width: "50%" }} />
                    <Skeleton className="skeleton-line" style={{ width: "30%" }} />
                  </div>
                </div>
              ))}
            </div>
            <Skeleton className="skeleton-summary" />
          </div>
          <p className="sr-only" role="status">
            Loading your cart
          </p>
        </div>
      </div>
    );
  }

  if (status === "error" && !cart) {
    return (
      <div className="page page-pad">
        <div className="shell shell-narrow">
          <h1 className="page-title">Your cart</h1>
          <ErrorNotice
            title="We couldn't load your cart"
            message={error ?? "Please try again in a moment."}
            onRetry={() => void refresh()}
          />
        </div>
      </div>
    );
  }

  if (lines.length === 0) {
    return (
      <div className="page page-pad">
        <div className="shell shell-narrow">
          <h1 className="page-title">Your cart</h1>
          <EmptyState title="Your cart is empty" message="Nothing in here yet. Head back to the shop and pick something you will actually use.">
            <Link to={shopHomePath(currentStoreSlug())} className="btn btn-solid">
              {currentStoreSlug() ? "Back to the shop" : "Browse the shops"}
            </Link>
            <Link to="/" className="btn btn-quiet">
              Back home
            </Link>
          </EmptyState>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="shell">
        <header className="page-head page-head-tight">
          <p className="eyebrow">Step 1 of 2</p>
          <h1 className="page-title">Your cart</h1>
          <p className="page-lede">
            {lines.length} {lines.length === 1 ? "item" : "items"} · prices in USD, taxes calculated at checkout.
          </p>
        </header>

        {actionError ? (
          <div className="alert" role="alert">
            <p className="alert-body">{actionError}</p>
          </div>
        ) : null}

        <div className="cart-layout">
          <div className="cart-lines">
            {lines.map((line) => {
              const busy = busyLine === String(line.id);
              const maxQty = Math.max(1, Math.min(20, line.inventory));
              return (
                <article className={`cart-line${busy ? " is-busy" : ""}`} key={line.id} aria-busy={busy}>
                  <Link to={productPath(currentStoreSlug(), line.slug)} className="cart-thumb" tabIndex={-1} aria-hidden="true">
                    <img src={line.image} alt="" width={160} height={200} loading="lazy" />
                  </Link>
                  <div className="cart-line-body">
                    <h2 className="cart-line-title">
                      <Link to={productPath(currentStoreSlug(), line.slug)}>{line.title}</Link>
                    </h2>
                    {line.variantName ? <p className="cart-line-meta">{line.variantName}</p> : null}
                    <p className="cart-line-unit">{money(line.unitPriceCents)} each</p>
                    {line.inventory <= 0 ? <p className="stock stock-out">Sold out — remove to continue</p> : null}

                    <div className="cart-line-controls">
                      <div className="qty-control qty-sm" role="group" aria-label={`Quantity for ${line.title}`}>
                        <button
                          type="button"
                          className="qty-btn"
                          onClick={() => void changeQty(line.id, line.qty - 1)}
                          disabled={busy}
                          aria-label={line.qty <= 1 ? `Remove ${line.title}` : `Decrease quantity of ${line.title}`}
                        >
                          −
                        </button>
                        <span className="qty-value" aria-live="polite">
                          {line.qty}
                        </span>
                        <button
                          type="button"
                          className="qty-btn"
                          onClick={() => void changeQty(line.id, line.qty + 1)}
                          disabled={busy || line.qty >= maxQty}
                          aria-label={`Increase quantity of ${line.title}`}
                        >
                          +
                        </button>
                      </div>
                      <button type="button" className="text-button" onClick={() => void remove(line.id)} disabled={busy}>
                        Remove
                      </button>
                    </div>
                  </div>
                  <p className="cart-line-total">{money(line.lineTotalCents)}</p>
                </article>
              );
            })}

            <p className="cart-continue">
              <Link to={shopHomePath(currentStoreSlug())} className="text-link text-link-block">
                Continue shopping
              </Link>
            </p>
          </div>

          <aside className="summary" aria-label="Order summary">
            <h2 className="summary-title">Summary</h2>

            <div className="ship-progress">
              <p className="ship-progress-label">
                {remaining > 0 ? (
                  <>
                    Add <strong>{money(remaining)}</strong> for free shipping
                  </>
                ) : (
                  <>Free shipping unlocked</>
                )}
              </p>
              <div className="ship-bar" aria-hidden="true">
                <span style={{ width: `${progress}%` }} />
              </div>
            </div>

            <dl className="totals">
              <div>
                <dt>Subtotal</dt>
                <dd>{money(cart?.subtotalCents ?? 0)}</dd>
              </div>
              {(cart?.discountCents ?? 0) > 0 ? (
                <div className="totals-discount">
                  <dt>Discount{cart?.discountCode ? ` (${cart.discountCode})` : ""}</dt>
                  <dd>−{money(cart?.discountCents ?? 0)}</dd>
                </div>
              ) : null}
              <div>
                <dt>Shipping</dt>
                <dd>{(cart?.shippingCents ?? 0) === 0 ? "Free" : money(cart?.shippingCents ?? 0)}</dd>
              </div>
              <div>
                <dt>Tax</dt>
                <dd>{money(cart?.taxCents ?? 0)}</dd>
              </div>
              <div className="totals-grand">
                <dt>Total</dt>
                <dd>{money(cart?.totalCents ?? 0)}</dd>
              </div>
            </dl>

            <form className="discount" onSubmit={onDiscount}>
              <label className="field-label" htmlFor="discount-code">
                Discount code
              </label>
              <div className="discount-row">
                <input
                  id="discount-code"
                  className="input"
                  type="text"
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  placeholder="Enter code"
                  autoComplete="off"
                  maxLength={40}
                />
                <button type="submit" className="btn btn-outline" disabled={discountBusy || code.trim().length === 0}>
                  {discountBusy ? "Checking…" : "Apply"}
                </button>
              </div>
              {cart?.discountCode ? (
                <p className="discount-applied">
                  {cart.discountCode} applied.{" "}
                  <button type="button" className="text-button" onClick={() => void clearDiscount()} disabled={discountBusy}>
                    Remove
                  </button>
                </p>
              ) : null}
              {cart?.discountMessage ? (
                <p className="discount-message" role="status">
                  {cart.discountMessage}
                </p>
              ) : null}
            </form>

            <Link to="/checkout" className="btn btn-solid btn-lg btn-block">
              Checkout
            </Link>
            <p className="summary-note">Secure checkout. Stock is confirmed when the order is placed.</p>
          </aside>
        </div>
      </div>
    </div>
  );
}
