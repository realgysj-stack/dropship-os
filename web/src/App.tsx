import { STORE_NAME, STORE_TAGLINE } from "./lib/brand";
import { Component, useEffect, type ErrorInfo, type ReactNode } from "react";
import { CartProvider } from "./lib/cart-context";
import { Link, RouterProvider, matchPath, useLocation } from "./router";
import { Header } from "./components/Header";
import { Footer } from "./components/Footer";
import { Assistant } from "./components/Assistant";
import { HomePage } from "./pages/Home";
import { ProductsPage } from "./pages/Products";
import { ProductPage } from "./pages/ProductDetail";
import { CartPage } from "./pages/Cart";
import { CheckoutPage } from "./pages/Checkout";
import { OrderPage } from "./pages/Order";
import { PolicyPage } from "./pages/Policy";
import { NotFoundPage } from "./pages/NotFound";
import { SellPage } from "./pages/Sell";
import { WelcomePage } from "./pages/Welcome";
import { MerchantPage } from "./pages/Merchant";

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
              <p className="alert-body">The shop hit an unexpected problem. Reloading usually clears it.</p>
              <div className="alert-actions">
                <button type="button" className="btn btn-solid" onClick={() => window.location.reload()}>
                  Reload the shop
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
  const { pathname, search } = useLocation();
  useEffect(() => {
    const suffix = STORE_NAME;
    let title = suffix;
    if (pathname === "/") title = `${suffix} — ${STORE_TAGLINE}`;
    else if (pathname === "/products") {
      const category = new URLSearchParams(search).get("category");
      title = category ? `${category} — ${suffix}` : `Shop all — ${suffix}`;
    } else if (pathname === "/cart") title = `Your cart — ${suffix}`;
    else if (pathname === "/checkout") title = `Checkout — ${suffix}`;
    else if (pathname.startsWith("/order/")) title = `Order status — ${suffix}`;
    else if (pathname.startsWith("/policies/")) title = `Policies — ${suffix}`;
    else if (pathname.startsWith("/products/")) title = `Product — ${suffix}`;
    else if (pathname === "/sell") title = `Open a shop — ${suffix}`;
    else if (pathname === "/sell/welcome") title = `Welcome — ${suffix}`;
    else if (pathname === "/merchant") title = `Merchant workshop — ${suffix}`;
    document.title = title;
  }, [pathname, search]);
}

function Routes() {
  const { pathname } = useLocation();
  useDocumentTitle();

  if (pathname === "/") return <HomePage />;
  if (pathname === "/products" || pathname === "/products/") return <ProductsPage />;

  const product = matchPath("/products/:slug", pathname);
  if (product?.slug) return <ProductPage slug={product.slug} />;

  if (pathname === "/sell") return <SellPage />;
  if (pathname === "/sell/welcome") return <WelcomePage />;
  if (pathname === "/merchant") return <MerchantPage />;

  if (pathname === "/cart") return <CartPage />;
  if (pathname === "/checkout") return <CheckoutPage />;

  const order = matchPath("/order/:number", pathname);
  if (order?.number) return <OrderPage number={order.number} />;

  const policy = matchPath("/policies/:slug", pathname);
  if (policy?.slug) return <PolicyPage slug={policy.slug} />;

  return <NotFoundPage />;
}

export function App() {
  return (
    <RouterProvider>
      <CartProvider>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <Header />
        <main id="main" tabIndex={-1}>
          <ErrorBoundary>
            <Routes />
          </ErrorBoundary>
        </main>
        <Footer />
        <Assistant />
      </CartProvider>
    </RouterProvider>
  );
}
