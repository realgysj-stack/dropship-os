import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "../router";
import { ApiError, payMerchantLicence, setMerchantToken, signupMerchant } from "../lib/api";
import { money } from "../lib/format";
import type { MerchantLicence, MerchantStore } from "../lib/types";

type Errors = Partial<Record<"storeName" | "email" | "password", string>>;

const EMPTY = { storeName: "", email: "", password: "" };

/**
 * Opening a shop is three lines and one payment. No admin involvement: the shop is
 * created public, held as `pending_licence`, and only starts selling once the fee is paid.
 */
export function SellPage() {
  const navigate = useNavigate();
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState("");
  const [store, setStore] = useState<MerchantStore | null>(null);
  const [licence, setLicence] = useState<MerchantLicence | null>(null);

  function update(field: keyof typeof EMPTY, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setNotice("");
    const next: Errors = {};
    if (form.storeName.trim().length < 2) next.storeName = "Give your shop a name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) next.email = "Enter a valid email address.";
    if (form.password.length < 8) next.password = "Use at least 8 characters.";
    setErrors(next);
    if (Object.keys(next).length) return;

    setBusy(true);
    try {
      const result = await signupMerchant({
        storeName: form.storeName.trim(),
        email: form.email.trim(),
        password: form.password,
      });
      setMerchantToken(result.token);
      setToken(result.token);
      setStore(result.store);
      setLicence(result.licence);
    } catch (error) {
      if (error instanceof ApiError) {
        const fields = (error.fieldErrors ?? {}) as Errors;
        setErrors(fields);
        setNotice(
          Object.keys(fields).length
            ? "Check the highlighted fields."
            : error.message,
        );
      } else {
        setNotice("We couldn't create your shop. Please try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function onPay() {
    if (busy || !token || !store) return;
    setBusy(true);
    setNotice("");
    try {
      const result = await payMerchantLicence(token);
      setLicence(result.licence);
      navigate(`/sell/welcome?store=${encodeURIComponent(store.slug)}`);
    } catch (error) {
      setNotice(error instanceof ApiError ? error.message : "We couldn't record the payment. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page sell-page">
      <section className="shell sell-hero">
        <p className="eyebrow">Merchants — open a shop</p>
        <h1 className="sell-title">
          Your shop.
          <br />
          Our shelf.
        </h1>
        <p className="sell-lede">
          Pick a name, pay one small licence, and sell the Elberto catalogue from your own quiet corner of the
          internet. No theme to fight, no stock to hold, no monthly rent.
        </p>
        <ul className="sell-points">
          <li>One-off licence. Nothing recurring.</li>
          <li>Your own prices, your own window.</li>
          <li>A private workshop with your own numbers.</li>
        </ul>
      </section>

      <section className="shell sell-body">
        <div className="sell-panel">
          {!store ? (
            <form onSubmit={onCreate} className="sell-form" noValidate>
              <div className="sell-step">
                <span className="sell-step-mark">01</span>
                <div>
                  <h2 className="form-heading">Name your shop</h2>
                  <p className="form-note">That is the whole application. The address is made from the name.</p>
                </div>
              </div>

              <div className={`field${errors.storeName ? " has-error" : ""}`}>
                <label className="field-label" htmlFor="sell-store">
                  Shop name
                </label>
                <input
                  id="sell-store"
                  className="input"
                  value={form.storeName}
                  onChange={(event) => update("storeName", event.target.value)}
                  placeholder="Northline Supply"
                  autoComplete="organization"
                  aria-invalid={errors.storeName ? true : undefined}
                  aria-describedby={errors.storeName ? "sell-store-error" : undefined}
                  required
                />
                {errors.storeName ? (
                  <p className="field-error" id="sell-store-error" role="alert">
                    {errors.storeName}
                  </p>
                ) : null}
              </div>

              <div className={`field${errors.email ? " has-error" : ""}`}>
                <label className="field-label" htmlFor="sell-email">
                  Email
                </label>
                <input
                  id="sell-email"
                  className="input"
                  type="email"
                  value={form.email}
                  onChange={(event) => update("email", event.target.value)}
                  placeholder="you@shop.com"
                  autoComplete="email"
                  aria-invalid={errors.email ? true : undefined}
                  aria-describedby={errors.email ? "sell-email-error" : undefined}
                  required
                />
                {errors.email ? (
                  <p className="field-error" id="sell-email-error" role="alert">
                    {errors.email}
                  </p>
                ) : null}
              </div>

              <div className={`field${errors.password ? " has-error" : ""}`}>
                <label className="field-label" htmlFor="sell-password">
                  Password
                </label>
                <input
                  id="sell-password"
                  className="input"
                  type="password"
                  value={form.password}
                  onChange={(event) => update("password", event.target.value)}
                  placeholder="At least 8 characters"
                  autoComplete="new-password"
                  aria-invalid={errors.password ? true : undefined}
                  aria-describedby={errors.password ? "sell-password-error" : undefined}
                  required
                />
                {errors.password ? (
                  <p className="field-error" id="sell-password-error" role="alert">
                    {errors.password}
                  </p>
                ) : null}
              </div>

              {notice ? (
                <p className="field-error" role="alert">
                  {notice}
                </p>
              ) : null}

              <button type="submit" className="btn btn-solid btn-lg btn-block" disabled={busy}>
                {busy ? "Making your shop…" : "Continue"}
              </button>
              <p className="form-note">
                Already selling with us? <Link to="/merchant" className="text-link">Open your workshop</Link>
              </p>
            </form>
          ) : (
            <div className="sell-form">
              <div className="sell-step">
                <span className="sell-step-mark">02</span>
                <div>
                  <h2 className="form-heading">Pay the licence</h2>
                  <p className="form-note">
                    {store.name} is ready. One payment opens the doors and keeps them open.
                  </p>
                </div>
              </div>

              <dl className="sell-receipt">
                <div>
                  <dt>Shop</dt>
                  <dd>{store.name}</dd>
                </div>
                <div>
                  <dt>Address</dt>
                  <dd>?store={store.slug}</dd>
                </div>
                <div>
                  <dt>Licence</dt>
                  <dd>{licence ? money(licence.feeCents) : "—"} once</dd>
                </div>
              </dl>

              {notice ? (
                <p className="field-error" role="alert">
                  {notice}
                </p>
              ) : null}

              <button type="button" className="btn btn-solid btn-lg btn-block" onClick={onPay} disabled={busy}>
                {busy ? "Opening your shop…" : `Pay ${licence ? money(licence.feeCents) : "the licence"} and open`}
              </button>
              <p className="form-note">No subscription. The shop stays yours.</p>
            </div>
          )}
        </div>

        <aside className="sell-aside">
          <p className="eyebrow">What you get</p>
          <ul className="sell-list">
            <li>
              <strong>A private workshop.</strong> Your sales, your best sellers, your orders. Only you can open it.
            </li>
            <li>
              <strong>Your own prices.</strong> Choose from the catalogue and set what your customers pay.
            </li>
            <li>
              <strong>One shelf, shared.</strong> Stock and shipping are handled centrally, so nothing sits in your
              spare room.
            </li>
          </ul>
        </aside>
      </section>
    </div>
  );
}
