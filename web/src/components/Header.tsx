import { Link, useLocation } from "../router";
import { BRAND_NAME } from "../lib/brand";
import { useCart } from "../lib/cart-context";
import { shopSlugFromPath } from "../lib/paths";

export function Header() {
  const { itemCount } = useCart();
  const { pathname } = useLocation();
  // A shop is whatever the URL names in its first segment — never a remembered value,
  // so the nav on / or /shops never pretends to be inside a shop.
  const shopSlug = shopSlugFromPath(pathname);

  return (
    <header className="site-header">
      <div className="promo">
        <div className="shell promo-inner">
          <span>Free shipping over $75</span>
          <span aria-hidden="true" className="promo-extra">
            /
          </span>
          <span className="promo-extra">30-day returns</span>
          <span aria-hidden="true" className="promo-extra">
            /
          </span>
          <span className="promo-extra">Ships within 24h</span>
        </div>
      </div>

      <div className="masthead">
        <div className="shell masthead-inner">
          <Link to="/" className="wordmark" aria-label={`${BRAND_NAME}, home`}>
            <svg className="wordmark-crown" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M3.2 8.2l4.6 3.2L12 4.8l4.2 6.6 4.6-3.2-1.5 9.1a1.6 1.6 0 0 1-1.6 1.3H6.3a1.6 1.6 0 0 1-1.6-1.3z" fill="currentColor" />
              <circle cx="12" cy="16.4" r="1.15" fill="var(--bg)" />
            </svg>
            Elberto<span className="wordmark-dot">.</span>
          </Link>

          <nav className="primary-nav" aria-label="Primary">
            {shopSlug ? (
              <Link to={`/${shopSlug}`} aria-current={pathname === `/${shopSlug}` ? "page" : undefined}>
                Shop all
              </Link>
            ) : null}
            <Link to="/shops" aria-current={pathname === "/shops" ? "page" : undefined}>
              Shops
            </Link>
            <Link to="/policies/shipping">Shipping</Link>
            <Link to="/sell" aria-current={pathname === "/sell" ? "page" : undefined}>
              Open a shop
            </Link>
          </nav>

          <div className="masthead-actions">
            <Link to={shopSlug ? `/${shopSlug}` : "/shops"} className="nav-shop">
              {shopSlug ? "Shop" : "Shops"}
            </Link>
            <Link
              to="/cart"
              className="cart-link"
              aria-label={itemCount > 0 ? `Cart, ${itemCount} ${itemCount === 1 ? "item" : "items"}` : "Cart, empty"}
            >
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
                <path
                  d="M6.5 8h11l1.2 11.2a1.6 1.6 0 0 1-1.6 1.8H6.9a1.6 1.6 0 0 1-1.6-1.8z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
                <path
                  d="M9 8V6.4a3 3 0 0 1 6 0V8"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
              <span className="cart-link-label">Cart</span>
              {itemCount > 0 ? <span className="cart-count">{itemCount}</span> : null}
            </Link>
          </div>
        </div>
      </div>
    </header>
  );
}
