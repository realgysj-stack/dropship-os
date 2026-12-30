"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { createListing, getStoreById, setListingVisibility } from "@/lib/stores";
import type { FormState } from "@/app/actions/admin";

function event(type: string, message: string, meta: Record<string, unknown> = {}) {
  db().prepare("INSERT INTO events (type, message, meta) VALUES (?, ?, ?)").run(type, message, JSON.stringify(meta));
}

/**
 * Distribute a master product into a store at that store's own price. This writes a listing
 * and nothing else: the product row, its stock and its supplier stay shared and central.
 */
export async function createListingAction(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const storeId = Number(formData.get("storeId"));
  const productId = Number(formData.get("productId"));
  const price = Math.round(Number(formData.get("price") ?? 0) * 100);

  const fieldErrors: Record<string, string> = {};
  if (!Number.isInteger(storeId) || !getStoreById(storeId)) fieldErrors.storeId = "Pick a store.";
  if (!Number.isInteger(productId) || !db().prepare("SELECT 1 FROM products WHERE id = ?").get(productId)) {
    fieldErrors.productId = "Pick a product from the catalogue.";
  }
  if (!Number.isSafeInteger(price) || price <= 0 || price > 100_000_000) {
    fieldErrors.price = "Enter a retail price between $0.01 and $1,000,000.";
  }
  if (Object.keys(fieldErrors).length) return { fieldErrors };

  const result = createListing({ storeId, productId, price });
  if (!result.ok) return { error: result.error };

  const product = db().prepare("SELECT title FROM products WHERE id = ?").get(productId) as { title: string } | undefined;
  const store = getStoreById(storeId);
  event("store", `${product?.title ?? "Product"} distributed to ${store?.name ?? "store"}`, {
    storeId,
    productId,
    price,
  });
  revalidatePath("/admin/stores");
  return { success: "Product is now sold in that store at its own price." };
}

/** Take a listing out of a storefront without deleting the product or any other store's listing. */
export async function toggleListingAction(formData: FormData) {
  await requireUser();
  const id = Number(formData.get("listingId"));
  const visible = String(formData.get("visible") ?? "") === "true";
  if (!Number.isInteger(id)) return;
  const listing = db().prepare("SELECT store_id FROM store_listings WHERE id = ?").get(id) as
    | { store_id: number }
    | undefined;
  if (!listing) return;
  setListingVisibility(id, visible);
  event("store", visible ? "Listing published" : "Listing hidden", { listingId: id, storeId: listing.store_id });
  revalidatePath("/admin/stores");
}
