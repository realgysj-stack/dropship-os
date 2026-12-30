import { useEffect } from "react";
import { Link, useNavigate } from "../router";
import { resolveAddress } from "../lib/api";
import { useAsyncData } from "../lib/use-async-data";

/**
 * A share code address: `/s/SHOP-003`, `/s/SHOP-003/ITEM-0007`, or a bare code in the
 * same position. The API knows where the code lives, so this page asks and then replaces
 * itself with the canonical `/<shop>` or `/<shop>/<product>` path.
 */
export function CodeAddressPage({ storeRef, itemCode }: { storeRef: string; itemCode?: string }) {
  const navigate = useNavigate();
  const resolved = useAsyncData((signal) => resolveAddress(storeRef, itemCode, signal), [storeRef, itemCode]);

  const target = resolved.status === "ready" ? resolved.data?.path : null;

  useEffect(() => {
    if (!target) return;
    navigate(target, { replace: true });
  }, [target, navigate]);

  if (resolved.status === "error" || (resolved.status === "ready" && !target)) {
    return (
      <div className="page">
        <div className="shell shell-narrow notfound">
          <p className="eyebrow">Code not found</p>
          <h1 className="notfound-title">That code doesn&rsquo;t lead anywhere.</h1>
          <p className="page-lede">
            We couldn&rsquo;t find a shop or item for <code>{itemCode ? `${storeRef}/${itemCode}` : storeRef}</code>. The
            code may have been mistyped, or the shop may have closed.
          </p>
          <div className="notfound-actions">
            <Link to="/shops" className="btn btn-solid btn-lg">
              Browse the shops
            </Link>
            <Link to="/" className="btn btn-quiet btn-lg">
              Back home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="shell shell-narrow">
        <div className="resolve-state" role="status">
          <span className="spinner" aria-hidden="true" />
          <span>Finding that shop</span>
        </div>
      </div>
    </div>
  );
}
