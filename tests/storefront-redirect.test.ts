import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import {
  DEFAULT_STOREFRONT_URL,
  isStorefrontPath,
  resolveStorefrontUrl,
  storefrontRedirectUrl,
} from "@/lib/storefront-redirect";
import { config, middleware } from "@/middleware";

describe("isStorefrontPath", () => {
  it("matches every customer-facing path family", () => {
    for (const path of [
      "/cart",
      "/checkout",
      "/order/NW-10231",
      "/policies/shipping",
      "/policies/returns",
      "/products",
      "/products/trail-hydration-bottle",
      "/track",
    ]) {
      expect(isStorefrontPath(path), path).toBe(true);
    }
  });

  it("ignores trailing slashes, query strings and hashes", () => {
    expect(isStorefrontPath("/products/")).toBe(true);
    expect(isStorefrontPath("/cart?step=2")).toBe(true);
    expect(isStorefrontPath("/track#form")).toBe(true);
  });

  it("leaves the root, admin, auth, API and framework paths alone", () => {
    for (const path of [
      "/",
      "/admin",
      "/admin/products",
      "/admin/orders/12",
      "/login",
      "/api/health",
      "/api/products",
      "/api/cart/items",
      "/_next/static/chunks/app.js",
    ]) {
      expect(isStorefrontPath(path), path).toBe(false);
    }
  });

  it("matches whole segments only", () => {
    for (const path of ["/carts", "/cartography", "/product", "/products-old", "/tracking", "/policy", "/orders"]) {
      expect(isStorefrontPath(path), path).toBe(false);
    }
  });

  it("rejects empty and relative input", () => {
    expect(isStorefrontPath("")).toBe(false);
    expect(isStorefrontPath("products")).toBe(false);
  });
});

describe("resolveStorefrontUrl", () => {
  it("falls back to the GitHub Pages origin", () => {
    expect(resolveStorefrontUrl(undefined)).toBe(DEFAULT_STOREFRONT_URL);
    expect(resolveStorefrontUrl("")).toBe(DEFAULT_STOREFRONT_URL);
    expect(resolveStorefrontUrl("   ")).toBe(DEFAULT_STOREFRONT_URL);
    expect(DEFAULT_STOREFRONT_URL).toBe("https://realgysj-stack.github.io/elberto-shops");
  });

  it("uses STOREFRONT_URL and drops trailing slashes", () => {
    expect(resolveStorefrontUrl("https://shop.example.com")).toBe("https://shop.example.com");
    expect(resolveStorefrontUrl("https://shop.example.com/")).toBe("https://shop.example.com");
    expect(resolveStorefrontUrl("  https://shop.example.com/shop//  ")).toBe("https://shop.example.com/shop");
  });

  it("ignores values that are not absolute http(s) URLs", () => {
    expect(resolveStorefrontUrl("shop.example.com")).toBe(DEFAULT_STOREFRONT_URL);
    expect(resolveStorefrontUrl("ftp://shop.example.com")).toBe(DEFAULT_STOREFRONT_URL);
    expect(resolveStorefrontUrl("javascript:alert(1)")).toBe(DEFAULT_STOREFRONT_URL);
  });
});

describe("storefrontRedirectUrl", () => {
  it("preserves the path", () => {
    expect(storefrontRedirectUrl("/products/trail-hydration-bottle")).toBe(
      "https://realgysj-stack.github.io/elberto-shops/products/trail-hydration-bottle",
    );
    expect(storefrontRedirectUrl("/cart")).toBe("https://realgysj-stack.github.io/elberto-shops/cart");
  });

  it("preserves the query string", () => {
    expect(storefrontRedirectUrl("/products", "?category=Audio&sort=price-asc")).toBe(
      "https://realgysj-stack.github.io/elberto-shops/products?category=Audio&sort=price-asc",
    );
    expect(storefrontRedirectUrl("/products", "category=Audio")).toBe(
      "https://realgysj-stack.github.io/elberto-shops/products?category=Audio",
    );
    expect(storefrontRedirectUrl("/products", "")).toBe(
      "https://realgysj-stack.github.io/elberto-shops/products",
    );
  });

  it("honours an explicit storefront URL", () => {
    expect(storefrontRedirectUrl("/track", "", "https://shop.example.com/")).toBe("https://shop.example.com/track");
  });
});

/** Translate the literal matcher patterns used in src/middleware.ts into regexes. */
function matcherToRegExp(pattern: string): RegExp {
  const source = pattern
    .replace(/\/:path\*$/, "(?:/.*)?$")
    .replace(/\/$/, "");
  return new RegExp(`^${source}${source.endsWith("$") ? "" : "$"}`);
}

describe("middleware matcher", () => {
  it("covers every customer-facing path and nothing else", () => {
    const covers = (path: string) => config.matcher.some((pattern) => matcherToRegExp(pattern).test(path));

    for (const path of [
      "/cart",
      "/checkout",
      "/order/NW-10231",
      "/policies/shipping",
      "/products",
      "/products/trail-hydration-bottle",
      "/track",
    ]) {
      expect(covers(path), path).toBe(true);
    }

    for (const path of ["/", "/admin", "/admin/products", "/login", "/api/health", "/_next/static/chunks/app.js"]) {
      expect(covers(path), path).toBe(false);
    }
  });

  it("matches exactly the paths the classifier redirects", () => {
    for (const path of ["/cart", "/checkout", "/order/NW-1", "/policies/terms", "/products", "/products/x", "/track"]) {
      expect(isStorefrontPath(path)).toBe(true);
      expect(config.matcher.some((pattern) => matcherToRegExp(pattern).test(path))).toBe(true);
    }
  });
});

describe("middleware", () => {
  const original = process.env.STOREFRONT_URL;

  afterEach(() => {
    if (original === undefined) delete process.env.STOREFRONT_URL;
    else process.env.STOREFRONT_URL = original;
  });

  it("308-redirects a storefront path to the Pages origin, keeping the query", () => {
    const response = middleware(new NextRequest("https://elberto-shops.onrender.com/products/trail-hydration-bottle?ref=ad"));

    expect(response.status).toBe(308);
    expect(response.headers.get("location")).toBe(
      "https://realgysj-stack.github.io/elberto-shops/products/trail-hydration-bottle?ref=ad",
    );
  });

  it("redirects /cart and preserves the path", () => {
    const response = middleware(new NextRequest("https://elberto-shops.onrender.com/cart"));

    expect(response.status).toBe(308);
    expect(response.headers.get("location")).toBe("https://realgysj-stack.github.io/elberto-shops/cart");
  });

  it("passes /, /admin, /login, /api/* and /_next/* through untouched", () => {
    for (const url of [
      "https://elberto-shops.onrender.com/",
      "https://elberto-shops.onrender.com/admin",
      "https://elberto-shops.onrender.com/login",
      "https://elberto-shops.onrender.com/api/health",
      "https://elberto-shops.onrender.com/_next/static/chunks/app.js",
    ]) {
      const response = middleware(new NextRequest(url));
      expect(response.status, url).toBe(200);
      expect(response.headers.get("location"), url).toBeNull();
    }
  });

  it("uses STOREFRONT_URL when it is set", () => {
    process.env.STOREFRONT_URL = "https://shop.example.com/store/";
    const response = middleware(new NextRequest("https://elberto-shops.onrender.com/checkout"));

    expect(response.headers.get("location")).toBe("https://shop.example.com/store/checkout");
  });
});
