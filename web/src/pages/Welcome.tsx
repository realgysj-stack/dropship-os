import { useRef, useState } from "react";
import { Link, useSearchParams } from "../router";
import { getStoreProfile } from "../lib/api";
import { useAsyncData } from "../lib/use-async-data";
import { Skeleton } from "../components/ui";

/**
 * The page a merchant lands on straight after paying. The shop already exists, so
 * this is a confirmation, not a form: one clear next step and the shop address.
 */
export function WelcomePage() {
  const params = useSearchParams();
  const slug = (params.get("store") ?? "").trim().toLowerCase();
  const profile = useAsyncData(
    (signal) => (slug ? getStoreProfile(slug, signal) : Promise.reject(new Error("No shop specified."))),
    [slug],
  );
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const copyTimer = useRef<number | null>(null);

  const shopUrl =
    typeof window !== "undefined" && slug
      ? `${window.location.origin}${window.location.pathname.replace(/\/sell\/welcome\/?$/, "/")}?store=${encodeURIComponent(slug)}`
      : "";

  async function copyLink() {
    if (!shopUrl) return;
    try {
      await navigator.clipboard.writeText(shopUrl);
      setCopied(true);
      setCopyFailed(false);
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => {
        setCopied(false);
        copyTimer.current = null;
      }, 2200);
    } catch {
      setCopied(false);
      setCopyFailed(true);
    }
  }

  const name = profile.data?.name;
  const failed = profile.status === "error";

  return (
    <div className="page welcome-page">
      <section className="shell welcome-shell">
        <span className="welcome-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="24" height="24" focusable="false">
            <path
              d="M3.2 8.2l4.6 3.2L12 4.8l4.2 6.6 4.6-3.2-1.5 9.1a1.6 1.6 0 0 1-1.6 1.3H6.3a1.6 1.6 0 0 1-1.6-1.3z"
              fill="currentColor"
            />
            <circle cx="12" cy="16.4" r="1.15" fill="var(--bg)" />
          </svg>
        </span>
        <p className="eyebrow">Shop open</p>
        <h1 className="welcome-title">You&rsquo;re in{name ? `, ${name}` : ""}.</h1>
        <p className="welcome-lede">
          {failed
            ? "Your licence is paid and your shop is open. We just couldn't load its address from this link; everything below still works."
            : "Licence paid. Your shop is live, your workshop is waiting, and nothing else is required today."}
        </p>

        <div className="welcome-card">
          <div className="welcome-shop">
            {profile.status === "loading" && !profile.data ? (
              <Skeleton className="skeleton-line" />
            ) : failed ? (
              <>
                <p className="welcome-shop-name">We couldn&rsquo;t load this shop.</p>
                <p className="welcome-shop-url">
                  Open your workshop from the link in your receipt and copy the address there.
                </p>
              </>
            ) : (
              <>
                <p className="welcome-shop-name">{name ?? "Your shop"}</p>
                {slug ? <p className="welcome-shop-url">?store={slug}</p> : null}
              </>
            )}
          </div>

          <div className="welcome-next">
            <Link to="/merchant" className="btn btn-solid btn-lg welcome-primary">
              Open your workshop
            </Link>
            <div className="welcome-secondary">
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                onClick={copyLink}
                disabled={!shopUrl || failed}
              >
                {copied ? "Copied" : "Copy shop link"}
              </button>
              {shopUrl && !failed ? (
                <a href={shopUrl} className="text-link" target="_blank" rel="noreferrer">
                  Preview the shop
                </a>
              ) : null}
            </div>
            <span role="status" aria-live="polite" className="welcome-copy-status">
              {copyFailed ? "Copying isn't available in this browser. Open your workshop to get the shop link." : ""}
            </span>
          </div>
        </div>

        <p className="welcome-foot">
          Your shop address is the only thing left to share.{" "}
          <Link to="/merchant" className="text-link">
            Shelve your first piece
          </Link>
        </p>
      </section>
    </div>
  );
}
