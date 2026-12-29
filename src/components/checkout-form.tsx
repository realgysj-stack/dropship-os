"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Lock } from "lucide-react";
import { placeOrderAction, type CheckoutState } from "@/app/actions/shop";

const COUNTRIES = [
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

function Field({
  name,
  label,
  placeholder,
  type = "text",
  autoComplete,
  error,
  className = "",
  required = true,
}: {
  name: string;
  label: string;
  placeholder?: string;
  type?: string;
  autoComplete?: string;
  error?: string;
  className?: string;
  required?: boolean;
}) {
  return (
    <div className={className}>
      <label htmlFor={name} className="label">{label}</label>
      <input
        id={name}
        name={name}
        type={type}
        placeholder={placeholder}
        autoComplete={autoComplete}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${name}-error` : undefined}
        className={`field ${error ? "border-ember" : ""}`}
      />
      {error ? (
        <p id={`${name}-error`} className="mt-1 text-[12px] text-ember">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function SubmitButton({ total }: { total: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn btn-dark btn-block mt-2" disabled={pending}>
      <Lock className="size-4" />
      {pending ? "Placing order…" : `Pay ${total}`}
    </button>
  );
}

export function CheckoutForm({ total }: { total: string }) {
  const [state, formAction] = useActionState<CheckoutState, FormData>(placeOrderAction, {});
  const errors = state.fieldErrors ?? {};

  return (
    <form action={formAction} className="space-y-8" noValidate>
      {state.error ? (
        <p className="rounded-xl bg-[#f7e4e1] px-4 py-3 text-sm text-[#a33a26]">{state.error}</p>
      ) : null}

      <section>
        <h2 className="text-lg">Contact</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field name="name" label="Full name" placeholder="Amelia Hart" autoComplete="name" error={errors.name} />
          <Field name="email" label="Email" type="email" placeholder="you@example.com" autoComplete="email" error={errors.email} />
        </div>
      </section>

      <section>
        <h2 className="text-lg">Shipping address</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field name="line1" label="Street address" placeholder="42 Market Street" autoComplete="address-line1" error={errors.line1} className="sm:col-span-2" />
          <Field name="city" label="City" placeholder="Austin" autoComplete="address-level2" error={errors.city} />
          <Field name="region" label="State / region" placeholder="TX" autoComplete="address-level1" error={errors.region} required={false} />
          <Field name="postal" label="Postal code" placeholder="78701" autoComplete="postal-code" error={errors.postal} />
          <div>
            <label htmlFor="country" className="label">Country</label>
            <select id="country" name="country" defaultValue="US" className="field" aria-invalid={errors.country ? true : undefined}>
              {COUNTRIES.map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </select>
            {errors.country ? <p className="mt-1 text-[12px] text-ember">{errors.country}</p> : null}
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="notes" className="label">Delivery notes (optional)</label>
            <textarea id="notes" name="notes" rows={2} className="field" placeholder="Leave with the concierge" />
          </div>
        </div>
      </section>

      <section>
        <h2 className="text-lg">Payment</h2>
        <div className="mt-4 rounded-xl border border-dashed border-line-strong bg-paper-2 p-4 text-[13px] leading-relaxed text-muted">
          <p className="font-medium text-ink">Demo checkout</p>
          <p className="mt-1">
            No card is charged. Add your Stripe keys to <code className="rounded bg-white px-1 py-0.5 text-[12px]">.env.local</code> and
            wire the payment intent in <code className="rounded bg-white px-1 py-0.5 text-[12px]">placeOrderAction</code> to go live.
          </p>
        </div>
        <SubmitButton total={total} />
        <p className="mt-3 text-center text-[11px] text-muted">
          By placing this order you agree to the returns and privacy policies.
        </p>
      </section>
    </form>
  );
}
