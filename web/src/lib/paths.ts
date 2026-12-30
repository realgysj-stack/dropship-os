/**
 * URL grammar for the shop-per-path storefront.
 *
 * Every real shop lives at `/<shop-slug>` and every product at
 * `/<shop-slug>/<product-slug>`. A handful of first segments are reserved for the
 * site's own pages, and anything that is not a slug is treated as a share code and
 * resolved through the API. Keeping those rules here means the router, the store
 * resolution in `api.ts` and every link builder agree on the same grammar.
 */

/** A shop or product slug: lowercase letters, digits and dashes, at least two characters. */
export const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,48}$/;

/**
 * First segments the storefront owns. A shop can never take one of these names, so
 * they are never treated as a shop slug and never carry store context.
 */
export const RESERVED_SEGMENTS: readonly string[] = [
  "api",
  "assets",
  "cart",
  "checkout",
  "favicon.ico",
  "index.html",
  "login",
  "merchant",
  "order",
  "orders",
  "policies",
  "products",
  "robots.txt",
  "s",
  "sell",
  "shops",
  "sitemap.xml",
  "static",
  "track",
  "welcome",
  "404.html",
];

const RESERVED = new Set(RESERVED_SEGMENTS);

/** Vite's base path without a trailing slash, e.g. "/elberto-shops" or "". */
const BASE_PATH = import.meta.env.BASE_URL.replace(/\/+$/, "");

/** The app-relative pathname for a raw `window.location.pathname`, without a trailing slash. */
export function normalisePathname(raw: string): string {
  let path = raw || "/";
  if (BASE_PATH && (path === BASE_PATH || path.startsWith(`${BASE_PATH}/`))) path = path.slice(BASE_PATH.length) || "/";
  if (!path.startsWith("/")) path = `/${path}`;
  const trimmed = path.replace(/\/+$/, "");
  return trimmed || "/";
}

export function isReservedSegment(segment: string): boolean {
  return RESERVED.has(segment.trim().toLowerCase());
}

export function isShopSlug(segment: string): boolean {
  return SLUG_RE.test(segment);
}

/** Anything that is not a slug is treated as a share code (e.g. SHOP-003, ITEM-0007). */
export function isCodeSegment(segment: string): boolean {
  return segment.length > 0 && segment.length <= 64 && !SLUG_RE.test(segment);
}

/** The decoded path segments, base path already stripped. */
export function pathSegments(pathname: string): string[] {
  return normalisePathname(pathname)
    .split("/")
    .filter(Boolean)
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    });
}

/**
 * The shop slug a pathname points at, or null when the path is not a shop address.
 * Only the first segment counts, and never a reserved one.
 */
export function shopSlugFromPath(pathname: string): string | null {
  const segments = pathSegments(pathname);
  if (segments.length === 0 || segments.length > 2) return null;
  const [first] = segments;
  if (!first || isReservedSegment(first) || !isShopSlug(first)) return null;
  return first;
}

export function shopPath(slug: string): string {
  return `/${slug}`;
}

/** A product URL, scoped to its shop. Falls back to the directory when no shop is known. */
export function productPath(shop: string | null | undefined, productSlug: string): string {
  return shop ? `/${shop}/${productSlug}` : "/shops";
}

/** Where "keep shopping" should return to when the visitor is inside a shop. */
export function shopHomePath(shop: string | null | undefined): string {
  return shop ? `/${shop}` : "/shops";
}
