import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { BASE_PATH, Link } from "../router";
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

  async function addListing(productId: number, priceCents: number) {
    if (busy) return;
    setBusy(`add-${productId}`);
    setNotice("");
    try {
      await addMerchantListing(token, productId, priceCents);
      await load(true);
    } catch (error) {
      setNotice(error instanceof ApiError ? error.message : "We couldn't add that product. Please try again.");
    } finally {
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

  return (
    <div className="page merchant-page">
      <section className="shell merchant-shell">
        <header className="merchant-head">
          <div>
            <p className="eyebrow">Your workshop</p>
            <h1 className="merchant-title">{store.name}</h1>
            <p className="merchant-sub">
              {licence.status === "paid" ? "Licence paid · shop open" : "Licence unpaid · shop closed"} ·{" "}
              <span className="merchant-slug">?store={store.slug}</span>
            </p>
          </div>
          <div className="merchant-actions">
            <a
              href={`${BASE_PATH}/?store=${encodeURIComponent(store.slug)}`}
              className="btn btn-outline btn-sm"
              target="_blank"
              rel="noreferrer"
            >
              View shop
            </a>
            <button type="button" className="btn btn-quiet btn-sm" onClick={signOut}>
              Sign out
            </button>
          </div>
        </header>

        {unpaid ? (
          <div className="merchant-banner" role="status">
            <div>
              <p className="merchant-banner-title">One payment opens the shop</p>
              <p className="merchant-banner-body">
                The licence is {money(licence.feeCents)}, once. Until it is paid the shop is hidden and cannot sell.
              </p>
            </div>
            <button type="button" className="btn btn-solid" onClick={payLicence} disabled={busy === "licence"}>
              {busy === "licence" ? "Opening…" : `Pay ${money(licence.feeCents)}`}
            </button>
          </div>
        ) : null}

        {notice ? (
          <p className="merchant-notice" role="alert">
            {notice}
          </p>
        ) : null}

        <div className="stat-grid">
          <Stat label="Revenue" value={money(analytics.revenueCents)} hint={`${analytics.orders} paid orders`} />
          <Stat label="Average order" value={money(analytics.averageOrderCents)} hint={`${analytics.units} items sold`} />
          <Stat
            label="Last 30 days"
            value={money(analytics.last30RevenueCents)}
            hint={`${analytics.last30Orders} orders`}
          />
          <Stat label="On your shelf" value={String(listings.length)} hint={plural(listings.length, "product", "products")} />
        </div>

        <div className="merchant-grid">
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

        <section className="merchant-card merchant-shelf">
          <div className="merchant-card-head">
            <div>
              <h2 className="merchant-card-title">Your shelf</h2>
              <p className="merchant-card-note">Catalogue pieces you sell, at the price you chose.</p>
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
              {unpaid ? "Pay the licence, then choose what to sell." : "Shelf is empty. Add something from the catalogue below."}
            </p>
          )}

          {licence.status === "paid" ? (
            <AddListing
              items={catalogue.filter((item) => !item.listing)}
              busy={Boolean(busy.startsWith("add-"))}
              onAdd={addListing}
            />
          ) : null}
        </section>
      </section>
    </div>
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

function AddListing({
  items,
  busy,
  onAdd,
}: {
  items: { id: number; title: string; masterPriceCents: number }[];
  busy: boolean;
  onAdd: (productId: number, priceCents: number) => void;
}) {
  const selectId = useId();
  const priceId = useId();
  const [productId, setProductId] = useState("");
  const [price, setPrice] = useState("");
  const [error, setError] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    const chosen = Number(productId);
    const cents = Math.round(Number(price) * 100);
    if (!Number.isInteger(chosen) || chosen <= 0) {
      setError("Choose a product.");
      return;
    }
    if (!Number.isFinite(cents) || cents <= 0) {
      setError("Enter a price above zero.");
      return;
    }
    setError("");
    onAdd(chosen, cents);
    setProductId("");
    setPrice("");
  }

  if (!items.length) return <p className="merchant-empty">Everything in the catalogue is already on your shelf.</p>;

  return (
    <form className="shelf-add" onSubmit={submit}>
      <div className="field">
        <label className="field-label" htmlFor={selectId}>
          Add from the catalogue
        </label>
        <select
          id={selectId}
          className="input"
          value={productId}
          onChange={(event) => setProductId(event.target.value)}
        >
          <option value="">Choose a piece…</option>
          {items.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title} · catalogue {money(item.masterPriceCents)}
            </option>
          ))}
        </select>
      </div>
      <div className="field shelf-add-price">
        <label className="field-label" htmlFor={priceId}>
          Your price
        </label>
        <input
          id={priceId}
          className="input"
          inputMode="decimal"
          placeholder="0.00"
          value={price}
          onChange={(event) => setPrice(event.target.value)}
        />
      </div>
      <button type="submit" className="btn btn-solid" disabled={busy}>
        {busy ? "Adding…" : "Add to shelf"}
      </button>
      {error ? (
        <p className="field-error shelf-error" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}
