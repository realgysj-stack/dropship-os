import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { BASE_PATH, Link, useSearchParams } from "../router";
import {
  ApiError,
  addMerchantListing,
  clearMerchantToken,
  getMerchantDashboard,
  getMerchantToken,
  merchantLogin,
  merchantLogout,
  payMerchantLicence,
  setMerchantToken,
  updateMerchantListing,
} from "../lib/api";
import { formatDate, money } from "../lib/format";
import type { MerchantDashboard, MerchantListing } from "../lib/types";
import { Skeleton } from "../components/ui";

/**
 * The merchant's private panel. A bearer token names exactly one store, and the API
 * derives every number from it — there is no store id in any request to tamper with,
 * and no staff route mirrors this screen.
 */
export function MerchantPage() {
  const [token, setToken] = useState<string | null>(() => getMerchantToken());
  const [notice, setNotice] = useState("");

  if (!token) {
    return (
      <MerchantLogin
        notice={notice}
        onSignedIn={(next) => {
          setMerchantToken(next);
          setNotice("");
          setToken(next);
        }}
      />
    );
  }

  return (
    <Workshop
      token={token}
      onSignedOut={(message) => {
        clearMerchantToken();
        setToken(null);
        setNotice(message);
      }}
    />
  );
}

/* ----------------------------------- login ---------------------------------- */

function MerchantLogin({ onSignedIn, notice }: { onSignedIn: (token: string) => void; notice: string }) {
  const emailId = useId();
  const passwordId = useId();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await merchantLogin(email.trim(), password);
      onSignedIn(result.token);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "We couldn't sign you in. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page merchant-login-page">
      <section className="shell shell-narrow merchant-login">
        <p className="eyebrow">Merchant workshop</p>
        <h1 className="merchant-login-title">Back to your shop.</h1>
        <p className="merchant-login-lede">
          Your numbers are private to you. Sign in to see the room, the shelf and the till.
        </p>

        <form onSubmit={onSubmit} className="sell-form" noValidate>
          <div className="field">
            <label className="field-label" htmlFor={emailId}>
              Email
            </label>
            <input
              id={emailId}
              className="input"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor={passwordId}>
              Password
            </label>
            <input
              id={passwordId}
              className="input"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </div>

          {notice ? <p className="field-error">{notice}</p> : null}
          {error ? (
            <p className="field-error" role="alert">
              {error}
            </p>
          ) : null}

          <button type="submit" className="btn btn-solid btn-lg btn-block" disabled={busy}>
            {busy ? "Signing in…" : "Open the workshop"}
          </button>
          <p className="form-note">
            No shop yet? <Link to="/sell" className="text-link">Open one in three lines</Link>
          </p>
        </form>
      </section>
    </div>
  );
}

/* --------------------------------- workshop --------------------------------- */

type LoadState = { status: "loading" | "ready" | "error"; data: MerchantDashboard | null; error: string };

function Workshop({ token, onSignedOut }: { token: string; onSignedOut: (message: string) => void }) {
  const [state, setState] = useState<LoadState>({ status: "loading", data: null, error: "" });
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [flash, setFlash] = useState("");
  /** `?setup=new` is the clean-slate door the first-store wizard opens. It starts on the shelf. */
  const cleanSlate = useSearchParams().get("setup") === "new";
  const [view, setView] = useState<WorkshopView>(cleanSlate ? "shelf" : "today");
  const adding = useRef(new Set<number>());

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setState((current) => ({ ...current, status: current.data ? "ready" : "loading", error: "" }));
      try {
        const data = await getMerchantDashboard(token);
        setState({ status: "ready", data, error: "" });
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          onSignedOut("Your session ended. Sign in again to open the workshop.");
          return;
        }
        setState((current) => ({
          status: current.data ? "ready" : "error",
          data: current.data,
          error: error instanceof ApiError ? error.message : "We couldn't load your workshop. Please try again.",
        }));
      }
    },
    [token, onSignedOut],
  );

  useEffect(() => {
    void load();
  }, [load]);

  async function signOut() {
    try {
      await merchantLogout(token);
    } catch {
      // The token is cleared locally either way.
    }
    onSignedOut("");
  }

  async function payLicence() {
    if (busy) return;
    setBusy("licence");
    setNotice("");
    try {
      await payMerchantLicence(token);
      await load(true);
    } catch (error) {
      setNotice(error instanceof ApiError ? error.message : "We couldn't record the payment. Please try again.");
    } finally {
      setBusy("");
    }
  }

  async function addListing(productId: number, priceCents: number, title: string): Promise<boolean> {
    if (adding.current.has(productId)) return false;
    adding.current.add(productId);
    setBusy(`add-${productId}`);
    setNotice("");
    setFlash("");
    try {
      await addMerchantListing(token, productId, priceCents);
      await load(true);
      setFlash(`${title} is on your shelf at ${money(priceCents)}.`);
      return true;
    } catch (error) {
      setNotice(error instanceof ApiError ? error.message : "We couldn't add that product. Please try again.");
      return false;
    } finally {
      adding.current.delete(productId);
      setBusy("");
    }
  }

  async function saveListing(listing: MerchantListing, patch: { priceCents?: number; visible?: boolean }) {
    if (busy) return;
    setBusy(`listing-${listing.id}`);
    setNotice("");
    try {
      await updateMerchantListing(token, listing.id, patch);
      await load(true);
    } catch (error) {
      setNotice(error instanceof ApiError ? error.message : "We couldn't update that listing. Please try again.");
    } finally {
      setBusy("");
    }
  }

  if (state.status === "loading" && !state.data) {
    return (
      <div className="page merchant-page">
        <section className="shell merchant-shell">
          <Skeleton className="skeleton-line" />
          <Skeleton className="skeleton-line" />
        </section>
      </div>
    );
  }

  if (!state.data) {
    return (
      <div className="page merchant-page">
        <section className="shell shell-narrow merchant-login">
          <p className="eyebrow">Merchant workshop</p>
          <h1 className="merchant-login-title">The workshop is closed.</h1>
          <p className="merchant-login-lede">{state.error || "We couldn't load your shop right now."}</p>
          <div className="welcome-actions">
            <button type="button" className="btn btn-solid" onClick={() => void load()}>
              Try again
            </button>
            <button type="button" className="btn btn-quiet" onClick={signOut}>
              Sign out
            </button>
          </div>
        </section>
      </div>
    );
  }

  const { store, licence, analytics, listings, catalogue } = state.data;
  const unpaid = licence.status !== "paid";
  const maxDaily = Math.max(...analytics.daily.map((day) => day.revenueCents), 1);

  const paid = licence.status === "paid";
  const shareHref = `${BASE_PATH}/?store=${encodeURIComponent(store.slug)}`;

  const nextAction = unpaid
    ? {
        eyebrow: "Step one",
        title: "Pay the licence to open the shop",
        body: `The licence is ${money(licence.feeCents)}, once. Until it is paid the shop is hidden and cannot sell.`,
        action: (
          <button type="button" className="btn btn-solid btn-lg" onClick={payLicence} disabled={busy === "licence"}>
            {busy === "licence" ? "Opening…" : `Pay ${money(licence.feeCents)}`}
          </button>
        ),
      }
    : listings.length === 0
      ? {
          eyebrow: "Step one",
          title: "Add your first piece from the catalogue",
          body: "One tap adds a catalogue piece with the price already filled in. Change the price whenever you like.",
          action: (
            <button type="button" className="btn btn-solid btn-lg" onClick={() => setView("shelf")}>
              Add your first piece
            </button>
          ),
        }
      : {
          eyebrow: "Shop is open",
          title: "Send the link out",
          body: "One link is the whole shop. Share it with the people who get it, and orders land in this workshop.",
          action: (
            <a href={shareHref} className="btn btn-solid btn-lg" target="_blank" rel="noreferrer">
              View your shop
            </a>
          ),
        };

  return (
    <div className="page merchant-page workshop-page">
      <div className="workshop">
        <aside className="workshop-rail" aria-label="Workshop">
          <p className="rail-brand">
            <IconCrown />
            <span>Elberto</span>
          </p>
          <nav className="rail-nav" aria-label="Workshop sections">
            <button
              type="button"
              className={`rail-btn${view === "today" ? " is-active" : ""}`}
              aria-current={view === "today" ? "true" : undefined}
              onClick={() => setView("today")}
            >
              <IconToday />
              <span>Today</span>
            </button>
            <button
              type="button"
              className={`rail-btn${view === "orders" ? " is-active" : ""}`}
              aria-current={view === "orders" ? "true" : undefined}
              onClick={() => setView("orders")}
            >
              <IconOrders />
              <span>Orders</span>
            </button>
            <button
              type="button"
              className={`rail-btn${view === "shelf" ? " is-active" : ""}`}
              aria-current={view === "shelf" ? "true" : undefined}
              onClick={() => setView("shelf")}
            >
              <IconShelf />
              <span>Shelf</span>
              {listings.length > 0 ? <span className="rail-btn-count">{listings.length}</span> : null}
            </button>
            <Link to="/merchant/settings" className="rail-btn">
              <IconSettings />
              <span>Settings</span>
            </Link>
          </nav>
          <div className="rail-foot">
            <button type="button" className="rail-btn" onClick={signOut}>
              <IconSignOut />
              <span>Sign out</span>
            </button>
          </div>
        </aside>

        <section className="workshop-canvas" aria-labelledby="workshop-title">
          <header className="canvas-head">
            <div>
              <p className="eyebrow">Your workshop</p>
              <h1 className="canvas-title" id="workshop-title">
                {store.name}
              </h1>
              <p className="canvas-sub">
                {paid ? "Licence paid · shop open" : "Licence unpaid · shop closed"} ·{" "}
                <span className="merchant-slug">?store={store.slug}</span>
              </p>
            </div>
            <div className="canvas-actions">
              <Link to="/merchant/overview" className="btn btn-quiet btn-sm">
                Overview
              </Link>
              <Link to="/merchant/studio" className="btn btn-solid btn-sm">
                Edit page
              </Link>
              <a href={shareHref} className="btn btn-outline btn-sm" target="_blank" rel="noreferrer">
                View shop
              </a>
            </div>
          </header>

          {notice ? (
            <p className="workshop-notice" role="alert">
              {notice}
            </p>
          ) : null}

          <p className="workshop-flash" role="status" aria-live="polite">
            {flash}
          </p>

          {view === "today" ? (
            <>
              <div className="next-action">
                <div className="next-action-copy">
                  <p className="eyebrow">{nextAction.eyebrow}</p>
                  <h2 className="next-action-title">{nextAction.title}</h2>
                  <p className="next-action-body">{nextAction.body}</p>
                </div>
                {nextAction.action}
              </div>

              <div className="stat-grid">
                <Stat label="Revenue" value={money(analytics.revenueCents)} hint={`${analytics.orders} paid orders`} />
                <Stat
                  label="Average order"
                  value={money(analytics.averageOrderCents)}
                  hint={`${analytics.units} items sold`}
                />
                <Stat
                  label="Last 30 days"
                  value={money(analytics.last30RevenueCents)}
                  hint={`${analytics.last30Orders} orders`}
                />
                <Stat label="On your shelf" value={String(listings.length)} hint={plural(listings.length, "product", "products")} />
              </div>

              <div className="view-stack">
                <section className="merchant-card merchant-chart">
                  <h2 className="merchant-card-title">Fourteen days</h2>
                  <p className="merchant-card-note">Daily revenue, quietly counted.</p>
                  <div className="bar-chart" role="img" aria-label="Revenue for the last fourteen days">
                    {analytics.daily.map((day) => (
                      <div className="bar" key={day.day}>
                        <span
                          className="bar-fill"
                          style={{ height: `${Math.max(2, (day.revenueCents / maxDaily) * 100)}%` }}
                          title={`${day.day}: ${money(day.revenueCents)}`}
                        />
                      </div>
                    ))}
                  </div>
                  <div className="bar-legend">
                    <span>{analytics.daily[0]?.day}</span>
                    <span>{analytics.daily[analytics.daily.length - 1]?.day}</span>
                  </div>
                </section>
              </div>
            </>
          ) : view === "orders" ? (
            <div className="view-stack">
              <section className="merchant-card">
                <h2 className="merchant-card-title">Best sellers</h2>
                {analytics.topProducts.length ? (
                  <ul className="merchant-list">
                    {analytics.topProducts.map((product) => (
                      <li key={`${product.productId ?? "x"}-${product.title}`}>
                        <span>{product.title}</span>
                        <span className="merchant-list-meta">
                          {product.units} sold · {money(product.revenueCents)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="merchant-empty">Nothing sold yet. Shelve a product and send the link out.</p>
                )}
              </section>

              <section className="merchant-card">
                <h2 className="merchant-card-title">Recent orders</h2>
                {analytics.recentOrders.length ? (
                  <ul className="merchant-list">
                    {analytics.recentOrders.map((order) => (
                      <li key={order.number}>
                        <span>
                          {order.number}
                          <span className="merchant-list-sub">{order.customerName}</span>
                        </span>
                        <span className="merchant-list-meta">
                          {money(order.totalCents)} · {order.status}
                          <span className="merchant-list-sub">{formatDate(order.createdAt)}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="merchant-empty">No orders yet.</p>
                )}
              </section>
            </div>
          ) : (
            <section className="merchant-card merchant-shelf">
              <div className="merchant-card-head">
                <div>
                  <h2 className="merchant-card-title">Your shelf</h2>
                  <p className="merchant-card-note">
                    {cleanSlate && !listings.length
                      ? "Clean slate. Pick a few pieces — the price is filled in, one tap each."
                      : "Catalogue pieces you sell, at the price you chose."}
                  </p>
                </div>
              </div>

              {listings.length ? (
                <ul className="shelf-list">
                  {listings.map((listing) => (
                    <ListingRow
                      key={listing.id}
                      listing={listing}
                      busy={busy === `listing-${listing.id}`}
                      onSave={(patch) => saveListing(listing, patch)}
                    />
                  ))}
                </ul>
              ) : (
                <p className="merchant-empty">
                  {unpaid
                    ? "Pay the licence, then choose what to sell."
                    : "Nothing on the shelf yet. Pick anything from the catalogue below — one tap puts it on."}
                </p>
              )}

              {paid ? (
                <AddListing
                  items={catalogue.filter((item) => !item.listing)}
                  busyId={busy.startsWith("add-") ? Number(busy.slice(4)) : null}
                  onAdd={addListing}
                />
              ) : null}
            </section>
          )}
        </section>

        <aside className="workshop-panel" aria-label="Shop settings">
          <div className="panel-card">
            <p className="panel-title">Licence</p>
            <p className="panel-body">
              <span className={`panel-status${paid ? " is-live" : ""}`}>{paid ? "Live" : "Unpaid"}</span>
            </p>
            <p className="panel-body">
              {paid
                ? "Paid once. The shop stays open and nothing renews."
                : `${money(licence.feeCents)} once. Until it is paid the shop is hidden and cannot sell.`}
            </p>
            {unpaid ? (
              <div className="panel-actions">
                <button type="button" className="btn btn-solid btn-sm" onClick={payLicence} disabled={busy === "licence"}>
                  {busy === "licence" ? "Opening…" : `Pay ${money(licence.feeCents)}`}
                </button>
              </div>
            ) : null}
          </div>

          <div className="panel-card">
            <p className="panel-title">Shop</p>
            <p className="panel-body panel-name">{store.name}</p>
            <dl className="panel-list">
              <div className="panel-row">
                <dt>Address</dt>
                <dd>?store={store.slug}</dd>
              </div>
              <div className="panel-row">
                <dt>On the shelf</dt>
                <dd>{listings.length}</dd>
              </div>
              <div className="panel-row">
                <dt>Paid orders</dt>
                <dd>{analytics.orders}</dd>
              </div>
            </dl>
            <div className="panel-actions">
              <a href={shareHref} className="btn btn-outline btn-sm" target="_blank" rel="noreferrer">
                View shop
              </a>
              <button type="button" className="btn btn-quiet btn-sm" onClick={signOut}>
                Sign out
              </button>
            </div>
          </div>

          <div className="panel-card">
            <p className="panel-title">Prices</p>
            <p className="panel-body">
              Prices are yours to set. Catalogue pieces update centrally, so stock, shipping and returns stay handled.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}

type WorkshopView = "today" | "orders" | "shelf";

function IconCrown() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M3.2 8.2l4.6 3.2L12 4.8l4.2 6.6 4.6-3.2-1.5 9.1a1.6 1.6 0 0 1-1.6 1.3H6.3a1.6 1.6 0 0 1-1.6-1.3z"
        fill="currentColor"
      />
    </svg>
  );
}

function IconToday() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.2 5.2l1.6 1.6M17.2 17.2l1.6 1.6M18.8 5.2l-1.6 1.6M6.8 17.2l-1.6 1.6" />
    </svg>
  );
}

function IconOrders() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M6 3h12v18l-2.4-1.6L13.2 21 12 19.8 10.8 21l-2.4-1.6L6 21z" />
      <path d="M9 8h6M9 12h6" />
    </svg>
  );
}

function IconShelf() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M4 8.5L12 4l8 4.5v7L12 20l-8-4.5z" />
      <path d="M4 8.5L12 13l8-4.5M12 13v7" />
    </svg>
  );
}

function IconSettings() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="3.1" />
      <path d="M12 4.2v2M12 17.8v2M4.2 12h2M17.8 12h2M6.5 6.5l1.4 1.4M16.1 16.1l1.4 1.4M17.5 6.5l-1.4 1.4M7.9 16.1l-1.4 1.4" />
    </svg>
  );
}

function IconSignOut() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M14 4h4a1.5 1.5 0 0 1 1.5 1.5v13A1.5 1.5 0 0 1 18 20h-4" />
      <path d="M10 8l-4 4 4 4M6 12h9" />
    </svg>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="stat">
      <p className="stat-label">{label}</p>
      <p className="stat-value">{value}</p>
      <p className="stat-hint">{hint}</p>
    </div>
  );
}

function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

function ListingRow({
  listing,
  busy,
  onSave,
}: {
  listing: MerchantListing;
  busy: boolean;
  onSave: (patch: { priceCents?: number; visible?: boolean }) => void;
}) {
  const inputId = useId();
  const [price, setPrice] = useState((listing.priceCents / 100).toFixed(2));
  const [error, setError] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    const cents = Math.round(Number(price) * 100);
    if (!Number.isFinite(cents) || cents <= 0) {
      setError("Enter a price above zero.");
      return;
    }
    setError("");
    onSave({ priceCents: cents });
  }

  return (
    <li className="shelf-row">
      <div className="shelf-title">
        <span>{listing.title}</span>
        <span className="merchant-list-sub">
          Catalogue {money(listing.masterPriceCents)} · {listing.visible ? "live" : "hidden"}
        </span>
      </div>
      <form className="shelf-price" onSubmit={submit}>
        <label className="sr-only" htmlFor={inputId}>
          Price for {listing.title}
        </label>
        <span className="shelf-currency">$</span>
        <input
          id={inputId}
          className="input shelf-input"
          inputMode="decimal"
          value={price}
          onChange={(event) => setPrice(event.target.value)}
          aria-invalid={error ? true : undefined}
        />
        <button type="submit" className="btn btn-outline btn-sm" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </button>
      </form>
      <button
        type="button"
        className="btn btn-quiet btn-sm"
        disabled={busy}
        onClick={() => onSave({ visible: !listing.visible })}
      >
        {listing.visible ? "Hide" : "Publish"}
      </button>
      {error ? (
        <p className="field-error shelf-error" role="alert">
          {error}
        </p>
      ) : null}
    </li>
  );
}

/**
 * Adding to the shelf should be one tap. Every catalogue piece arrives with its price
 * already filled in, so the merchant only types when they actually want a different price,
 * and "add a few" leans on the same per-item endpoint three times.
 */
function AddListing({
  items,
  busyId,
  onAdd,
}: {
  items: { id: number; title: string; category: string; masterPriceCents: number }[];
  busyId: number | null;
  onAdd: (productId: number, priceCents: number, title: string) => Promise<boolean>;
}) {
  const [prices, setPrices] = useState<Record<number, string>>({});
  const [error, setError] = useState("");
  const [bulk, setBulk] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const visible = showAll ? items : items.slice(0, 5);

  function priceOf(item: { id: number; masterPriceCents: number }): string {
    return prices[item.id] ?? (item.masterPriceCents / 100).toFixed(2);
  }

  function centsOf(item: { id: number; masterPriceCents: number }): number | null {
    const cents = Math.round(Number(priceOf(item)) * 100);
    return Number.isFinite(cents) && cents > 0 ? cents : null;
  }

  async function addOne(item: { id: number; title: string; masterPriceCents: number }) {
    const cents = centsOf(item);
    if (cents === null) {
      setError(`Enter a price above zero for ${item.title}.`);
      return;
    }
    setError("");
    await onAdd(item.id, cents, item.title);
  }

  async function addPicks() {
    if (bulk) return;
    setBulk(true);
    setError("");
    for (const item of items.slice(0, 3)) {
      const cents = centsOf(item);
      if (cents === null) {
        setError(`Enter a price above zero for ${item.title}.`);
        continue;
      }
      await onAdd(item.id, cents, item.title);
    }
    setBulk(false);
  }

  if (!items.length) return <p className="merchant-empty">Everything in the catalogue is already on your shelf.</p>;

  return (
    <div className="shelf-add">
      <div className="shelf-add-head">
        <div>
          <h3 className="shelf-add-title">Add from the catalogue</h3>
          <p className="merchant-card-note">Prices are filled in. Change one only if you want to.</p>
        </div>
        {items.length > 1 ? (
          <button type="button" className="btn btn-outline btn-sm" onClick={() => void addPicks()} disabled={bulk}>
            {bulk ? "Adding…" : "Add our three picks"}
          </button>
        ) : null}
      </div>

      <ul className="shelf-picks">
        {visible.map((item) => (
          <li key={item.id} className="shelf-pick">
            <div className="shelf-pick-copy">
              <span className="shelf-pick-title">{item.title}</span>
              <span className="merchant-list-sub">
                {item.category} · catalogue {money(item.masterPriceCents)}
              </span>
            </div>
            <div className="shelf-pick-price">
              <label className="sr-only" htmlFor={`shelf-pick-${item.id}`}>
                Your price for {item.title}
              </label>
              <span className="shelf-currency">$</span>
              <input
                id={`shelf-pick-${item.id}`}
                className="input shelf-input"
                inputMode="decimal"
                value={priceOf(item)}
                onChange={(event) => setPrices((current) => ({ ...current, [item.id]: event.target.value }))}
              />
            </div>
            <button
              type="button"
              className="btn btn-solid btn-sm"
              disabled={busyId === item.id || bulk}
              onClick={() => void addOne(item)}
            >
              {busyId === item.id ? "Adding…" : "Add"}
            </button>
          </li>
        ))}
      </ul>

      {items.length > visible.length ? (
        <button type="button" className="btn btn-quiet btn-sm shelf-more" onClick={() => setShowAll(true)}>
          Show all {items.length} catalogue pieces
        </button>
      ) : null}

      {error ? (
        <p className="field-error shelf-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
