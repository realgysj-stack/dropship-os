import type { ReactNode } from "react";
import { StoreChromeView } from "./StoreChromeView";
import { getStoreLayout, getStoreProfile } from "../lib/api";
import { useAsyncData } from "../lib/use-async-data";
import { useCart } from "../lib/cart-context";
import type { PublicStore, StorefrontChrome } from "../lib/types";

const EMPTY_CHROME: StorefrontChrome = {
  headerLinks: [],
  footerLinks: [],
  footerNote: "",
  showStoreName: false,
  showCart: false,
  showChannelSwitcher: false,
};

/** Convert an address into a readable temporary wordmark while profile data loads. */
function nameFromSlug(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

/**
 * A store is rendered as its own brand, not as an Elberto sub-page.
 * The header and footer are loaded from the same saved layout used by the studio.
 */
export function ShopChrome({ slug, children }: { slug: string; children: ReactNode }) {
  const profile = useAsyncData((signal) => getStoreProfile(slug, signal), [slug]);
  const layout = useAsyncData((signal) => getStoreLayout(slug, signal), [slug]);
  const { itemCount } = useCart();

  const name = profile.data?.name || nameFromSlug(slug);
  const store: PublicStore = profile.data ?? {
    slug,
    name,
    tagline: "",
    description: "",
    themeColor: "#252525",
    currency: "USD",
    code: "",
  };
  const chrome = layout.data?.chrome ?? EMPTY_CHROME;
  const mode = layout.data?.theme?.mode ?? "light";
  const accent = layout.data?.theme?.accent || store.themeColor || "#252525";

  return (
    <StoreChromeView
      slug={slug}
      store={store}
      chrome={chrome}
      itemCount={itemCount}
      mode={mode}
      accent={accent}
    >
      {children}
    </StoreChromeView>
  );
}
