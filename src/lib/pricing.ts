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
    return { amount: 0, code: null, kind: null, message: `Spend $${(row.min_subtotal_cents / 100).toFixed(0)} to use this code.` };
  if (row.type === "percent") {
    return { amount: Math.round((subtotal * row.value) / 100), code: row.code, kind: row.type, message: null };
  }
  if (row.type === "shipping") {
    const ship = quote(subtotal).shipping;
    return { amount: ship, code: row.code, kind: row.type, message: null };
  }
  return { amount: Math.min(row.value, subtotal), code: row.code, kind: row.type, message: null };
}

