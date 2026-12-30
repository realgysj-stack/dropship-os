/**
 * Server-side tool layer for the assistant planner.
 *
 * Every tool is a plain async function over the database and the existing HTTP routes, so it can
 * be tested without a model and without the network. The rules that govern it:
 *
 * - Arguments are validated against a strict JSON-schema subset before anything runs: unknown
 *   keys, wrong types, out-of-range values and missing required fields are refused with
 *   `code: "invalid_arguments"`. `executeTool` never throws.
 * - Reads are store-scoped through `resolveStore` plus the store catalogue helpers, so a merchant
 *   storefront can never be offered a product it does not list, and prices come from its listing.
 * - Writes reuse the existing cart endpoints *in-process* (import the route handler and hand it a
 *   `Request`) rather than reimplementing price, stock, listing, variant, ownership or store
 *   binding checks. Responses are consumed exactly as an HTTP client would see them.
 * - No tool accepts a price, stock level, discount amount or total as an argument. A successful
 *   write always returns the cart read back from the database, never the intended state.
 * - Product payloads are sanitised: no cost, supplier, margin or internal notes ever leave here.
 */
import { createHash } from "node:crypto";
import type { Product, Store } from "./types";
import { db } from "./db";
import { getOrderByNumber, getProductBySlug } from "./queries";
import { resolveStore, listStoreProducts, getStoreProductBySlug, getMasterStore } from "./stores";
import { MAX_LINE_QTY, buildCart, cartScopeForToken, type ApiCart } from "./api";
import { extractKeywords, rankProducts } from "./assistant";
import { POST as addItemPost } from "../app/api/cart/items/route";
import { DELETE as removeItem, PATCH as updateItem } from "../app/api/cart/items/[id]/route";
import { POST as applyDiscountPost } from "../app/api/cart/discount/route";
import { getPolicy, POLICY_SLUGS } from "./policies";
import { getMerchantAnswer, MERCHANT_TOPICS } from "./merchant-info";

/* ---------------------------------- types --------------------------------- */

export type ToolName =
  | "search_products"
  | "get_product"
  | "compare_products"
  | "get_cart"
  | "add_to_cart"
  | "update_cart_item_quantity"
  | "remove_cart_item"
  | "apply_discount_code"
  | "get_policies"
  | "lookup_order"
  | "get_merchant_info";

export type ToolContext = {
  storeSlug?: string | null;
  cartToken?: string | null;
  conversationId?: string | null;
  idempotencyKey?: string | null;
};

export type ToolResult = { ok: true; data: unknown } | { ok: false; error: string; code: string };

/* ------------------------------- validation ------------------------------- */

type PropSchema = {
  type: "string" | "integer" | "number" | "boolean";
  description?: string;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  pattern?: string;
  enum?: string[];
};

type ObjectSchema = {
  type: "object";
  properties: Record<string, PropSchema>;
  required: string[];
  additionalProperties: false;
};

type Validation = { ok: true; args: Record<string, unknown> } | { ok: false; error: string };

const TYPE_LABEL: Record<PropSchema["type"], string> = {
  string: "a string",
  integer: "a whole number",
  number: "a number",
  boolean: "true or false",
};

function valueMatchesType(value: unknown, type: PropSchema["type"]): boolean {
  if (type === "integer") return typeof value === "number" && Number.isInteger(value);
  if (type === "number") return typeof value === "number" && Number.isFinite(value);
  if (type === "string") return typeof value === "string";
  return typeof value === "boolean";
}

/**
 * Validate an argument object against a strict schema. Only declared keys survive, so a smuggled
 * `priceCents` or `total` can never reach an executor.
 */
function validateArgs(schema: ObjectSchema, raw: unknown): Validation {
  if (raw === null || raw === undefined) return { ok: false, error: "Arguments must be an object." };
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Arguments must be a JSON object." };
  }
  const input = raw as Record<string, unknown>;
  const errors: string[] = [];
  const cleaned: Record<string, unknown> = {};

  for (const key of Object.keys(input).sort()) {
    if (!Object.prototype.hasOwnProperty.call(schema.properties, key)) {
      errors.push(`Unknown argument "${key}".`);
    }
  }

  for (const [name, prop] of Object.entries(schema.properties)) {
    const value = input[name];
    const present = value !== undefined;
    if (!present) {
      if (schema.required.includes(name)) errors.push(`"${name}" is required.`);
      continue;
    }
    if (!valueMatchesType(value, prop.type)) {
      errors.push(`"${name}" must be ${TYPE_LABEL[prop.type]}.`);
      continue;
    }
    if (prop.type === "string") {
      const text = value as string;
      if (prop.minLength != null && text.length < prop.minLength) {
        errors.push(`"${name}" must be at least ${prop.minLength} character(s).`);
      }
      if (prop.maxLength != null && text.length > prop.maxLength) {
        errors.push(`"${name}" must be at most ${prop.maxLength} character(s).`);
      }
      if (prop.pattern && !new RegExp(prop.pattern, "i").test(text)) {
        errors.push(`"${name}" is not in the expected format.`);
      }
      if (prop.enum && !prop.enum.includes(text)) {
        errors.push(`"${name}" must be one of: ${prop.enum.join(", ")}.`);
      }
    } else if (prop.type === "integer" || prop.type === "number") {
      const amount = value as number;
      if (prop.minimum != null && amount < prop.minimum) {
        errors.push(`"${name}" must be at least ${prop.minimum}.`);
      }
      if (prop.maximum != null && amount > prop.maximum) {
        errors.push(`"${name}" must be at most ${prop.maximum}.`);
      }
    }
    if (!errors.some((entry) => entry.startsWith(`"${name}"`))) cleaned[name] = value;
  }

  if (errors.length) return { ok: false, error: `Invalid arguments. ${errors.join(" ")}`.trim() };
  return { ok: true, args: cleaned };
}

/* ------------------------------- definitions ------------------------------ */

const SEARCH_SORT = ["featured", "price-asc", "price-desc", "rating", "newest"];

const SCHEMAS: Record<ToolName, ObjectSchema> = {
  search_products: {
    type: "object",
    properties: {
      query: {
        type: "string",
        description: "What the shopper is looking for, 1-120 characters.",
        minLength: 1,
        maxLength: 120,
      },
      category: { type: "string", description: "Optional category filter.", minLength: 1, maxLength: 80 },
      maxPriceCents: {
        type: "integer",
        description: "Optional budget ceiling in cents, above zero.",
        minimum: 1,
      },
      limit: {
        type: "integer",
        description: "How many products to return, 1-12. Defaults to 3.",
        minimum: 1,
        maximum: 12,
      },
      sort: {
        type: "string",
        description: "Optional ordering when relevance does not decide.",
        enum: SEARCH_SORT,
      },
    },
    required: ["query"],
    additionalProperties: false,
  },
  get_product: {
    type: "object",
    properties: {
      slug: { type: "string", description: "The product slug.", minLength: 1, maxLength: 120 },
    },
    required: ["slug"],
    additionalProperties: false,
  },
  compare_products: {
    type: "object",
    properties: {
      productIds: {
        type: "string",
        description: "Exactly two product ids, comma separated, e.g. \"12,14\".",
        minLength: 3,
        maxLength: 40,
        pattern: "^\\d{1,12}(,\\s*\\d{1,12})+$",
      },
    },
    required: ["productIds"],
    additionalProperties: false,
  },
  get_cart: { type: "object", properties: {}, required: [], additionalProperties: false },
  add_to_cart: {
    type: "object",
    properties: {
      productId: { type: "integer", description: "Catalogue product id.", minimum: 1 },
      variantId: { type: "integer", description: "Optional variant id for that product.", minimum: 1 },
      qty: { type: "integer", description: "Quantity, 1-20.", minimum: 1, maximum: MAX_LINE_QTY },
    },
    required: ["productId", "qty"],
    additionalProperties: false,
  },
  update_cart_item_quantity: {
    type: "object",
    properties: {
      itemId: { type: "integer", description: "The cart line id.", minimum: 1 },
      qty: {
        type: "integer",
        description:
          "New quantity, 1-20. Zero is refused: use remove_cart_item to remove a line, which needs the shopper's confirmation.",
        minimum: 0,
        maximum: MAX_LINE_QTY,
      },
    },
    required: ["itemId", "qty"],
    additionalProperties: false,
  },
  remove_cart_item: {
    type: "object",
    properties: {
      itemId: { type: "integer", description: "The cart line id to remove.", minimum: 1 },
    },
    required: ["itemId"],
    additionalProperties: false,
  },
  apply_discount_code: {
    type: "object",
    properties: {
      code: {
        type: "string",
        description: "The discount code to apply, or an empty string to clear it.",
        maxLength: 40,
      },
    },
    required: ["code"],
    additionalProperties: false,
  },
  get_policies: {
    type: "object",
    properties: {
      slug: { type: "string", description: "Which policy to read.", enum: POLICY_SLUGS },
    },
    required: ["slug"],
    additionalProperties: false,
  },
  lookup_order: {
    type: "object",
    properties: {
      number: {
        type: "string",
        description: "Order number, like NW-10420.",
        minLength: 6,
        maxLength: 10,
        pattern: "^NW-\\d{4,6}$",
      },
      email: {
        type: "string",
        description: "The email the order was placed with.",
        minLength: 3,
        maxLength: 254,
        pattern: "^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$",
      },
    },
    required: ["number", "email"],
    additionalProperties: false,
  },
  get_merchant_info: {
    type: "object",
    properties: {
      topic: { type: "string", description: "Which merchant question to answer.", enum: MERCHANT_TOPICS },
    },
    required: ["topic"],
    additionalProperties: false,
  },
};

const DESCRIPTIONS: Record<ToolName, string> = {
  search_products:
    "Search this store's catalogue for products matching a shopper's request. Returns only products the store actually sells, with the store's own prices and live stock.",
  get_product:
    "Read one product from this store's catalogue by slug, including variants, features and stock per variant.",
  compare_products:
    "Compare exactly two products from this store by id. Returns both records, which is cheaper, the price difference and which is better rated.",
  get_cart:
    "Read the shopper's authoritative cart: lines, quantities, subtotal, discount, shipping, tax and total.",
  add_to_cart:
    "Add a product, and optionally a variant, to the shopper's cart. Price and stock are decided by the store, never supplied by the caller.",
  update_cart_item_quantity:
    "Change the quantity of one cart line to at least 1. Removing a line must go through remove_cart_item, which is confirmed as destructive. Stock and per-line limits are enforced by the store and any clamp is reported.",
  remove_cart_item: "Remove one line from the shopper's cart. Safe to retry; reports whether a line was actually removed.",
  apply_discount_code:
    "Apply or clear a discount code on the shopper's cart. A rejected code is reported as a failure with the store's reason.",
  get_policies:
    "Read a published store policy: shipping, returns, sourcing, contact, privacy or terms.",
  lookup_order:
    "Look up an order by order number and the email it was placed with. Returns status, dates, totals, item titles and tracking only.",
  get_merchant_info:
    "Answer a merchant question about opening a shop, fees, listings, payouts or requirements from verified facts.",
};

export const TOOL_DEFINITIONS: { name: ToolName; description: string; parameters: Record<string, unknown> }[] = (
  Object.keys(SCHEMAS) as ToolName[]
).map((name) => ({
  name,
  description: DESCRIPTIONS[name],
  parameters: SCHEMAS[name] as unknown as Record<string, unknown>,
}));

/* --------------------------------- helpers -------------------------------- */

const fail = (error: string, code: string): ToolResult => ({ ok: false, error, code });

const WRITE_TOOLS = new Set<ToolName>([
  "add_to_cart",
  "update_cart_item_quantity",
  "remove_cart_item",
  "apply_discount_code",
]);

const NOT_FOUND_ORDER = "We couldn't find an order with that number and email.";

type PublicVariant = {
  id: number;
  name: string;
  priceDeltaCents: number;
  inventory: number;
  swatch: string;
};

type PublicProduct = {
  id: number;
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  category: string;
  tags: string[];
  priceCents: number;
  compareAtCents: number | null;
  inventory: number;
  rating: number;
  reviews: number;
  hero: string;
  images: string[];
  features: string[];
  variants: PublicVariant[];
};

/**
 * The only product shape a tool may return. Cost, supplier, margin, supplier SKU and internal
 * notes are dropped here rather than trusted to each caller.
 */
function publicProduct(product: Product): PublicProduct {
  return {
    id: product.id,
    slug: product.slug,
    title: product.title,
    subtitle: product.subtitle,
    description: product.description,
    category: product.category,
    tags: product.tags,
    priceCents: product.price,
    compareAtCents: product.compareAt,
    inventory: product.inventory,
    rating: product.rating,
    reviews: product.reviews,
    hero: product.hero,
    images: product.images,
    features: product.features,
    variants: product.variants.map((variant) => ({
      id: variant.id,
      name: variant.name,
      priceDeltaCents: variant.priceDelta,
      inventory: variant.inventory,
      swatch: variant.swatch,
    })),
  };
}

/** A merchant store that is not active must not be served the catalogue under its name. */
type StoreResolution = { store: Store } | { refusal: ToolResult };

function resolveToolStore(context: ToolContext): StoreResolution {
  const store = resolveStore(typeof context.storeSlug === "string" ? context.storeSlug : null);
  if (!store.isMaster && store.status !== "active") {
    return { refusal: fail("This store isn't available right now.", "store_unavailable") };
  }
  return { store };
}

function cartTokenFrom(context: ToolContext): string | null {
  const token = typeof context.cartToken === "string" ? context.cartToken.trim() : "";
  // Same shape rule the cart routes enforce, so a junk token never creates a cart row.
  return /^\S{8,100}$/.test(token) ? token : null;
}

/** The catalogue a store sells, priced from its own listings. */
function storeCatalogue(store: Store): Product[] {
  return listStoreProducts(store.id, { limit: 1000 });
}

function findStoreProductById(store: Store, productId: number): Product | null {
  const listed = storeCatalogue(store).find((product) => product.id === productId);
  if (!listed) return null;
  // Re-read by slug so variants come back with the product, not just the summary row.
  if (store.isMaster) return getMasterProduct(listed.slug);
  return getStoreProductBySlug(store.id, listed.slug);
}

/** The master store sells the whole active catalogue, so a slug read only needs a status check. */
function getMasterProduct(slug: string): Product | null {
  const product = getProductBySlug(slug);
  if (!product || product.status !== "active") return null;
  return product;
}

/* ------------------------------- idempotency ------------------------------ */

/*
 * Write tools can be retried by the planner or the browser. The last applied key per
 * conversation is recorded in the settings table so a retry returns the original confirmed
 * result instead of performing the write twice. Only successful results are recorded: a refused
 * add changed nothing, so retrying it may legitimately try again.
 */
const IDEMPOTENCY_PREFIX = "tool_idempotency";
const IDENTITY_RE = /^[A-Za-z0-9:_-]{1,120}$/;

/**
 * The fingerprint of the arguments is part of the key. Without it, two different adds in one
 * planner round share a turn key, and the second silently replays the first result while reporting
 * success: the item is never added and the shopper is told it was.
 */
function argsFingerprint(args: unknown): string {
  const canonical = JSON.stringify(args, (_key, value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : value,
  );
  return createHash("sha256").update(canonical ?? "null").digest("hex").slice(0, 16);
}

function idempotencyKeyFor(tool: ToolName, context: ToolContext, args: unknown): string | null {
  const conversation = typeof context.conversationId === "string" ? context.conversationId.trim() : "";
  const key = typeof context.idempotencyKey === "string" ? context.idempotencyKey.trim() : "";
  if (!IDENTITY_RE.test(conversation) || !IDENTITY_RE.test(key)) return null;
  return `${IDEMPOTENCY_PREFIX}:${conversation}:${tool}:${key}:${argsFingerprint(args)}`;
}

function readIdempotentResult(storeKey: string): ToolResult | null {
  try {
    const row = db().prepare("SELECT value FROM settings WHERE key = ?").get(storeKey) as
      | { value: string }
      | undefined;
    if (!row) return null;
    const parsed = JSON.parse(row.value) as { result?: ToolResult };
    const result = parsed?.result;
    if (result && typeof result === "object" && typeof (result as { ok?: unknown }).ok === "boolean") {
      return result;
    }
    return null;
  } catch {
    return null;
  }
}

function writeIdempotentResult(storeKey: string, result: ToolResult): void {
  try {
    const at = new Date().toISOString().slice(0, 19).replace("T", " ");
    db()
      .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
      .run(storeKey, JSON.stringify({ at, result }));
    db()
      .prepare(
        `DELETE FROM settings WHERE key LIKE '${IDEMPOTENCY_PREFIX}:%' AND json_valid(value)
         AND json_extract(value, '$.at') < datetime('now', '-1 day')`,
      )
      .run();
  } catch {
    // Idempotency is a safety net, not a reason to fail the shopper's action.
  }
}

/* ------------------------------ cart helpers ------------------------------ */

type RouteBody = Record<string, unknown>;

/** Read a route response the way an HTTP client would, without ever throwing on bad JSON. */
async function readRouteResponse(response: Response): Promise<{ status: number; body: RouteBody | null }> {
  let body: RouteBody | null = null;
  try {
    const text = await response.text();
    const parsed = text ? JSON.parse(text) : null;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed as RouteBody;
  } catch {
    body = null;
  }
  return { status: response.status, body };
}

function routeErrorCode(status: number): string {
  if (status === 404) return "not_found";
  if (status === 409) return "cart_store_mismatch";
  if (status === 400) return "backend_rejected";
  return "backend_error";
}

type CartSnapshot = { cartId: number | null; lines: ApiCart["lines"] };

function readCartSnapshot(token: string, storeId: number): CartSnapshot {
  const scope = cartScopeForToken(token, storeId);
  if (scope.crossStore || scope.cartId == null) return { cartId: null, lines: [] };
  return { cartId: scope.cartId, lines: buildCart(scope.cartId).lines };
}

function typeOfCart(value: unknown): ApiCart | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<ApiCart>;
  return Array.isArray(candidate.lines) ? (candidate as ApiCart) : null;
}

function cartFrom(body: RouteBody | null): ApiCart | null {
  return body ? typeOfCart(body.cart) : null;
}

function cartHeaders(token: string, store: Store): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "X-Cart-Token": token,
    "X-Store-Slug": store.slug,
  };
}

/** A failed route response becomes the honest reason the backend gave, never a success. */
function routeFailure(status: number, body: RouteBody | null): ToolResult {
  const message =
    body && typeof body.error === "string" && body.error.trim()
      ? body.error.trim()
      : "The store couldn't complete that request.";
  return fail(message, routeErrorCode(status));
}

/* ---------------------------------- reads --------------------------------- */

function searchProducts(args: Record<string, unknown>, store: Store): ToolResult {
  const query = String(args.query);
  const category = typeof args.category === "string" ? args.category : null;
  const maxPriceCents = typeof args.maxPriceCents === "number" ? args.maxPriceCents : null;
  const limit = typeof args.limit === "number" ? args.limit : 3;
  const sort = typeof args.sort === "string" ? (args.sort as "featured" | "price-asc" | "price-desc" | "rating" | "newest") : undefined;

  // The catalogue is read store-scoped first; relevance and budget are applied to real rows only.
  const candidates = listStoreProducts(store.id, { category: category ?? undefined, sort, limit: 500 });
  const ranked = rankProducts(candidates, {
    keywords: extractKeywords(query),
    category,
    maxPriceCents,
    limit,
  });

  return {
    ok: true,
    data: {
      store: { slug: store.slug, name: store.name },
      query,
      limit,
      maxPriceCents,
      products: ranked.map(publicProduct),
    },
  };
}

function getProduct(args: Record<string, unknown>, store: Store): ToolResult {
  const slug = String(args.slug).trim().toLowerCase();
  const product = store.isMaster ? getMasterProduct(slug) : getStoreProductBySlug(store.id, slug);
  if (!product) return fail("I couldn't find that product in this store.", "not_found");
  return { ok: true, data: { store: { slug: store.slug, name: store.name }, product: publicProduct(product) } };
}

function parseProductIds(raw: string): number[] | null {
  const parts = raw.split(",").map((part) => part.trim());
  if (parts.length !== 2) return null;
  const ids = parts.map((part) => Number(part));
  if (!ids.every((id) => Number.isInteger(id) && id > 0)) return null;
  if (ids[0] === ids[1]) return null;
  return ids;
}

function compareProducts(args: Record<string, unknown>, store: Store): ToolResult {
  const ids = parseProductIds(String(args.productIds));
  if (!ids) return fail("Compare needs exactly two different product ids.", "invalid_arguments");

  const first = findStoreProductById(store, ids[0]);
  const second = findStoreProductById(store, ids[1]);
  if (!first || !second) return fail("One of those products isn't available in this store.", "not_found");

  // Same arithmetic the rules engine uses for its comparison answer.
  const cheaper = first.price <= second.price ? first : second;
  const pricier = cheaper === first ? second : first;
  const betterRated = first.rating >= second.rating ? first : second;

  return {
    ok: true,
    data: {
      store: { slug: store.slug, name: store.name },
      products: [publicProduct(first), publicProduct(second)],
      cheaperProductId: cheaper.id,
      priceDeltaCents: pricier.price - cheaper.price,
      betterRatedProductId: betterRated.id,
    },
  };
}

function getCart(context: ToolContext, store: Store): ToolResult {
  const token = cartTokenFrom(context);
  if (!token) return fail("There's no cart for this session yet.", "cart_unavailable");

  const scope = cartScopeForToken(token, store.id);
  if (scope.crossStore) return fail("This cart belongs to another store.", "cart_store_mismatch");
  if (scope.cartId == null) return fail("There's no cart for this session yet.", "cart_not_found");

  return { ok: true, data: { store: { slug: store.slug, name: store.name }, cart: buildCart(scope.cartId) } };
}

/* --------------------------------- writes --------------------------------- */

async function addToCart(args: Record<string, unknown>, context: ToolContext, store: Store): Promise<ToolResult> {
  const token = cartTokenFrom(context);
  if (!token) return fail("There's no cart for this session yet, so I can't add anything.", "cart_unavailable");

  const productId = Number(args.productId);
  const qty = Number(args.qty);
  const variantId = typeof args.variantId === "number" ? args.variantId : null;

  const before = readCartSnapshot(token, store.id);

  const body: Record<string, unknown> = { productId, qty };
  if (variantId != null) body.variantId = variantId;

  const response = await addItemPost(
    new Request("http://internal/api/cart/items", {
      method: "POST",
      headers: cartHeaders(token, store),
      body: JSON.stringify(body),
    }),
  );
  const parsed = await readRouteResponse(response);
  if (parsed.status !== 200) return routeFailure(parsed.status, parsed.body);

  const cart = cartFrom(parsed.body);
  if (!cart) return fail("The store didn't return a cart after adding that.", "backend_error");

  // Identify the line the write touched by diffing ids, which is variant-safe.
  const beforeIds = new Set(before.lines.map((line) => line.id));
  const added = cart.lines.filter((line) => !beforeIds.has(line.id));
  const changed = cart.lines.filter((line) => {
    if (beforeIds.has(line.id)) {
      const prior = before.lines.find((entry) => entry.id === line.id);
      return prior ? prior.qty !== line.qty : false;
    }
    return false;
  });
  const affected = added[0] ?? changed[0] ?? null;
  const priorQty = affected ? before.lines.find((line) => line.id === affected.id)?.qty ?? 0 : 0;
  // What the backend should have stored: a fresh line holds this add, an existing line adds to it.
  const expectedQty = priorQty + qty;
  const clamped = affected != null && affected.qty < expectedQty;

  return {
    ok: true,
    data: {
      cart,
      addedLineId: affected ? affected.id : null,
      appliedQty: affected ? affected.qty : null,
      requestedQty: expectedQty,
      clamped: clamped ? { requested: expectedQty, applied: affected ? affected.qty : 0 } : null,
    },
  };
}

async function updateCartItemQuantity(
  args: Record<string, unknown>,
  context: ToolContext,
  store: Store,
): Promise<ToolResult> {
  const token = cartTokenFrom(context);
  if (!token) return fail("There's no cart for this session yet.", "cart_unavailable");

  const itemId = Number(args.itemId);
  const qty = Number(args.qty);

  // Zero is a deletion on the cart route, and deletion is a confirmed action here: only
  // remove_cart_item is gated as destructive, so this tool must refuse instead of deleting
  // silently. An absent line falls through to the route, which already answers not-found.
  if (qty === 0) {
    const existing = readCartSnapshot(token, store.id).lines.some((line) => line.id === itemId);
    if (existing) {
      return fail(
        "A quantity of zero doesn't remove a cart line. Use remove_cart_item to remove that line, which asks the shopper to confirm first.",
        "invalid_arguments",
      );
    }
  }

  const response = await updateItem(
    new Request(`http://internal/api/cart/items/${itemId}`, {
      method: "PATCH",
      headers: cartHeaders(token, store),
      body: JSON.stringify({ qty }),
    }),
    { params: Promise.resolve({ id: String(itemId) }) },
  );
  const parsed = await readRouteResponse(response);
  if (parsed.status !== 200) return routeFailure(parsed.status, parsed.body);

  const cart = cartFrom(parsed.body);
  if (!cart) return fail("The store didn't return a cart after that change.", "backend_error");

  const line = cart.lines.find((entry) => entry.id === itemId) ?? null;
  const appliedQty = line ? line.qty : 0;
  const removed = line === null;
  const clamped = appliedQty !== qty;

  return {
    ok: true,
    data: {
      cart,
      itemId,
      requestedQty: qty,
      appliedQty,
      removed,
      clamped: clamped ? { requested: qty, applied: appliedQty } : null,
    },
  };
}

async function removeCartItem(args: Record<string, unknown>, context: ToolContext, store: Store): Promise<ToolResult> {
  const token = cartTokenFrom(context);
  if (!token) return fail("There's no cart for this session yet.", "cart_unavailable");

  const itemId = Number(args.itemId);
  const before = readCartSnapshot(token, store.id);
  const existed = before.lines.some((line) => line.id === itemId);

  const response = await removeItem(
    new Request(`http://internal/api/cart/items/${itemId}`, {
      method: "DELETE",
      headers: cartHeaders(token, store),
    }),
    { params: Promise.resolve({ id: String(itemId) }) },
  );
  const parsed = await readRouteResponse(response);
  if (parsed.status !== 200) return routeFailure(parsed.status, parsed.body);

  const cart = cartFrom(parsed.body);
  if (!cart) return fail("The store didn't return a cart after that change.", "backend_error");

  const stillThere = cart.lines.some((line) => line.id === itemId);
  const actuallyRemoved = existed && !stillThere;

  return {
    ok: true,
    data: {
      cart,
      itemId,
      removed: actuallyRemoved,
      alreadyGone: !existed || stillThere,
    },
  };
}

async function applyDiscountCode(
  args: Record<string, unknown>,
  context: ToolContext,
  store: Store,
): Promise<ToolResult> {
  const token = cartTokenFrom(context);
  if (!token) return fail("There's no cart for this session yet.", "cart_unavailable");

  const code = String(args.code).trim();
  if (code.length > 40) return fail("That code isn't valid.", "invalid_arguments");

  const response = await applyDiscountPost(
    new Request("http://internal/api/cart/discount", {
      method: "POST",
      headers: cartHeaders(token, store),
      body: JSON.stringify({ code }),
    }),
  );
  const parsed = await readRouteResponse(response);
  if (parsed.status !== 200) return routeFailure(parsed.status, parsed.body);

  const cart = cartFrom(parsed.body);
  if (!cart) return fail("The store didn't return a cart after that code.", "backend_error");

  // The discount route reports a rejection as HTTP 200 with a message on the cart, so the
  // message — not the status — decides whether the code was accepted.
  const message = typeof cart.discountMessage === "string" ? cart.discountMessage.trim() : "";
  if (code && message) return fail(message, "discount_rejected");

  if (code) {
    const applied = typeof cart.discountCode === "string" ? cart.discountCode.trim() : "";
    if (!applied || applied.toLowerCase() !== code.toLowerCase()) {
      return fail("The store didn't confirm that code.", "discount_not_applied");
    }
  }

  return { ok: true, data: { cart, appliedCode: cart.discountCode } };
}

/* -------------------------------- policies -------------------------------- */

/**
 * Policy copy comes from the shared policy module, so the wording the assistant repeats is the
 * same copy the policy page and the policies API publish.
 */
function getPolicies(args: Record<string, unknown>): ToolResult {
  const slug = String(args.slug);
  const policy = getPolicy(slug);
  if (!policy) return fail("I couldn't find that policy.", "not_found");
  return {
    ok: true,
    data: {
      slug: policy.slug,
      title: policy.title,
      updatedAt: policy.updatedAt,
      sections: policy.sections.map((section) => ({ heading: section.heading, body: section.body })),
    },
  };
}

/* --------------------------------- orders --------------------------------- */

/**
 * An order is only readable from the store that recorded it, so a shopper in store B cannot read
 * store A's order with its number and email. Rows with no store predate store ownership; the
 * migration backfills them to the master store, so they belong to the master store here too.
 */
function orderBelongsToStore(orderId: number, storeId: number): boolean {
  try {
    const row = db().prepare("SELECT store_id FROM orders WHERE id = ?").get(orderId) as
      | { store_id: number | null }
      | undefined;
    if (!row) return false;
    if (row.store_id == null) return storeId === getMasterStore().id;
    return Number(row.store_id) === storeId;
  } catch {
    // An unreadable ownership row must never widen access.
    return false;
  }
}

async function lookupOrder(args: Record<string, unknown>, storeId: number): Promise<ToolResult> {
  const number = String(args.number).trim().toUpperCase();
  const email = String(args.email).trim().toLowerCase();

  // Identity is enforced here: the data layer treats email as optional, so the caller must.
  const order = getOrderByNumber(number, email);
  // A wrong email, a missing order and another store's order are deliberately indistinguishable.
  if (!order || !orderBelongsToStore(order.id, storeId)) {
    return fail(NOT_FOUND_ORDER, "order_not_found");
  }

  let updatedAt: string | null = null;
  try {
    const row = db().prepare("SELECT updated_at FROM orders WHERE id = ?").get(order.id) as
      | { updated_at: string }
      | undefined;
    updatedAt = row && typeof row.updated_at === "string" ? row.updated_at : null;
  } catch {
    updatedAt = null;
  }

  return {
    ok: true,
    data: {
      number: order.number,
      status: order.status,
      paymentStatus: order.paymentStatus,
      placedAt: order.createdAt,
      updatedAt,
      totals: {
        subtotalCents: order.subtotal,
        discountCents: order.discount,
        shippingCents: order.shipping,
        taxCents: order.tax,
        totalCents: order.total,
      },
      items: order.items.map((item) => ({ title: item.title, variant: item.variant, qty: item.qty })),
      tracking:
        order.trackingNumber != null
          ? { number: order.trackingNumber, carrier: order.carrier }
          : null,
    },
  };
}

/* -------------------------------- merchant -------------------------------- */

/**
 * Merchant answers come only from the verified facts module. If it has no answer for a topic the
 * honest reply is that the facts are unavailable, never an invented onboarding promise.
 */
function getMerchantInfo(args: Record<string, unknown>): ToolResult {
  const topic = String(args.topic);
  const answer = getMerchantAnswer(topic);
  if (!answer) {
    return fail("I don't have verified merchant information available right now.", "unavailable");
  }
  return { ok: true, data: answer };
}

/* -------------------------------- executor -------------------------------- */

async function runTool(
  name: ToolName,
  args: Record<string, unknown>,
  context: ToolContext,
): Promise<ToolResult> {
  // Order lookup, policies and merchant facts stay available on a suspended storefront, so a
  // shopper can still find their own order. Order lookup is still scoped to the resolved store's
  // own orders, which is why the store id is passed in rather than the store gate applied.
  if (name === "lookup_order") {
    const store = resolveStore(typeof context.storeSlug === "string" ? context.storeSlug : null);
    return lookupOrder(args, store.id);
  }
  if (name === "get_policies") return getPolicies(args);
  if (name === "get_merchant_info") return getMerchantInfo(args);

  // Everything else reads or writes a store's catalogue or cart, so it is store-scoped.
  const resolution = resolveToolStore(context);
  if ("refusal" in resolution) return resolution.refusal;
  const store = resolution.store;

  switch (name) {
    case "search_products":
      return searchProducts(args, store);
    case "get_product":
      return getProduct(args, store);
    case "compare_products":
      return compareProducts(args, store);
    case "get_cart":
      return getCart(context, store);
    case "add_to_cart":
      return addToCart(args, context, store);
    case "update_cart_item_quantity":
      return updateCartItemQuantity(args, context, store);
    case "remove_cart_item":
      return removeCartItem(args, context, store);
    case "apply_discount_code":
      return applyDiscountCode(args, context, store);
    default:
      return fail("That tool doesn't exist.", "unknown_tool");
  }
}

/**
 * Validate the call, execute it, and never throw. Planners can hand this anything: bad names,
 * malformed arguments or a missing context all come back as a structured refusal.
 */
export async function executeTool(name: string, args: unknown, context: ToolContext): Promise<ToolResult> {
  try {
    const tool = name as ToolName;
    if (!Object.prototype.hasOwnProperty.call(SCHEMAS, name)) {
      return fail(`Unknown tool "${String(name).slice(0, 40)}".`, "unknown_tool");
    }
    const schema = SCHEMAS[tool];
    const validation = validateArgs(schema, args);
    if (!validation.ok) return fail(validation.error, "invalid_arguments");

    const safeContext: ToolContext = context && typeof context === "object" ? context : {};

    // A retried write with the same key returns the original confirmed result, never a second write.
    let idempotencyKey: string | null = null;
    if (WRITE_TOOLS.has(tool)) {
      const key = idempotencyKeyFor(tool, safeContext, validation.args);
      if (key) {
        const replayed = readIdempotentResult(key);
        if (replayed) return replayed;
        idempotencyKey = key;
      }
    }

    const result = await runTool(tool, validation.args, safeContext);
    if (idempotencyKey && result.ok) writeIdempotentResult(idempotencyKey, result);
    return result;
  } catch (error) {
    // Only a safe identity is logged: a driver message can carry SQL or schema detail.
    console.error("Tool execution failed", {
      name,
      reason: error instanceof Error ? error.name : "unknown",
    });
    return fail("That action couldn't be completed.", "internal_error");
  }
}
