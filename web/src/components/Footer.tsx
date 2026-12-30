import { Link } from "../router";
import { BRAND_NAME, BRAND_WORDMARK } from "../lib/brand";

const columns = [
  {
    title: "Browse",
    links: [
      { label: "All shops", to: "/shops" },
      { label: "Open a shop", to: "/sell" },
      { label: "Merchant sign in", to: "/merchant" },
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
    ],
  },
];

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="shell footer-grid">
        <div className="footer-brand">
          <p className="footer-wordmark">
            {BRAND_WORDMARK}
            <span className="wordmark-dot">.</span>
          </p>
          <p className="footer-copy">
            {BRAND_NAME} is a network of independent shopfronts sharing one carefully kept catalogue. Every order routes
            to the warehouse that can reach you fastest.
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
        <p>© {new Date().getFullYear()} {BRAND_NAME}. All prices in USD.</p>
        <p>
          <Link to="/policies/terms">Terms</Link>
          <span aria-hidden="true"> · </span>
          <Link to="/policies/privacy">Privacy</Link>
        </p>
      </div>
    </footer>
  );
}
