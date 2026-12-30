/** Canonical SQL schema for DropShip OS. Idempotent, safe to run on every boot. */
export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  country TEXT NOT NULL,
  connector TEXT NOT NULL DEFAULT 'manual',
  lead_time_days INTEGER NOT NULL DEFAULT 7,
  reliability INTEGER NOT NULL DEFAULT 95,
  rating REAL NOT NULL DEFAULT 4.5,
  api_status TEXT NOT NULL DEFAULT 'simulated',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL,
  tags TEXT NOT NULL DEFAULT '[]',
  price_cents INTEGER NOT NULL,
  compare_at_cents INTEGER,
  cost_cents INTEGER NOT NULL,
  supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  owner_store_id INTEGER REFERENCES stores(id) ON DELETE CASCADE,
  supplier_sku TEXT NOT NULL DEFAULT '',
  inventory INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  rating REAL NOT NULL DEFAULT 4.7,
  reviews_count INTEGER NOT NULL DEFAULT 0,
  hero_image TEXT NOT NULL DEFAULT '',
  images TEXT NOT NULL DEFAULT '[]',
  features TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
CREATE INDEX IF NOT EXISTS idx_products_status ON products(status);
CREATE INDEX IF NOT EXISTS idx_products_owner_store ON products(owner_store_id);

CREATE TABLE IF NOT EXISTS variants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sku TEXT NOT NULL DEFAULT '',
  price_delta_cents INTEGER NOT NULL DEFAULT 0,
  inventory INTEGER NOT NULL DEFAULT 0,
  swatch TEXT NOT NULL DEFAULT '#111111'
);
CREATE INDEX IF NOT EXISTS idx_variants_product ON variants(product_id);

CREATE TABLE IF NOT EXISTS supplier_products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  external_id TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  image TEXT NOT NULL DEFAULT '',
  cost_cents INTEGER NOT NULL,
  msrp_cents INTEGER NOT NULL,
  inventory INTEGER NOT NULL DEFAULT 0,
  lead_days INTEGER NOT NULL DEFAULT 7,
  imported_product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  UNIQUE(supplier_id, external_id)
);

CREATE TABLE IF NOT EXISTS stores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  tagline TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  is_master INTEGER NOT NULL DEFAULT 0,
  owner_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'active',
  theme_color TEXT NOT NULL DEFAULT '#0b0b0c',
  currency TEXT NOT NULL DEFAULT 'USD',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_stores_owner ON stores(owner_user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_stores_one_master ON stores(is_master) WHERE is_master = 1;

-- A merchant's shop does not own products: it owns listings that point at a master
-- product. One product row, one stock record, many storefronts.
CREATE TABLE IF NOT EXISTS store_listings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  price_cents INTEGER NOT NULL,
  visible INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(store_id, product_id)
);
CREATE INDEX IF NOT EXISTS idx_store_listings_product ON store_listings(product_id);

CREATE TABLE IF NOT EXISTS carts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS cart_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cart_id INTEGER NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_id INTEGER REFERENCES variants(id) ON DELETE SET NULL,
  qty INTEGER NOT NULL DEFAULT 1,
  unit_price_cents INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_cart_items_cart ON cart_items(cart_id);

-- Server-side assistant state: one live conversation per (cart token, store). The client
-- only echoes the opaque id; the transcript, shown products and constraints live here so
-- a follow-up like "the second one" or "yes" resolves against what was actually said.
CREATE TABLE IF NOT EXISTS assistant_conversations (
  id TEXT PRIMARY KEY,
  cart_token TEXT REFERENCES carts(token) ON DELETE CASCADE,
  store_id INTEGER REFERENCES stores(id) ON DELETE SET NULL,
  transcript TEXT NOT NULL DEFAULT '[]',
  pending_kind TEXT,
  pending_payload TEXT,
  shown_ids TEXT NOT NULL DEFAULT '[]',
  rejected_ids TEXT NOT NULL DEFAULT '[]',
  constraints_json TEXT NOT NULL DEFAULT '{}',
  turn_count INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_assistant_conv_cart ON assistant_conversations(cart_token, updated_at);
CREATE INDEX IF NOT EXISTS idx_assistant_conv_expiry ON assistant_conversations(expires_at);
-- One live conversation per cart and store. A null cart token keys the conversation by id
-- alone, so the partial index deliberately excludes those rows.
--
-- This index is built on every boot, so a table that predates it can already hold two live rows
-- for the same (cart token, store). Building the index over those rows would throw inside the
-- schema exec, and that error rethrows out of the database open, failing every request. Only the
-- rows that break the pairing are touched, and only the newest row of each pair survives: that is
-- the row a new conversation for the cart would have left behind, because insertFresh deletes the
-- cart's previous conversation whenever one starts. Rows with a null store are skipped entirely:
-- SQLite treats nulls as distinct in the index below, so they never break the pairing and must
-- not be collapsed. Pairings that are already unique, every row with a null cart token and every
-- other statement in this file are left exactly as they are.
DELETE FROM assistant_conversations
  WHERE cart_token IS NOT NULL
    AND store_id IS NOT NULL
    AND rowid NOT IN (
      SELECT rowid FROM (
        SELECT rowid AS rowid,
               ROW_NUMBER() OVER (
                 PARTITION BY cart_token, store_id
                 ORDER BY expires_at DESC, updated_at DESC, created_at DESC, rowid DESC
               ) AS rn
          FROM assistant_conversations
         WHERE cart_token IS NOT NULL AND store_id IS NOT NULL
      )
      WHERE rn = 1
    );
CREATE UNIQUE INDEX IF NOT EXISTS idx_assistant_conv_live
  ON assistant_conversations(cart_token, store_id) WHERE cart_token IS NOT NULL;

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  payment_status TEXT NOT NULL DEFAULT 'paid',
  subtotal_cents INTEGER NOT NULL,
  shipping_cents INTEGER NOT NULL DEFAULT 0,
  discount_cents INTEGER NOT NULL DEFAULT 0,
  tax_cents INTEGER NOT NULL DEFAULT 0,
  total_cents INTEGER NOT NULL,
  cost_cents INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  shipping_address TEXT NOT NULL DEFAULT '{}',
  tracking_number TEXT,
  carrier TEXT,
  discount_code TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);
CREATE INDEX IF NOT EXISTS idx_orders_email ON orders(email);
CREATE INDEX IF NOT EXISTS idx_orders_email_lower ON orders(LOWER(email));

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  variant TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL DEFAULT '',
  qty INTEGER NOT NULL,
  unit_price_cents INTEGER NOT NULL,
  cost_cents INTEGER NOT NULL DEFAULT 0,
  fulfillment_status TEXT NOT NULL DEFAULT 'unfulfilled',
  supplier_order_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  country TEXT NOT NULL DEFAULT 'US',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS discounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL DEFAULT 'percent',
  value INTEGER NOT NULL,
  min_subtotal_cents INTEGER NOT NULL DEFAULT 0,
  max_uses INTEGER,
  uses INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  expires_at TEXT
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Admin-authored reference material for retrieval-augmented answers. The role column scopes an
-- entry to one assistant; 'both' shares it. Bodies are plain text, treated as quoted evidence.
CREATE TABLE IF NOT EXISTS ai_knowledge (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role TEXT NOT NULL DEFAULT 'both',
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  tags TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ai_knowledge_role ON ai_knowledge(role);

CREATE TABLE IF NOT EXISTS integrations (
  id TEXT PRIMARY KEY,
  values_json TEXT NOT NULL DEFAULT '{}',
  secrets_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'unverified',
  last_checked_at TEXT,
  last_error TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  message TEXT NOT NULL,
  meta TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_events_created ON events(created_at);

-- Self-serve merchants. A merchant account is deliberately not a users row: staff
-- sessions can never authenticate a merchant, and no console route reads a merchant's
-- private workspace. One account owns exactly one storefront.
CREATE TABLE IF NOT EXISTS merchant_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  store_id INTEGER NOT NULL UNIQUE REFERENCES stores(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS merchant_sessions (
  id TEXT PRIMARY KEY,
  merchant_id INTEGER NOT NULL REFERENCES merchant_accounts(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_merchant_sessions_merchant ON merchant_sessions(merchant_id);

-- A store may trade only once its one-off licence fee is paid. The row is created at
-- signup as unpaid; paying flips it and activates the storefront in one transaction.
CREATE TABLE IF NOT EXISTS store_licences (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id INTEGER NOT NULL UNIQUE REFERENCES stores(id) ON DELETE CASCADE,
  fee_cents INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'unpaid',
  reference TEXT NOT NULL DEFAULT '',
  paid_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Per-store commercial policy a merchant edits from their workshop: shipping, handling and
-- dropship automation. One row per store; a store with no row uses the platform defaults.
CREATE TABLE IF NOT EXISTS store_settings (
  store_id INTEGER PRIMARY KEY REFERENCES stores(id) ON DELETE CASCADE,
  flat_rate_cents INTEGER NOT NULL DEFAULT 695,
  free_shipping_threshold_cents INTEGER NOT NULL DEFAULT 7500,
  processing_days INTEGER NOT NULL DEFAULT 2,
  ships_from_country TEXT NOT NULL DEFAULT 'US',
  auto_fulfil INTEGER NOT NULL DEFAULT 0,
  auto_sync_stock INTEGER NOT NULL DEFAULT 0,
  support_email TEXT NOT NULL DEFAULT '',
  return_window_days INTEGER NOT NULL DEFAULT 30,
  updated_at TEXT
);

-- Merchant-authored discount codes. They live beside the platform-wide discounts table
-- rather than in it: a code belongs to exactly one shop and must never leak to another.
CREATE TABLE IF NOT EXISTS store_discounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'percent',
  value INTEGER NOT NULL,
  min_subtotal_cents INTEGER NOT NULL DEFAULT 0,
  max_uses INTEGER,
  uses INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(store_id, code)
);
CREATE INDEX IF NOT EXISTS idx_store_discounts_store ON store_discounts(store_id, active);

-- The storefront page a merchant builds in the studio: one validated JSON document per store.
-- A store with no row renders the default layout, so existing shops keep their shape.
CREATE TABLE IF NOT EXISTS store_layouts (
  store_id INTEGER PRIMARY KEY REFERENCES stores(id) ON DELETE CASCADE,
  layout TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Supplier API secrets. Only ciphertext is stored; the plaintext never touches this table.
-- last4 is the only fragment of the secret that may ever leave the server.
CREATE TABLE IF NOT EXISTS store_credentials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  label TEXT NOT NULL,
  secret_ciphertext TEXT NOT NULL,
  secret_iv TEXT NOT NULL,
  secret_tag TEXT NOT NULL,
  last4 TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(store_id, provider, label)
);
CREATE INDEX IF NOT EXISTS idx_store_credentials_store ON store_credentials(store_id);
`;
