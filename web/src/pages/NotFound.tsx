import { Link, useLocation } from "../router";

export function NotFoundPage() {
  const { pathname } = useLocation();
  return (
    <div className="page">
      <div className="shell shell-narrow notfound">
        <p className="eyebrow">404</p>
        <h1 className="notfound-title">This page has wandered off.</h1>
        <p className="page-lede">
          We couldn&rsquo;t find <code>{pathname}</code>. The catalogue is short, so try there, or head back home.
        </p>
        <div className="notfound-actions">
          <Link to="/products" className="btn btn-solid btn-lg">
            Shop the catalogue
          </Link>
          <Link to="/" className="btn btn-quiet btn-lg">
            Back home
          </Link>
        </div>
        <p className="notfound-links">
          Looking for an order?{" "}
          <Link to="/order/lookup" className="text-link">
            Track it here
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
