"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { db, transaction } from "@/lib/db";
import { login, logout, requireUser } from "@/lib/auth";
import { callerFromHeaders } from "@/lib/request";
import { getSettings, setSettings } from "@/lib/queries";
import { slugify } from "@/lib/format";

export type FormState = { error?: string; success?: string; fieldErrors?: Record<string, string> };

const ORDER_STATUSES = ["pending", "processing", "shipped", "delivered", "cancelled"] as const;
const PRODUCT_STATUSES = ["active", "draft", "archived"] as const;

function event(type: string, message: string, meta: Record<string, unknown> = {}) {
  db().prepare("INSERT INTO events (type, message, meta) VALUES (?, ?, ?)").run(type, message, JSON.stringify(meta));
}

export async function loginAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  const result = await login(email, password, callerFromHeaders(await headers()));
  if (!result.ok) return { error: result.error ?? "Sign in failed." };
  redirect("/admin");
}

export async function logoutAction() {
  await logout();
  redirect("/login");
}

/** Allowed forward transitions. Cancelled is terminal so stock is never restored twice. */
const TRANSITIONS: Record<string, readonly string[]> = {
  pending: ["processing", "cancelled"],
  processing: ["shipped", "delivered", "cancelled"],
  shipped: ["delivered", "cancelled"],
  delivered: ["cancelled"],
  cancelled: [],
};

export async function updateOrderStatusAction(formData: FormData) {
  await requireUser();
  const id = Number(formData.get("orderId"));
  const status = String(formData.get("status") ?? "");
  if (!Number.isInteger(id) || !ORDER_STATUSES.includes(status as (typeof ORDER_STATUSES)[number])) {
    redirect("/admin/orders?error=invalid-status");
  }
  const order = db().prepare("SELECT number, status FROM orders WHERE id = ?").get(id) as
    | { number: string; status: string }
    | undefined;
  if (!order) redirect("/admin/orders");
  const allowed = TRANSITIONS[order.status] ?? [];
  if (!allowed.includes(status)) redirect(`/admin/orders/${id}?error=invalid-transition`);

  transaction((database) => {
    database.prepare("UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, id);
    const fulfilment = status === "cancelled" ? "cancelled" : status === "delivered" ? "delivered" : status === "shipped" ? "shipped" : "unfulfilled";
    database.prepare("UPDATE order_items SET fulfillment_status = ? WHERE order_id = ?").run(fulfilment, id);
    if (status === "cancelled") {
      database.prepare("UPDATE orders SET payment_status = 'refunded' WHERE id = ?").run(id);
      // A cancelled sale must not consume a limited-use discount code.
      const used = database.prepare("SELECT discount_code FROM orders WHERE id = ?").get(id) as
        | { discount_code: string | null }
        | undefined;
      if (used?.discount_code) {
        database
          .prepare("UPDATE discounts SET uses = MAX(0, uses - 1) WHERE UPPER(code) = UPPER(?)")
          .run(used.discount_code);
      }
      // Restore exactly what checkout decremented: the product row and, when named, the variant row.
      const items = database.prepare("SELECT product_id, variant, qty FROM order_items WHERE order_id = ?").all(id) as {
        product_id: number | null;
        variant: string;
        qty: number;
      }[];
      for (const item of items) {
        if (!item.product_id) continue;
        database.prepare("UPDATE products SET inventory = inventory + ? WHERE id = ?").run(item.qty, item.product_id);
        if (item.variant) {
          database
            .prepare("UPDATE variants SET inventory = inventory + ? WHERE product_id = ? AND name = ?")
            .run(item.qty, item.product_id, item.variant);
        }
      }
    }
  });
  event("order", `Order ${order.number} moved to ${status}`, { orderId: id });
  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${id}`);
  revalidatePath("/admin");
  revalidatePath("/products");
  redirect(`/admin/orders/${id}`);
}

export async function addTrackingAction(formData: FormData) {
  await requireUser();
  const id = Number(formData.get("orderId"));
  const tracking = String(formData.get("tracking") ?? "").trim();
  const carrier = String(formData.get("carrier") ?? "").trim();
  if (!Number.isInteger(id) || !tracking) redirect(`/admin/orders/${id}?error=tracking-required`);
  if (!/^[A-Za-z0-9-]{6,40}$/.test(tracking)) redirect(`/admin/orders/${id}?error=tracking-invalid`);
  const order = db().prepare("SELECT number FROM orders WHERE id = ?").get(id) as { number: string } | undefined;
  if (!order) redirect("/admin/orders");
  db()
    .prepare("UPDATE orders SET tracking_number = ?, carrier = ?, status = CASE WHEN status IN ('pending','processing') THEN 'shipped' ELSE status END, updated_at = datetime('now') WHERE id = ?")
    .run(tracking, carrier || null, id);
  db()
    .prepare("UPDATE order_items SET fulfillment_status = 'shipped' WHERE order_id = ? AND fulfillment_status = 'unfulfilled'")
    .run(id);
  event("order", `Tracking ${tracking} added to ${order.number}`, { orderId: id });
  revalidatePath(`/admin/orders/${id}`);
  revalidatePath("/admin/orders");
  redirect(`/admin/orders/${id}`);
}

export async function saveProductAction(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const id = formData.get("id") ? Number(formData.get("id")) : null;
  const title = String(formData.get("title") ?? "").trim();
  const subtitle = String(formData.get("subtitle") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const category = String(formData.get("category") ?? "").trim();
  const price = Math.round(Number(formData.get("price") ?? 0) * 100);
  const compareAtRaw = String(formData.get("compareAt") ?? "").trim();
  const compareAtNumber = compareAtRaw ? Number(compareAtRaw) : null;
  const compareAt = compareAtNumber != null && Number.isFinite(compareAtNumber) ? Math.round(compareAtNumber * 100) : null;
  const cost = Math.round(Number(formData.get("cost") ?? 0) * 100);
  const inventory = Math.floor(Number(formData.get("inventory") ?? 0));
  const supplierIdRaw = String(formData.get("supplierId") ?? "").trim();
  const supplierIdNumber = supplierIdRaw ? Number(supplierIdRaw) : null;
  const supplierId = supplierIdNumber != null && Number.isInteger(supplierIdNumber) ? supplierIdNumber : null;
  const hero = String(formData.get("hero") ?? "").trim();
  const tags = String(formData.get("tags") ?? "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  const status = String(formData.get("status") ?? "active");

  const fieldErrors: Record<string, string> = {};
  if (title.length < 3) fieldErrors.title = "Title needs at least 3 characters.";
  if (!category) fieldErrors.category = "Pick a category.";
  const MAX_CENTS = 100_000_000; // $1,000,000 — keeps money inside safe integer range
  const MAX_INVENTORY = 1_000_000;
  if (!Number.isSafeInteger(price) || price <= 0 || price > MAX_CENTS) fieldErrors.price = `Price must be between $0.01 and $${(MAX_CENTS / 100).toLocaleString("en-US")}.`;
  if (!Number.isSafeInteger(cost) || cost < 0 || cost > MAX_CENTS) fieldErrors.cost = "Cost must be a positive amount under $1,000,000.";
  if (!Number.isSafeInteger(inventory) || inventory < 0 || inventory > MAX_INVENTORY) fieldErrors.inventory = "Inventory must be a whole number of 1,000,000 or less.";
  if (compareAtRaw && (compareAt == null || !Number.isSafeInteger(compareAt) || compareAt <= 0 || compareAt > MAX_CENTS)) fieldErrors.compareAt = "Enter a valid compare-at amount.";
  else if (compareAt != null && compareAt <= price) fieldErrors.compareAt = "Compare-at price should be above the selling price.";
  if (supplierIdRaw && (supplierId == null || !db().prepare("SELECT 1 FROM suppliers WHERE id = ?").get(supplierId)))
    fieldErrors.supplierId = "Pick a supplier from the list.";
  if (!PRODUCT_STATUSES.includes(status as (typeof PRODUCT_STATUSES)[number])) fieldErrors.status = "Pick a valid status.";
  if (Object.keys(fieldErrors).length) return { fieldErrors };

  const baseSlug = slugify(title) || `product-${Date.now()}`;
  try {
    if (id) {
      const existing = db().prepare("SELECT slug, images FROM products WHERE id = ?").get(id) as
        | { slug: string; images: string }
        | undefined;
      if (!existing) return { error: "Product not found." };
      // Editing a product must never destroy its gallery; only the hero can be changed from this form.
      let gallery: string[] = [];
      try {
        const parsed = JSON.parse(existing.images) as unknown;
        if (Array.isArray(parsed)) gallery = parsed.filter((src): src is string => typeof src === "string");
      } catch {
        gallery = [];
      }
      if (hero) gallery = [hero, ...gallery.filter((src) => src !== hero)];
      db()
        .prepare(
          `UPDATE products SET title = ?, subtitle = ?, description = ?, category = ?, tags = ?, price_cents = ?,
            compare_at_cents = ?, cost_cents = ?, supplier_id = ?, inventory = ?, status = ?, hero_image = ?,
            images = ?, updated_at = datetime('now') WHERE id = ?`,
        )
        .run(
          title,
          subtitle,
          description,
          category,
          JSON.stringify(tags),
          price,
          compareAt,
          cost,
          supplierId,
          inventory,
          status,
          hero,
          JSON.stringify(gallery),
          id,
        );
      event("catalog", `Product updated: ${title}`, { productId: id });
      revalidatePath("/admin/products");
      revalidatePath(`/products/${existing.slug}`);
      redirect(`/admin/products/${id}?saved=1`);
    }

    let slug = baseSlug;
    let suffix = 1;
    while (db().prepare("SELECT 1 FROM products WHERE slug = ?").get(slug)) {
      slug = `${baseSlug}-${++suffix}`;
    }
    const info = db()
      .prepare(
        `INSERT INTO products (slug, title, subtitle, description, category, tags, price_cents, compare_at_cents,
          cost_cents, supplier_id, supplier_sku, inventory, status, rating, reviews_count, hero_image, images, features)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, 0, 0, ?, ?, '[]')`,
      )
      .run(
        slug,
        title,
        subtitle,
        description,
        category,
        JSON.stringify(tags),
        price,
        compareAt,
        cost,
        supplierId,
        inventory,
        status,
        hero,
        JSON.stringify(hero ? [hero] : []),
      );
    event("catalog", `Product created: ${title}`, { productId: Number(info.lastInsertRowid) });
    revalidatePath("/admin/products");
    revalidatePath("/products");
    redirect(`/admin/products/${Number(info.lastInsertRowid)}?saved=1`);
  } catch (error) {
    if (error instanceof Error && error.message === "NEXT_REDIRECT") throw error;
    return { error: "We couldn't save that product." };
  }
}

export async function setProductStatusAction(formData: FormData) {
  await requireUser();
  const id = Number(formData.get("productId"));
  const status = String(formData.get("status") ?? "active");
  if (!Number.isInteger(id) || !["active", "draft", "archived"].includes(status)) redirect("/admin/products");
  const result = db().prepare("UPDATE products SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, id);
  if (result.changes === 0) redirect("/admin/products?error=not-found");
  event("catalog", `Product #${id} set to ${status}`, { productId: id });
  revalidatePath("/admin/products");
  revalidatePath("/products");
  redirect("/admin/products");
}

export async function deleteProductAction(formData: FormData) {
  await requireUser();
  const id = Number(formData.get("productId"));
  if (!Number.isInteger(id)) redirect("/admin/products");
  const row = db().prepare("SELECT title FROM products WHERE id = ?").get(id) as { title: string } | undefined;
  if (!row) redirect("/admin/products?error=not-found");
  db().prepare("UPDATE products SET status = 'archived', updated_at = datetime('now') WHERE id = ?").run(id);
  event("catalog", `Product archived: ${row.title}`, { productId: id });
  revalidatePath("/admin/products");
  revalidatePath("/products");
  redirect("/admin/products");
}

export async function importSupplierProductAction(formData: FormData) {
  await requireUser();
  const id = Number(formData.get("supplierProductId"));
  if (!Number.isInteger(id)) redirect("/admin/suppliers");
  const feed = db()
    .prepare("SELECT sfeed.*, sp.name AS supplier_name FROM supplier_products sfeed JOIN suppliers sp ON sp.id = sfeed.supplier_id WHERE sfeed.id = ?")
    .get(id) as
    | { id: number; supplier_id: number; external_id: string; title: string; category: string; image: string; cost_cents: number; msrp_cents: number; inventory: number; lead_days: number; imported_product_id: number | null; supplier_name: string }
    | undefined;
  if (!feed) redirect("/admin/suppliers?error=feed-missing");
  if (feed.imported_product_id) redirect("/admin/suppliers?error=already-imported");

  const settings = getSettings();
  const markup = settings.defaultMarkup > 0 ? settings.defaultMarkup : 2.5;
  const price = Math.max(1, Math.round(feed.cost_cents * markup));
  let slug = slugify(feed.title) || `import-${feed.id}`;
  let suffix = 1;
  while (db().prepare("SELECT 1 FROM products WHERE slug = ?").get(slug)) slug = `${slugify(feed.title)}-${++suffix}`;

  transaction((database) => {
    const info = database
      .prepare(
        `INSERT INTO products (slug, title, subtitle, description, category, tags, price_cents, compare_at_cents,
          cost_cents, supplier_id, supplier_sku, inventory, status, rating, reviews_count, hero_image, images, features)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 4.6, 0, ?, ?, '[]')`,
      )
      .run(
        slug,
        feed.title,
        `Imported from ${feed.supplier_name}`,
        `Sourced from ${feed.supplier_name} with a ${feed.lead_days}-day average lead time. Pricing is set by your ${markup}x markup rule and can be adjusted per product.`,
        feed.category,
        JSON.stringify(["imported"]),
        price,
        feed.msrp_cents > price ? feed.msrp_cents : null,
        feed.cost_cents,
        feed.supplier_id,
        feed.external_id,
        feed.inventory,
        feed.image,
        JSON.stringify(feed.image ? [feed.image] : []),
      );
    const productId = Number(info.lastInsertRowid);
    database.prepare("UPDATE supplier_products SET imported_product_id = ? WHERE id = ?").run(productId, feed.id);
    database
      .prepare("INSERT INTO events (type, message, meta) VALUES ('pricing', ?, ?)")
      .run(`Imported ${feed.title} at ${markup}x markup`, JSON.stringify({ productId }));
  });
  revalidatePath("/admin/suppliers");
  revalidatePath("/admin/products");
  revalidatePath("/products");
  redirect("/admin/suppliers?imported=1");
}

export async function runInventorySyncAction() {
  await requireUser();
  const rows = db()
    .prepare(
      `SELECT sfeed.inventory AS feed_inventory, sfeed.imported_product_id
       FROM supplier_products sfeed
       WHERE sfeed.imported_product_id IS NOT NULL`,
    )
    .all() as { feed_inventory: number; imported_product_id: number }[];
  let updated = 0;
  transaction((database) => {
    const update = database.prepare("UPDATE products SET inventory = ?, updated_at = datetime('now') WHERE id = ?");
    for (const row of rows) {
      const result = update.run(row.feed_inventory, row.imported_product_id);
      if (result.changes > 0) updated += 1;
    }
  });
  event("supplier", `Inventory sync completed · ${updated} imported products refreshed`);
  revalidatePath("/admin/suppliers");
  revalidatePath("/admin/products");
  redirect("/admin/suppliers?synced=1");
}

export async function saveSettingsAction(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const storeName = String(formData.get("storeName") ?? "").trim();
  const supportEmail = String(formData.get("supportEmail") ?? "").trim();
  const markup = Number(formData.get("defaultMarkup"));
  const thresholdRaw = String(formData.get("freeShippingThreshold") ?? "").trim();
  const lowStockRaw = String(formData.get("lowStockThreshold") ?? "").trim();
  const thresholdNumber = thresholdRaw === "" ? NaN : Number(thresholdRaw);
  const lowStock = lowStockRaw === "" ? NaN : Number(lowStockRaw);
  const taxRate = Number(formData.get("taxRate"));

  if (storeName.length < 2) return { fieldErrors: { storeName: "Store name is required." } };
  if (!supportEmail.includes("@")) return { fieldErrors: { supportEmail: "Enter a valid email." } };
  if (!Number.isFinite(markup) || markup < 1 || markup > 10) return { fieldErrors: { defaultMarkup: "Markup must be between 1x and 10x." } };
  if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 30) return { fieldErrors: { taxRate: "Tax rate must be 0-30%." } };
  if (!Number.isFinite(thresholdNumber) || thresholdNumber < 0)
    return { fieldErrors: { freeShippingThreshold: "Enter an amount of 0 or more (leave blank only if unsure)." } };
  if (!Number.isFinite(lowStock) || lowStock < 0 || !Number.isInteger(lowStock))
    return { fieldErrors: { lowStockThreshold: "Enter a whole number of 0 or more." } };
  const threshold = Math.round(thresholdNumber * 100);

  setSettings({
    storeName,
    supportEmail,
    defaultMarkup: markup,
    freeShippingThreshold: threshold,
    lowStockThreshold: lowStock,
    taxRate,
    autoFulfill: formData.get("autoFulfill") === "on",
    autoRouteSuppliers: formData.get("autoRouteSuppliers") === "on",
  });
  event("settings", "Store settings updated");
  revalidatePath("/admin/settings");
  revalidatePath("/admin");
  return { success: "Settings saved." };
}

export async function toggleDiscountAction(formData: FormData) {
  await requireUser();
  const id = Number(formData.get("discountId"));
  if (!Number.isInteger(id)) redirect("/admin/discounts");
  const row = db().prepare("SELECT code, active FROM discounts WHERE id = ?").get(id) as { code: string; active: number } | undefined;
  if (!row) redirect("/admin/discounts?error=not-found");
  db().prepare("UPDATE discounts SET active = ? WHERE id = ?").run(row.active ? 0 : 1, id);
  event("pricing", `Discount ${row.code} ${row.active ? "paused" : "activated"}`);
  revalidatePath("/admin/discounts");
  redirect("/admin/discounts");
}

export async function createDiscountAction(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const code = String(formData.get("code") ?? "").trim().toUpperCase();
  const type = String(formData.get("type") ?? "percent");
  const value = Number(formData.get("value"));
  const minSubtotal = Math.round(Number(formData.get("minSubtotal") ?? 0) * 100);
  if (!/^[A-Z0-9_-]{3,24}$/.test(code)) return { fieldErrors: { code: "Use 3-24 letters, numbers, dashes or underscores." } };
  if (!["percent", "fixed", "shipping"].includes(type)) return { fieldErrors: { type: "Pick percent, fixed amount or free shipping." } };
  if (!Number.isFinite(value) || value <= 0) return { fieldErrors: { value: "Enter a value above zero." } };
  if (type === "percent" && value > 90) return { fieldErrors: { value: "Percent discounts cap at 90%." } };
  if (type === "fixed" && value > 100000) return { fieldErrors: { value: "Fixed discounts cap at $100,000." } };
  if (!Number.isFinite(minSubtotal) || minSubtotal < 0) return { fieldErrors: { minSubtotal: "Minimum spend can't be negative." } };
  // percent and shipping values are unitless; fixed amounts arrive as dollars and are stored in cents
  const storedValue = type === "fixed" ? Math.round(value * 100) : value;
  if (db().prepare("SELECT 1 FROM discounts WHERE code = ?").get(code)) return { fieldErrors: { code: "That code already exists." } };
  db()
    .prepare("INSERT INTO discounts (code, type, value, min_subtotal_cents, active) VALUES (?, ?, ?, ?, 1)")
    .run(code, type, storedValue, minSubtotal);
  event("pricing", `Discount ${code} created`);
  revalidatePath("/admin/discounts");
  return { success: `${code} is live.` };
}
