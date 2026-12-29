import { Link } from "../router";
import { getPolicy } from "../lib/api";
import { useAsyncData } from "../lib/use-async-data";
import { formatDate } from "../lib/format";
import { Breadcrumb, ErrorNotice, Skeleton } from "../components/ui";

const POLICY_LINKS = [
  { slug: "shipping", label: "Shipping" },
  { slug: "returns", label: "Returns & refunds" },
  { slug: "sourcing", label: "How we source" },
  { slug: "contact", label: "Contact" },
  { slug: "privacy", label: "Privacy" },
  { slug: "terms", label: "Terms" },
];

export function PolicyPage({ slug }: { slug: string }) {
  const policy = useAsyncData((signal) => getPolicy(slug, signal), [slug]);

  return (
    <div className="page">
      <div className="shell">
        <Breadcrumb
          items={[
            { label: "Home", to: "/" },
            { label: "Policies", to: "/policies/shipping" },
            { label: policy.data?.title ?? slug.replace(/-/g, " ") },
          ]}
        />

        <div className="policy-layout">
          <article className="policy-body">
            {policy.status === "error" ? (
              <ErrorNotice
                title="We couldn't load this page"
                message={policy.error ?? "Please try again in a moment."}
                onRetry={policy.reload}
              />
            ) : !policy.data ? (
              <div aria-busy="true">
                <Skeleton className="skeleton-line skeleton-title" />
                {[0, 1, 2, 3, 4].map((index) => (
                  <Skeleton key={index} className="skeleton-line skeleton-paragraph" style={{ width: `${92 - index * 6}%` }} />
                ))}
                <p className="sr-only" role="status">
                  Loading policy
                </p>
              </div>
            ) : (
              <>
                <header className="page-head page-head-tight">
                  <p className="eyebrow">Policies</p>
                  <h1 className="page-title">{policy.data.title}</h1>
                  {policy.data.updatedAt ? (
                    <p className="policy-updated">Last updated {formatDate(policy.data.updatedAt)}</p>
                  ) : null}
                </header>
                <div className="prose">
                  {(policy.data.body ?? []).map((paragraph, index) => (
                    <p key={index}>{paragraph}</p>
                  ))}
                </div>
              </>
            )}
          </article>

          <aside className="policy-nav" aria-label="Other policies">
            <p className="footer-heading">Policies</p>
            <ul>
              {POLICY_LINKS.map((link) => (
                <li key={link.slug}>
                  <Link
                    to={`/policies/${link.slug}`}
                    className={link.slug === slug ? "is-active" : undefined}
                    aria-current={link.slug === slug ? "page" : undefined}
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
            <div className="policy-help">
              <p>Need a hand with an order?</p>
              <Link to="/order/lookup" className="text-link text-link-block">
                Track an order
              </Link>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
