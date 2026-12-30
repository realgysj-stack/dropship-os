import { useState } from "react";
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

  const shopUrl =
    typeof window !== "undefined" && slug
      ? `${window.location.origin}${window.location.pathname.replace(/\/sell\/welcome\/?$/, "/")}?store=${encodeURIComponent(slug)}`
      : "";

  async function copyLink() {
    if (!shopUrl) return;
    try {
      await navigator.clipboard.writeText(shopUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  }

  const name = profile.data?.name;

  return (
    <div className="page welcome-page">
      <section className="shell welcome-shell">
        <p className="eyebrow">Welcome to the shelf</p>
        <h1 className="welcome-title">
          You&rsquo;re in{name ? `, ${name}` : ""}.
        </h1>
        <p className="welcome-lede">
          Your licence is paid, your shop is open, and your workshop is waiting. Nothing else is required today —
          these three things can happen whenever you like.
        </p>

        <div className="welcome-card">
          <div className="welcome-shop">
            {profile.status === "loading" && !profile.data ? (
              <Skeleton className="skeleton-line" />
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
                  <button type="button" className="btn btn-outline btn-sm" onClick={copyLink} disabled={!shopUrl}>
                    {copied ? "Copied" : "Copy shop link"}
                  </button>
                  {shopUrl ? (
                    <a href={shopUrl} className="text-link" target="_blank" rel="noreferrer">
                      Preview
                    </a>
                  ) : null}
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
