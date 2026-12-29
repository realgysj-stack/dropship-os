"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, transaction } from "@/lib/db";
import { login, logout } from "@/lib/auth";
import { getSettings, setSettings } from "@/lib/queries";
import { slugify } from "@/lib/format";

export type FormState = { error?: string; success?: string; fieldErrors?: Record<string, string> };

const ORDER_STATUSES = ["pending", "processing", "shipped", "delivered", "cancelled"] as const;

function event(type: string, message: string, meta: Record<string, unknown> = {}) {
  db().prepare("INSERT INTO events (type, message, meta) VALUES (?, ?, ?)").run(type, message, JSON.stringify(meta));
}

export async function loginAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  const result = await login(email, password);
  if (!result.ok) return { error: result.error ?? "Sign in failed." };
  redirect("/admin");
}

export async function logoutAction() {
  await logout();
  redirect("/login");
}

export async function updateOrderStatusAction(formData: FormData) {
  const id = Number(formData.get("orderId"));
  const status = String(formData.get("status") ?? "");
  if (!Number.isInteger(id) || !ORDER_STATUSES.includes(status as (typeof ORDER_STATUSES)[number])) {
    redirect("/admin/orders?error=invalid-status");
  }
  const order = db().prepare("SELECT number FROM orders WHERE id = ?").get(id) as { number: string } | undefined;
  if (!order) redirect("/admin/orders");
  transaction((database) => {
    database.prepare("UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, id);
    const fulfilment = status === "cancelled" ? "cancelled" : status === "delivered" ? "delivered" : status === "shipped" ? "shipped" : "unfulfilled";
    database.prepare("UPDATE order_items SET fulfillment_status = ? WHERE order_id = ?").run(fulfilment, id);
    if (status === "cancelled") {
      database.prepare("UPDATE orders SET payment_status = 'refunded' WHERE id = ?").run(id);
      const items = database.prepare("SELECT product_id, variant_id, qty FROM order_items WHERE order_id = ?").all(id) as {
        product_id: number | null;
        variant_id: number | null;
        qty: number;
      }[];
      for (const item of items) {
        if (item.product_id) {
          database.prepare("UPDATE products SET inventory = inventory + ? WHERE id = ?").run(item.qty, item.product_id);
        }
      }
    }
  });
  event("order", `Order ${order.number} moved to ${status}`, { orderId: id });
  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${id}`);
  revalidatePath("/admin");
  redirect(`/admin/orders/${id}`);
}

export async function addTrackingAction(formData: FormData) {
  const id = Number(formData.get("orderId"));
  const tracking = String(formData.get("tracking") ?? "").trim();
  const carrier = String(formData.get("carrier") ?? "").trim();
  if (!Number.isInteger(id) || !tracking) redirect(`/admin/orders/${id}?error=tracking-required`);
  const order = db().prepare("SELECT number FROM orders WHERE id = ?").get(id) as { number: string } | undefined;
  if (!order) redirect("/admin/orders");
  db()
    .prepare("UPDATE orders SET tracking_number = ?, carrier = ?, status = CASE WHEN status IN ('pending','processing') THEN 'shipped' ELSE status END, updated_at = datetime('now') WHERE id = ?")
    .run(tracking, carrier || null, id);
  db().prepare("UPDATE order_items SET fulfillment_status = 'shipped' WHERE order_id = ? AND fulfillment_status != 'cancelled'").run(id);
  event("order", `Tracking ${tracking} added to ${order.number}`, { orderId: id });
  revalidatePath(`/admin/orders/${id}`);
  revalidatePath("/admin/orders");
  redirect(`/admin/orders/${id}`);
}

export async function saveProductAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = formData.get("id") ? Number(formData.get("id")) : null;
  const title = String(formData.get("title") ?? "").trim();
  const subtitle = String(formData.get("subtitle") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const category = String(formData.get("category") ?? "").trim();
  const price = Math.round(Number(formData.get("price") ?? 0) * 100);
  const compareAtRaw = String(formData.get("compareAt") ?? "").trim();
  const compareAt = compareAtRaw ? Math.round(Number(compareAtRaw) * 100) : null;
  const cost = Math.round(Number(formData.get("cost") ?? 0) * 100);
  const inventory = Math.floor(Number(formData.get("inventory") ?? 0));
  const supplierIdRaw = String(formData.get("supplierId") ?? "");
  const supplierId = supplierIdRaw ? Number(supplierIdRaw) : null;
  const hero = String(formData.get("hero") ?? "").trim();
  const tags = String(formData.get("tags") ?? "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  const status = String(formData.get("status") ?? "active");

  const fieldErrors: Record<string, string> = {};
  if (title.length < 3) fieldErrors.title = "Title needs at least 3 characters.";
  if (!category) fieldErrors.category = "Pick a category.";
  if (!Number.isFinite(price) || price <= 0) fieldErrors.price = "Price must be greater than zero.";
  if (!Number.isFinite(cost) || cost < 0) fieldErrors.cost = "Cost can't be negative.";
  if (!Number.isFinite(inventory) || inventory < 0) fieldErrors.inventory = "Inventory can't be negative.";
  if (compareAt != null && Number.isFinite(compareAt) && compareAt <= price)
    fieldErrors.compareAt = "Compare-at price should be above the selling price.";
  if (Object.keys(fieldErrors).length) return { fieldErrors };

  const baseSlug = slugify(title) || `product-${Date.now()}`;
  try {
    if (id) {
      const existing = db().prepare("SELECT slug FROM products WHERE id = ?").get(id) as { slug: string } | undefined;
      if (!existing) return { error: "Product not found." };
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
          JSON.stringify(hero ? [hero] : []),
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
  const id = Number(formData.get("productId"));
  const status = String(formData.get("status") ?? "active");
  if (!Number.isInteger(id) || !["active", "draft", "archived"].includes(status)) redirect("/admin/products");
  db().prepare("UPDATE products SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, id);
  event("catalog", `Product #${id} set to ${status}`, { productId: id });
  revalidatePath("/admin/products");
  revalidatePath("/products");
  redirect("/admin/products");
}

export async function deleteProductAction(formData: FormData) {
  const id = Number(formData.get("productId"));
  if (!Number.isInteger(id)) redirect("/admin/products");
  const row = db().prepare("SELECT title FROM products WHERE id = ?").get(id) as { title: string } | undefined;
  db().prepare("UPDATE products SET status = 'archived', updated_at = datetime('now') WHERE id = ?").run(id);
  event("catalog", `Product archived: ${row?.title ?? id}`, { productId: id });
  revalidatePath("/admin/products");
  revalidatePath("/products");
  redirect("/admin/products");
}

export async function importSupplierProductAction(formData: FormData) {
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
  const price = Math.max(Math.round(feed.cost_cents * markup), Math.round(feed.cost_cents * 1.4));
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
        Math.max(feed.msrp_cents, price),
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
  const rows = db()
    .prepare(
      `SELECT sp.id, sp.inventory AS feed_inventory, sfeed.imported_product_id
       FROM supplier_products sfeed JOIN suppliers sp ON sp.id = sfeed.supplier_id
       WHERE sfeed.imported_product_id IS NOT NULL`,
    )
    .all() as { feed_inventory: number; imported_product_id: number }[];
  for (const row of rows) {
    db().prepare("UPDATE products SET inventory = ?, updated_at = datetime('now') WHERE id = ?").run(row.feed_inventory, row.imported_product_id);
  }
  event("supplier", `Inventory sync completed · ${rows.length} imported products refreshed`);
  revalidatePath("/admin/suppliers");
  revalidatePath("/admin/products");
  redirect("/admin/suppliers?synced=1");
}

export async function saveSettingsAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const storeName = String(formData.get("storeName") ?? "").trim();
  const supportEmail = String(formData.get("supportEmail") ?? "").trim();
  const markup = Number(formData.get("defaultMarkup"));
  const threshold = Math.round(Number(formData.get("freeShippingThreshold")) * 100);
  const lowStock = Number(formData.get("lowStockThreshold"));
  const taxRate = Number(formData.get("taxRate"));

  if (storeName.length < 2) return { fieldErrors: { storeName: "Store name is required." } };
  if (!supportEmail.includes("@")) return { fieldErrors: { supportEmail: "Enter a valid email." } };
  if (!Number.isFinite(markup) || markup < 1 || markup > 10) return { fieldErrors: { defaultMarkup: "Markup must be between 1x and 10x." } };
  if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 30) return { fieldErrors: { taxRate: "Tax rate must be 0-30%." } };

  setSettings({
    storeName,
    supportEmail,
    defaultMarkup: markup,
    freeShippingThreshold: Number.isFinite(threshold) && threshold >= 0 ? threshold : 7500,
    lowStockThreshold: Number.isFinite(lowStock) && lowStock >= 0 ? lowStock : 25,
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
  const id = Number(formData.get("discountId"));
  if (!Number.isInteger(id)) redirect("/admin/discounts");
  const row = db().prepare("SELECT code, active FROM discounts WHERE id = ?").get(id) as { code: string; active: number } | undefined;
  if (row) {
    db().prepare("UPDATE discounts SET active = ? WHERE id = ?").run(row.active ? 0 : 1, id);
    event("pricing", `Discount ${row.code} ${row.active ? "paused" : "activated"}`);
  }
  revalidatePath("/admin/discounts");
  redirect("/admin/discounts");
}

export async function createDiscountAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const code = String(formData.get("code") ?? "").trim().toUpperCase();
  const type = String(formData.get("type") ?? "percent");
  const value = Number(formData.get("value"));
  const minSubtotal = Math.round(Number(formData.get("minSubtotal") ?? 0) * 100);
  if (!/^[A-Z0-9_-]{3,24}$/.test(code)) return { fieldErrors: { code: "Use 3-24 letters, numbers, dashes or underscores." } };
  if (!Number.isFinite(value) || value <= 0) return { fieldErrors: { value: "Enter a value above zero." } };
  if (type === "percent" && value > 90) return { fieldErrors: { value: "Percent discounts cap at 90%." } };
  if (db().prepare("SELECT 1 FROM discounts WHERE code = ?").get(code)) return { fieldErrors: { code: "That code already exists." } };
  db()
    .prepare("INSERT INTO discounts (code, type, value, min_subtotal_cents, active) VALUES (?, ?, ?, ?, 1)")
    .run(code, type, Math.round(value), Number.isFinite(minSubtotal) ? minSubtotal : 0);
  event("pricing", `Discount ${code} created`);
  revalidatePath("/admin/discounts");
  return { success: `${code} is live.` };
}
