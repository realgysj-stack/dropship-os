import type { CSSProperties, ReactNode } from "react";
import { Link } from "../router";
import { compactCount, money } from "../lib/format";

/* ------------------------------------------------------------------------ stars */

export function Stars({ rating, reviews, size = 14 }: { rating: number; reviews?: number; size?: number }) {
  const clamped = Math.max(0, Math.min(5, Number.isFinite(rating) ? rating : 0));
  const label =
    reviews === undefined
      ? `Rated ${clamped.toFixed(1)} out of 5`
      : `Rated ${clamped.toFixed(1)} out of 5 from ${compactCount(reviews)} reviews`;

  const star = (key: number) => (
    <svg key={key} viewBox="0 0 20 20" width={size} height={size} aria-hidden="true" focusable="false">
      <path
        d="M10 1.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L10 14.9l-5.2 2.7 1-5.8L1.6 7.7l5.8-.8z"
        fill="currentColor"
      />
    </svg>
  );

  return (
    <span className="stars" role="img" aria-label={label}>
      <span className="stars-track" aria-hidden="true">
        {[0, 1, 2, 3, 4].map(star)}
      </span>
      <span className="stars-fill" style={{ width: `${(clamped / 5) * 100}%` }} aria-hidden="true">
        {[0, 1, 2, 3, 4].map(star)}
      </span>
    </span>
  );
}

/* ------------------------------------------------------------------------ price */

export function Price({
  priceCents,
  compareAtCents,
  size = "md",
}: {
  priceCents: number;
  compareAtCents?: number | null;
  size?: "sm" | "md" | "lg";
}) {
  const onSale = typeof compareAtCents === "number" && compareAtCents > priceCents;
  return (
    <span className={`price price-${size}`}>
      <span className="price-now">{money(priceCents)}</span>
      {onSale ? (
        <>
          <s className="price-was">{money(compareAtCents)}</s>
          <span className="sr-only">, reduced from {money(compareAtCents)}</span>
        </>
      ) : null}
    </span>
  );
}

/* ---------------------------------------------------------------- state blocks */

export function ErrorNotice({
  message,
  title = "Something went wrong",
  onRetry,
  retryLabel = "Try again",
}: {
  message: string;
  title?: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <div className="alert" role="alert">
      <p className="alert-title">{title}</p>
      <p className="alert-body">{message}</p>
      {onRetry ? (
        <button type="button" className="btn btn-outline btn-sm" onClick={onRetry}>
          {retryLabel}
        </button>
      ) : null}
    </div>
  );
}

export function EmptyState({
  title,
  message,
  children,
}: {
  title: string;
  message: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <p className="empty-mark" aria-hidden="true">
        ∅
      </p>
      <h2 className="empty-title">{title}</h2>
      <p className="empty-body">{message}</p>
      {children ? <div className="empty-actions">{children}</div> : null}
    </div>
  );
}

export function Skeleton({ className = "", style }: { className?: string; style?: CSSProperties }) {
  return <span className={`skeleton ${className}`} style={style} aria-hidden="true" />;
}

export function ProductGridSkeleton({ count = 6, note = "Loading products" }: { count?: number; note?: string }) {
  return (
    <>
      <p className="sr-only" role="status">
        {note}
      </p>
      <div className="product-grid" aria-hidden="true" data-testid="product-skeleton">
        {Array.from({ length: count }, (_, index) => (
          <div className="card card-skeleton" key={index}>
            <Skeleton className="skeleton-media" />
            <Skeleton className="skeleton-line" style={{ width: "70%" }} />
            <Skeleton className="skeleton-line" style={{ width: "45%" }} />
          </div>
        ))}
      </div>
    </>
  );
}

export function PageLoading({ label = "Loading" }: { label?: string }) {
  return (
    <div className="page-loading" role="status">
      <span className="spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

/* -------------------------------------------------------------------- breadcrumb */

export function Breadcrumb({ items }: { items: { label: string; to?: string }[] }) {
  return (
    <nav className="breadcrumb" aria-label="Breadcrumb">
      <ol>
        {items.map((item, index) => (
          <li key={`${item.label}-${index}`}>
            {item.to ? <Link to={item.to}>{item.label}</Link> : <span aria-current="page">{item.label}</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}
