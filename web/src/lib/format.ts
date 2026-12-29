const currency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** All API money is integer cents; this is the only place it becomes dollars. */
export function money(cents: number): string {
  if (!Number.isFinite(cents)) return currency.format(0);
  return currency.format(cents / 100);
}

const compactNumber = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

export function compactCount(value: number): string {
  return compactNumber.format(value);
}

/** Accepts ISO strings and SQLite `YYYY-MM-DD HH:MM:SS` (treated as UTC). */
export function parseDate(value: string): Date | null {
  if (!value) return null;
  const normalised = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(value) ? `${value.replace(" ", "T")}Z` : value;
  const date = new Date(normalised);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDate(value: string): string {
  const date = parseDate(value);
  if (!date) return value;
  return date.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export function formatDateTime(value: string): string {
  const date = parseDate(value);
  if (!date) return value;
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  });
}

export function discountPercent(priceCents: number, compareAtCents: number | null): number | null {
  if (!compareAtCents || compareAtCents <= priceCents) return null;
  return Math.round(((compareAtCents - priceCents) / compareAtCents) * 100);
}

export type StockState = { tone: "out" | "low" | "in"; label: string; purchasable: boolean };

export function stockState(inventory: number): StockState {
  if (!Number.isFinite(inventory) || inventory <= 0) return { tone: "out", label: "Sold out", purchasable: false };
  if (inventory <= 8) return { tone: "low", label: `Only ${inventory} left`, purchasable: true };
  return { tone: "in", label: "In stock", purchasable: true };
}

export function pluralise(count: number, singular: string, plural?: string): string {
  return count === 1 ? singular : (plural ?? `${singular}s`);
}
