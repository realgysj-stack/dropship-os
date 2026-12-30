import { useId, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { Link } from "../router";
import type { PublicStore, StorefrontChrome } from "../lib/types";

type Props = {
  slug: string;
  store: PublicStore;
  chrome: StorefrontChrome;
  itemCount: number;
  mode: "light" | "dark";
  accent: string;
  preview?: boolean;
  children?: ReactNode;
};

function stopPreviewNavigation(event: MouseEvent<HTMLAnchorElement>, preview: boolean) {
  if (preview) event.preventDefault();
}

function ChromeLink({
  slug,
  label,
  href,
  preview = false,
  onNavigate,
}: {
  slug: string;
  label: string;
  href: string;
  preview?: boolean;
  onNavigate?: () => void;
}) {
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    stopPreviewNavigation(event, preview);
    onNavigate?.();
  };

  if (/^https:\/\//i.test(href)) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" onClick={onClick}>
        {label}
      </a>
    );
  }

  // Relative links are useful for policy pages, product collections and the store's own
  // channel URLs. The router adds the GitHub Pages base path for internal navigation.
  const to = href.startsWith("/") || href.startsWith("#") ? href : `/${slug}/${href}`;
  if (to.startsWith("#")) {
    return <a href={to} onClick={onClick}>{label}</a>;
  }
  return <Link to={to} onClick={onClick}>{label}</Link>;
}

/**
 * One merchant-owned header/footer view shared by the real shop and the studio preview.
 * The platform brand never appears in this customer-facing frame; only the merchant's
 * saved identity and menu links are rendered.
 */
export function StoreChromeView({
  slug,
  store,
  chrome,
  itemCount,
  mode,
  accent,
  preview = false,
  children,
}: Props) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  const style = { "--shop-accent": accent } as CSSProperties;
  const headerLinks = Array.isArray(chrome?.headerLinks) ? chrome.headerLinks : [];
  const footerLinks = Array.isArray(chrome?.footerLinks) ? chrome.footerLinks : [];
  // A legacy API may still return showCart=true from the old default schema. It is not
  // a merchant choice unless the new explicit showStoreName setting is present.
  const legacyChrome = chrome?.showStoreName === undefined;
  const showStoreName = !legacyChrome && chrome?.showStoreName === true;
  const showCart = !legacyChrome && chrome?.showCart === true;
  const showHeader = showStoreName || showCart || headerLinks.length > 0;

  return (
    <div id="top" className="store-chrome" data-mode={mode} style={style}>
      {showHeader ? (
      <header className="shop-bar">
        <div className="shell shop-bar-inner">
          {showStoreName ? (
            <Link
              to={`/${slug}`}
              className="shop-bar-name"
              aria-label={`${store.name}, home`}
              onClick={(event) => stopPreviewNavigation(event, preview)}
            >
              {store.name}
            </Link>
          ) : null}

          {headerLinks.length > 0 ? (
            <nav className="shop-bar-nav" aria-label="Main navigation">
              {headerLinks.map((item, index) => (
                <ChromeLink
                  key={`${item.label}-${index}`}
                  slug={slug}
                  label={item.label}
                  href={item.href}
                  preview={preview}
                />
              ))}
            </nav>
          ) : null}

          <div className="shop-bar-actions">
            {showCart ? (
              <Link
                to="/cart"
                className="cart-link"
                aria-label={itemCount > 0 ? `Cart, ${itemCount} ${itemCount === 1 ? "item" : "items"}` : "Cart, empty"}
                onClick={(event) => stopPreviewNavigation(event, preview)}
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
            ) : null}

            {headerLinks.length > 0 ? (
              <button
                type="button"
                className="shop-bar-menu-toggle"
                aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
                aria-expanded={menuOpen}
                aria-controls={menuId}
                onClick={() => setMenuOpen((open) => !open)}
              >
                <span />
                <span />
                <span />
              </button>
            ) : null}
          </div>
        </div>

        {headerLinks.length > 0 ? (
          <nav id={menuId} className={`shop-bar-mobile-menu${menuOpen ? " is-open" : ""}`} aria-label="Mobile navigation" hidden={!menuOpen}>
            {headerLinks.map((item, index) => (
              <ChromeLink
                key={`${item.label}-mobile-${index}`}
                slug={slug}
                label={item.label}
                href={item.href}
                preview={preview}
                onNavigate={() => setMenuOpen(false)}
              />
            ))}
          </nav>
        ) : null}
      </header>
      ) : null}

      {children}

      {footerLinks.length > 0 || Boolean(chrome?.footerNote?.trim()) ? (
        <footer className="shop-footer">
          <div className="shell shop-footer-inner">
            {footerLinks.length > 0 ? (
              <nav className="shop-footer-links" aria-label="Store information">
                {footerLinks.map((item, index) => (
                  <ChromeLink
                    key={`${item.label}-${index}`}
                    slug={slug}
                    label={item.label}
                    href={item.href}
                    preview={preview}
                  />
                ))}
              </nav>
            ) : null}
            {chrome?.footerNote ? <p className="shop-footer-note">{chrome.footerNote}</p> : null}
          </div>
        </footer>
      ) : null}
    </div>
  );
}
