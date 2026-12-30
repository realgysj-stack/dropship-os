import type { CSSProperties } from "react";
import { Link } from "../router";
import { shopPath } from "../lib/paths";
import type { StoreSummary } from "../lib/types";

/** A live shop in the network, as shown on the landing page and in the directory. */
export function ShopCard({ store, featured = false }: { store: StoreSummary; featured?: boolean }) {
  const accent = { "--shop-accent": store.themeColor || "#e11d2a" } as CSSProperties;
  const count = Number.isFinite(store.itemCount) ? store.itemCount : 0;

  return (
    <Link to={shopPath(store.slug)} className={`shop-card${featured ? " shop-card-featured" : ""}`} style={accent}>
      <span className="shop-card-stripe" aria-hidden="true" />
      <span className="shop-card-body">
        <span className="shop-card-name">{store.name}</span>
        {store.tagline ? <span className="shop-card-tagline">{store.tagline}</span> : null}
        <span className="shop-card-meta">
          {count === 1 ? "1 item" : `${count} items`}
          <span className="shop-card-go" aria-hidden="true">
            →
          </span>
        </span>
      </span>
    </Link>
  );
}
