import type { ReactNode } from "react";
import { Link, useSearchParams } from "../router";
import { BRAND_NAME } from "../lib/brand";
import { useCart } from "../lib/cart-context";
import { getStoreProfile } from "../lib/api";
import { useAsyncData } from "../lib/use-async-data";

/**
 * The frame around an individual shop.
 *
 * A shop is not a page of the network: it is its own shopfront that happens to be powered by us.
 * So it gets its own slim bar carrying its own name and a way to the cart, and its own short
 * footer with the policy links a customer actually needs. The network's promo strip, its
 * Shops/Shipping/Open a shop navigation and its big marketing footer stay on the network's own
 * pages, where they belong, instead of being printed over every merchant's storefront.
 *
 * The attribution in the footer is the one place the network signs the page — quiet, but there,
 * so a visitor can always find their way back to the directory.
 */

/** "ignaciovega-store" reads as "Ignaciovega Store" while the shop's real name is loading. */
function nameFromSlug(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export function ShopChrome({ slug, children }: { slug: string; children: ReactNode }) {
  const profile = useAsyncData((signal) => getStoreProfile(slug, signal), [slug]);
  const { itemCount } = useCart();
  const searchParams = useSearchParams();
  const channel = searchParams.get("channel") === "dropshipping" ? "dropshipping" : "merch";
  const name = profile.data?.name || nameFromSlug(slug);

  return (
    <>
      <header className="shop-bar">
        <div className="shell shop-bar-inner">
          <Link to={`/${slug}`} className="shop-bar-name">
            {name}
          </Link>

          <nav className="shop-bar-nav" aria-label="Shop">
            <Link to={`/${slug}?channel=merch`} aria-current={channel === "merch" ? "page" : undefined}>Merch</Link>
            <Link to={`/${slug}?channel=dropshipping`} aria-current={channel === "dropshipping" ? "page" : undefined}>Shop</Link>
            <Link to="/policies/shipping">Shipping</Link>
            <Link to="/policies/returns">Returns</Link>
          </nav>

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
      </header>

      <main id="main" tabIndex={-1}>
        {children}
      </main>

      <footer className="shop-footer">
        <div className="shell shop-footer-inner">
          <p className="shop-footer-name">{name}</p>
          <nav className="shop-footer-links" aria-label="Shop information">
            <Link to="/policies/shipping">Shipping</Link>
            <Link to="/policies/returns">Returns</Link>
            <Link to="/policies/privacy">Privacy</Link>
            <Link to="/order/lookup">Track an order</Link>
            <Link to="/shops">All shops</Link>
          </nav>
          <p className="shop-footer-note">
            Part of <Link to="/">{BRAND_NAME}</Link>
          </p>
        </div>
      </footer>
    </>
  );
}
