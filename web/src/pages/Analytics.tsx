import { useCallback, useEffect, useState } from "react";
import { Link } from "../router";
import { ApiError, getMerchantDashboard, getMerchantToken } from "../lib/api";
import { formatDate, money } from "../lib/format";
import type { MerchantDashboard } from "../lib/types";
import { Skeleton } from "../components/ui";

/**
 * The shop owner's analytics board. Every figure comes from the API, scoped by the
 * merchant's bearer token — there is no store id in any request to tamper with.
 */
export function AnalyticsPage() {
  const [token] = useState<string | null>(() => getMerchantToken());

  if (!token) {
    return (
      <div className="an-page">
        <section className="an-empty an-signed-out" aria-labelledby="an-signed-out-title">
          <p className="an-eyebrow">Shop dashboard</p>
          <h1 className="an-empty-title" id="an-signed-out-title">
            This board needs a shop key.
          </h1>
          <p className="an-empty-body">
            Sign in to the workshop to see your revenue, your best sellers and the orders that came in.
          </p>
          <Link to="/merchant" className="btn btn-solid">
            Open the workshop
          </Link>
        </section>
      </div>
    );
  }

  return <Board token={token} />;
}

/* --------------------------------------------------------------------- board */

type LoadState = { status: "loading" | "ready" | "error"; data: MerchantDashboard | null; error: string };

function Board({ token }: { token: string }) {
  const [state, setState] = useState<LoadState>({ status: "loading", data: null, error: "" });

  const load = useCallback(async () => {
    setState((current) => ({ status: current.data ? "ready" : "loading", data: current.data, error: "" }));
    try {
      const data = await getMerchantDashboard(token);
      setState({ status: "ready", data, error: "" });
    } catch (error) {
      setState((current) => ({
        status: current.data ? "ready" : "error",
        data: current.data,
        error:
          error instanceof ApiError
            ? error.message
            : "We couldn't load your analytics. Please try again.",
      }));
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  if (state.status === "loading" && !state.data) {
    return (
      <div className="an-page">
        <div className="an-shell">
          <div className="an-side" aria-hidden="true">
            <Skeleton className="skeleton-line" />
            <Skeleton className="skeleton-line" />
            <Skeleton className="skeleton-line" />
          </div>
          <div className="an-main" aria-busy="true">
            <p className="sr-only" role="status">
              Loading your analytics
            </p>
            <Skeleton className="skeleton-line" />
            <Skeleton className="skeleton-line" />
            <Skeleton className="skeleton-line" />
          </div>
        </div>
      </div>
    );
  }

  if (!state.data) {
    return (
      <div className="an-page">
        <section className="an-empty" aria-labelledby="an-error-title">
          <p className="an-eyebrow">Shop dashboard</p>
          <h1 className="an-empty-title" id="an-error-title">
            We couldn't open your board.
          </h1>
          <p className="an-empty-body" role="alert">
            {state.error || "We couldn't load your shop right now."}
          </p>
          <div className="an-empty-actions">
            <button type="button" className="btn btn-solid" onClick={() => void load()}>
              Try again
            </button>
            <Link to="/merchant" className="btn btn-quiet">
              Back to the workshop
            </Link>
          </div>
        </section>
      </div>
    );
  }

  const { merchant, store, analytics } = state.data;
  const initials = initialsOf(merchant.name || store.name);
  const storefrontHref = `/${store.slug}`;
  const dailyRevenue = analytics.daily.map((day) => day.revenueCents);
  const dailyOrders = analytics.daily.map((day) => day.orders);
  // Units per order. It is not a conversion rate: nothing here counts visitors, so calling it one
  // would invent a number the shop cannot support.
  const itemsPerOrder = analytics.orders > 0 ? (analytics.units / analytics.orders).toFixed(1) : "—";

  return (
    <div className="an-page">
      <div className="an-shell">
        <nav className="an-side" aria-label="Shop dashboard">
          <div className="an-side-brand">
            <span className="an-side-avatar" aria-hidden="true">
              {initials}
            </span>
            <span className="an-side-name">{merchant.name || store.name}</span>
          </div>
          <ul className="an-side-nav">
            <li>
              <Link to="/merchant/overview" className="an-side-link is-current" aria-current="page">
                Overview
              </Link>
            </li>
            <li>
              <Link to="/merchant" className="an-side-link">
                Workshop
              </Link>
            </li>
            <li>
              <Link to="/merchant/studio" className="an-side-link">
                Studio
              </Link>
            </li>
            <li>
              <Link to={storefrontHref} className="an-side-link">
                Storefront
              </Link>
            </li>
            <li>
              <Link to="/merchant/settings?tab=discounts" className="an-side-link">
                Discounts
              </Link>
            </li>
            <li>
              <Link to="/merchant/settings?tab=shipping" className="an-side-link">
                Shipping
              </Link>
            </li>
            <li>
              <Link to="/merchant/settings?tab=profile" className="an-side-link">
                Settings
              </Link>
            </li>
          </ul>
        </nav>

        <div className="an-main">
          <header className="an-top">
            <div>
              <div className="an-crumb">
                <h1 className="an-crumb-title">Merchant analytics</h1>
                <span className="an-crumb-sep" aria-hidden="true" />
                <span className="an-crumb-page">Dashboard</span>
              </div>
              <p className="an-top-sub">
                {store.name} — welcome back. Here is how the shop is doing.
              </p>
            </div>
            <div className="an-top-actions">
              <button type="button" className="btn btn-outline btn-sm" aria-label="Notifications">
                <BellIcon />
                <span className="sr-only">Notifications</span>
              </button>
              <div className="an-profile">
                <span className="an-side-avatar" aria-hidden="true">
                  {initials}
                </span>
                <span className="an-profile-name">{merchant.name || store.name}</span>
              </div>
            </div>
          </header>

          {state.error ? (
            <p className="an-notice" role="alert">
              {state.error}
            </p>
          ) : null}

          <div className="an-stats">
            <StatCard label="Total Revenue" value={money(analytics.revenueCents)} series={dailyRevenue} />
            <StatCard label="Last 30 days" value={money(analytics.last30RevenueCents)} series={dailyRevenue} />
            <StatCard label="Orders" value={String(analytics.orders)} series={dailyOrders} />
            <StatCard label="Average order value" value={money(analytics.averageOrderCents)} series={dailyRevenue} />
            <StatCard label="Items per order" value={itemsPerOrder} series={dailyRevenue} />
          </div>

          <div className="an-grid">
            <section className="an-panel an-panel-chart" aria-labelledby="an-revenue-title">
              <div className="an-panel-head">
                <h2 className="an-panel-title" id="an-revenue-title">
                  Revenue over time
                </h2>
                <p className="an-panel-note">
                  Daily takings.{" "}
                  {analytics.last30Orders === 1
                    ? "1 order in the last 30 days."
                    : `${analytics.last30Orders} orders in the last 30 days.`}
                </p>
              </div>
              {analytics.daily.length > 0 ? (
                <RevenueChart daily={analytics.daily} />
              ) : (
                <p className="an-empty-body">No revenue recorded yet.</p>
              )}
            </section>

            <section className="an-panel" aria-labelledby="an-split-title">
              <div className="an-panel-head">
                <h2 className="an-panel-title" id="an-split-title">
                  Revenue split
                </h2>
                <p className="an-panel-note">Top products by revenue.</p>
              </div>
              <RevenueSplit products={analytics.topProducts} />
            </section>
          </div>

          <section className="an-panel" aria-labelledby="an-top-products-title">
            <div className="an-panel-head">
              <h2 className="an-panel-title" id="an-top-products-title">
                Top products
              </h2>
            </div>
            {analytics.topProducts.length ? (
              <div className="an-table-wrap">
                <table className="an-table">
                  <caption className="an-table-caption">Best selling products, ranked by revenue</caption>
                  <thead>
                    <tr>
                      <th scope="col">Product</th>
                      <th scope="col" className="an-num">
                        Units
                      </th>
                      <th scope="col" className="an-num">
                        Revenue
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics.topProducts.map((product) => {
                      const max = Math.max(...analytics.topProducts.map((item) => item.revenueCents), 1);
                      const width = Math.max(0, Math.min(100, (product.revenueCents / max) * 100));
                      return (
                        <tr key={`${product.productId ?? "custom"}-${product.title}`}>
                          <td>
                            <span className="an-product-name">{product.title}</span>
                            <span className="an-bars" aria-hidden="true">
                              <span className="an-bar" style={{ width: `${width}%` }} />
                            </span>
                          </td>
                          <td className="an-num">{product.units}</td>
                          <td className="an-num">{money(product.revenueCents)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptySales storefrontHref={storefrontHref} />
            )}
          </section>

          <section className="an-panel" aria-labelledby="an-recent-orders-title">
            <div className="an-panel-head">
              <h2 className="an-panel-title" id="an-recent-orders-title">
                Recent orders
              </h2>
            </div>
            {analytics.recentOrders.length ? (
              <div className="an-table-wrap">
                <table className="an-table">
                  <caption className="an-table-caption">The most recent orders placed in your shop</caption>
                  <thead>
                    <tr>
                      <th scope="col">Order</th>
                      <th scope="col">Customer</th>
                      <th scope="col" className="an-num">
                        Total
                      </th>
                      <th scope="col">Status</th>
                      <th scope="col">Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics.recentOrders.map((order) => (
                      <tr key={order.number}>
                        <td>{order.number}</td>
                        <td>{order.customerName}</td>
                        <td className="an-num">{money(order.totalCents)}</td>
                        <td>
                          <span className={badgeClass(order.status)}>{order.status}</span>
                        </td>
                        <td>{formatDate(order.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptySales storefrontHref={storefrontHref} />
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------- stats */

function StatCard({ label, value, series }: { label: string; value: string; series: number[] }) {
  return (
    <div className="an-stat">
      <p className="an-stat-label">{label}</p>
      <p className="an-stat-value">{value}</p>
      <Sparkline values={series} />
    </div>
  );
}

const SPARK_WIDTH = 120;
const SPARK_HEIGHT = 36;
const SPARK_PAD = 3;

/** A tiny polyline sparkline. Fewer than two points draw a flat line at the baseline. */
function Sparkline({ values }: { values: number[] }) {
  return (
    <svg className="an-spark" viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`} aria-hidden="true" focusable="false">
      <polyline
        points={sparkPoints(values)}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function sparkPoints(values: number[]): string {
  if (values.length < 2) {
    const baseline = SPARK_HEIGHT - SPARK_PAD;
    return `0,${baseline} ${SPARK_WIDTH},${baseline}`;
  }
  const max = Math.max(...values, 1);
  const usable = SPARK_HEIGHT - SPARK_PAD * 2;
  return values
    .map((value, index) => {
      const x = (index / (values.length - 1)) * SPARK_WIDTH;
      const y = SPARK_HEIGHT - SPARK_PAD - (value / max) * usable;
      return `${round(x)},${round(y)}`;
    })
    .join(" ");
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/* -------------------------------------------------------------------- chart */

const CHART_WIDTH = 640;
const CHART_HEIGHT = 210;
const CHART_PAD_LEFT = 14;
const CHART_PAD_RIGHT = 14;
const CHART_PAD_TOP = 22;
const CHART_PAD_BOTTOM = 26;

function RevenueChart({ daily }: { daily: { day: string; revenueCents: number; orders: number }[] }) {
  const values = daily.map((day) => day.revenueCents);
  const max = Math.max(...values, 1);
  const baseY = CHART_HEIGHT - CHART_PAD_BOTTOM;
  const plotHeight = baseY - CHART_PAD_TOP;
  const plotWidth = CHART_WIDTH - CHART_PAD_LEFT - CHART_PAD_RIGHT;
  const step = values.length > 1 ? plotWidth / (values.length - 1) : plotWidth;

  const points = values.map((value, index) => ({
    x: CHART_PAD_LEFT + index * (values.length > 1 ? step : 0),
    y: baseY - (value / max) * plotHeight,
  }));

  const line = points.map((point) => `${round(point.x)},${round(point.y)}`).join(" ");
  const first = points[0];
  const last = points[points.length - 1];
  const area =
    first && last
      ? `M ${round(first.x)},${baseY} L ${line.replaceAll(" ", " L ")} L ${round(last.x)},${baseY} Z`
      : "";

  const gridLines = [0, 0.25, 0.5, 0.75, 1].map((fraction) => ({
    y: round(CHART_PAD_TOP + fraction * plotHeight),
  }));

  return (
    <div className="an-chart">
      <svg
        viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
        role="img"
        aria-label={`Daily revenue from ${daily[0]?.day ?? ""} to ${daily[daily.length - 1]?.day ?? ""}, peaking at ${money(max)}`}
        preserveAspectRatio="none"
      >
        <g className="an-chart-grid" aria-hidden="true">
          {gridLines.map((lineY) => (
            <line
              key={lineY.y}
              x1={CHART_PAD_LEFT}
              x2={CHART_WIDTH - CHART_PAD_RIGHT}
              y1={lineY.y}
              y2={lineY.y}
              stroke="currentColor"
              strokeOpacity="0.16"
              strokeWidth="1"
            />
          ))}
        </g>
        <path d={area} fill="currentColor" fillOpacity="0.12" stroke="none" />
        <polyline
          points={line}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <text
          x={CHART_PAD_LEFT}
          y={CHART_PAD_TOP - 8}
          fill="currentColor"
          fontSize="11"
          textAnchor="start"
        >
          {money(max)}
        </text>
        <text x={CHART_PAD_LEFT} y={CHART_HEIGHT - 8} fill="currentColor" fontSize="11" textAnchor="start">
          {daily[0]?.day ?? ""}
        </text>
        <text
          x={CHART_WIDTH - CHART_PAD_RIGHT}
          y={CHART_HEIGHT - 8}
          fill="currentColor"
          fontSize="11"
          textAnchor="end"
        >
          {daily[daily.length - 1]?.day ?? ""}
        </text>
      </svg>
    </div>
  );
}

/* -------------------------------------------------------------------- donut */

const DONUT_COLOURS = ["#38f2c8", "#7c8cff", "#ffb86b", "#5b6478"];

function RevenueSplit({ products }: { products: { productId: number | null; title: string; units: number; revenueCents: number }[] }) {
  const total = products.reduce((sum, product) => sum + Math.max(0, product.revenueCents), 0);
  if (total <= 0) {
    return <p className="an-empty-body">No revenue to split yet.</p>;
  }

  const ranked = [...products].sort((a, b) => b.revenueCents - a.revenueCents);
  const top = ranked.slice(0, 3);
  const otherTotal = ranked.slice(3).reduce((sum, product) => sum + Math.max(0, product.revenueCents), 0);
  const slices = top.map((product) => ({
    label: product.title,
    value: Math.max(0, product.revenueCents),
  }));
  if (otherTotal > 0) slices.push({ label: "Other", value: otherTotal });

  const radius = 15.9155;
  const circumference = 100;
  let offset = 0;

  return (
    <div className="an-split">
      <svg className="an-donut" viewBox="0 0 36 36" role="img" aria-label="Revenue share by product">
        <circle cx="18" cy="18" r={radius} fill="none" stroke="currentColor" strokeOpacity="0.12" strokeWidth="5" />
        {slices.map((slice, index) => {
          const percent = (slice.value / total) * circumference;
          const dash = `${round(percent)} ${round(circumference - percent)}`;
          const element = (
            <circle
              key={slice.label}
              cx="18"
              cy="18"
              r={radius}
              fill="none"
              stroke={DONUT_COLOURS[index % DONUT_COLOURS.length]}
              strokeWidth="5"
              strokeDasharray={dash}
              strokeDashoffset={round(-offset)}
              transform="rotate(-90 18 18)"
            />
          );
          offset += percent;
          return element;
        })}
      </svg>
      <ul className="an-legend">
        {slices.map((slice, index) => (
          <li key={slice.label}>
            <span
              className="an-swatch"
              style={{ background: DONUT_COLOURS[index % DONUT_COLOURS.length] }}
              aria-hidden="true"
            />
            <span className="an-legend-label">{slice.label}</span>
            <span className="an-legend-value">{Math.round((slice.value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------- pieces */

function EmptySales({ storefrontHref }: { storefrontHref: string }) {
  return (
    <div className="an-empty">
      <p className="an-empty-body">No sales yet — share your storefront to get the first order.</p>
      <Link to={storefrontHref} className="text-link">
        Open your storefront
      </Link>
    </div>
  );
}

function badgeClass(status: string): string {
  const value = status.trim().toLowerCase();
  if (value === "shipped" || value === "delivered" || value === "fulfilled") {
    return "an-badge an-badge-shipped";
  }
  if (value === "pending" || value === "processing" || value === "paid" || value === "unfulfilled") {
    return "an-badge an-badge-pending";
  }
  return "an-badge an-badge-default";
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "—";
  const first = parts[0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1] ?? "") : "";
  const letters = `${first.charAt(0)}${last.charAt(0)}`.toUpperCase();
  return letters || "—";
}

function BellIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
      <path
        d="M12 3a5 5 0 0 0-5 5v4l-1.5 3h13L17 12V8a5 5 0 0 0-5-5Zm0 16a2.5 2.5 0 0 0 2.45-2h-4.9A2.5 2.5 0 0 0 12 19Z"
        fill="currentColor"
      />
    </svg>
  );
}
