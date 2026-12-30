import { db } from "./db";
import { getSettings } from "./queries";

/**
 * Shipping policy for one storefront. A merchant's own `store_settings` row wins; a store that
 * has never customised anything falls back to the platform defaults, which is exactly what the
 * checkout behaved like before per-store settings existed. Tax stays a platform-wide rate.
 */
export function shippingPolicy(storeId?: number): { flatRateCents: number; freeShippingThresholdCents: number } {
  if (storeId != null) {
    const row = db()
      .prepare("SELECT flat_rate_cents, free_shipping_threshold_cents FROM store_settings WHERE store_id = ?")
      .get(storeId) as { flat_rate_cents: number; free_shipping_threshold_cents: number } | undefined;
    if (row) {
      return {
        flatRateCents: Number(row.flat_rate_cents),
        freeShippingThresholdCents: Number(row.free_shipping_threshold_cents),
      };
    }
  }
  return { flatRateCents: 695, freeShippingThresholdCents: getSettings().freeShippingThreshold };
}

export function quote(subtotal: number, storeId?: number) {
  const settings = getSettings();
  const policy = shippingPolicy(storeId);
  return {
    shipping: subtotal === 0 || subtotal >= policy.freeShippingThresholdCents ? 0 : policy.flatRateCents,
    taxRate: settings.taxRate,
    freeShippingThreshold: policy.freeShippingThresholdCents,
  };
}

/** Where an applied code came from, so checkout redeems against the right table. */
export type DiscountSource = "store" | "global";

export type AppliedDiscount = {
  amount: number;
  code: string | null;
  kind: string | null;
  message: string | null;
  source?: DiscountSource;
};

/**
 * Price an order from its merchandise subtotal plus whatever discount applies.
 * Free shipping is judged on the pre-discount subtotal so a coupon can never raise the total,
 * and a shipping code waives shipping instead of pretending to be a merchandise discount.
 */
export function totalsFor(subtotal: number, applied: AppliedDiscount, storeId?: number) {
  const settings = getSettings();
  const policy = shippingPolicy(storeId);
  const discount = Math.min(Math.max(0, applied.amount), subtotal);
  const base = Math.max(0, subtotal - discount);
  const waiveShipping = applied.kind === "shipping";
  const shipping = waiveShipping || subtotal === 0 || subtotal >= policy.freeShippingThresholdCents ? 0 : policy.flatRateCents;
  // Integer-first: dividing the rate before multiplying rounds a half cent down for rates
  // like 7.25% (200 * 0.0725 is 14.499999999999998), while the discount path below already
  // multiplies first and rounds half up. Both lines must round the same way.
  const tax = Math.round((base * settings.taxRate) / 100);
  return { discount, shipping, tax, total: Math.max(0, base + shipping + tax) };
}

type DiscountRow = {
  code: string;
  type: string;
  value: number;
  min_subtotal_cents: number;
  max_uses: number | null;
  uses: number;
  active: number;
  expires_at: string | null;
};

const NO_DISCOUNT = { amount: 0, code: null as string | null, kind: null as string | null, message: null as string | null };

/**
 * Validate a discount code against the live rules and return the money off.
 *
 * With a store id the shop's own codes are checked first; the platform-wide table is a
 * fallback for codes that ship with the deployment. A code that exists only in another
 * store's table is simply unknown here, which is what refuses a cross-store code.
 */
export function evaluateDiscount(code: string | null | undefined, subtotal: number, storeId?: number): AppliedDiscount {
  if (!code) return { ...NO_DISCOUNT };
  const clean = code.trim();

  let row: DiscountRow | undefined;
  let source: DiscountSource = "global";
  if (storeId != null) {
    row = db()
      .prepare("SELECT * FROM store_discounts WHERE store_id = ? AND UPPER(code) = UPPER(?)")
      .get(storeId, clean) as DiscountRow | undefined;
    if (row) source = "store";
  }
  if (!row) {
    source = "global";
    row = db().prepare("SELECT * FROM discounts WHERE UPPER(code) = UPPER(?)").get(clean) as DiscountRow | undefined;
  }

  if (!row) return { amount: 0, code: null, kind: null, message: "That code isn't valid." };
  if (!row.active) return { amount: 0, code: null, kind: null, message: "That code is no longer active." };
  if (row.expires_at && new Date(row.expires_at.replace(" ", "T") + "Z").getTime() < Date.now())
    return { amount: 0, code: null, kind: null, message: "That code has expired." };
  if (row.max_uses != null && row.uses >= row.max_uses)
    return { amount: 0, code: null, kind: null, message: "That code has been fully redeemed." };
  if (subtotal < row.min_subtotal_cents)
    return { amount: 0, code: null, kind: null, message: `Spend $${(row.min_subtotal_cents / 100).toFixed(2)} to use this code.` };
  if (row.type === "percent") {
    return { amount: Math.min(subtotal, Math.round((subtotal * row.value) / 100)), code: row.code, kind: row.type, message: null, source };
  }
  if (row.type === "shipping") {
    return { amount: 0, code: row.code, kind: row.type, message: null, source };
  }
  return { amount: Math.min(row.value, subtotal), code: row.code, kind: row.type, message: null, source };
}
