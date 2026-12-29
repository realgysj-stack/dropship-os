import type { Database } from "better-sqlite3";

/**
 * Demo-data classification.
 *
 * The seed (`src/lib/seed.ts`) creates every demo customer with an `@example.com`
 * address, and every seeded order reuses one of those customer addresses. `example.com`
 * is reserved for documentation by RFC 2606, so a real shopper cannot register with it:
 * the domain is a reliable, permanent marker for seeded rows.
 *
 * A row is demo when its email address ends in `@example.com` (case-insensitive,
 * surrounding whitespace ignored). Tables without an email column - products, suppliers,
 * discounts, events - carry no marker in the seed, so they are deliberately not counted
 * here. The admin panel states that limit rather than guessing.
 */
export const DEMO_EMAIL_DOMAIN = "example.com";

/** True when an email address belongs to a seeded demo record. */
export function isDemoEmail(email: string | null | undefined): boolean {
  if (typeof email !== "string") return false;
  const trimmed = email.trim().toLowerCase();
  const at = trimmed.lastIndexOf("@");
  if (at < 1) return false;
  return trimmed.slice(at + 1) === DEMO_EMAIL_DOMAIN;
}

/** SQL equivalent of `isDemoEmail` for a given email column. */
function demoEmailPredicate(column: string): string {
  return `LOWER(TRIM(${column})) LIKE '%@${DEMO_EMAIL_DOMAIN}'`;
}

/** Shared styling for the console-only "Demo" badge on demo rows. */
export const DEMO_BADGE_CLASS = "pill bg-[#fbf0dc] text-[#8a5a12]";

/** Tooltip explaining a badge, since "Demo" alone could read as a placeholder. */
export const DEMO_BADGE_TITLE = "Seeded demo record - admin console only, never shown to customers";

export type DemoTable = "customers" | "orders" | "order_items";

export type DemoTableCount = {
  table: DemoTable;
  label: string;
  /** Rows classified as demo. */
  demo: number;
  /** Rows in the table, demo or not. */
  total: number;
};

const TABLE_QUERIES: { table: DemoTable; label: string; from: string; demoWhere: string }[] = [
  { table: "customers", label: "Customers", from: "customers c", demoWhere: demoEmailPredicate("c.email") },
  { table: "orders", label: "Orders", from: "orders o", demoWhere: demoEmailPredicate("o.email") },
  {
    table: "order_items",
    label: "Order items",
    from: "order_items oi JOIN orders o ON o.id = oi.order_id",
    demoWhere: demoEmailPredicate("o.email"),
  },
];

/** Demo and total row counts for every table that can be classified. */
export function demoCounts(database: Database): DemoTableCount[] {
  return TABLE_QUERIES.map(({ table, label, from, demoWhere }) => {
    const total = database.prepare(`SELECT COUNT(*) AS n FROM ${from}`).get() as { n: number };
    const demo = database.prepare(`SELECT COUNT(*) AS n FROM ${from} WHERE ${demoWhere}`).get() as { n: number };
    return { table, label, demo: Number(demo.n), total: Number(total.n) };
  });
}

/** Total rows across the classified tables, so an empty database reads differently from a clean one. */
export function totalClassifiedRows(counts: DemoTableCount[]): number {
  return counts.reduce((sum, row) => sum + row.total, 0);
}

export type SeedingStatus = {
  /** True when this process deliberately does not run the seed. */
  disabled: boolean;
  /** Plain-language explanation for the admin panel, or null when seeding is available. */
  reason: string | null;
};

/**
 * The seed is skipped during a production build (`src/lib/db.ts`), so a build-time
 * render would show zeros that mean "seeding disabled", not "no demo data". Surface
 * that instead of an ambiguous count.
 */
export function seedingStatus(env: Record<string, string | undefined> = process.env): SeedingStatus {
  if (env.NEXT_PHASE === "phase-production-build") {
    return {
      disabled: true,
      reason:
        "Seeding is disabled while Next.js builds for production, so an empty database here means the demo data was never created - not that it is missing.",
    };
  }
  return { disabled: false, reason: null };
}
