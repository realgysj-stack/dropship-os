import { BRAND_NAME, BRAND_TAGLINE } from "./lib/brand";
import { Component, useEffect, type ErrorInfo, type ReactNode } from "react";
import { CartProvider } from "./lib/cart-context";
import { Link, RouterProvider, matchPath, useLocation } from "./router";
import { isCodeSegment, isReservedSegment, isShopSlug, pathSegments, shopSlugFromPath } from "./lib/paths";
import { Header } from "./components/Header";
import { ShopChrome } from "./components/ShopChrome";
import { Footer } from "./components/Footer";
import { Assistant } from "./components/Assistant";
import { HomePage } from "./pages/Home";
import { ShopsPage } from "./pages/Shops";
import { ShopPage } from "./pages/Shop";
import { ProductPage } from "./pages/ProductDetail";
import { CodeAddressPage } from "./pages/Resolve";
import { CartPage } from "./pages/Cart";
import { CheckoutPage } from "./pages/Checkout";
import { OrderPage } from "./pages/Order";
import { PolicyPage } from "./pages/Policy";
import { NotFoundPage } from "./pages/NotFound";
import { SellPage } from "./pages/Sell";
import { WelcomePage } from "./pages/Welcome";
import { MerchantPage } from "./pages/Merchant";
import { MerchantSettingsPage } from "./pages/MerchantSettings";
import { StudioPage } from "./pages/Studio";
import { AnalyticsPage } from "./pages/Analytics";

class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Storefront crashed", error, info.componentStack);
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="page">
          <div className="shell shell-narrow">
            <div className="alert" role="alert">
              <p className="alert-title">Something went wrong</p>
              <p className="alert-body">The page hit an unexpected problem. Reloading usually clears it.</p>
              <div className="alert-actions">
                <button type="button" className="btn btn-solid" onClick={() => window.location.reload()}>
                  Reload the page
                </button>
                <Link to="/" className="btn btn-quiet">
                  Back home
                </Link>
              </div>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function useDocumentTitle() {
  const { pathname } = useLocation();
  useEffect(() => {
    const brand = BRAND_NAME;
    let title = brand;
    if (pathname === "/") title = `${brand} — ${BRAND_TAGLINE}`;
    else if (pathname === "/shops") title = `Shops — ${brand}`;
    else if (pathname === "/cart") title = `Your cart — ${brand}`;
    else if (pathname === "/checkout") title = `Checkout — ${brand}`;
    else if (pathname.startsWith("/order/")) title = `Order status — ${brand}`;
    else if (pathname.startsWith("/policies/")) title = `Policies — ${brand}`;
    else if (pathname === "/sell") title = `Open a shop — ${brand}`;
    else if (pathname === "/sell/welcome") title = `Welcome — ${brand}`;
    else if (pathname === "/merchant") title = `Merchant workshop — ${brand}`;
    else if (pathname === "/merchant/settings") title = `Shop settings — ${brand}`;
    else if (pathname === "/merchant/studio") title = `Storefront studio — ${brand}`;
    else if (pathname === "/merchant/overview") title = `Shop overview — ${brand}`;
    else if (pathname.startsWith("/s/")) title = `Finding that shop — ${brand}`;
    // Shop and product pages set their own title from the shop's name once it loads.
    document.title = title;
  }, [pathname]);
}

function Routes() {
  const { pathname } = useLocation();
  useDocumentTitle();

  if (pathname === "/") return <HomePage />;
  if (pathname === "/shops") return <ShopsPage />;

  if (pathname === "/sell") return <SellPage />;
  if (pathname === "/sell/welcome") return <WelcomePage />;
  if (pathname === "/merchant") return <MerchantPage />;
  if (pathname === "/merchant/settings") return <MerchantSettingsPage />;
  if (pathname === "/merchant/studio") return <StudioPage />;
  if (pathname === "/merchant/overview") return <AnalyticsPage />;

  if (pathname === "/cart") return <CartPage />;
  if (pathname === "/checkout") return <CheckoutPage />;

  const order = matchPath("/order/:number", pathname);
  if (order?.number) return <OrderPage number={order.number} />;

  const policy = matchPath("/policies/:slug", pathname);
  if (policy?.slug) return <PolicyPage slug={policy.slug} />;

  // Share-code addresses: /s/<code> and /s/<code>/<item-code>.
  const code = matchPath("/s/:code", pathname);
  if (code?.code) return <CodeAddressPage storeRef={code.code} />;
  const itemCode = matchPath("/s/:code/:item", pathname);
  if (itemCode?.code && itemCode?.item) return <CodeAddressPage storeRef={itemCode.code} itemCode={itemCode.item} />;

  const segments = pathSegments(pathname);

  // A bare code in the first position (e.g. SHOP-003) is an address, not a shop slug.
  if (segments.length === 1) {
    const [first] = segments;
    if (!first || isReservedSegment(first)) return <NotFoundPage />;
    if (isShopSlug(first)) return <ShopPage key={first} slug={first} />;
    if (isCodeSegment(first)) return <CodeAddressPage storeRef={first} />;
    return <NotFoundPage />;
  }

  if (segments.length === 2) {
    const [first, second] = segments;
    if (!first || !second || isReservedSegment(first)) return <NotFoundPage />;
    // A bare item code in the second position resolves through the API too.
    if (isCodeSegment(second)) return <CodeAddressPage storeRef={first} itemCode={second} />;
    if (isShopSlug(first) && isShopSlug(second)) return <ProductPage key={`${first}/${second}`} shop={first} slug={second} />;
    return <NotFoundPage />;
  }

  return <NotFoundPage />;
}

/**
 * The studio and the owner dashboard are working surfaces, not shop pages: they own the whole
 * viewport, so they render without the storefront header, footer or assistant over the top.
 *
 * Everything else is one of two frames. A shop page belongs to its shop, so it wears that shop's
 * own bar and footer rather than the network's — the network's promotion, its directory links and
 * its marketing footer are for the network's own pages. The assistant stays in both, because
 * either way there is a customer who might want help.
 */
function Frame() {
  const { pathname } = useLocation();
  const bare = pathname === "/merchant/studio" || pathname === "/merchant/overview";
  const shopSlug = shopSlugFromPath(pathname);

  if (bare) {
    return (
      <main id="main" tabIndex={-1}>
        <ErrorBoundary>
          <Routes />
        </ErrorBoundary>
      </main>
    );
  }

  const page = (
    <main id="main" tabIndex={-1}>
      <ErrorBoundary>
        <Routes />
      </ErrorBoundary>
    </main>
  );

  if (shopSlug) {
    return (
      <>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <ShopChrome slug={shopSlug}>{page}</ShopChrome>
        <Assistant />
      </>
    );
  }

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <Header />
      {page}
      <Footer />
      <Assistant />
    </>
  );
}

export function App() {
  return (
    <RouterProvider>
      <CartProvider>
        <Frame />
      </CartProvider>
    </RouterProvider>
  );
}
