import Link from "next/link";
import { Leaf, ShieldCheck } from "lucide-react";

const columns = [
  {
    title: "Shop",
    links: [
      { label: "All products", href: "/products" },
      { label: "Audio", href: "/products?category=Audio" },
      { label: "Home", href: "/products?category=Home" },
      { label: "Travel", href: "/products?category=Travel" },
    ],
  },
  {
    title: "Support",
    links: [
      { label: "Track an order", href: "/track" },
      { label: "Shipping policy", href: "/policies/shipping" },
      { label: "Returns", href: "/policies/returns" },
      { label: "Contact", href: "/policies/contact" },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "Our sourcing", href: "/policies/sourcing" },
      { label: "Privacy", href: "/policies/privacy" },
      { label: "Terms", href: "/policies/terms" },
      { label: "Admin", href: "/admin" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="mt-24 border-t border-line bg-paper-2">
      <div className="shell grid gap-12 py-16 md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div>
          <p className="display text-2xl">Northwind<span className="text-ember">.</span></p>
          <p className="mt-4 max-w-xs text-sm leading-relaxed text-muted">
            Considered goods from vetted makers, shipped from the warehouse closest to you. Every order is routed to the
            supplier with the best lead time and reliability score.
          </p>
          <div className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-[12px] text-muted">
            <span className="flex items-center gap-1.5">
              <Leaf className="size-3.5 text-moss" /> Carbon-neutral delivery
            </span>
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="size-3.5 text-moss" /> Vetted suppliers only
            </span>
          </div>
        </div>
        {columns.map((col) => (
          <div key={col.title}>
            <p className="eyebrow">{col.title}</p>
            <ul className="mt-4 space-y-2.5 text-sm">
              {col.links.map((link) => (
                <li key={link.label}>
                  <Link href={link.href} className="text-ink-soft transition-colors hover:text-ember">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="shell flex flex-col gap-3 border-t border-line py-6 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
        <p>© {new Date().getFullYear()} Northwind Supply. All rights reserved.</p>
        <p>Built with Next.js · SQLite · deployed anywhere</p>
      </div>
    </footer>
  );
}
