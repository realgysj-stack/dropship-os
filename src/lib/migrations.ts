/**
 * Additive migrations for databases that already exist.
 *
 * The schema in schema.ts is replayed on every boot and only ever creates missing
 * tables, so a new column on an existing table would silently never appear. Every
 * change here must therefore be idempotent: guarded by a PRAGMA check, and safe to
 * run on a fresh database as well as a years-old one.
 */
import type Database from "better-sqlite3";

/** Master store slug. The one store whose catalogue is every product. */
export const MASTER_STORE_SLUG = "elberto-store";

function hasColumn(database: Database.Database, table: string, column: string): boolean {
  const rows = database.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return rows.some((row) => row.name === column);
}

function addColumn(database: Database.Database, table: string, column: string, definition: string) {
  if (hasColumn(database, table, column)) return;
  database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

export function migrate(database: Database.Database): void {
  // A cart belongs to the store it was started on; an order records the store that
  // generated the sale, plus a reference that is unique inside that store.
  addColumn(database, "carts", "store_id", "INTEGER REFERENCES stores(id) ON DELETE CASCADE");
  addColumn(database, "cart_items", "listing_id", "INTEGER REFERENCES store_listings(id) ON DELETE SET NULL");
  addColumn(database, "orders", "store_id", "INTEGER REFERENCES stores(id) ON DELETE SET NULL");
  addColumn(database, "orders", "store_ref", "TEXT");
  addColumn(database, "order_items", "store_id", "INTEGER REFERENCES stores(id) ON DELETE SET NULL");
  addColumn(database, "order_items", "listing_id", "INTEGER REFERENCES store_listings(id) ON DELETE SET NULL");
  addColumn(database, "order_items", "variant_id", "INTEGER REFERENCES variants(id) ON DELETE SET NULL");

  database.exec("CREATE INDEX IF NOT EXISTS idx_orders_store ON orders(store_id, created_at)");
  database.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_store_ref ON orders(store_ref)");

  // The master store must exist even on a database seeded before stores existed, so it
  // is created here rather than in seed(), which no-ops once products are present.
  database
    .prepare(
      `INSERT OR IGNORE INTO stores (slug, name, tagline, description, is_master, status)
       VALUES (?, ?, ?, ?, 1, 'active')`,
    )
    .run(
      MASTER_STORE_SLUG,
      "Elberto Store",
      "Wear the story.",
      "Small-run gear and wearables from the Elberto universe.",
    );

  // A database whose master row was taken by a merchant slug would otherwise boot into a
  // state where every request throws. Fail loudly here instead, once, at startup.
  const master = database.prepare("SELECT id FROM stores WHERE is_master = 1").get() as
    | { id: number }
    | undefined;
  if (!master) {
    // The platform's own row may already exist as a non-master store; claim it.
    const claimed = database.prepare("UPDATE stores SET is_master = 1 WHERE slug = ?").run(MASTER_STORE_SLUG);
    if (claimed.changes !== 1) {
      throw new Error(`No master store and no store at slug "${MASTER_STORE_SLUG}"; cannot continue.`);
    }
  }
  addColumn(database, "products", "owner_store_id", "INTEGER REFERENCES stores(id) ON DELETE CASCADE");
  database.exec("CREATE INDEX IF NOT EXISTS idx_products_owner_store ON products(owner_store_id)");

  const masterId = (
    database.prepare("SELECT id FROM stores WHERE is_master = 1").get() as { id: number }
  ).id;

  // Orders written before stores existed belong to the master store. This runs once: an
  // unconditional backfill would move a merchant's revenue to the master store after that
  // merchant was deleted (orders.store_id is ON DELETE SET NULL).
  const backfilled = database.prepare("SELECT 1 FROM settings WHERE key = 'orders_store_backfill'").get();
  if (!backfilled) {
    database.prepare("UPDATE orders SET store_id = ? WHERE store_id IS NULL").run(masterId);
    database
      .prepare("UPDATE orders SET store_ref = 'MASTER-STORE-' || printf('%06d', id) WHERE store_ref IS NULL")
      .run();
    database.prepare("UPDATE order_items SET store_id = ? WHERE store_id IS NULL").run(masterId);
    database
      .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('orders_store_backfill', '1')")
      .run();
  }

  // Existing products belong to the master catalogue by definition. No listing rows are
  // created for the master store: it reads products directly, so prices cannot drift.

  // Indexes that depend on columns this migration adds, so they can only be created here.
  database.exec(`
    CREATE INDEX IF NOT EXISTS idx_cart_items_listing ON cart_items(listing_id);
    CREATE INDEX IF NOT EXISTS idx_orders_store_created ON orders(store_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_order_items_product ON order_items(product_id);
  `);

}

/**
 * Demo merchant storefronts, so a fresh install and every existing database show the
 * distribution model. Must run after seed() has created the catalogue, runs once
 * (guarded by a settings marker), and only lists products that actually exist.
 */
export function seedDemoStores(database: Database.Database): void {
  const seeded = database.prepare("SELECT 1 FROM settings WHERE key = 'demo_stores_seeded'").get();
  if (seeded) return;
  if (!database.prepare("SELECT 1 FROM products LIMIT 1").get()) return;

  const demos = [
    {
      slug: "northline-supply",
      name: "Northline Supply",
      tagline: "Field gear, chosen slowly.",
      markup: 1.25,
      products: ["trail-hydration-bottle", "nomad-weekender-bag", "terra-ceramic-diffuser"],
    },
    {
      slug: "harbor-pine",
      name: "Harbor & Pine",
      tagline: "Things worth keeping.",
      markup: 1.4,
      products: ["trail-hydration-bottle", "flux-resistance-bands", "silk-sleep-mask"],
    },
  ];

  const insertStore = database.prepare(
    "INSERT OR IGNORE INTO stores (slug, name, tagline, is_master) VALUES (?, ?, ?, 0)",
  );
  const insertListing = database.prepare(
    `INSERT OR IGNORE INTO store_listings (store_id, product_id, price_cents)
     SELECT ?, p.id, ? FROM products p WHERE p.slug = ?`,
  );

  for (const demo of demos) {
    insertStore.run(demo.slug, demo.name, demo.tagline);
    const store = database.prepare("SELECT id FROM stores WHERE slug = ?").get(demo.slug) as
      | { id: number }
      | undefined;
    if (!store) continue;
    for (const slug of demo.products) {
      const product = database.prepare("SELECT price_cents FROM products WHERE slug = ?").get(slug) as
        | { price_cents: number }
        | undefined;
      if (!product) continue;
      insertListing.run(store.id, Math.round(product.price_cents * demo.markup), slug);
    }
  }

  database.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('demo_stores_seeded', '1')").run();
}
