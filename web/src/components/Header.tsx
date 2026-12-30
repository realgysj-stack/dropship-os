import { Link, useLocation } from "../router";
import { STORE_NAME } from "../lib/brand";
import { useCart } from "../lib/cart-context";
import { listProducts } from "../lib/api";
import { useAsyncData } from "../lib/use-async-data";

export function Header() {
  const { itemCount } = useCart();
  const { pathname } = useLocation();
  const catalogue = useAsyncData((signal) => listProducts({ signal }), []);
  const categories = (catalogue.data?.categories ?? []).slice(0, 3);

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
          <Link to="/" className="wordmark" aria-label={`${STORE_NAME}, home`}>
            <svg className="wordmark-crown" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M3.2 8.2l4.6 3.2L12 4.8l4.2 6.6 4.6-3.2-1.5 9.1a1.6 1.6 0 0 1-1.6 1.3H6.3a1.6 1.6 0 0 1-1.6-1.3z" fill="currentColor" />
              <circle cx="12" cy="16.4" r="1.15" fill="var(--bg)" />
            </svg>
            Elberto<span className="wordmark-dot">.</span>
          </Link>

          <nav className="primary-nav" aria-label="Primary">
            <Link to="/products" aria-current={pathname === "/products" ? "page" : undefined}>
              Shop all
            </Link>
            {categories.map((category) => (
              <Link key={category.name} to={`/products?category=${encodeURIComponent(category.name)}`}>
                {category.name}
              </Link>
            ))}
            <Link to="/policies/shipping">Shipping</Link>
            <Link to="/sell" aria-current={pathname === "/sell" ? "page" : undefined}>
              Open a shop
            </Link>
          </nav>

          <div className="masthead-actions">
            <Link to="/products" className="nav-shop">
              Shop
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
