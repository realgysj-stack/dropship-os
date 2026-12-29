/**
 * Storefront routing rules for the split deployment.
 *
 * The customer storefront is a static site on GitHub Pages. Render only serves the
 * admin console and the JSON API, so every customer-facing path that still exists
 * in this Next.js app is permanently redirected to the Pages origin. The root path
 * is deliberately not in that list: Render's health check calls "/" and must get a
 * 200 from this server, never a redirect that depends on a third party.
 *
 * Pure functions only — no Next.js imports — so the classification rules can be
 * unit tested directly.
 */

/** Where the storefront lives when `STOREFRONT_URL` is not set. */
export const DEFAULT_STOREFRONT_URL = "https://realgysj-stack.github.io/elberto-shops";

/**
 * First path segments that belong to the customer storefront.
 * Matching is per segment, so `/products` matches but `/product-notes` does not.
 */
export const STOREFRONT_PATH_ROOTS = ["cart", "checkout", "order", "policies", "products", "track"] as const;

/** Resolve the storefront origin from an env value, falling back to GitHub Pages. */
export function resolveStorefrontUrl(raw?: string | null): string {
  const candidate = typeof raw === "string" ? raw.trim() : "";
  const value = candidate || DEFAULT_STOREFRONT_URL;

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return DEFAULT_STOREFRONT_URL;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return DEFAULT_STOREFRONT_URL;

  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

/**
 * True when `pathname` belongs to the storefront and should be redirected.
 * Query strings, hashes and trailing slashes are ignored during classification.
 */
export function isStorefrontPath(pathname: string): boolean {
  if (!pathname) return false;

  const path = pathname.split(/[?#]/, 1)[0];
  if (!path.startsWith("/") || path === "/") return false;

  const [root] = path.replace(/\/+$/, "").slice(1).split("/");
  return (STOREFRONT_PATH_ROOTS as readonly string[]).includes(root);
}

/**
 * Build the absolute storefront URL for a request, preserving its path and query.
 * `/products/trail-hydration-bottle?a=1` becomes
 * `https://…/elberto-shops/products/trail-hydration-bottle?a=1`.
 */
export function storefrontRedirectUrl(
  pathname: string,
  search: string = "",
  rawStorefrontUrl?: string | null,
): string {
  const base = resolveStorefrontUrl(rawStorefrontUrl);
  const path = pathname === "/" ? "" : pathname;
  const query = !search ? "" : search.startsWith("?") ? search : `?${search}`;

  return `${base}${path}${query}`;
}
