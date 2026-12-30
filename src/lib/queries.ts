import { db } from "./db";
import type {
  CartLine,
  OrderDetail,
  OrderItem,
  OrderStatus,
  OrderSummary,
  Product,
  Variant,
} from "./types";

type Row = Record<string, unknown>;

const s = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));
const n = (v: unknown): number => (typeof v === "number" ? v : Number(v) || 0);

function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string") return fallback;
  try {
    const parsed = JSON.parse(value);
    return (parsed ?? fallback) as T;
  } catch (error) {
    // The raw value can hold a customer's name, street or postcode; log only its shape.
    console.error("Stored JSON could not be parsed", { length: value.length, error });
    return fallback;
  }
}

/** searchParams can arrive as an array when a query key is repeated; keep only the first string. */
export function firstParam(value: unknown): string | undefined {
  if (Array.isArray(value)) return typeof value[0] === "string" ? value[0] : undefined;
  return typeof value === "string" ? value : undefined;
}

export function mapVariant(row: Row): Variant {
  return {
    id: n(row.id),
    name: s(row.name),
    sku: s(row.sku),
    priceDelta: n(row.price_delta_cents),
    inventory: n(row.inventory),
    swatch: s(row.swatch) || "#111111",
  };
}

export function mapProduct(row: Row, variants: Variant[] = []): Product {
  return {
    id: n(row.id),
    slug: s(row.slug),
    title: s(row.title),
    subtitle: s(row.subtitle),
    description: s(row.description),
    category: s(row.category),
    tags: parseJson<string[]>(row.tags, []),
    price: n(row.price_cents),
    compareAt: row.compare_at_cents == null ? null : n(row.compare_at_cents),
    cost: n(row.cost_cents),
    supplierId: row.supplier_id == null ? null : n(row.supplier_id),
    ownerStoreId: row.owner_store_id == null ? null : n(row.owner_store_id),
    supplierName: row.supplier_name == null ? null : s(row.supplier_name),
    supplierSku: s(row.supplier_sku),
    inventory: n(row.inventory),
    status: s(row.status),
    rating: n(row.rating),
    reviews: n(row.reviews_count),
    hero: s(row.hero_image),
    images: parseJson<string[]>(row.images, []),
    features: parseJson<string[]>(row.features, []),
    variants,
    createdAt: s(row.created_at),
  };
}

export const PRODUCT_SELECT = `SELECT p.*, sp.name AS supplier_name FROM products p
  LEFT JOIN suppliers sp ON sp.id = p.supplier_id`;

export type ProductQuery = {
  category?: string;
  search?: string;
  sort?: "featured" | "price-asc" | "price-desc" | "rating" | "newest";
  limit?: number;
  includeDraft?: boolean;
  channel?: "merch" | "dropshipping";
};

export function listProducts(query: ProductQuery = {}): Product[] {
  const clauses: string[] = [];
  const params: unknown[] = [];
  clauses.push("p.owner_store_id IS NULL");
  if (query.channel === "merch") clauses.push("p.supplier_id IS NULL");
  if (query.channel === "dropshipping") clauses.push("p.supplier_id IS NOT NULL");
  if (!query.includeDraft) clauses.push("p.status = 'active'");
  if (query.category && query.category !== "All") {
    clauses.push("LOWER(p.category) = LOWER(?)");
    params.push(query.category);
  }
  const searchTerm = typeof query.search === "string" ? query.search.trim() : "";
  if (searchTerm) {
    clauses.push("(p.title LIKE ? OR p.subtitle LIKE ? OR p.description LIKE ? OR p.tags LIKE ?)");
    const term = `%${searchTerm}%`;
    params.push(term, term, term, term);
  }
  const order =
    query.sort === "price-asc"
      ? "p.price_cents ASC"
      : query.sort === "price-desc"
        ? "p.price_cents DESC"
        : query.sort === "rating"
          ? "p.rating DESC, p.reviews_count DESC"
          : query.sort === "newest"
            ? "p.created_at DESC"
            : "p.reviews_count DESC, p.rating DESC";
  const limit = query.limit ? ` LIMIT ${Math.max(1, Math.floor(query.limit))}` : "";
  const sql = `${PRODUCT_SELECT}${clauses.length ? ` WHERE ${clauses.join(" AND ")}` : ""} ORDER BY ${order}${limit}`;
  const rows = db().prepare(sql).all(...params) as Row[];
  return rows.map((row) => mapProduct(row));
}

export function getProductBySlug(slug: string): Product | null {
  const row = db().prepare(`${PRODUCT_SELECT} WHERE p.owner_store_id IS NULL AND p.slug = ?`).get(slug) as Row | undefined;
  if (!row) return null;
  const variants = db()
    .prepare("SELECT * FROM variants WHERE product_id = ? ORDER BY id")
    .all(n(row.id)) as Row[];
  return mapProduct(row, variants.map(mapVariant));
}

export function getCategories(): { name: string; count: number }[] {
  const rows = db()
    .prepare(
      "SELECT category AS name, COUNT(*) AS count FROM products WHERE status = 'active' GROUP BY category ORDER BY count DESC",
    )
    .all() as Row[];
  return rows.map((r) => ({ name: s(r.name), count: n(r.count) }));
}

export function getRelatedProducts(product: Product, limit = 4): Product[] {
  const rows = db()
    .prepare(
      `${PRODUCT_SELECT} WHERE p.owner_store_id IS NULL AND p.status = 'active' AND p.id != ? ORDER BY (p.category = ?) DESC, p.rating DESC LIMIT ?`,
    )
    .all(product.id, product.category, limit) as Row[];
  return rows.map((row) => mapProduct(row));
}

/* ------------------------------- cart ---------------------------------- */

export function getCartLines(cartId: number): CartLine[] {
  const rows = db()
    .prepare(
      `SELECT ci.id, ci.product_id, ci.variant_id, ci.qty, ci.unit_price_cents,
              p.slug, p.title, p.hero_image, p.inventory,
              v.name AS variant_name, v.inventory AS variant_inventory
       FROM cart_items ci
       JOIN products p ON p.id = ci.product_id
       LEFT JOIN variants v ON v.id = ci.variant_id
       WHERE ci.cart_id = ? ORDER BY ci.id`,
    )
    .all(cartId) as Row[];
  return rows.map((r) => ({
    id: n(r.id),
    productId: n(r.product_id),
    slug: s(r.slug),
    title: s(r.title),
    variantId: r.variant_id == null ? null : n(r.variant_id),
    variantName: s(r.variant_name),
    image: s(r.hero_image),
    qty: n(r.qty),
    unitPrice: n(r.unit_price_cents),
    inventory:
      r.variant_inventory == null ? n(r.inventory) : Math.min(n(r.inventory), n(r.variant_inventory)),
  }));
}

export function cartCount(cartId: number): number {
  const row = db().prepare("SELECT COALESCE(SUM(qty), 0) AS n FROM cart_items WHERE cart_id = ?").get(cartId) as Row;
  return n(row?.n);
}

/* ------------------------------- orders -------------------------------- */

function mapOrderSummary(row: Row): OrderSummary {
  return {
    id: n(row.id),
    number: s(row.number),
    email: s(row.email),
    customerName: s(row.customer_name),
    status: s(row.status) as OrderStatus,
    paymentStatus: s(row.payment_status),
    total: n(row.total_cents),
    itemCount: n(row.item_count),
    createdAt: s(row.created_at),
    trackingNumber: row.tracking_number == null ? null : s(row.tracking_number),
    carrier: row.carrier == null ? null : s(row.carrier),
  };
}

export function listOrders(opts: { status?: string; search?: string; limit?: number; email?: string } = {}): OrderSummary[] {
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (opts.status && opts.status !== "all") {
    clauses.push("o.status = ?");
    params.push(opts.status);
  }
  if (typeof opts.email === "string" && opts.email) {
    clauses.push("LOWER(o.email) = LOWER(?)");
    params.push(opts.email);
  }
  if (opts.search?.trim()) {
    clauses.push("(o.number LIKE ? OR o.email LIKE ? OR o.customer_name LIKE ?)");
    const term = `%${opts.search.trim()}%`;
    params.push(term, term, term);
  }
  const limit = Math.min(500, Math.max(1, opts.limit ?? 100));
  const rows = db()
    .prepare(
      `SELECT o.*, (SELECT COALESCE(SUM(qty),0) FROM order_items WHERE order_id = o.id) AS item_count
       FROM orders o ${clauses.length ? `WHERE ${clauses.join(" AND ")}` : ""}
       ORDER BY o.created_at DESC LIMIT ${limit}`,
    )
    .all(...params) as Row[];
  return rows.map(mapOrderSummary);
}

export function getOrderByNumber(number: string, email?: string): OrderDetail | null {
  const params: unknown[] = [number];
  let sql = "SELECT o.*, 0 AS item_count FROM orders o WHERE o.number = ?";
  if (typeof email === "string" && email) {
    sql += " AND LOWER(o.email) = LOWER(?)";
    params.push(email);
  }
  const row = db().prepare(sql).get(...params) as Row | undefined;
  if (!row) return null;
  return hydrateOrder(row);
}

/**
 * Whether an order belongs to a store. Rows with no store predate store ownership; the
 * migration backfills them to the master store, so they count as the master store's here.
 * Any unreadable ownership row answers false: a lookup failure must never widen access.
 */
export function orderBelongsToStore(orderId: number, storeId: number): boolean {
  try {
    const row = db().prepare("SELECT store_id FROM orders WHERE id = ?").get(orderId) as
      | { store_id: number | null }
      | undefined;
    if (!row) return false;
    if (row.store_id == null) {
      const master = db().prepare("SELECT id FROM stores WHERE is_master = 1").get() as { id?: number } | undefined;
      return master?.id != null && Number(master.id) === storeId;
    }
    return Number(row.store_id) === storeId;
  } catch {
    return false;
  }
}

export function getOrderById(id: number): OrderDetail | null {
  const row = db().prepare("SELECT o.*, 0 AS item_count FROM orders o WHERE o.id = ?").get(id) as Row | undefined;
  if (!row) return null;
  return hydrateOrder(row);
}

function hydrateOrder(row: Row): OrderDetail {
  const id = n(row.id);
  const items = db()
    .prepare(
      `SELECT oi.*, p.slug, sp.name AS supplier_name FROM order_items oi
       LEFT JOIN products p ON p.id = oi.product_id
       LEFT JOIN suppliers sp ON sp.id = oi.supplier_id
       WHERE oi.order_id = ? ORDER BY oi.id`,
    )
    .all(id) as Row[];
  const mapped: OrderItem[] = items.map((r) => ({
    id: n(r.id),
    productId: r.product_id == null ? null : n(r.product_id),
    slug: r.slug == null ? null : s(r.slug),
    title: s(r.title),
    variant: s(r.variant),
    image: s(r.image),
    qty: n(r.qty),
    unitPrice: n(r.unit_price_cents),
    cost: n(r.cost_cents),
    fulfillmentStatus: s(r.fulfillment_status),
    supplierName: r.supplier_name == null ? null : s(r.supplier_name),
    supplierOrderId: r.supplier_order_id == null ? null : s(r.supplier_order_id),
  }));
  return {
    ...mapOrderSummary(row),
    itemCount: mapped.reduce((sum, i) => sum + i.qty, 0),
    subtotal: n(row.subtotal_cents),
    shipping: n(row.shipping_cents),
    discount: n(row.discount_cents),
    tax: n(row.tax_cents),
    cost: n(row.cost_cents),
    discountCode: row.discount_code == null ? null : s(row.discount_code),
    notes: s(row.notes),
    address: parseJson<OrderDetail["address"]>(row.shipping_address, {}),
    items: mapped,
  };
}

/* ------------------------------ dashboard ------------------------------ */

export type DashboardData = {
  revenue: number;
  revenuePrev: number;
  orders: number;
  ordersPrev: number;
  aov: number;
  aovPrev: number;
  profit: number;
  margin: number;
  units: number;
  fulfilmentRate: number;
  series: { date: string; revenue: number; orders: number }[];
  topProducts: { id: number; title: string; image: string; units: number; revenue: number }[];
  statusBreakdown: { status: string; count: number }[];
  recentOrders: OrderSummary[];
  lowStock: { id: number; title: string; slug: string; inventory: number }[];
  lowStockThreshold: number;
  supplierLoad: { name: string; orders: number; revenue: number; rating: number; country: string }[];
  events: { id: number; type: string; message: string; createdAt: string }[];
};

export function getDashboard(): DashboardData {
  const database = db();
  const agg = (from: number, to: number) => {
    const row = database
      .prepare(
        `SELECT COALESCE(SUM(subtotal_cents - discount_cents),0) AS revenue, COALESCE(SUM(cost_cents),0) AS cost,
                COUNT(*) AS orders, COALESCE(SUM(CASE WHEN status != 'cancelled' THEN 1 ELSE 0 END),0) AS valid
         FROM orders WHERE status != 'cancelled'
           AND created_at >= datetime('now', ?) AND created_at < datetime('now', ?)`,
      )
      .get(`-${from} days`, `-${to} days`) as Row;
    const revenue = n(row.revenue);
    const orders = n(row.valid);
    return { revenue, cost: n(row.cost), orders, aov: orders ? Math.round(revenue / orders) : 0 };
  };

  const current = agg(30, 0);
  const previous = agg(60, 30);

  const seriesRows = database
    .prepare(
      `SELECT date(created_at) AS d, COALESCE(SUM(subtotal_cents - discount_cents),0) AS revenue, COUNT(*) AS orders
       FROM orders WHERE status != 'cancelled' AND created_at >= datetime('now','-29 days') AND created_at < datetime('now')
       GROUP BY date(created_at) ORDER BY d`,
    )
    .all() as Row[];
  const byDate = new Map(seriesRows.map((r) => [s(r.d), { revenue: n(r.revenue), orders: n(r.orders) }]));
  const series: DashboardData["series"] = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    const hit = byDate.get(d);
    series.push({ date: d, revenue: hit?.revenue ?? 0, orders: hit?.orders ?? 0 });
  }

  const topProducts = (
    database
      .prepare(
        `SELECT p.id, p.title, p.hero_image, SUM(oi.qty) AS units, SUM(oi.qty * oi.unit_price_cents) AS revenue
         FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id
         WHERE o.status != 'cancelled' AND o.created_at >= datetime('now','-30 days')
         GROUP BY p.id ORDER BY revenue DESC LIMIT 5`,
      )
      .all() as Row[]
  ).map((r) => ({ id: n(r.id), title: s(r.title), image: s(r.hero_image), units: n(r.units), revenue: n(r.revenue) }));

  const statusBreakdown = (
    database.prepare("SELECT status, COUNT(*) AS count FROM orders GROUP BY status ORDER BY count DESC").all() as Row[]
  ).map((r) => ({ status: s(r.status), count: n(r.count) }));

  const lowStockThreshold = Number(getSettings().lowStockThreshold) || 25;
  const lowStock = (
    database
      .prepare(
        "SELECT id, title, slug, inventory FROM products WHERE status = 'active' AND inventory < ? ORDER BY inventory ASC LIMIT 5",
      )
      .all(lowStockThreshold) as Row[]
  ).map((r) => ({ id: n(r.id), title: s(r.title), slug: s(r.slug), inventory: n(r.inventory) }));

  const supplierLoad = (
    database
      .prepare(
        `SELECT sp.name, sp.rating, sp.country, COUNT(DISTINCT oi.order_id) AS orders,
                COALESCE(SUM(oi.qty * oi.unit_price_cents),0) AS revenue
         FROM suppliers sp
         LEFT JOIN order_items oi ON oi.supplier_id = sp.id
         LEFT JOIN orders o ON o.id = oi.order_id
         GROUP BY sp.id ORDER BY revenue DESC`,
      )
      .all() as Row[]
  ).map((r) => ({ name: s(r.name), orders: n(r.orders), revenue: n(r.revenue), rating: n(r.rating), country: s(r.country) }));

  const events = (
    database.prepare("SELECT id, type, message, created_at FROM events ORDER BY created_at DESC LIMIT 6").all() as Row[]
  ).map((r) => ({ id: n(r.id), type: s(r.type), message: s(r.message), createdAt: s(r.created_at) }));

  const fulfilled = database
    .prepare(
      `SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN fulfillment_status IN ('shipped','delivered') THEN 1 ELSE 0 END),0) AS done
       FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.status != 'cancelled'`,
    )
    .get() as Row;
  const unitsRow = database
    .prepare(
      `SELECT COALESCE(SUM(oi.qty),0) AS units FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.status != 'cancelled' AND o.created_at >= datetime('now','-30 days')`,
    )
    .get() as Row;

  return {
    lowStockThreshold,
    revenue: current.revenue,
    revenuePrev: previous.revenue,
    orders: current.orders,
    ordersPrev: previous.orders,
    aov: current.aov,
    aovPrev: previous.aov,
    profit: current.revenue - current.cost,
    margin: current.revenue ? ((current.revenue - current.cost) / current.revenue) * 100 : 0,
    units: n(unitsRow.units),
    fulfilmentRate: n(fulfilled.total) ? (n(fulfilled.done) / n(fulfilled.total)) * 100 : 0,
    series,
    topProducts,
    statusBreakdown,
    recentOrders: listOrders({ limit: 6 }),
    lowStock,
    supplierLoad,
    events,
  };
}

/* ------------------------------ admin lists ---------------------------- */

export function adminProducts(search?: string): (Product & { unitsSold: number })[] {
  const term = typeof search === "string" ? search.trim() : "";
  const rows = db()
    .prepare(`${PRODUCT_SELECT} ${term ? "WHERE p.title LIKE ?" : ""} ORDER BY p.updated_at DESC`)
    .all(...(term ? [`%${term}%`] : [])) as Row[];
  const sold = db()
    .prepare(
      `SELECT oi.product_id, SUM(oi.qty) AS units
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.status != 'cancelled' GROUP BY oi.product_id`,
    )
    .all() as Row[];
  const soldMap = new Map(sold.map((r) => [n(r.product_id), n(r.units)]));
  return rows.map((row) => ({ ...mapProduct(row), unitsSold: soldMap.get(n(row.id)) ?? 0 }));
}

export function listCustomers(search?: string): {
  id: number;
  name: string;
  email: string;
  country: string;
  orders: number;
  spent: number;
  lastOrder: string | null;
}[] {
  const rows = db()
    .prepare(
      `SELECT c.id, c.name, c.email, c.country,
              COUNT(o.id) AS orders, COALESCE(SUM(o.total_cents),0) AS spent, MAX(o.created_at) AS last_order
       FROM customers c LEFT JOIN orders o ON LOWER(o.email) = LOWER(c.email) AND o.status != 'cancelled'
       ${search?.trim() ? "WHERE c.name LIKE ? OR c.email LIKE ?" : ""}
       GROUP BY c.id ORDER BY spent DESC`,
    )
    .all(...(search?.trim() ? [`%${search.trim()}%`, `%${search.trim()}%`] : [])) as Row[];
  return rows.map((r) => ({
    id: n(r.id),
    name: s(r.name),
    email: s(r.email),
    country: s(r.country),
    orders: n(r.orders),
    spent: n(r.spent),
    lastOrder: r.last_order == null ? null : s(r.last_order),
  }));
}

export function listSuppliers(): {
  id: number;
  name: string;
  country: string;
  connector: string;
  leadTime: number;
  reliability: number;
  rating: number;
  apiStatus: string;
  products: number;
  revenue: number;
}[] {
  const rows = db()
    .prepare(
      `SELECT sp.*,
              (SELECT COUNT(*) FROM products p WHERE p.supplier_id = sp.id) AS products,
              (SELECT COALESCE(SUM(oi.qty * oi.unit_price_cents),0) FROM order_items oi
                 JOIN orders o ON o.id = oi.order_id
                 WHERE oi.supplier_id = sp.id AND o.status != 'cancelled') AS revenue
       FROM suppliers sp ORDER BY revenue DESC`,
    )
    .all() as Row[];
  return rows.map((r) => ({
    id: n(r.id),
    name: s(r.name),
    country: s(r.country),
    connector: s(r.connector),
    leadTime: n(r.lead_time_days),
    reliability: n(r.reliability),
    rating: n(r.rating),
    apiStatus: s(r.api_status),
    products: n(r.products),
    revenue: n(r.revenue),
  }));
}

export function supplierFeed(): {
  id: number;
  supplierId: number;
  supplierName: string;
  externalId: string;
  title: string;
  category: string;
  image: string;
  cost: number;
  msrp: number;
  inventory: number;
  importedProductId: number | null;
}[] {
  const rows = db()
    .prepare(
      `SELECT sfeed.*, sp.name AS supplier_name FROM supplier_products sfeed
       JOIN suppliers sp ON sp.id = sfeed.supplier_id ORDER BY sfeed.id`,
    )
    .all() as Row[];
  return rows.map((r) => ({
    id: n(r.id),
    supplierId: n(r.supplier_id),
    supplierName: s(r.supplier_name),
    externalId: s(r.external_id),
    title: s(r.title),
    category: s(r.category),
    image: s(r.image),
    cost: n(r.cost_cents),
    msrp: n(r.msrp_cents),
    inventory: n(r.inventory),
    importedProductId: r.imported_product_id == null ? null : n(r.imported_product_id),
  }));
}

export function listDiscounts(): {
  id: number;
  code: string;
  type: string;
  value: number;
  minSubtotal: number;
  maxUses: number | null;
  uses: number;
  active: boolean;
  expiresAt: string | null;
}[] {
  const rows = db().prepare("SELECT * FROM discounts ORDER BY active DESC, uses DESC").all() as Row[];
  return rows.map((r) => ({
    id: n(r.id),
    code: s(r.code),
    type: s(r.type),
    value: n(r.value),
    minSubtotal: n(r.min_subtotal_cents),
    maxUses: r.max_uses == null ? null : n(r.max_uses),
    uses: n(r.uses),
    active: n(r.active) === 1,
    expiresAt: r.expires_at == null ? null : s(r.expires_at),
  }));
}

export type StoreSettings = {
  storeName: string;
  supportEmail: string;
  currency: string;
  defaultMarkup: number;
  freeShippingThreshold: number;
  lowStockThreshold: number;
  autoFulfill: boolean;
  autoRouteSuppliers: boolean;
  taxRate: number;
};

const DEFAULT_SETTINGS: StoreSettings = {
  storeName: "Elberto Store",
  supportEmail: "support@elbertostore.com",
  currency: "USD",
  defaultMarkup: 2.6,
  freeShippingThreshold: 7500,
  lowStockThreshold: 25,
  autoFulfill: true,
  autoRouteSuppliers: true,
  taxRate: 8,
};

export function getSettings(): StoreSettings {
  const row = db().prepare("SELECT value FROM settings WHERE key = 'store'").get() as Row | undefined;
  if (!row) return DEFAULT_SETTINGS;
  return { ...DEFAULT_SETTINGS, ...parseJson<Partial<StoreSettings>>(row.value, {}) };
}

export function setSettings(patch: Partial<StoreSettings>) {
  const next = { ...getSettings(), ...patch };
  db().prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('store', ?)").run(JSON.stringify(next));
  return next;
}

/** Stored as JSON under the `setup-progress` settings key: { completed: string[] }. */
const SETUP_PROGRESS_KEY = "setup-progress";

export function getSetupProgress(): string[] {
  const row = db().prepare("SELECT value FROM settings WHERE key = ?").get(SETUP_PROGRESS_KEY) as Row | undefined;
  if (!row) return [];
  const parsed = parseJson<{ completed?: unknown }>(row.value, {});
  if (!Array.isArray(parsed.completed)) return [];
  const seen = new Set<string>();
  for (const item of parsed.completed) {
    if (typeof item === "string" && item.length > 0 && item.length <= 120) seen.add(item);
  }
  return [...seen];
}

/** Marks one checklist step done or not done. Returns the full completed list after the write. */
export function setSetupStepCompleted(stepId: string, done: boolean): string[] {
  const key = stepId.trim();
  if (!key || key.length > 120) throw new Error("Invalid setup step id.");
  const current = new Set(getSetupProgress());
  if (done) current.add(key);
  else current.delete(key);
  const completed = [...current].sort();
  db().prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").run(
    SETUP_PROGRESS_KEY,
    JSON.stringify({ completed }),
  );
  return completed;
}

/** Revenue, cost, profit and margin for the last N days — cheap enough for dashboards. */
export function getWindowSummary(days = 30) {
  const row = db()
    .prepare(
      `SELECT COALESCE(SUM(subtotal_cents - discount_cents),0) AS revenue, COALESCE(SUM(cost_cents),0) AS cost
       FROM orders WHERE status != 'cancelled' AND created_at >= datetime('now', ?) AND created_at < datetime('now')`,
    )
    .get(`-${days} days`) as Row;
  const revenue = n(row.revenue);
  const cost = n(row.cost);
  const profit = revenue - cost;
  return { revenue, cost, profit, margin: revenue ? (profit / revenue) * 100 : 0 };
}

export function getAnalytics() {
  const database = db();
  const months = database
    .prepare(
      `SELECT strftime('%Y-%m', created_at) AS month, COALESCE(SUM(subtotal_cents - discount_cents),0) AS revenue,
              COALESCE(SUM(cost_cents),0) AS cost, COUNT(*) AS orders
       FROM orders WHERE status != 'cancelled' GROUP BY month ORDER BY month`,
    )
    .all() as Row[];
  const byCategory = database
    .prepare(
      `SELECT p.category, COALESCE(SUM(oi.qty * oi.unit_price_cents),0) AS revenue, COALESCE(SUM(oi.qty),0) AS units
       FROM order_items oi JOIN products p ON p.id = oi.product_id JOIN orders o ON o.id = oi.order_id
       WHERE o.status != 'cancelled' GROUP BY p.category ORDER BY revenue DESC`,
    )
    .all() as Row[];
  const byCountry = database
    .prepare(
      `SELECT json_extract(shipping_address, '$.country') AS country, COUNT(*) AS orders
       FROM orders WHERE status != 'cancelled' GROUP BY country ORDER BY orders DESC LIMIT 8`,
    )
    .all() as Row[];
  return {
    months: months.map((r) => ({
      month: s(r.month),
      revenue: n(r.revenue),
      cost: n(r.cost),
      orders: n(r.orders),
      profit: n(r.revenue) - n(r.cost),
    })),
    byCategory: byCategory.map((r) => ({ category: s(r.category), revenue: n(r.revenue), units: n(r.units) })),
    byCountry: byCountry.map((r) => ({ country: s(r.country) || "Unknown", orders: n(r.orders) })),
  };
}
