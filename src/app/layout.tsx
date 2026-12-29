import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Northwind Supply — Considered goods, sourced well",
    template: "%s · Northwind Supply",
  },
  description:
    "Northwind Supply is a design-led dropshipping storefront with automated supplier routing, live inventory sync and a full operations suite.",
  openGraph: {
    title: "Northwind Supply",
    description: "Considered goods, sourced well.",
    type: "website",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
