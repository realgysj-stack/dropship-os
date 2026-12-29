import type { Metadata } from "next";
import { STORE_DESCRIPTION, STORE_NAME, STORE_TAGLINE } from "@/lib/brand";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: `${STORE_NAME} — ${STORE_TAGLINE}`,
    template: `%s · ${STORE_NAME}`,
  },
  description: STORE_DESCRIPTION,
  openGraph: {
    title: STORE_NAME,
    description: STORE_TAGLINE,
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
