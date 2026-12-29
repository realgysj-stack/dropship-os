import { NextResponse, type NextRequest } from "next/server";
import { isStorefrontPath, storefrontRedirectUrl } from "@/lib/storefront-redirect";

/**
 * Render hosts the backend only: the admin console (`/admin`, `/login`) and the JSON
 * API (`/api/*`). Customer-facing paths still exist in the App Router but are 308'd to
 * the GitHub Pages storefront, preserving path and query. Everything else — `/`,
 * `/_next/*`, static files and `/api/*` — passes straight through.
 */
export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (!isStorefrontPath(pathname)) return NextResponse.next();

  return NextResponse.redirect(storefrontRedirectUrl(pathname, search, process.env.STOREFRONT_URL), 308);
}

export const config = {
  /**
   * Only customer-facing paths are matched, so the admin console, the API, the root
   * health check and framework assets never enter the middleware.
   */
  matcher: [
    "/cart",
    "/cart/:path*",
    "/checkout",
    "/checkout/:path*",
    "/order/:path*",
    "/policies/:path*",
    "/products",
    "/products/:path*",
    "/track",
    "/track/:path*",
  ],
};
