import { db } from "./db";
import { getSettings } from "./queries";

export function quote(subtotal: number) {
  const settings = getSettings();
  return {
    shipping: subtotal === 0 || subtotal >= settings.freeShippingThreshold ? 0 : 695,
    taxRate: settings.taxRate,
    freeShippingThreshold: settings.freeShippingThreshold,
  };
}

export type AppliedDiscount = { amount: number; code: string | null; kind: string | null; message: string | null };

/**
 * Price an order from its merchandise subtotal plus whatever discount applies.
 * Free shipping is judged on the pre-discount subtotal so a coupon can never raise the total,
 * and a shipping code waives shipping instead of pretending to be a merchandise discount.
 */
export function totalsFor(subtotal: number, applied: AppliedDiscount) {
  const settings = getSettings();
  const discount = Math.min(Math.max(0, applied.amount), subtotal);
  const base = Math.max(0, subtotal - discount);
  const waiveShipping = applied.kind === "shipping";
  const shipping = waiveShipping || subtotal === 0 || subtotal >= settings.freeShippingThreshold ? 0 : 695;
  // Integer-first: dividing the rate before multiplying rounds a half cent down for rates
  // like 7.25% (200 * 0.0725 is 14.499999999999998), while the discount path below already
  // multiplies first and rounds half up. Both lines must round the same way.
  const tax = Math.round((base * settings.taxRate) / 100);
  return { discount, shipping, tax, total: Math.max(0, base + shipping + tax) };
}

/** Validate a discount code against the live rules and return the money off. */
export function evaluateDiscount(code: string | null | undefined, subtotal: number) {
  if (!code) return { amount: 0, code: null as string | null, kind: null as string | null, message: null as string | null };
  const row = db()
    .prepare("SELECT * FROM discounts WHERE UPPER(code) = UPPER(?)")
    .get(code.trim()) as
    | { code: string; type: string; value: number; min_subtotal_cents: number; max_uses: number | null; uses: number; active: number; expires_at: string | null }
    | undefined;
  if (!row) return { amount: 0, code: null, kind: null, message: "That code isn't valid." };
  if (!row.active) return { amount: 0, code: null, kind: null, message: "That code is no longer active." };
  if (row.expires_at && new Date(row.expires_at.replace(" ", "T") + "Z").getTime() < Date.now())
    return { amount: 0, code: null, kind: null, message: "That code has expired." };
  if (row.max_uses != null && row.uses >= row.max_uses)
    return { amount: 0, code: null, kind: null, message: "That code has been fully redeemed." };
  if (subtotal < row.min_subtotal_cents)
    return { amount: 0, code: null, kind: null, message: `Spend $${(row.min_subtotal_cents / 100).toFixed(2)} to use this code.` };
  if (row.type === "percent") {
    return { amount: Math.min(subtotal, Math.round((subtotal * row.value) / 100)), code: row.code, kind: row.type, message: null };
  }
  if (row.type === "shipping") {
    return { amount: 0, code: row.code, kind: row.type, message: null };
  }
  return { amount: Math.min(row.value, subtotal), code: row.code, kind: row.type, message: null };
}

