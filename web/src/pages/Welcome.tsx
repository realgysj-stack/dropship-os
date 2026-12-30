import { useRef, useState } from "react";
import { Link, useSearchParams } from "../router";
import { getStoreProfile } from "../lib/api";
import { useAsyncData } from "../lib/use-async-data";
import { Skeleton } from "../components/ui";

/**
 * The page a merchant lands on straight after paying. It is deliberately a welcome,
 * not a form: the shop already exists, so it only points at the three next moves.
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
        <p className="eyebrow">Welcome to the shelf</p>
        <h1 className="welcome-title">
          You&rsquo;re in{name ? `, ${name}` : ""}.
        </h1>
        <p className="welcome-lede">
          {failed
            ? "Your licence is paid and your shop is open — we just couldn't load its address from this link. Everything below still works."
            : "Your licence is paid, your shop is open, and your workshop is waiting. Nothing else is required today — these three things can happen whenever you like."}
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

          <ol className="welcome-steps">
            <li>
              <span className="sell-step-mark">01</span>
              <div>
                <p className="welcome-step-title">Shelve something</p>
                <p className="welcome-step-body">
                  Pick a few pieces from the catalogue and set your own price. Two minutes, honestly.
                </p>
                <Link to="/merchant" className="text-link">
                  Open the workshop
                </Link>
              </div>
            </li>
            <li>
              <span className="sell-step-mark">02</span>
              <div>
                <p className="welcome-step-title">Read your room</p>
                <p className="welcome-step-body">
                  Sales, best sellers and orders live in your private workshop. Nobody at Elberto can open it.
                </p>
                <Link to="/merchant" className="text-link">
                  See your numbers
                </Link>
              </div>
            </li>
            <li>
              <span className="sell-step-mark">03</span>
              <div>
                <p className="welcome-step-title">Hand out the address</p>
                <p className="welcome-step-body">One link is the whole shop. Send it to the people who get it.</p>
                <div className="welcome-actions">
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={copyLink}
                    disabled={!shopUrl || failed}
                  >
                    {copied ? "Copied" : "Copy shop link"}
                  </button>
                  {shopUrl && !failed ? (
                    <a href={shopUrl} className="text-link" target="_blank" rel="noreferrer">
                      Preview
                    </a>
                  ) : null}
                  <span role="status" aria-live="polite" className="welcome-copy-status">
                    {copyFailed ? "Copying isn't available in this browser. Open your workshop to get the shop link." : ""}
                  </span>
                </div>
              </div>
            </li>
          </ol>
        </div>

        <p className="welcome-foot">
          That is everything. <Link to="/merchant" className="text-link">Go to your workshop</Link>
        </p>
      </section>
    </div>
  );
}
