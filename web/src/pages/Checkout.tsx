import { useId, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "../router";
import { ApiError, currentStoreSlug, errorMessage, submitCheckout, type CheckoutCustomer } from "../lib/api";
import { shopHomePath } from "../lib/paths";
import { useCart } from "../lib/cart-context";
import { money } from "../lib/format";
import { EmptyState, Skeleton } from "../components/ui";

/** ISO code plus label. The API accepts codes only, so the value sent must be the code. */
const COUNTRIES: readonly (readonly [string, string])[] = [
  ["US", "United States"],
  ["GB", "United Kingdom"],
  ["CA", "Canada"],
  ["AU", "Australia"],
  ["DE", "Germany"],
  ["FR", "France"],
  ["IT", "Italy"],
  ["ES", "Spain"],
  ["NL", "Netherlands"],
  ["IE", "Ireland"],
  ["JP", "Japan"],
  ["IN", "India"],
];

type FieldName = keyof CheckoutCustomer;
type Errors = Partial<Record<FieldName, string>>;

const EMPTY_FORM: CheckoutCustomer = {
  name: "",
  email: "",
  line1: "",
  city: "",
  region: "",
  postal: "",
  country: "",
  notes: "",
};

const REQUIRED: { name: FieldName; label: string }[] = [
  { name: "name", label: "Full name" },
  { name: "email", label: "Email" },
  { name: "line1", label: "Address" },
  { name: "city", label: "City" },
  { name: "region", label: "State or region" },
  { name: "postal", label: "Postal code" },
  { name: "country", label: "Country" },
];

function validate(form: CheckoutCustomer): Errors {
  const errors: Errors = {};
  for (const field of REQUIRED) {
    const value = String(form[field.name] ?? "").trim();
    if (!value) errors[field.name] = `${field.label} is required.`;
  }
  if (!errors.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim())) {
    errors.email = "Enter a valid email address so we can send your receipt.";
  }
  return errors;
}

export function CheckoutPage() {
  const { cart, status, replaceCart } = useCart();
  const navigate = useNavigate();
  const [form, setForm] = useState<CheckoutCustomer>(EMPTY_FORM);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const baseId = useId();

  const lines = cart?.lines ?? [];

  const setField = (name: FieldName, value: string) => {
    setForm((previous) => ({ ...previous, [name]: value }));
    setErrors((previous) => {
      if (!previous[name]) return previous;
      const next = { ...previous };
      delete next[name];
      return next;
    });
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    const clientErrors = validate(form);
    setErrors(clientErrors);
    setFormError(null);
    if (Object.keys(clientErrors).length > 0) {
      const first = REQUIRED.find((field) => clientErrors[field.name]);
      if (first) document.getElementById(`${baseId}-${first.name}`)?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const payload: CheckoutCustomer = {
        ...form,
        name: form.name.trim(),
        email: form.email.trim(),
        line1: form.line1.trim(),
        city: form.city.trim(),
        region: form.region.trim(),
        postal: form.postal.trim(),
        country: form.country.trim(),
        notes: form.notes?.trim() ? form.notes.trim() : undefined,
      };
      const result = await submitCheckout(payload);
      if (result.cart) replaceCart(result.cart);
      navigate(`/order/${encodeURIComponent(result.order.number)}`, {
        state: { email: result.order.email || payload.email, justPlaced: true },
      });
    } catch (caught) {
      if (caught instanceof ApiError && caught.fieldErrors) {
        const serverErrors: Errors = {};
        for (const [key, message] of Object.entries(caught.fieldErrors)) {
          if (key in EMPTY_FORM) serverErrors[key as FieldName] = message;
        }
        setErrors(serverErrors);
        if (Object.keys(serverErrors).length > 0) {
          const first = REQUIRED.find((field) => serverErrors[field.name]);
          if (first) document.getElementById(`${baseId}-${first.name}`)?.focus();
        }
        setFormError(caught.message);
      } else {
        setFormError(errorMessage(caught));
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (status === "loading" && !cart) {
    return (
      <div className="page page-pad">
        <div className="shell shell-narrow">
          <h1 className="page-title">Checkout</h1>
          <Skeleton className="skeleton-summary" />
          <p className="sr-only" role="status">
            Loading checkout
          </p>
        </div>
      </div>
    );
  }

  if (!cart || lines.length === 0) {
    return (
      <div className="page page-pad">
        <div className="shell shell-narrow">
          <h1 className="page-title">Checkout</h1>
          <EmptyState title="There is nothing to check out" message="Add something to your cart first — a shop is only a link away.">
            <Link to={shopHomePath(currentStoreSlug())} className="btn btn-solid">
              {currentStoreSlug() ? "Back to the shop" : "Browse the shops"}
            </Link>
          </EmptyState>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="shell">
        <header className="page-head page-head-tight">
          <p className="eyebrow">Step 2 of 2</p>
          <h1 className="page-title">Checkout</h1>
          <p className="page-lede">Shipping details only — payment is arranged after your order is confirmed.</p>
        </header>

        <div className="checkout-layout">
          <form className="checkout-form" onSubmit={onSubmit} noValidate>
            <h2 className="form-heading">Shipping details</h2>

            {formError ? (
              <div className="alert" role="alert">
                <p className="alert-title">We couldn&rsquo;t place your order</p>
                <p className="alert-body">{formError}</p>
              </div>
            ) : null}

            <div className="field-grid">
              <Field
                id={`${baseId}-name`}
                label="Full name"
                value={form.name}
                error={errors.name}
                autoComplete="name"
                onChange={(value) => setField("name", value)}
              />
              <Field
                id={`${baseId}-email`}
                label="Email"
                type="email"
                value={form.email}
                error={errors.email}
                autoComplete="email"
                hint="For your receipt and tracking updates."
                onChange={(value) => setField("email", value)}
              />
              <Field
                id={`${baseId}-line1`}
                label="Address"
                value={form.line1}
                error={errors.line1}
                autoComplete="address-line1"
                className="field-span"
                onChange={(value) => setField("line1", value)}
              />
              <Field
                id={`${baseId}-city`}
                label="City"
                value={form.city}
                error={errors.city}
                autoComplete="address-level2"
                onChange={(value) => setField("city", value)}
              />
              <Field
                id={`${baseId}-region`}
                label="State or region"
                value={form.region}
                error={errors.region}
                autoComplete="address-level1"
                onChange={(value) => setField("region", value)}
              />
              <Field
                id={`${baseId}-postal`}
                label="Postal code"
                value={form.postal}
                error={errors.postal}
                autoComplete="postal-code"
                onChange={(value) => setField("postal", value)}
              />
              <div className={`field${errors.country ? " has-error" : ""}`}>
                <label className="field-label" htmlFor={`${baseId}-country`}>
                  Country
                </label>
                <select
                  id={`${baseId}-country`}
                  className="input select"
                  value={form.country}
                  autoComplete="country-name"
                  aria-invalid={errors.country ? true : undefined}
                  aria-describedby={errors.country ? `${baseId}-country-error` : undefined}
                  onChange={(event) => setField("country", event.target.value)}
                >
                  <option value="">Select a country</option>
                  {COUNTRIES.map(([code, label]) => (
                    <option key={code} value={code}>
                      {label}
                    </option>
                  ))}
                </select>
                {errors.country ? (
                  <p className="field-error" id={`${baseId}-country-error`} role="alert">
                    {errors.country}
                  </p>
                ) : null}
              </div>

              <div className="field field-span">
                <label className="field-label" htmlFor={`${baseId}-notes`}>
                  Delivery notes <span className="field-optional">(optional)</span>
                </label>
                <textarea
                  id={`${baseId}-notes`}
                  className="input textarea"
                  rows={3}
                  value={form.notes ?? ""}
                  onChange={(event) => setField("notes", event.target.value)}
                  placeholder="Anything the courier should know"
                />
              </div>
            </div>

            <div className="checkout-actions">
              <button type="submit" className="btn btn-solid btn-lg" disabled={submitting}>
                {submitting ? "Placing order…" : `Place order · ${money(cart.totalCents)}`}
              </button>
              <Link to="/cart" className="text-link text-link-block">
                Back to cart
              </Link>
            </div>
            <p className="form-note">
              By placing this order you agree to the{" "}
              <Link to="/policies/terms" className="text-link">
                terms
              </Link>{" "}
              and{" "}
              <Link to="/policies/privacy" className="text-link">
                privacy policy
              </Link>
              .
            </p>
          </form>

          <aside className="summary summary-checkout" aria-label="Order summary">
            <h2 className="summary-title">Your order</h2>
            <ul className="summary-lines">
              {lines.map((line) => (
                <li key={line.id}>
                  <img src={line.image} alt="" width={56} height={70} loading="lazy" />
                  <div className="summary-line-body">
                    <p className="summary-line-title">{line.title}</p>
                    <p className="summary-line-meta">
                      {line.variantName ? `${line.variantName} · ` : ""}Qty {line.qty}
                    </p>
                  </div>
                  <span className="summary-line-total">{money(line.lineTotalCents)}</span>
                </li>
              ))}
            </ul>

            <dl className="totals">
              <div>
                <dt>Subtotal</dt>
                <dd>{money(cart.subtotalCents)}</dd>
              </div>
              {cart.discountCents > 0 ? (
                <div className="totals-discount">
                  <dt>Discount{cart.discountCode ? ` (${cart.discountCode})` : ""}</dt>
                  <dd>−{money(cart.discountCents)}</dd>
                </div>
              ) : null}
              <div>
                <dt>Shipping</dt>
                <dd>{cart.shippingCents === 0 ? "Free" : money(cart.shippingCents)}</dd>
              </div>
              <div>
                <dt>Tax</dt>
                <dd>{money(cart.taxCents)}</dd>
              </div>
              <div className="totals-grand">
                <dt>Total</dt>
                <dd>{money(cart.totalCents)}</dd>
              </div>
            </dl>
            <p className="summary-note">Stock and prices are confirmed by the shop when the order is placed.</p>
          </aside>
        </div>
      </div>
    </div>
  );
}

function Field({
  id,
  label,
  value,
  error,
  onChange,
  type = "text",
  autoComplete,
  hint,
  className = "",
}: {
  id: string;
  label: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
  type?: string;
  autoComplete?: string;
  hint?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`field${error ? " has-error" : ""} ${className}`.trim()}>
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="input"
        type={type}
        value={value}
        autoComplete={autoComplete}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {hint && !error ? (
        <p className="field-hint" id={`${id}-hint`}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p className="field-error" id={`${id}-error`} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
