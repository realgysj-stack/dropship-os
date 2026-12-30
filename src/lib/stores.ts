/**
 * Stores, listings and store-scoped catalogue reads.
 *
 * The business model: there is one authoritative product catalogue owned by the master
 * store (Elberto Store). A merchant shop never copies a product; it owns a listing that
 * points at a master product and carries the merchant's own retail price. Stock lives on
 * the master product and variant only, so every storefront sells from the same numbers.
 */
import { db } from "./db";
import { listProducts, mapProduct, mapVariant, type ProductQuery } from "./queries";
import type { Product, Store, StoreListing } from "./types";

type Row = Record<string, unknown>;

const n = (value: unknown): number => (typeof value === "number" ? value : Number(value ?? 0));
const s = (value: unknown): string => (value == null ? "" : String(value));

/** Readable, stable store code. The master store owns the catalogue. */
export function storeCode(store: Pick<Store, "id" | "isMaster">): string {
  return store.isMaster ? "MASTER-STORE" : `STORE-${String(store.id).padStart(3, "0")}`;
}

/** Readable master product code. Derived from the immutable row id. */
export function productCode(id: number): string {
  return `ELB-PROD-${String(id).padStart(4, "0")}`;
}

/**
 * Readable code for one of a store's listings: the store code plus the listing id, so
 * `STORE-003` selling listing 42 is item `STORE-003-0042`. The listing id is zero-padded to
 * four digits and simply grows past them, which keeps older codes valid as a swap grows.
 */
export function storeItemCode(store: Pick<Store, "id" | "isMaster">, listingId: number): string {
  return `${storeCode(store)}-${String(listingId).padStart(4, "0")}`;
}

function mapStore(row: Row): Store {
  return {
    id: n(row.id),
    slug: s(row.slug),
    name: s(row.name),
    tagline: s(row.tagline),
    description: s(row.description),
    isMaster: n(row.is_master) === 1,
    ownerUserId: row.owner_user_id == null ? null : n(row.owner_user_id),
    status: s(row.status),
    themeColor: s(row.theme_color) || "#0b0b0c",
    currency: s(row.currency) || "USD",
    createdAt: s(row.created_at),
  };
}

export function listStores(): Store[] {
  const rows = db()
    .prepare("SELECT * FROM stores ORDER BY is_master DESC, id")
    .all() as Row[];
  return rows.map(mapStore);
}

export function getStoreById(id: number): Store | null {
  const row = db().prepare("SELECT * FROM stores WHERE id = ?").get(id) as Row | undefined;
  return row ? mapStore(row) : null;
}

export function getStoreBySlug(slug: string): Store | null {
  const row = db().prepare("SELECT * FROM stores WHERE slug = ?").get(slug) as Row | undefined;
  return row ? mapStore(row) : null;
}

export function getMasterStore(): Store {
  const row = db().prepare("SELECT * FROM stores WHERE is_master = 1").get() as Row | undefined;
  if (!row) throw new Error("The master store is missing. Run the database migration.");
  return mapStore(row);
}

/** How a store code looks once normalised: `STORE-003`. The master store's code never matches. */
const STORE_CODE_RE = /^store-(\d+)$/;

/** The store id a readable store code names, or null when the text is not a store code. */
export function parseStoreCode(code: string): number | null {
  const match = STORE_CODE_RE.exec(code.trim().toLowerCase());
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * Resolve a public shop address, which is either a store slug or a store code, matched
 * case-insensitively. Returns null for anything unknown — this never falls back to a default
 * shop, and the master store is only returned when it is genuinely addressed.
 */
export function getStoreByAddress(address: string): Store | null {
  const clean = address.trim().toLowerCase();
  if (!clean) return null;
  // Codes are checked before slugs: a code is this service's own canonical address, so it can
  // never be shadowed by a merchant-chosen slug that happens to look like one.
  const id = parseStoreCode(clean);
  if (id !== null) {
    const byCode = getStoreById(id);
    // Re-derive the code so a gap in the id sequence cannot alias another store's address.
    if (byCode && storeCode(byCode).toLowerCase() === clean) return byCode;
    return null;
  }
  return getStoreBySlug(clean);
}

/**
 * The shop a public storefront address names: a slug or store code, never the master store.
 *
 * The master store owns the catalogue and the internal cart, but it is not a public shop, so
 * nothing addressable by a shopper can resolve to it. Callers still have to refuse a suspended
 * store (`status !== "active"`); this only answers "is there such a shop at all".
 */
export function resolvePublicStore(address?: string | null): Store | null {
  const clean = typeof address === "string" ? address.trim() : "";
  if (!clean) return null;
  const found = getStoreByAddress(clean);
  return found && !found.isMaster ? found : null;
}

/**
 * The store a client explicitly named, for the cart and checkout routes, which internal code
 * (the assistant's in-process cart writes) calls with the platform store's own address.
 *
 * Unlike `resolveStore` this never guesses: a request that names nothing resolves to null, so a
 * public caller can never reach a default shop, and an unknown address stays unknown. A known
 * store is returned even when suspended, because the caller must answer that honestly rather
 * than serve another shop's data.
 */
export function resolveNamedStore(address?: string | null): Store | null {
  const clean = typeof address === "string" ? address.trim() : "";
  return clean ? getStoreByAddress(clean) : null;
}

/**
 * Resolve a store for internal use: the admin console and the assistant engine.
 *
 * A named store is always returned, even when suspended, so the caller can refuse it rather than
 * silently sell the master catalogue under a merchant's address. With no name at all this is the
 * platform catalogue owner (the master store), which is what the console and the assistant's
 * no-storefront mode operate on. Public HTTP routes must not use this: they resolve a real shop
 * through `resolvePublicStore` and answer 404 instead.
 */
export function resolveStore(slug?: string | null): Store {
  const clean = typeof slug === "string" ? slug.trim().toLowerCase() : "";
  if (clean) {
    const found = getStoreByAddress(clean);
    if (found) return found;
  }
  return getMasterStore();
}

/* ------------------------------- catalogue ------------------------------- */

function listingSelect(where: string): string {
  return `SELECT p.*, sp.name AS supplier_name, sl.id AS listing_id, sl.price_cents AS listing_price
    FROM store_listings sl
    JOIN products p ON p.id = sl.product_id
    LEFT JOIN suppliers sp ON sp.id = p.supplier_id
    WHERE ${where}`;
}

/** Overlay the merchant's retail price on a master product row. */
function mapListing(row: Row, variants: Product["variants"] = []): Product {
  const base = mapProduct(row, variants);
  const price = n(row.listing_price);
  return {
    ...base,
    price,
    // A merchant's sale price is their own; the master compare-at price is not theirs to show.
    compareAt: null,
  };
}

function sortClause(sort: ProductQuery["sort"]): string {
  if (sort === "price-asc") return "sl.price_cents ASC";
  if (sort === "price-desc") return "sl.price_cents DESC";
  if (sort === "rating") return "p.rating DESC, p.reviews_count DESC";
  if (sort === "newest") return "p.created_at DESC";
  return "p.reviews_count DESC, p.rating DESC";
}

export function listStoreProducts(storeId: number, query: ProductQuery = {}): Product[] {
  // The master store has no listing rows by design; it sells the catalogue itself.
  if (getStoreById(storeId)?.isMaster) return listProducts(query);
  const clauses = ["sl.store_id = ?", "sl.visible = 1", "p.status = 'active'", "(p.owner_store_id IS NULL OR p.owner_store_id = ?)"];
  const params: unknown[] = [storeId, storeId];
  if (query.channel === "merch") clauses.push("p.supplier_id IS NULL");
  if (query.channel === "dropshipping") clauses.push("p.supplier_id IS NOT NULL");
  if (query.channel === "merch") clauses.push("p.supplier_id IS NULL");
  if (query.channel === "dropshipping") clauses.push("p.supplier_id IS NOT NULL");
  if (query.category && query.category !== "All") {
    clauses.push("LOWER(p.category) = LOWER(?)");
    params.push(query.category);
  }
  const term = typeof query.search === "string" ? query.search.trim() : "";
  if (term) {
    clauses.push("(p.title LIKE ? OR p.subtitle LIKE ? OR p.description LIKE ? OR p.tags LIKE ?)");
    const like = `%${term}%`;
    params.push(like, like, like, like);
  }
  const limit = query.limit ? ` LIMIT ${Math.max(1, Math.floor(query.limit))}` : "";
  const sql = `${listingSelect(clauses.join(" AND "))} ORDER BY ${sortClause(query.sort)}${limit}`;
  const rows = db().prepare(sql).all(...params) as Row[];
  return rows.map((row) => mapListing(row));
}

export function getStoreProductBySlug(storeId: number, slug: string): Product | null {
  const row = db()
    .prepare(`${listingSelect("sl.store_id = ? AND sl.visible = 1 AND p.status = 'active' AND p.slug = ?")}`)
    .get(storeId, storeId, slug) as Row | undefined;
  if (!row) return null;
  const variants = db()
    .prepare("SELECT * FROM variants WHERE product_id = ? ORDER BY id")
    .all(n(row.id)) as Row[];
  return mapListing(row, variants.map((v) => mapVariant(v)));
}

export function getStoreCategories(storeId: number, channel?: "merch" | "dropshipping"): { name: string; count: number }[] {
  const rows = db()
    .prepare(
      `SELECT p.category AS name, COUNT(*) AS count
       FROM store_listings sl JOIN products p ON p.id = sl.product_id
       WHERE sl.store_id = ? AND sl.visible = 1 AND p.status = 'active'
         AND (p.owner_store_id IS NULL OR p.owner_store_id = ?)
         AND (? IS NULL OR (? = 'merch' AND p.supplier_id IS NULL) OR (? = 'dropshipping' AND p.supplier_id IS NOT NULL))
       GROUP BY p.category COLLATE NOCASE ORDER BY count DESC`,
    )
    .all(storeId, storeId, channel ?? null, channel ?? null, channel ?? null) as Row[];
  return rows.map((r) => ({ name: s(r.name), count: n(r.count) }));
}

/** The live listing for a product in a store, used to price a cart line. */
export function getListing(storeId: number, productId: number): StoreListing | null {
  const row = db()
    .prepare("SELECT * FROM store_listings WHERE store_id = ? AND product_id = ?")
    .get(storeId, productId) as Row | undefined;
  if (!row) return null;
  return {
    id: n(row.id),
    storeId: n(row.store_id),
    productId: n(row.product_id),
    price: n(row.price_cents),
    visible: n(row.visible) === 1,
    createdAt: s(row.created_at),
  };
}

export function listStoreListings(storeId: number): (StoreListing & { title: string; masterPrice: number })[] {
  const rows = db()
    .prepare(
      `SELECT sl.*, p.title, p.price_cents AS master_price
       FROM store_listings sl JOIN products p ON p.id = sl.product_id
       WHERE sl.store_id = ? ORDER BY sl.id`,
    )
    .all(storeId) as Row[];
  return rows.map(mapListingRow);
}

function mapListingRow(row: Row): StoreListing & { title: string; masterPrice: number } {
  return {
    id: n(row.id),
    storeId: n(row.store_id),
    productId: n(row.product_id),
    price: n(row.price_cents),
    visible: n(row.visible) === 1,
    createdAt: s(row.created_at),
    title: s(row.title),
    masterPrice: n(row.master_price),
  };
}

/** Every listing across every store, for the admin overview in one query. */
export function listAllListings(): (StoreListing & { title: string; masterPrice: number })[] {
  const rows = db()
    .prepare(
      `SELECT sl.*, p.title, p.price_cents AS master_price
       FROM store_listings sl JOIN products p ON p.id = sl.product_id
       ORDER BY sl.store_id ASC, p.title ASC`,
    )
    .all() as Row[];
  return rows.map(mapListingRow);
}

export function countStoreListings(storeId: number): number {
  const row = db()
    .prepare("SELECT COUNT(*) AS c FROM store_listings WHERE store_id = ?")
    .get(storeId) as Row;
  return n(row.c);
}

/** How many products a shop actually offers: visible listings of products still on sale. */
export function countListedProducts(storeId: number): number {
  const row = db()
    .prepare(
      `SELECT COUNT(*) AS c FROM store_listings sl JOIN products p ON p.id = sl.product_id
       WHERE sl.store_id = ? AND sl.visible = 1 AND p.status = 'active'`,
    )
    .get(storeId) as Row;
  return n(row.c);
}

/**
 * The public shop directory: every active shopfront with the number of products it lists,
 * ordered by name. The master store is the catalogue owner rather than a shop, so it is never
 * listed, and a suspended or pending shop is not publicly discoverable.
 */
export function listPublicStores(): (Store & { itemCount: number })[] {
  const rows = db()
    .prepare(
      `SELECT s.*, (
         SELECT COUNT(*) FROM store_listings sl JOIN products p ON p.id = sl.product_id
         WHERE sl.store_id = s.id AND sl.visible = 1 AND p.status = 'active'
       ) AS item_count
       FROM stores s
       WHERE s.is_master = 0 AND s.status = 'active'
       ORDER BY s.name COLLATE NOCASE, s.id`,
    )
    .all() as Row[];
  return rows.map((row) => ({ ...mapStore(row), itemCount: n(row.item_count) }));
}

/**
 * The product slug an item code points at inside one store, so a storefront can rewrite
 * `/STORE-003-0042` to the canonical product address.
 *
 * The code must belong to this store, the listing must still be visible and its product on sale;
 * anything else is null rather than a guess, which is what makes an unknown or foreign code a
 * 404 instead of a redirect into another shop.
 */
export function getItemCodeProductSlug(store: Store, itemCode: string): string | null {
  const prefix = `${storeCode(store).toLowerCase()}-`;
  const clean = itemCode.trim().toLowerCase();
  if (!clean.startsWith(prefix)) return null;
  const listingId = Number(clean.slice(prefix.length));
  if (!Number.isInteger(listingId) || listingId <= 0) return null;
  const row = db()
    .prepare(
      `SELECT p.slug FROM store_listings sl JOIN products p ON p.id = sl.product_id
       WHERE sl.id = ? AND sl.store_id = ? AND sl.visible = 1 AND p.status = 'active'`,
    )
    .get(listingId, store.id) as Row | undefined;
  return row ? s(row.slug) : null;
}

/**
 * Add a master product to a store as a listing. Never copies the product row and never
 * touches its stock, so the catalogue stays the single source of truth.
 */
export function createListing(input: {
  storeId: number;
  productId: number;
  price: number;
}): { ok: true; id: number } | { ok: false; error: string } {
  if (!Number.isInteger(input.price) || input.price <= 0) {
    return { ok: false, error: "Enter a retail price in cents above zero." };
  }
  const store = getStoreById(input.storeId);
  if (!store) return { ok: false, error: "That store does not exist." };
  if (store.isMaster) {
    return { ok: false, error: "The master store sells the catalogue directly; it needs no listings." };
  }
  const product = db().prepare("SELECT id, owner_store_id FROM products WHERE id = ?").get(input.productId) as
    | Row
    | undefined;
  if (!product || (product.owner_store_id != null && n(product.owner_store_id) !== store.id)) {
    return { ok: false, error: "That product is not available to this shop." };
  }
  const existing = getListing(input.storeId, input.productId);
  if (existing) return { ok: false, error: "That product is already in this store." };
  try {
    const info = db()
      .prepare("INSERT INTO store_listings (store_id, product_id, price_cents) VALUES (?, ?, ?)")
      .run(input.storeId, input.productId, input.price);
    return { ok: true, id: Number(info.lastInsertRowid) };
  } catch {
    // A concurrent request can win the unique constraint between the check and the insert.
    return { ok: false, error: "That product is already in this store." };
  }
}

export function setListingVisibility(listingId: number, visible: boolean): void {
  db().prepare("UPDATE store_listings SET visible = ?, updated_at = datetime('now') WHERE id = ?").run(
    visible ? 1 : 0,
    listingId,
  );
}

export function createStore(input: {
  slug: string;
  name: string;
  tagline?: string;
  ownerUserId?: number | null;
}): { ok: true; id: number } | { ok: false; error: string } {
  const slug = input.slug.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,48}$/.test(slug)) {
    return { ok: false, error: "Use lowercase letters, numbers and dashes for the store address." };
  }
  if (!input.name.trim()) return { ok: false, error: "Give the store a name." };
  // A slug that looks like a store code would shadow that code's canonical address.
  if (parseStoreCode(slug) !== null) return { ok: false, error: "That store address is reserved." };
  if (getStoreBySlug(slug)) return { ok: false, error: "That store address is taken." };
  try {
    const info = db()
      .prepare("INSERT INTO stores (slug, name, tagline, owner_user_id) VALUES (?, ?, ?, ?)")
      .run(slug, input.name.trim(), input.tagline?.trim() ?? "", input.ownerUserId ?? null);
    return { ok: true, id: Number(info.lastInsertRowid) };
  } catch {
    return { ok: false, error: "That store address is taken." };
  }
}
