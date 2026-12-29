"use client";

import { useId, useMemo, useState } from "react";
import { Calculator } from "lucide-react";
import { calculateProfit, type ProfitInput } from "@/lib/profit";
import { money, moneyExact } from "@/lib/format";

type Form = Record<keyof Omit<ProfitInput, "ordersPerMonth">, string> & { ordersPerMonth: string };

const DEFAULTS: Form = {
  priceCents: "39.00",
  productCostCents: "12.40",
  shippingChargedCents: "0.00",
  shippingPaidCents: "4.90",
  paymentFeePercent: "2.9",
  paymentFeeFixedCents: "0.30",
  platformFeePercent: "0",
  refundRatePercent: "3",
  adCostPerOrderCents: "9.00",
  ordersPerMonth: "300",
};

/** Dollars typed by a human to integer cents. Blank or invalid lines become 0. */
function toCents(value: string): number {
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 100);
}

function toNumber(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function ProfitCalculator() {
  const uid = useId();
  const [form, setForm] = useState<Form>(DEFAULTS);

  const result = useMemo(
    () =>
      calculateProfit({
        priceCents: toCents(form.priceCents),
        productCostCents: toCents(form.productCostCents),
        shippingChargedCents: toCents(form.shippingChargedCents),
        shippingPaidCents: toCents(form.shippingPaidCents),
        paymentFeePercent: toNumber(form.paymentFeePercent),
        paymentFeeFixedCents: toCents(form.paymentFeeFixedCents),
        platformFeePercent: toNumber(form.platformFeePercent),
        refundRatePercent: toNumber(form.refundRatePercent),
        adCostPerOrderCents: toCents(form.adCostPerOrderCents),
        ordersPerMonth: Math.round(toNumber(form.ordersPerMonth)),
      }),
    [form],
  );

  const set = (key: keyof Form) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setForm((prev) => ({ ...prev, [key]: event.target.value }));

  const fields: { key: keyof Form; label: string; hint?: string; prefix?: string; suffix?: string; step: string }[] = [
    { key: "priceCents", label: "Sale price", prefix: "$", step: "0.01" },
    { key: "productCostCents", label: "Product cost", prefix: "$", step: "0.01" },
    { key: "shippingChargedCents", label: "Shipping charged", prefix: "$", step: "0.01", hint: "What the customer pays" },
    { key: "shippingPaidCents", label: "Shipping paid", prefix: "$", step: "0.01", hint: "To supplier or carrier" },
    { key: "paymentFeePercent", label: "Payment fee", step: "0.1", suffix: "%", hint: "% of the charge" },
    { key: "paymentFeeFixedCents", label: "Payment fixed fee", prefix: "$", step: "0.01", hint: "Per charge" },
    { key: "platformFeePercent", label: "Platform fee", step: "0.1", suffix: "%", hint: "% of sale, 0 if none" },
    { key: "refundRatePercent", label: "Refund rate", step: "0.1", suffix: "%", hint: "% of orders refunded" },
    { key: "adCostPerOrderCents", label: "Ad cost per order", prefix: "$", step: "0.01" },
    { key: "ordersPerMonth", label: "Orders per month", step: "1", hint: "For the projection" },
  ];

  const profitable = result.contributionCents >= 0;

  return (
    <div className="admin-card mt-4 overflow-hidden">
      <div className="flex items-center gap-2 border-b border-[#efede7] px-5 py-4">
        <Calculator className="size-4 text-muted" aria-hidden />
        <div>
          <p className="text-[13px] font-medium">Profit calculator</p>
          <p className="text-[11px] text-muted">Per-order maths, recalculated as you type. Nothing is saved.</p>
        </div>
      </div>

      <div className="grid gap-0 lg:grid-cols-[1.1fr_1fr]">
        <div className="border-b border-[#efede7] p-5 lg:border-b-0 lg:border-r">
          <div className="grid gap-3.5 sm:grid-cols-2">
            {fields.map((field) => {
              const id = `${uid}-${field.key}`;
              return (
                <div key={field.key}>
                  <label htmlFor={id} className="label">
                    {field.label}
                  </label>
                  <div className="relative">
                    {field.prefix ? (
                      <span aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-muted">
                        $
                      </span>
                    ) : null}
                    <input
                      id={id}
                      type="number"
                      min="0"
                      step={field.step}
                      inputMode="decimal"
                      value={form[field.key]}
                      onChange={set(field.key)}
                      className={`field tabular ${field.prefix ? "pl-7" : ""} ${field.suffix ? "pr-8" : ""}`}
                    />
                    {field.suffix ? (
                      <span aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-muted">
                        {field.suffix}
                      </span>
                    ) : null}
                  </div>
                  {field.hint ? <p className="mt-1 text-[11px] text-muted">{field.hint}</p> : null}
                </div>
              );
            })}
          </div>
          <p className="mt-4 text-[11px] leading-relaxed text-muted">
            Refunds are modelled as an expected loss of that share of revenue, with supplier and fee costs not
            recovered. Card and platform fees are charged on the full sale, including refunded orders.
          </p>
        </div>

        <div className="bg-[#fbfaf7] p-5">
          <div className="rounded-xl border border-[#e6e4dd] bg-white p-4">
            <p className="text-[11px] uppercase tracking-[0.1em] text-muted">Contribution margin</p>
            <p aria-live="polite" className={`mt-1 text-[30px] font-medium leading-none tracking-tight tabular ${profitable ? "" : "text-ember"}`}>
              {moneyExact(result.contributionCents)}
            </p>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[12px]">
              <p>
                <span className="text-muted">Margin </span>
                <span className={`tabular font-medium ${profitable ? "text-moss" : "text-ember"}`}>
                  {result.marginPercent.toFixed(1)}%
                </span>
              </p>
              <p>
                <span className="text-muted">Breakeven ROAS </span>
                <span className="tabular font-medium">
                  {result.breakevenRoas == null ? "not reachable" : `${result.breakevenRoas.toFixed(2)}x`}
                </span>
              </p>
            </div>
            {!profitable ? (
              <p className="mt-2 text-[11.5px] leading-relaxed text-ember">
                This order loses money at these inputs. Raise the price, cut costs or trim ad spend before scaling.
              </p>
            ) : null}
          </div>

          <dl className="mt-4 space-y-1.5 text-[12px]">
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Revenue incl. shipping</dt>
              <dd className="tabular">{moneyExact(result.grossRevenueCents)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Expected refunds</dt>
              <dd className="tabular">−{moneyExact(result.refundLossCents)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Payment + platform fees</dt>
              <dd className="tabular">−{moneyExact(result.totalFeesCents)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Product + shipping cost</dt>
              <dd className="tabular">
                −{moneyExact(Math.max(0, result.variableCostCents - result.totalFeesCents))}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Ad spend</dt>
              <dd className="tabular">−{moneyExact(Math.max(0, toCents(form.adCostPerOrderCents)))}</dd>
            </div>
            <div className="mt-2 flex justify-between gap-3 border-t border-[#efede7] pt-2 text-[13px] font-medium">
              <dt>Per order</dt>
              <dd className={`tabular ${profitable ? "" : "text-ember"}`}>{moneyExact(result.contributionCents)}</dd>
            </div>
          </dl>

          <div className="mt-4 rounded-xl bg-moss-soft p-4">
            <p className="text-[11px] uppercase tracking-[0.1em] text-moss">
              Monthly profit at {result.ordersPerMonth.toLocaleString()} orders
            </p>
            <p className="mt-1 text-[22px] font-medium leading-none tracking-tight tabular text-moss">
              {moneyExact(result.monthlyProfitCents)}
            </p>
            <p className="mt-1 text-[11.5px] text-moss/80">
              On {money(result.monthlyRevenueCents)} of monthly revenue
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
