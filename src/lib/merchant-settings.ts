/**
 * Merchant-editable store settings: the storefront profile, shipping and dropship policy, and
 * the shop's own discount codes.
 *
 * Every function takes the authenticated `Merchant` and derives the store id from it. No
 * function accepts a store id from a request body, so one merchant can never read or write
 * another shop's settings or discounts.
 */
import { db } from "./db";
import type { Merchant, Result } from "./merchants";
import { getStoreById, storeCode } from "./stores";

type Row = Record<string, unknown>;

const n = (value: unknown): number => (typeof value === "number" ? value : Number(value ?? 0));
const s = (value: unknown): string => (value == null ? "" : String(value));

/** A result that can also mean "not found in your store", which routes answer with 404. */
export type MerchantResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string; fieldErrors?: Record<string, string>; notFound?: boolean };

/* --------------------------------- profile --------------------------------- */

export type StoreProfile = {
  slug: string;
  name: string;
  tagline: string;
  description: string;
  themeColor: string;
  currency: string;
  code: string;
};

/** Merchant-facing view of `store_settings`. Names mirror the API contract, not the columns. */
export type StorePolicy = {
  flatRateCents: number;
  freeShippingThresholdCents: number;
  processingDays: number;
  shipsFromCountry: string;
  autoFulfil: boolean;
  autoSyncStock: boolean;
  supportEmail: string;
  returnWindowDays: number;
};

export type StoreSettingsPayload = { store: StoreProfile; settings: StorePolicy };

/** The same defaults as the schema, used when a store has not customised anything yet. */
const DEFAULT_POLICY: StorePolicy = {
  flatRateCents: 695,
  freeShippingThresholdCents: 7500,
  processingDays: 2,
  shipsFromCountry: "US",
  autoFulfil: false,
  autoSyncStock: false,
  supportEmail: "",
  returnWindowDays: 30,
};

function mapPolicy(row: Row | undefined): StorePolicy {
  if (!row) return { ...DEFAULT_POLICY };
  return {
    flatRateCents: n(row.flat_rate_cents),
    freeShippingThresholdCents: n(row.free_shipping_threshold_cents),
    processingDays: n(row.processing_days),
    shipsFromCountry: s(row.ships_from_country),
    autoFulfil: n(row.auto_fulfil) === 1,
    autoSyncStock: n(row.auto_sync_stock) === 1,
    supportEmail: s(row.support_email),
    returnWindowDays: n(row.return_window_days),
  };
}

/** The commercial policy for one store, falling back to platform defaults when unset. */
export function readStorePolicy(storeId: number): StorePolicy {
  const row = db().prepare("SELECT * FROM store_settings WHERE store_id = ?").get(storeId) as Row | undefined;
  return mapPolicy(row);
}

function mapProfile(storeId: number): StoreProfile | null {
  const store = getStoreById(storeId);
  if (!store) return null;
  return {
    slug: store.slug,
    name: store.name,
    tagline: store.tagline,
    description: store.description,
    themeColor: store.themeColor,
    currency: store.currency,
    code: storeCode(store),
  };
}

/** Everything the settings page renders, for the merchant's own store only. */
export function readMerchantSettings(merchant: Merchant): MerchantResult<StoreSettingsPayload> {
  const store = mapProfile(merchant.storeId);
  if (!store) return { ok: false, error: "Your shop is missing. Contact support.", notFound: true };
  return { ok: true, value: { store, settings: readStorePolicy(merchant.storeId) } };
}

/* -------------------------------- validation ------------------------------- */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const CURRENCY_RE = /^[A-Z]{3}$/;
const COUNTRY_RE = /^[A-Z]{2}$/;
const CODE_RE = /^[A-Za-z0-9_-]{3,24}$/;
const DISCOUNT_TYPES = new Set(["percent", "fixed", "shipping"]);

/** Strict integer check: a JSON number only, never a numeric string. */
function isInt(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function isBool(value: unknown): value is boolean {
  return typeof value === "boolean";
}

/**
 * Normalise a discount expiry to the SQLite `YYYY-MM-DD HH:MM:SS` form the pricing code parses.
 * Accepts any date string JavaScript understands, but insists it is a real date in the future.
 */
function normalizeFutureExpiry(value: unknown): { ok: true; stored: string | null } | { ok: false; message: string } {
  if (value === null) return { ok: true, stored: null };
  if (typeof value !== "string") return { ok: false, message: "Enter a valid expiry date." };
  const trimmed = value.trim();
  if (!trimmed) return { ok: true, stored: null };
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return { ok: false, message: "Enter a valid expiry date." };
  if (parsed.getTime() <= Date.now()) return { ok: false, message: "Pick an expiry date in the future." };
  return { ok: true, stored: parsed.toISOString().slice(0, 19).replace("T", " ") };
}

/* --------------------------------- updates --------------------------------- */

export type StoreSettingsPatch = Record<string, unknown>;

/**
 * Apply any subset of profile and policy fields. Unknown keys are ignored; every recognised key
 * is validated before anything is written, so a bad field never leaves a half-applied patch.
 */
export function updateMerchantSettings(
  merchant: Merchant,
  patch: StoreSettingsPatch,
): MerchantResult<StoreSettingsPayload> {
  const store = getStoreById(merchant.storeId);
  if (!store) return { ok: false, error: "Your shop is missing. Contact support.", notFound: true };

  const fieldErrors: Record<string, string> = {};

  const profile: Partial<Pick<StoreProfile, "name" | "tagline" | "description" | "themeColor" | "currency">> = {};
  if (patch.name !== undefined) {
    const name = typeof patch.name === "string" ? patch.name.trim().replace(/\s+/g, " ") : "";
    if (name.length < 2 || name.length > 60) fieldErrors.name = "Use a shop name between 2 and 60 characters.";
    else profile.name = name;
  }
  if (patch.tagline !== undefined) {
    if (typeof patch.tagline !== "string" || patch.tagline.trim().length > 120) {
      fieldErrors.tagline = "Use a tagline of 120 characters or fewer.";
    } else profile.tagline = patch.tagline.trim();
  }
  if (patch.description !== undefined) {
    if (typeof patch.description !== "string" || patch.description.trim().length > 600) {
      fieldErrors.description = "Use a description of 600 characters or fewer.";
    } else profile.description = patch.description.trim();
  }
  if (patch.themeColor !== undefined) {
    if (typeof patch.themeColor !== "string" || !HEX_COLOR_RE.test(patch.themeColor.trim())) {
      fieldErrors.themeColor = "Pick a colour like #1a2b3c.";
    } else profile.themeColor = patch.themeColor.trim();
  }
  if (patch.currency !== undefined) {
    const currency = typeof patch.currency === "string" ? patch.currency.trim() : "";
    if (!CURRENCY_RE.test(currency)) fieldErrors.currency = "Use a three-letter currency code, like USD.";
    else profile.currency = currency;
  }

  const policy: Partial<StorePolicy> = {};
  if (patch.flatRateCents !== undefined) {
    if (!isInt(patch.flatRateCents, 0, 50000)) fieldErrors.flatRateCents = "Enter a flat rate between 0 and 50000 cents.";
    else policy.flatRateCents = patch.flatRateCents;
  }
  if (patch.freeShippingThresholdCents !== undefined) {
    if (!isInt(patch.freeShippingThresholdCents, 0, 1000000)) {
      fieldErrors.freeShippingThresholdCents = "Enter a threshold between 0 and 1000000 cents.";
    } else policy.freeShippingThresholdCents = patch.freeShippingThresholdCents;
  }
  if (patch.processingDays !== undefined) {
    if (!isInt(patch.processingDays, 1, 30)) fieldErrors.processingDays = "Use between 1 and 30 processing days.";
    else policy.processingDays = patch.processingDays;
  }
  if (patch.shipsFromCountry !== undefined) {
    const country = typeof patch.shipsFromCountry === "string" ? patch.shipsFromCountry.trim().toUpperCase() : "";
    if (!COUNTRY_RE.test(country)) fieldErrors.shipsFromCountry = "Use a two-letter country code, like US.";
    else policy.shipsFromCountry = country;
  }
  if (patch.returnWindowDays !== undefined) {
    if (!isInt(patch.returnWindowDays, 0, 365)) fieldErrors.returnWindowDays = "Use between 0 and 365 return days.";
    else policy.returnWindowDays = patch.returnWindowDays;
  }
  if (patch.autoFulfil !== undefined) {
    if (!isBool(patch.autoFulfil)) fieldErrors.autoFulfil = "Choose on or off.";
    else policy.autoFulfil = patch.autoFulfil;
  }
  if (patch.autoSyncStock !== undefined) {
    if (!isBool(patch.autoSyncStock)) fieldErrors.autoSyncStock = "Choose on or off.";
    else policy.autoSyncStock = patch.autoSyncStock;
  }
  if (patch.supportEmail !== undefined) {
    const email = typeof patch.supportEmail === "string" ? patch.supportEmail.trim() : "";
    if (email && (!EMAIL_RE.test(email) || email.length > 254)) fieldErrors.supportEmail = "Enter a valid email address.";
    else policy.supportEmail = email;
  }

  if (Object.keys(fieldErrors).length) return { ok: false, error: "Check the highlighted fields.", fieldErrors };

  const changed: string[] = [];
  const profileSets: string[] = [];
  const profileParams: unknown[] = [];
  if (profile.name !== undefined) { profileSets.push("name = ?"); profileParams.push(profile.name); changed.push("name"); }
  if (profile.tagline !== undefined) { profileSets.push("tagline = ?"); profileParams.push(profile.tagline); changed.push("tagline"); }
  if (profile.description !== undefined) { profileSets.push("description = ?"); profileParams.push(profile.description); changed.push("description"); }
  if (profile.themeColor !== undefined) { profileSets.push("theme_color = ?"); profileParams.push(profile.themeColor); changed.push("themeColor"); }
  if (profile.currency !== undefined) { profileSets.push("currency = ?"); profileParams.push(profile.currency); changed.push("currency"); }

  const policyKeys = Object.keys(policy) as (keyof StorePolicy)[];
  if (policyKeys.length) changed.push(...policyKeys);

  try {
    db().transaction(() => {
      if (profileSets.length) {
        profileSets.push("updated_at = datetime('now')");
        db().prepare(`UPDATE stores SET ${profileSets.join(", ")} WHERE id = ?`).run(...profileParams, merchant.storeId);
      } else {
        // The contract says every update bumps store.updated_at, even a policy-only patch.
        db().prepare("UPDATE stores SET updated_at = datetime('now') WHERE id = ?").run(merchant.storeId);
      }

      if (policyKeys.length) {
        const current = readStorePolicy(merchant.storeId);
        const next: StorePolicy = { ...current, ...policy };
        db()
          .prepare(
            `INSERT INTO store_settings
               (store_id, flat_rate_cents, free_shipping_threshold_cents, processing_days, ships_from_country,
                auto_fulfil, auto_sync_stock, support_email, return_window_days, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
             ON CONFLICT(store_id) DO UPDATE SET
               flat_rate_cents = excluded.flat_rate_cents,
               free_shipping_threshold_cents = excluded.free_shipping_threshold_cents,
               processing_days = excluded.processing_days,
               ships_from_country = excluded.ships_from_country,
               auto_fulfil = excluded.auto_fulfil,
               auto_sync_stock = excluded.auto_sync_stock,
               support_email = excluded.support_email,
               return_window_days = excluded.return_window_days,
               updated_at = datetime('now')`,
          )
          .run(
            merchant.storeId,
            next.flatRateCents,
            next.freeShippingThresholdCents,
            next.processingDays,
            next.shipsFromCountry,
            next.autoFulfil ? 1 : 0,
            next.autoSyncStock ? 1 : 0,
            next.supportEmail,
            next.returnWindowDays,
          );
      }

      // The event names the fields that changed, never their values: support emails and store
      // copy are private, and nothing here may end up in a log line.
      db().prepare("INSERT INTO events (type, message, meta) VALUES ('merchant', ?, ?)").run(
        `Store settings updated for store ${merchant.storeId}`,
        JSON.stringify({ storeId: merchant.storeId, fields: changed.sort() }),
      );
    })();
  } catch (error) {
    console.error("Updating merchant settings failed", error);
    return { ok: false, error: "We couldn't save your settings. Please try again." };
  }

  return readMerchantSettings(merchant);
}

/* -------------------------------- discounts -------------------------------- */

export type StoreDiscount = {
  id: number;
  code: string;
  type: string;
  value: number;
  minSubtotalCents: number;
  maxUses: number | null;
  uses: number;
  active: boolean;
  expiresAt: string | null;
  createdAt: string;
};

function mapDiscount(row: Row): StoreDiscount {
  return {
    id: n(row.id),
    code: s(row.code),
    type: s(row.type),
    value: n(row.value),
    minSubtotalCents: n(row.min_subtotal_cents),
    maxUses: row.max_uses == null ? null : n(row.max_uses),
    uses: n(row.uses),
    active: n(row.active) === 1,
    expiresAt: row.expires_at == null ? null : s(row.expires_at),
    createdAt: s(row.created_at),
  };
}

/** Every code in the merchant's own shop, newest first. */
export function listStoreDiscounts(storeId: number): StoreDiscount[] {
  const rows = db()
    .prepare("SELECT * FROM store_discounts WHERE store_id = ? ORDER BY id DESC")
    .all(storeId) as Row[];
  return rows.map(mapDiscount);
}

export type DiscountInput = {
  code: string;
  type: string;
  value: number;
  minSubtotalCents?: number;
  maxUses?: number | null;
  expiresAt?: string | null;
};

const MAX_ACTIVE_DISCOUNTS = 50;

/** Value bounds depend on the discount type; shipping codes never carry a money value. */
function valueFor(type: string, value: unknown): { ok: true; value: number } | { ok: false; message: string } {
  if (type === "shipping") return { ok: true, value: 0 };
  if (type === "percent") {
    return isInt(value, 1, 100)
      ? { ok: true, value }
      : { ok: false, message: "Enter a percentage between 1 and 100." };
  }
  return isInt(value, 1, 10000000)
    ? { ok: true, value }
    : { ok: false, message: "Enter an amount between 1 and 10000000 cents." };
}

export function createStoreDiscount(merchant: Merchant, input: DiscountInput): MerchantResult<StoreDiscount> {
  const fieldErrors: Record<string, string> = {};
  const code = typeof input.code === "string" ? input.code.trim().toUpperCase() : "";
  const type = typeof input.type === "string" ? input.type.trim().toLowerCase() : "percent";

  if (!CODE_RE.test(code)) fieldErrors.code = "Use 3 to 24 letters, digits, dashes or underscores.";
  if (!DISCOUNT_TYPES.has(type)) fieldErrors.type = "Choose percent, fixed or shipping.";

  const valueResult = valueFor(type, input.value);
  if (!valueResult.ok) fieldErrors.value = valueResult.message;
  const discountValue = valueResult.ok ? valueResult.value : 0;

  let minSubtotalCents = 0;
  if (input.minSubtotalCents !== undefined && input.minSubtotalCents !== null) {
    if (!isInt(input.minSubtotalCents, 0, 100000000)) fieldErrors.minSubtotalCents = "Enter a minimum spend of 0 or more.";
    else minSubtotalCents = input.minSubtotalCents;
  }

  let maxUses: number | null = null;
  if (input.maxUses !== undefined && input.maxUses !== null) {
    if (!isInt(input.maxUses, 1, 100000)) fieldErrors.maxUses = "Use between 1 and 100000 uses, or leave it blank.";
    else maxUses = input.maxUses;
  }

  let expiresAt: string | null = null;
  if (input.expiresAt !== undefined && input.expiresAt !== null) {
    const expiry = normalizeFutureExpiry(input.expiresAt);
    if (!expiry.ok) fieldErrors.expiresAt = expiry.message;
    else expiresAt = expiry.stored;
  }

  if (Object.keys(fieldErrors).length) return { ok: false, error: "Check the highlighted fields.", fieldErrors };

  const duplicate = db()
    .prepare("SELECT 1 FROM store_discounts WHERE store_id = ? AND UPPER(code) = UPPER(?)")
    .get(merchant.storeId, code);
  if (duplicate) {
    return { ok: false, error: "That code already exists in your shop.", fieldErrors: { code: "That code already exists in your shop." } };
  }

  const activeCount = db()
    .prepare("SELECT COUNT(*) AS n FROM store_discounts WHERE store_id = ? AND active = 1")
    .get(merchant.storeId) as Row;
  if (n(activeCount.n) >= MAX_ACTIVE_DISCOUNTS) {
    return { ok: false, error: `You can run at most ${MAX_ACTIVE_DISCOUNTS} active codes. Pause one first.` };
  }

  try {
    const info = db()
      .prepare(
        `INSERT INTO store_discounts (store_id, code, type, value, min_subtotal_cents, max_uses, expires_at, active)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
      )
      .run(merchant.storeId, code, type, discountValue, minSubtotalCents, maxUses, expiresAt);
    db().prepare("UPDATE stores SET updated_at = datetime('now') WHERE id = ?").run(merchant.storeId);
    db().prepare("INSERT INTO events (type, message, meta) VALUES ('merchant', ?, ?)").run(
      `Discount created: ${code}`,
      JSON.stringify({ storeId: merchant.storeId, code, type }),
    );
    const row = db()
      .prepare("SELECT * FROM store_discounts WHERE id = ? AND store_id = ?")
      .get(Number(info.lastInsertRowid), merchant.storeId) as Row;
    return { ok: true, value: mapDiscount(row) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("store_discounts.store_id")) {
      return {
        ok: false,
        error: "That code already exists in your shop.",
        fieldErrors: { code: "That code already exists in your shop." },
      };
    }
    console.error("Creating a discount failed", error);
    return { ok: false, error: "We couldn't create that code. Please try again." };
  }
}

export type DiscountPatch = {
  active?: boolean;
  expiresAt?: string | null;
  maxUses?: number | null;
  value?: number;
};

/** Update one of the merchant's own codes. Another store's id is a not-found result. */
export function updateStoreDiscount(
  merchant: Merchant,
  id: number,
  patch: DiscountPatch,
): MerchantResult<StoreDiscount> {
  if (!Number.isInteger(id) || id <= 0) return { ok: false, error: "That code does not exist.", notFound: true };
  const row = db()
    .prepare("SELECT * FROM store_discounts WHERE id = ? AND store_id = ?")
    .get(id, merchant.storeId) as Row | undefined;
  if (!row) return { ok: false, error: "That code does not exist.", notFound: true };

  const fieldErrors: Record<string, string> = {};
  const sets: string[] = [];
  const params: unknown[] = [];
  const changed: string[] = [];

  if (patch.active !== undefined) {
    if (!isBool(patch.active)) fieldErrors.active = "Choose on or off.";
    else {
      // Re-activating counts against the same cap as creating a new active code.
      if (patch.active && n(row.active) !== 1) {
        const activeCount = db()
          .prepare("SELECT COUNT(*) AS n FROM store_discounts WHERE store_id = ? AND active = 1")
          .get(merchant.storeId) as Row;
        if (n(activeCount.n) >= MAX_ACTIVE_DISCOUNTS) {
          return { ok: false, error: `You can run at most ${MAX_ACTIVE_DISCOUNTS} active codes. Pause one first.` };
        }
      }
      sets.push("active = ?");
      params.push(patch.active ? 1 : 0);
      changed.push("active");
    }
  }

  if (patch.expiresAt !== undefined) {
    if (patch.expiresAt === null) {
      sets.push("expires_at = NULL");
      changed.push("expiresAt");
    } else {
      const expiry = normalizeFutureExpiry(patch.expiresAt);
      if (!expiry.ok) fieldErrors.expiresAt = expiry.message;
      else {
        sets.push("expires_at = ?");
        params.push(expiry.stored);
        changed.push("expiresAt");
      }
    }
  }

  if (patch.maxUses !== undefined) {
    if (patch.maxUses === null) {
      sets.push("max_uses = NULL");
      changed.push("maxUses");
    } else if (!isInt(patch.maxUses, 1, 100000)) {
      fieldErrors.maxUses = "Use between 1 and 100000 uses, or leave it blank.";
    } else {
      sets.push("max_uses = ?");
      params.push(patch.maxUses);
      changed.push("maxUses");
    }
  }

  if (patch.value !== undefined) {
    const valueResult = valueFor(s(row.type), patch.value);
    if (!valueResult.ok) fieldErrors.value = valueResult.message;
    else if (s(row.type) !== "shipping") {
      sets.push("value = ?");
      params.push(valueResult.value);
      changed.push("value");
    }
  }

  if (Object.keys(fieldErrors).length) return { ok: false, error: "Check the highlighted fields.", fieldErrors };
  if (!sets.length) return { ok: false, error: "Nothing to update." };

  try {
    db().prepare(`UPDATE store_discounts SET ${sets.join(", ")} WHERE id = ? AND store_id = ?`).run(
      ...params,
      id,
      merchant.storeId,
    );
    db().prepare("UPDATE stores SET updated_at = datetime('now') WHERE id = ?").run(merchant.storeId);
    db().prepare("INSERT INTO events (type, message, meta) VALUES ('merchant', ?, ?)").run(
      `Discount updated: ${s(row.code)}`,
      JSON.stringify({ storeId: merchant.storeId, code: s(row.code), fields: changed.sort() }),
    );
    const updated = db()
      .prepare("SELECT * FROM store_discounts WHERE id = ? AND store_id = ?")
      .get(id, merchant.storeId) as Row;
    return { ok: true, value: mapDiscount(updated) };
  } catch (error) {
    console.error("Updating a discount failed", error);
    return { ok: false, error: "We couldn't update that code. Please try again." };
  }
}

export function deleteStoreDiscount(merchant: Merchant, id: number): Result<{ id: number }> {
  if (!Number.isInteger(id) || id <= 0) return { ok: false, error: "That code does not exist." };
  const row = db()
    .prepare("SELECT id, code FROM store_discounts WHERE id = ? AND store_id = ?")
    .get(id, merchant.storeId) as Row | undefined;
  if (!row) return { ok: false, error: "That code does not exist." };

  db().prepare("DELETE FROM store_discounts WHERE id = ? AND store_id = ?").run(id, merchant.storeId);
  db().prepare("UPDATE stores SET updated_at = datetime('now') WHERE id = ?").run(merchant.storeId);
  db().prepare("INSERT INTO events (type, message, meta) VALUES ('merchant', ?, ?)").run(
    `Discount deleted: ${s(row.code)}`,
    JSON.stringify({ storeId: merchant.storeId }),
  );
  return { ok: true, value: { id } };
}
