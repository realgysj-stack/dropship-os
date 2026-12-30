/**
 * Self-serve merchants: signup, licence, session and the private workshop dashboard.
 *
 * Security model: a merchant is not a `users` row. Merchant access is a bearer token in
 * `merchant_sessions`, bound to exactly one store. Every read and write below takes the
 * authenticated merchant and derives `store_id` from that token — never from the request.
 * Staff cookies are never consulted here, so no console route can read a merchant's private
 * analytics, and a merchant can never reach another store's numbers.
 */
import { db } from "./db";
import { hashPassword, randomToken, verifyPassword } from "./crypto";
import { createListing, getStoreById, getStoreBySlug } from "./stores";
import type { Store } from "./types";

type Row = Record<string, unknown>;

const n = (value: unknown): number => (typeof value === "number" ? value : Number(value ?? 0));
const s = (value: unknown): string => (value == null ? "" : String(value));

/** One-off fee a merchant pays before their shop may sell. Overridable for each deployment. */
export function licenceFeeCents(): number {
  const raw = Number(process.env.MERCHANT_LICENCE_FEE_CENTS);
  return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 2900;
}

const SESSION_DAYS = 30;

/** Spend the same hashing work on an unknown email so login timing cannot confirm accounts. */
const DUMMY_HASH = hashPassword("merchant-timing-equaliser-not-a-real-password");

export type Merchant = { id: number; email: string; name: string; storeId: number };

export type Licence = {
  status: "unpaid" | "paid";
  feeCents: number;
  reference: string;
  paidAt: string | null;
};

export type MerchantStore = Pick<Store, "id" | "slug" | "name" | "tagline" | "status" | "currency">;

export type DashboardListing = {
  id: number;
  productId: number;
  title: string;
  priceCents: number;
  masterPriceCents: number;
  visible: boolean;
  channel: "merch" | "dropshipping";
  supplierName: string | null;
};

export type CatalogueItem = {
  id: number;
  slug: string;
  title: string;
  category: string;
  masterPriceCents: number;
  channel: "merch" | "dropshipping";
  supplierName: string | null;
  listing: { id: number; priceCents: number; visible: boolean } | null;
};

export type MerchantProductInput = {
  title: string;
  subtitle: string;
  description: string;
  category: string;
  priceCents: number;
  costCents: number;
  inventory: number;
  imageUrl: string;
};

export type MerchantAnalytics = {
  revenueCents: number;
  orders: number;
  units: number;
  averageOrderCents: number;
  last30RevenueCents: number;
  last30Orders: number;
  topProducts: { productId: number | null; title: string; units: number; revenueCents: number }[];
  recentOrders: { number: string; customerName: string; totalCents: number; status: string; createdAt: string }[];
  daily: { day: string; revenueCents: number; orders: number }[];
};

export type MerchantDashboard = {
  merchant: { email: string; name: string };
  store: MerchantStore;
  licence: Licence;
  analytics: MerchantAnalytics;
  listings: DashboardListing[];
  catalogue: CatalogueItem[];
};

export type SignupInput = { storeName: string; email: string; password: string; name?: string };
export type Result<T> = { ok: true; value: T } | { ok: false; error: string; fieldErrors?: Record<string, string> };

/* -------------------------------- validation ------------------------------- */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,48}$/;

function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  if (base.length >= 2) return base;
  return base.length === 1 ? `${base}-shop` : "shop";
}

/**
 * Path segments the storefront already owns, plus anything shaped like a store code. A shop
 * slug is a public address on the same namespace as these routes and as `STORE-002`, so
 * letting a merchant take one would either break a real page or let a signup capture another
 * store's canonical code address.
 */
const RESERVED_SLUGS = new Set([
  "s", "shop", "shops", "store", "stores", "master", "master-store",
  "cart", "checkout", "order", "orders", "track", "account", "login", "signin",
  "signup", "register", "admin", "api", "merchant", "merchants", "assistant",
  "setup", "sell", "welcome", "products", "product", "collections", "category",
  "search", "policies", "policy", "terms", "privacy", "returns", "refunds",
  "shipping", "about", "contact", "faq", "help", "health", "new", "best-sellers",
  "static", "assets", "images", "favicon", "robots", "sitemap", "manifest",
]);

const CODE_SHAPED_SLUG = /^store-\d+$/;

function slugTaken(candidate: string): boolean {
  return RESERVED_SLUGS.has(candidate) || CODE_SHAPED_SLUG.test(candidate) || Boolean(getStoreBySlug(candidate));
}

function uniqueSlug(name: string): string {
  const base = slugify(name);
  if (!slugTaken(base)) return base;
  for (let i = 2; i < 60; i += 1) {
    const candidate = `${base}-${i}`.slice(0, 49).replace(/-+$/g, "");
    if (SLUG_RE.test(candidate) && !slugTaken(candidate)) return candidate;
  }
  return "";
}

/* --------------------------------- sessions -------------------------------- */

function isoExpiry(days: number): string {
  return new Date(Date.now() + days * 86400000).toISOString().replace("T", " ").slice(0, 19);
}

function issueSession(merchantId: number): string {
  const token = randomToken(32);
  db().prepare("INSERT INTO merchant_sessions (id, merchant_id, expires_at) VALUES (?, ?, ?)").run(
    token,
    merchantId,
    isoExpiry(SESSION_DAYS),
  );
  return token;
}

export function resolveMerchantSession(token: string | null | undefined): Merchant | null {
  const clean = typeof token === "string" ? token.trim() : "";
  if (!clean) return null;
  const row = db()
    .prepare(
      `SELECT m.id, m.email, m.name, m.store_id
       FROM merchant_sessions s JOIN merchant_accounts m ON m.id = s.merchant_id
       WHERE s.id = ? AND s.expires_at > datetime('now')`,
    )
    .get(clean) as Row | undefined;
  if (!row) return null;
  return { id: n(row.id), email: s(row.email), name: s(row.name), storeId: n(row.store_id) };
}

export function logoutMerchant(token: string | null | undefined): void {
  const clean = typeof token === "string" ? token.trim() : "";
  if (!clean) return;
  db().prepare("DELETE FROM merchant_sessions WHERE id = ?").run(clean);
}

/** Read a bearer token from an Authorization header. */
export function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match && match[1] ? match[1].trim() : null;
}

/* ---------------------------------- signup --------------------------------- */

type Attempt = { count: number; first: number };
const attempts = new Map<string, Attempt>();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 8;

function throttled(key: string): boolean {
  const entry = attempts.get(key);
  if (!entry) return false;
  if (Date.now() - entry.first > WINDOW_MS) {
    attempts.delete(key);
    return false;
  }
  return entry.count >= MAX_ATTEMPTS;
}

/** Drop expired keys rather than wiping every throttle, which would reset live limits. */
function prune(map: Map<string, Attempt>, windowMs: number = WINDOW_MS) {
  const now = Date.now();
  for (const [key, entry] of map) {
    if (now - entry.first > windowMs) map.delete(key);
  }
  // Still over the cap: evict the oldest buckets, never the whole map, so a flood of
  // new keys cannot reset a live lockout on somebody else's account.
  for (const key of map.keys()) {
    if (map.size <= 5000) break;
    map.delete(key);
  }
}

const CALLER_MAX_ATTEMPTS = 40;

function callerThrottled(caller: string): boolean {
  const entry = attempts.get(`caller:${caller}`);
  if (!entry) return false;
  if (Date.now() - entry.first > WINDOW_MS) {
    attempts.delete(`caller:${caller}`);
    return false;
  }
  return entry.count >= CALLER_MAX_ATTEMPTS;
}

function recordFailure(key: string) {
  if (attempts.size > 5000) prune(attempts);
  const entry = attempts.get(key);
  if (!entry || Date.now() - entry.first > WINDOW_MS) attempts.set(key, { count: 1, first: Date.now() });
  else entry.count += 1;
}

/**
 * Create a merchant account, its pending storefront and an unpaid licence in one
 * transaction. The slug is derived from the shop name so the form only needs a name,
 * an email and a password; a clash is resolved with a numeric suffix, never an error.
 */
export function signupMerchant(input: SignupInput): Result<{ token: string; merchant: Merchant; store: MerchantStore; licence: Licence }> {
  const storeName = input.storeName.trim().replace(/\s+/g, " ");
  const email = input.email.trim().toLowerCase();
  const password = input.password;
  const name = (input.name ?? "").trim();

  const fieldErrors: Record<string, string> = {};
  if (storeName.length < 2 || storeName.length > 60) fieldErrors.storeName = "Use a shop name between 2 and 60 characters.";
  if (!EMAIL_RE.test(email) || email.length > 254) fieldErrors.email = "Enter a valid email address.";
  if (password.length < 8) fieldErrors.password = "Use at least 8 characters.";
  if (password.length > 200) fieldErrors.password = "Use 200 characters or fewer.";
  if (name.length > 120) fieldErrors.name = "Use 120 characters or fewer.";
  if (Object.keys(fieldErrors).length) return { ok: false, error: "Check the highlighted fields.", fieldErrors };

  const taken = db().prepare("SELECT 1 FROM merchant_accounts WHERE email = ?").get(email);
  if (taken) return { ok: false, error: "An account already exists for that email.", fieldErrors: { email: "An account already exists for that email." } };

  const slug = uniqueSlug(storeName);
  if (!slug) return { ok: false, error: "Could not find a free shop address. Try a different name.", fieldErrors: { storeName: "Try a different shop name." } };

  const fee = licenceFeeCents();

  try {
    const created = db().transaction(() => {
      const storeInfo = db()
        .prepare("INSERT INTO stores (slug, name, status) VALUES (?, ?, 'pending_licence')")
        .run(slug, storeName);
      const storeId = Number(storeInfo.lastInsertRowid);
      const merchantInfo = db()
        .prepare("INSERT INTO merchant_accounts (email, name, password_hash, store_id) VALUES (?, ?, ?, ?)")
        .run(email, name, hashPassword(password), storeId);
      const merchantId = Number(merchantInfo.lastInsertRowid);
      db().prepare("INSERT INTO store_licences (store_id, fee_cents, status) VALUES (?, ?, 'unpaid')").run(storeId, fee);
      db().prepare("INSERT INTO events (type, message, meta) VALUES ('merchant', ?, ?)").run(
        `Merchant signed up: ${storeName}`,
        JSON.stringify({ storeId, merchantId }),
      );
      // Issue the session inside the same transaction: if anything below throws, the
      // whole signup rolls back instead of leaving an account with no way to sign in.
      const token = issueSession(merchantId);
      return { storeId, merchantId, token };
    })();

    const token = created.token;
    const store = getStoreById(created.storeId)!;
    return {
      ok: true,
      value: {
        token,
        merchant: { id: created.merchantId, email, name, storeId: created.storeId },
        store: toMerchantStore(store),
        licence: { status: "unpaid", feeCents: fee, reference: "", paidAt: null },
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("merchant_accounts.email")) {
      return {
        ok: false,
        error: "An account already exists for that email.",
        fieldErrors: { email: "An account already exists for that email." },
      };
    }
    if (message.includes("stores.slug")) {
      return {
        ok: false,
        error: "That shop address was just taken. Try a different name.",
        fieldErrors: { storeName: "Try a different shop name." },
      };
    }
    console.error("Merchant signup failed", error);
    return { ok: false, error: "We couldn't create your shop. Please try again." };
  }
}

/**
 * Cap shop creation per caller so an unauthenticated form cannot burn CPU in a loop or
 * squat every shop name. Deliberately looser than login: a shared address (office, school)
 * may legitimately open several shops in a day.
 */
const SIGNUP_WINDOW_MS = 60 * 60 * 1000;
const SIGNUP_MAX = 30;
const signups = new Map<string, Attempt>();

export function signupRateLimited(caller: string): boolean {
  const key = caller || "unknown";
  const entry = signups.get(key);
  if (!entry || Date.now() - entry.first > SIGNUP_WINDOW_MS) {
    if (signups.size > 5000) prune(signups, SIGNUP_WINDOW_MS);
    signups.set(key, { count: 1, first: Date.now() });
    return false;
  }
  if (entry.count >= SIGNUP_MAX) return true;
  entry.count += 1;
  return false;
}

export function loginMerchant(
  email: string,
  password: string,
  caller?: string,
): Result<{ token: string; store: MerchantStore }> {
  const key = email.trim().toLowerCase();
  if (!key || !password) return { ok: false, error: "Email and password are required." };
  // Per-caller ceiling: one client must not be able to spray a password across many shops or
  // spend unbounded hashing CPU. Refused before any hashing work happens.
  if (caller && callerThrottled(caller)) return { ok: false, error: "Too many attempts. Try again in a few minutes." };
  const lockedOut = throttled(`merchant:${key}`);

  const row = db()
    .prepare("SELECT id, password_hash, store_id FROM merchant_accounts WHERE email = ?")
    .get(key) as Row | undefined;

  // Always verify, and always let the right password through: a third party hammering wrong
  // passwords must never be able to deny the owner their own sign-in.
  const valid = verifyPassword(password, row ? s(row.password_hash) : DUMMY_HASH) && !!row;
  if (!row || !valid) {
    if (lockedOut) return { ok: false, error: "Too many attempts. Try again in a few minutes." };
    recordFailure(`merchant:${key}`);
    if (caller) recordFailure(`caller:${caller}`);
    return { ok: false, error: "Those credentials don't match a merchant account." };
  }

  attempts.delete(`merchant:${key}`);
  const store = getStoreById(n(row.store_id));
  if (!store) return { ok: false, error: "Your shop is missing. Contact support." };
  return { ok: true, value: { token: issueSession(n(row.id)), store: toMerchantStore(store) } };
}

/* ------------------------- verified (Firebase) sign-in ---------------------- */

/**
 * A shop name for a merchant whose email a token issuer has already proved. The caller's
 * suggested name wins, then the display name on the token, then the email's local part, so
 * the shop always opens with something a human can recognise.
 */
function storeNameForVerifiedSignIn(email: string, name?: string, storeName?: string): string {
  const usable = (value: string | undefined): string => {
    const clean = (value ?? "").trim().replace(/\s+/g, " ");
    return clean.length >= 2 && clean.length <= 60 ? clean : "";
  };
  const given = usable(storeName);
  if (given) return given;
  const display = usable(name);
  if (display) return display;
  const local = (email.split("@")[0] ?? "").replace(/[._-]+/g, " ").trim();
  return usable(local) || "My Shop";
}

/** Issue a session for an existing merchant row, or explain why the shop is unusable. */
/**
 * Take an existing account over to its proved owner. Whoever created the row could have set a
 * password, so a verified sign-in rotates that password to a discarded random value and revokes
 * every existing session: from then on only a proved email can reach the shop. Without this, a
 * squatter who registered a victim's address first keeps a working password on the victim's shop.
 */
function claimAccountForVerifiedOwner(merchantId: number): void {
  db()
    .prepare("UPDATE merchant_accounts SET password_hash = ?, updated_at = datetime('now') WHERE id = ?")
    .run(hashPassword(randomToken(32)), merchantId);
  db().prepare("DELETE FROM merchant_sessions WHERE merchant_id = ?").run(merchantId);
}

function openVerifiedSession(merchantId: number, storeId: number): Result<{ token: string; store: MerchantStore }> {
  const store = getStoreById(storeId);
  if (!store) return { ok: false, error: "Your shop is missing. Contact support." };
  return { ok: true, value: { token: issueSession(merchantId), store: toMerchantStore(store) } };
}

/**
 * Sign a merchant in on an email that an ID token has already proved, opening a shop on the
 * first visit. The email is the only identity input: it is never taken from the request body,
 * and a brand-new account gets a random password nobody knows, so the account can only ever
 * be reached through a verified sign-in. Returns exactly what `loginMerchant` returns.
 */
export function signInWithVerifiedEmail(input: {
  email: string;
  name?: string;
  storeName?: string;
  /**
   * Whether the identity provider has proved the address belongs to whoever holds the token.
   * Defaults to true for callers that have already established it; the session route passes
   * the token's own claim. An unverified address may open its own new shop, but it must never
   * sign into an existing one: otherwise anyone could register a victim's email with a
   * password, leave it unverified, and be handed the victim's session.
   */
  emailVerified?: boolean;
}): Result<{ token: string; store: MerchantStore }> {
  const email = input.email.trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 254) return { ok: false, error: "We couldn't verify that sign-in." };
  const verifiedAddress = input.emailVerified !== false;

  const existing = db().prepare("SELECT id, store_id FROM merchant_accounts WHERE email = ?").get(email) as Row | undefined;
  if (existing) {
    if (!verifiedAddress) return { ok: false, error: "Verify your email address before signing in to this shop." };
    claimAccountForVerifiedOwner(n(existing.id));
    return openVerifiedSession(n(existing.id), n(existing.store_id));
  }

  const created = signupMerchant({
    storeName: storeNameForVerifiedSignIn(email, input.name, input.storeName),
    email,
    // Random and discarded: this account is reachable only through a verified token, so there
    // is no password for anyone to guess, leak or reset.
    password: randomToken(32),
    name: input.name ?? "",
  });
  if (created.ok) return { ok: true, value: { token: created.value.token, store: created.value.store } };

  // Two first-time sign-ins can race between the lookup and the insert. Whoever lost the race
  // finds the winner's account and signs into it instead of failing.
  const raced = db().prepare("SELECT id, store_id FROM merchant_accounts WHERE email = ?").get(email) as Row | undefined;
  if (raced) {
    if (!verifiedAddress) return { ok: false, error: "Verify your email address before signing in to this shop." };
    claimAccountForVerifiedOwner(n(raced.id));
    return openVerifiedSession(n(raced.id), n(raced.store_id));
  }
  return { ok: false, error: "We couldn't create your shop. Please try again." };
}

/* --------------------------------- licence --------------------------------- */

function mapLicence(row: Row | undefined, feeFallback: number): Licence {
  if (!row) return { status: "unpaid", feeCents: feeFallback, reference: "", paidAt: null };
  return {
    status: s(row.status) === "paid" ? "paid" : "unpaid",
    feeCents: n(row.fee_cents) || feeFallback,
    reference: s(row.reference),
    paidAt: row.paid_at == null ? null : s(row.paid_at),
  };
}

export function getLicence(storeId: number): Licence {
  const row = db().prepare("SELECT * FROM store_licences WHERE store_id = ?").get(storeId) as Row | undefined;
  return mapLicence(row, licenceFeeCents());
}

/**
 * Pay the one-off licence fee and open the shop. Idempotent: a second call returns the
 * original receipt instead of charging again. Payment capture is recorded here the same
 * way checkout records payment — no card processor is called in this deployment.
 */
export function payLicence(merchant: Merchant): Result<Licence> {
  const current = db().prepare("SELECT * FROM store_licences WHERE store_id = ?").get(merchant.storeId) as Row | undefined;
  if (current && s(current.status) === "paid") return { ok: true, value: mapLicence(current, licenceFeeCents()) };

  try {
    const licence = db().transaction(() => {
      // Re-read inside the transaction and guard the update on `unpaid`, so two concurrent
      // payments cannot both record a receipt: the loser returns the winner's receipt.
      const fresh = db().prepare("SELECT * FROM store_licences WHERE store_id = ?").get(merchant.storeId) as Row | undefined;
      if (fresh && s(fresh.status) === "paid") return mapLicence(fresh, licenceFeeCents());

      const reference = `ML-${String(merchant.storeId).padStart(4, "0")}-${randomToken(6).toUpperCase()}`;
      if (fresh) {
        const info = db().prepare(
          "UPDATE store_licences SET status = 'paid', reference = ?, paid_at = datetime('now'), updated_at = datetime('now') WHERE store_id = ? AND status = 'unpaid'",
        ).run(reference, merchant.storeId);
        if (Number(info.changes) === 0) {
          const paid = db().prepare("SELECT * FROM store_licences WHERE store_id = ?").get(merchant.storeId) as Row | undefined;
          return mapLicence(paid, licenceFeeCents());
        }
      } else {
        db().prepare(
          "INSERT INTO store_licences (store_id, fee_cents, status, reference, paid_at) VALUES (?, ?, 'paid', ?, datetime('now'))",
        ).run(merchant.storeId, licenceFeeCents(), reference);
      }
      db().prepare("UPDATE stores SET status = 'active', updated_at = datetime('now') WHERE id = ?").run(merchant.storeId);
      db().prepare("INSERT INTO events (type, message, meta) VALUES ('licence', ?, ?)").run(
        `Licence paid for store ${merchant.storeId}`,
        JSON.stringify({ storeId: merchant.storeId, reference, feeCents: licenceFeeCents() }),
      );
      return getLicence(merchant.storeId);
    })();
    return { ok: true, value: licence };
  } catch (error) {
    console.error("Licence payment failed", error);
    return { ok: false, error: "We couldn't record the licence payment. Please try again." };
  }
}

/* -------------------------------- analytics -------------------------------- */

function analyticsFor(storeId: number): MerchantAnalytics {
  const totals = db()
    .prepare(
      `SELECT COUNT(*) AS orders, COALESCE(SUM(total_cents), 0) AS revenue
       FROM orders
       WHERE store_id = ? AND payment_status = 'paid' AND status != 'cancelled'`,
    )
    .get(storeId) as Row;

  const units = db()
    .prepare(
      `SELECT COALESCE(SUM(oi.qty), 0) AS units
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.store_id = ? AND o.payment_status = 'paid' AND o.status != 'cancelled'`,
    )
    .get(storeId) as Row;

  const window = db()
    .prepare(
      `SELECT COUNT(*) AS orders, COALESCE(SUM(total_cents), 0) AS revenue
       FROM orders
       WHERE store_id = ? AND payment_status = 'paid' AND status != 'cancelled'
         AND created_at >= datetime('now', '-30 days')`,
    )
    .get(storeId) as Row;

  const top = db()
    .prepare(
      `SELECT oi.product_id AS product_id, oi.title AS title,
              SUM(oi.qty) AS units, SUM(oi.qty * oi.unit_price_cents) AS revenue
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.store_id = ? AND o.payment_status = 'paid' AND o.status != 'cancelled'
       GROUP BY oi.product_id, oi.title
       ORDER BY revenue DESC LIMIT 5`,
    )
    .all(storeId) as Row[];

  const recent = db()
    .prepare(
      `SELECT number, customer_name, total_cents, status, created_at
       FROM orders WHERE store_id = ?
       ORDER BY datetime(created_at) DESC, id DESC LIMIT 8`,
    )
    .all(storeId) as Row[];

  const dailyRows = db()
    .prepare(
      `SELECT date(created_at) AS day, COUNT(*) AS orders, COALESCE(SUM(total_cents), 0) AS revenue
       FROM orders
       WHERE store_id = ? AND payment_status = 'paid' AND status != 'cancelled'
         AND created_at >= datetime('now', '-13 days', 'start of day')
       GROUP BY date(created_at)`,
    )
    .all(storeId) as Row[];
  const byDay = new Map(dailyRows.map((row) => [s(row.day), row]));

  const daily: MerchantAnalytics["daily"] = [];
  for (let i = 13; i >= 0; i -= 1) {
    const date = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    const row = byDay.get(date);
    daily.push({ day: date, revenueCents: row ? n(row.revenue) : 0, orders: row ? n(row.orders) : 0 });
  }

  const revenue = n(totals.revenue);
  const orders = n(totals.orders);
  return {
    revenueCents: revenue,
    orders,
    units: n(units.units),
    averageOrderCents: orders > 0 ? Math.round(revenue / orders) : 0,
    last30RevenueCents: n(window.revenue),
    last30Orders: n(window.orders),
    topProducts: top.map((row) => ({
      productId: row.product_id == null ? null : n(row.product_id),
      title: s(row.title),
      units: n(row.units),
      revenueCents: n(row.revenue),
    })),
    recentOrders: recent.map((row) => ({
      number: s(row.number),
      customerName: s(row.customer_name),
      totalCents: n(row.total_cents),
      status: s(row.status),
      createdAt: s(row.created_at),
    })),
    daily,
  };
}

/* -------------------------------- catalogue -------------------------------- */

function catalogueFor(storeId: number): CatalogueItem[] {
  const rows = db()
    .prepare(
      `SELECT p.id, p.slug, p.title, p.category, p.price_cents, p.supplier_id, sp.name AS supplier_name,
              sl.id AS listing_id, sl.price_cents AS listing_price, sl.visible AS listing_visible
       FROM products p
       LEFT JOIN suppliers sp ON sp.id = p.supplier_id
       LEFT JOIN store_listings sl ON sl.product_id = p.id AND sl.store_id = ?
       WHERE p.status = 'active' AND p.owner_store_id IS NULL
       ORDER BY p.title ASC LIMIT 200`,
    )
    .all(storeId) as Row[];
  return rows.map((row) => ({
    id: n(row.id),
    slug: s(row.slug),
    title: s(row.title),
    category: s(row.category),
    masterPriceCents: n(row.price_cents),
    channel: row.supplier_id == null ? "merch" : "dropshipping",
    supplierName: row.supplier_name == null ? null : s(row.supplier_name),
    listing:
      row.listing_id == null
        ? null
        : { id: n(row.listing_id), priceCents: n(row.listing_price), visible: n(row.listing_visible) === 1 },
  }));
}

function listingsFor(storeId: number): DashboardListing[] {
  const rows = db()
    .prepare(
      `SELECT sl.id, sl.product_id, sl.price_cents, sl.visible, p.title, p.price_cents AS master_price,
              p.supplier_id, sp.name AS supplier_name
       FROM store_listings sl JOIN products p ON p.id = sl.product_id
       LEFT JOIN suppliers sp ON sp.id = p.supplier_id
       WHERE sl.store_id = ? ORDER BY sl.id`,
    )
    .all(storeId) as Row[];
  return rows.map((row) => ({
    id: n(row.id),
    productId: n(row.product_id),
    title: s(row.title),
    priceCents: n(row.price_cents),
    masterPriceCents: n(row.master_price),
    visible: n(row.visible) === 1,
    channel: row.supplier_id == null ? "merch" : "dropshipping",
    supplierName: row.supplier_name == null ? null : s(row.supplier_name),
  }));
}

/* ---------------------------------- panel ---------------------------------- */

function toMerchantStore(store: Store): MerchantStore {
  return {
    id: store.id,
    slug: store.slug,
    name: store.name,
    tagline: store.tagline,
    status: store.status,
    currency: store.currency,
  };
}

/** Everything the merchant's own workshop renders, scoped to the token's store alone. */
export function merchantDashboard(merchant: Merchant): MerchantDashboard {
  const store = getStoreById(merchant.storeId);
  if (!store || store.isMaster) throw new Error("A merchant account must own a merchant storefront.");
  return {
    merchant: { email: merchant.email, name: merchant.name },
    store: toMerchantStore(store),
    licence: getLicence(store.id),
    analytics: analyticsFor(store.id),
    listings: listingsFor(store.id),
    catalogue: catalogueFor(store.id),
  };
}

/* --------------------------------- selling --------------------------------- */


/**
 * Create a merchant-owned merch item. It is stored in the same product/cart/order tables as
 * supplier products, but owner_store_id keeps it private to this shop. A matching listing is
 * created in one transaction, so it appears on the shop immediately without entering the
 * shared dropship catalogue.
 */
export function createMerchantProduct(merchant: Merchant, input: MerchantProductInput): Result<{ id: number; listingId: number }> {
  const store = getStoreById(merchant.storeId);
  if (!store || store.isMaster) return { ok: false, error: "This account cannot create products for that shop." };
  if (getLicence(store.id).status !== "paid") return { ok: false, error: "Pay the shop licence before publishing merch." };

  const title = typeof input.title === "string" ? input.title.trim().replace(/\s+/g, " ") : "";
  const subtitle = typeof input.subtitle === "string" ? input.subtitle.trim().replace(/\s+/g, " ") : "";
  const description = typeof input.description === "string" ? input.description.trim() : "";
  const category = typeof input.category === "string" ? input.category.trim().replace(/\s+/g, " ") : "";
  const imageUrl = typeof input.imageUrl === "string" ? input.imageUrl.trim() : "";
  const fieldErrors: Record<string, string> = {};

  if (title.length < 2 || title.length > 80) fieldErrors.title = "Use a product title between 2 and 80 characters.";
  if (subtitle.length > 120) fieldErrors.subtitle = "Use 120 characters or fewer.";
  if (description.length > 1200) fieldErrors.description = "Use 1200 characters or fewer.";
  if (category.length < 2 || category.length > 40) fieldErrors.category = "Use a category between 2 and 40 characters.";
  if (!Number.isSafeInteger(input.priceCents) || input.priceCents <= 0 || input.priceCents > 100000000) {
    fieldErrors.priceCents = "Enter a price above zero.";
  }
  if (!Number.isSafeInteger(input.costCents) || input.costCents < 0 || input.costCents > 100000000) {
    fieldErrors.costCents = "Enter a valid unit cost (zero is allowed).";
  }
  if (!Number.isSafeInteger(input.inventory) || input.inventory < 0 || input.inventory > 1000000) {
    fieldErrors.inventory = "Enter stock from 0 to 1,000,000.";
  }
  if (imageUrl) {
    try {
      if (imageUrl.length > 2048 || new URL(imageUrl).protocol !== "https:") throw new Error("unsafe");
    } catch {
      fieldErrors.imageUrl = "Use an https:// image URL or leave it blank.";
    }
  }
  if (Object.keys(fieldErrors).length) return { ok: false, error: "Check the highlighted product fields.", fieldErrors };

  const base = `${store.slug}-${slugify(title)}`.slice(0, 90);
  let slug = base;
  for (let suffix = 2; db().prepare("SELECT 1 FROM products WHERE slug = ?").get(slug); suffix += 1) {
    slug = `${base.slice(0, 80)}-${suffix}`;
  }

  try {
    const created = db().transaction(() => {
      const product = db().prepare(
        `INSERT INTO products
          (slug, title, subtitle, description, category, tags, price_cents, compare_at_cents, cost_cents,
           supplier_id, supplier_sku, inventory, status, rating, reviews_count, hero_image, images, features, owner_store_id)
         VALUES (?, ?, ?, ?, ?, '[]', ?, NULL, ?, NULL, '', ?, 'active', 0, 0, ?, ?, '[]', ?)`
      ).run(
        slug, title, subtitle, description, category, input.priceCents, input.costCents, input.inventory,
        imageUrl, imageUrl ? JSON.stringify([imageUrl]) : "[]", store.id
      );
      const productId = Number(product.lastInsertRowid);
      const listing = db().prepare(
        "INSERT INTO store_listings (store_id, product_id, price_cents) VALUES (?, ?, ?)"
      ).run(store.id, productId, input.priceCents);
      return { id: productId, listingId: Number(listing.lastInsertRowid) };
    })();
    return { ok: true, value: created };
  } catch (error) {
    console.error("Merchant merch creation failed", { storeId: store.id, error });
    return { ok: false, error: "We couldn't create that merch item. Please try again." };
  }
}


/** Adding a listing is selling, so an unpaid licence blocks it at the source. */
export function addMerchantListing(merchant: Merchant, input: { productId: number; priceCents: number }): Result<{ id: number }> {
  const store = getStoreById(merchant.storeId);
  if (!store || store.isMaster) return { ok: false, error: "This account cannot sell from that store." };
  if (getLicence(store.id).status !== "paid") return { ok: false, error: "Pay the one-off licence fee before you start selling." };
  if (!Number.isInteger(input.productId) || input.productId <= 0) return { ok: false, error: "Pick a product from the catalogue." };
  if (!Number.isSafeInteger(input.priceCents) || input.priceCents <= 0) return { ok: false, error: "Enter a price above zero." };
  const result = createListing({ storeId: store.id, productId: input.productId, price: input.priceCents });
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true, value: { id: result.id } };
}

/** A merchant may only ever change a listing their own store owns. */
export function updateMerchantListing(
  merchant: Merchant,
  listingId: number,
  patch: { priceCents?: number; visible?: boolean },
): Result<{ id: number }> {
  const row = db()
    .prepare("SELECT id, store_id FROM store_listings WHERE id = ?")
    .get(listingId) as Row | undefined;
  if (!row || n(row.store_id) !== merchant.storeId) return { ok: false, error: "That listing is not in your shop." };

  const sets: string[] = [];
  const params: unknown[] = [];
  if (patch.priceCents !== undefined) {
    if (!Number.isSafeInteger(patch.priceCents) || patch.priceCents <= 0) return { ok: false, error: "Enter a price above zero." };
    sets.push("price_cents = ?");
    params.push(patch.priceCents);
  }
  if (patch.visible !== undefined) {
    sets.push("visible = ?");
    params.push(patch.visible ? 1 : 0);
  }
  if (!sets.length) return { ok: false, error: "Nothing to update." };
  sets.push("updated_at = datetime('now')");
  params.push(listingId);
  db().prepare(`UPDATE store_listings SET ${sets.join(", ")} WHERE id = ?`).run(...params);
  return { ok: true, value: { id: listingId } };
}
