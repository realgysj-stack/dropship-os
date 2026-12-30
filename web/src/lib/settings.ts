/**
 * Pure helpers for the merchant settings area: money entry, currency display and the
 * validation rules the server applies, mirrored here so a merchant sees a problem before
 * a round trip. Nothing in this module touches the network or the DOM.
 *
 * The rules come from the API's own checks (`src/lib/merchant-settings.ts` and
 * `src/lib/credentials.ts` on the server): discount codes are 3-24 URL-safe characters,
 * percentages are whole numbers 1-100, money arrives as pounds/dollars and is sent as
 * integer cents, and country/currency codes are upper-case ISO codes.
 */
import { parseDate } from "./format";

export const DISCOUNT_CODE_RE = /^[A-Za-z0-9_-]{3,24}$/;
export const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const CURRENCY_RE = /^[A-Z]{3}$/;
export const COUNTRY_RE = /^[A-Z]{2}$/;
export const CREDENTIAL_PROVIDER_RE = /^[A-Za-z0-9._-]{2,40}$/;

/** Bounds shared with the server, in cents. */
export const MAX_FLAT_RATE_CENTS = 50_000;
export const MAX_FREE_SHIPPING_CENTS = 1_000_000;
export const MAX_FIXED_DISCOUNT_CENTS = 10_000_000;
export const MAX_MIN_SUBTOTAL_CENTS = 100_000_000;
export const MAX_USES_LIMIT = 100_000;

/* --------------------------------------------------------------------- money */

/** Display money in the shop's own currency. Falls back to the code if Intl rejects it. */
export function formatMoneyIn(cents: number, currency: string): string {
  const amount = Number.isFinite(cents) ? cents / 100 : 0;
  try {
    return new Intl.NumberFormat("en", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

/** The narrow symbol for a currency (`£`, `$`), or the code when Intl cannot resolve one. */
export function currencySymbol(currency: string): string {
  try {
    const parts = new Intl.NumberFormat("en", {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
    }).formatToParts(0);
    return parts.find((part) => part.type === "currency")?.value || currency;
  } catch {
    return currency;
  }
}

/** A money field's text for a value in cents, e.g. 1250 -> "12.50". */
export function centsToInput(cents: number): string {
  if (!Number.isFinite(cents)) return "";
  return (cents / 100).toFixed(2);
}

/**
 * Parse a typed money amount into integer cents. Deliberately strict: digits with at most
 * two decimal places, so "12.505" is a typo the merchant hears about rather than a silently
 * rounded price. Empty, negative or malformed input returns null.
 */
export function parseMoneyInput(raw: string): number | null {
  const trimmed = raw.trim().replace(/,/g, "").replace(/^[£$€]\s*/, "");
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(trimmed)) return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return null;
  return Math.round(value * 100);
}

/* ------------------------------------------------------------------ shipping */

/**
 * What a cart pays for shipping, using the same rule as the till: a cart at or above the
 * free-shipping threshold (when one is set) ships free, otherwise the flat rate applies.
 */
export function shippingFor(cartCents: number, flatRateCents: number, thresholdCents: number): number {
  if (thresholdCents > 0 && cartCents >= thresholdCents) return 0;
  return Math.max(0, flatRateCents);
}

/* ----------------------------------------------------------------- discounts */

/** Money off a basket for a code, mirroring the server's pricing for each code type. */
export function discountAmountFor(type: string, value: number, subtotalCents: number): number {
  if (type === "percent") return Math.min(subtotalCents, Math.round((subtotalCents * value) / 100));
  if (type === "shipping") return 0;
  return Math.min(value, subtotalCents);
}

/** A short, plain description of what a code takes off. */
export function discountValueLabel(type: string, value: number, currency: string): string {
  if (type === "percent") return `${value}% off`;
  if (type === "shipping") return "Free shipping";
  return `${formatMoneyIn(value, currency)} off`;
}

/** True when a stored expiry has already passed. */
export function expiryIsPast(expiresAt: string | null): boolean {
  if (!expiresAt) return false;
  const date = parseDate(expiresAt);
  return date ? date.getTime() < Date.now() : false;
}

/** A `<input type="date">` value turned into the UTC instant the server stores. */
export function toExpiryIso(dateInput: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim())) return null;
  const date = new Date(`${dateInput.trim()}T23:59:59.000Z`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** True when a date input names a real day later than today (UTC end of day). */
export function expiryInputIsFuture(dateInput: string): boolean {
  const iso = toExpiryIso(dateInput);
  if (!iso) return false;
  return new Date(iso).getTime() > Date.now();
}

const CODE_WORDS = [
  "WELCOME",
  "FIRST",
  "HELLO",
  "THANKS",
  "FRIEND",
  "COMEBACK",
  "SPRING",
  "SUMMER",
  "AUTUMN",
  "WINTER",
  "SHOP",
  "STORE",
];
const CODE_NUMBERS = [10, 15, 20, 25];

/**
 * A friendly, unused code to offer a merchant: built from their shop's name when it has
 * letters to spare, otherwise from a small list of warm words. Callers can ask again for a
 * different suggestion.
 */
export function suggestDiscountCode(shopName: string, existing: readonly string[]): string {
  const taken = new Set(existing.map((code) => code.trim().toUpperCase()));
  const candidates: string[] = [];
  const fromName = (shopName || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 6);
  if (fromName.length >= 3) {
    for (const number of CODE_NUMBERS) candidates.push(`${fromName}${number}`);
  }
  for (const word of CODE_WORDS) {
    for (const number of CODE_NUMBERS) candidates.push(`${word}${number}`);
  }
  const start = Math.floor(Math.random() * candidates.length);
  for (let offset = 0; offset < candidates.length; offset += 1) {
    const code = candidates[(start + offset) % candidates.length]!;
    if (!taken.has(code) && DISCOUNT_CODE_RE.test(code)) return code;
  }
  const fallback = `SAVE${Math.floor(Math.random() * 900) + 100}`;
  return taken.has(fallback) ? "SAVE100" : fallback;
}

/* ---------------------------------------------------------------- validation */

export type ProfileDraft = {
  name: string;
  tagline: string;
  description: string;
  themeColor: string;
  currency: string;
  supportEmail: string;
};

export type PolicyDraft = {
  flatRate: string;
  freeShippingThreshold: string;
  processingDays: string;
  shipsFromCountry: string;
  returnWindowDays: string;
};

export type CredentialDraft = { provider: string; label: string; secret: string };

/** Field errors for the store profile, keyed by the server's own field names. */
export function validateProfile(draft: ProfileDraft): Record<string, string> {
  const errors: Record<string, string> = {};
  const name = draft.name.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 60) errors.name = "Use a shop name between 2 and 60 characters.";
  if (draft.tagline.trim().length > 120) errors.tagline = "Use a tagline of 120 characters or fewer.";
  if (draft.description.trim().length > 600) errors.description = "Use a description of 600 characters or fewer.";
  if (!HEX_COLOR_RE.test(draft.themeColor.trim())) errors.themeColor = "Pick a colour like #1a2b3c.";
  if (!CURRENCY_RE.test(draft.currency.trim())) errors.currency = "Use a three-letter currency code, like USD.";
  const email = draft.supportEmail.trim();
  if (email && (!EMAIL_RE.test(email) || email.length > 254)) errors.supportEmail = "Enter a valid email address.";
  return errors;
}

/** Field errors for shipping and dropship policy, keyed by the server's field names. */
export function validatePolicy(draft: PolicyDraft): Record<string, string> {
  const errors: Record<string, string> = {};
  const flat = parseMoneyInput(draft.flatRate);
  if (flat === null || flat < 0 || flat > MAX_FLAT_RATE_CENTS) {
    errors.flatRateCents = "Enter a flat rate between 0 and 500.";
  }
  const threshold = parseMoneyInput(draft.freeShippingThreshold);
  if (threshold === null || threshold < 0 || threshold > MAX_FREE_SHIPPING_CENTS) {
    errors.freeShippingThresholdCents = "Enter a threshold between 0 and 10,000.";
  }
  const days = draft.processingDays.trim();
  if (!/^\d{1,2}$/.test(days) || Number(days) < 1 || Number(days) > 30) {
    errors.processingDays = "Use between 1 and 30 processing days.";
  }
  if (!COUNTRY_RE.test(draft.shipsFromCountry.trim().toUpperCase())) {
    errors.shipsFromCountry = "Use a two-letter country code, like US.";
  }
  const returns = draft.returnWindowDays.trim();
  if (!/^\d{1,3}$/.test(returns) || Number(returns) > 365) {
    errors.returnWindowDays = "Use between 0 and 365 return days.";
  }
  return errors;
}

/** Field errors for one supplier credential, keyed by the server's field names. */
export function validateCredential(draft: CredentialDraft): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!CREDENTIAL_PROVIDER_RE.test(draft.provider.trim())) {
    errors.provider = "Use a provider name of 2 to 40 letters, digits, dots, dashes or underscores.";
  }
  const label = draft.label.trim();
  if (label.length < 2 || label.length > 60) errors.label = "Use a label between 2 and 60 characters.";
  if (draft.secret.length < 4) errors.secret = "Paste the supplier API secret.";
  else if (draft.secret.length > 2000) errors.secret = "Use a secret of 2000 characters or fewer.";
  return errors;
}

/** True when at least one field error exists. */
export function hasErrors(errors: Record<string, string>): boolean {
  return Object.keys(errors).length > 0;
}
