import { Link } from "../router";

const columns = [
  {
    title: "Shop",
    links: [
      { label: "All products", to: "/products" },
      { label: "Best sellers", to: "/products?sort=rating" },
      { label: "Newest", to: "/products?sort=newest" },
      { label: "Under $75", to: "/products?sort=price-asc" },
    ],
  },
  {
    title: "Support",
    links: [
      { label: "Shipping", to: "/policies/shipping" },
      { label: "Returns", to: "/policies/returns" },
      { label: "Contact", to: "/policies/contact" },
      { label: "Track an order", to: "/order/lookup" },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "How we source", to: "/policies/sourcing" },
      { label: "Privacy", to: "/policies/privacy" },
      { label: "Terms", to: "/policies/terms" },
      { label: "Sell on Elberto", to: "/sell" },
      { label: "Merchant sign in", to: "/merchant" },
    ],
  },
];

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="shell footer-grid">
        <div className="footer-brand">
          <p className="footer-wordmark">
            Elberto<span className="wordmark-dot">.</span>
          </p>
          <p className="footer-copy">
            A small catalogue of considered goods from vetted makers. Every order routes to the warehouse that can
            reach you fastest.
          </p>
          <p className="footer-note">Carbon-neutral delivery · 30-day returns · Vetted suppliers only</p>
        </div>

        {columns.map((column) => (
          <nav key={column.title} className="footer-col" aria-label={column.title}>
            <p className="footer-heading">{column.title}</p>
            <ul>
              {column.links.map((link) => (
                <li key={link.label}>
                  <Link to={link.to}>{link.label}</Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>

      <div className="shell footer-base">
        <p>© {new Date().getFullYear()} Elberto Store. All prices in USD.</p>
        <p>
          <Link to="/policies/terms">Terms</Link>
          <span aria-hidden="true"> · </span>
          <Link to="/policies/privacy">Privacy</Link>
        </p>
      </div>
    </footer>
  );
}
