import type {
  AssistantHistoryMessage,
  AssistantResponse,
  Cart,
  CartResponse,
  CheckoutSuccess,
  ErrorPayload,
  MerchantCredentialInput,
  MerchantCredentialsPayload,
  MerchantDashboard,
  MerchantDiscount,
  MerchantDiscountInput,
  MerchantDiscountPatch,
  MerchantProductInput,
  MerchantLicence,
  MerchantSessionResult,
  MerchantSettings,
  MerchantSettingsPatch,
  MerchantSignupResult,
  OrderResponse,
  Policy,
  ProductDetail,
  ProductListResponse,
  PublicStore,
  ResolvedAddress,
  StoreLayout,
  StoreSummary,
  LayoutResponse,
} from "./types";
import { SLUG_RE, isReservedSegment, shopSlugFromPath } from "./paths";

/** Build-time API host (see vite.config.ts). Falls back to the production backend. */
const API_BASE = (typeof __API_BASE_URL__ === "string" ? __API_BASE_URL__ : "https://dropship-os.onrender.com").replace(
  /\/+$/,
  "",
);

export const CART_TOKEN_KEY = "dos_cart_token";

const STORE_SLUG_RE = SLUG_RE;

const STORE_SLUG_KEY = "dos_store_slug";

/**
 * The shop the visitor is on. The URL is the source of truth: `/<shop-slug>` and
 * `/<shop-slug>/<product-slug>` name their shop in the first segment. That slug is
 * remembered for the session so /cart, /checkout, /order and the assistant stay scoped
 * to the same shop once the path stops carrying it.
 *
 * Order of resolution: the path, then `?store=` (older shared links), then the stored
 * value. The API resolves the store itself; this only tells it which shop to ask for.
 */
export function currentStoreSlug(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const fromPath = shopSlugFromPath(window.location.pathname);
    if (fromPath) {
      window.sessionStorage.setItem(STORE_SLUG_KEY, fromPath);
      return fromPath;
    }
    const slug = (new URLSearchParams(window.location.search).get("store") ?? "").trim().toLowerCase();
    if (slug && !isReservedSegment(slug) && STORE_SLUG_RE.test(slug)) {
      window.sessionStorage.setItem(STORE_SLUG_KEY, slug);
      return slug;
    }
    const stored = (window.sessionStorage.getItem(STORE_SLUG_KEY) ?? "").trim().toLowerCase();
    return stored && !isReservedSegment(stored) && STORE_SLUG_RE.test(stored) ? stored : null;
  } catch {
    return null;
  }
}

/** Cart storage key, namespaced per store so a shopper's carts never mix between shops. */
function cartTokenKey(): string {
  const slug = currentStoreSlug();
  return slug ? `${CART_TOKEN_KEY}:${slug}` : CART_TOKEN_KEY;
}

const NETWORK_MESSAGE = "We couldn't reach the shop. Check your connection and try again.";
const SERVER_MESSAGE = "Something went wrong on our side. Please try again in a moment.";

export class ApiError extends Error {
  status: number;
  fieldErrors: Record<string, string> | undefined;

  constructor(message: string, status: number, fieldErrors?: Record<string, string>) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

function fallbackMessage(status: number): string {
  if (status === 404) return "We couldn't find that page.";
  if (status === 409) return "Something changed while you were checking out. Please review your cart and try again.";
  if (status >= 500) return SERVER_MESSAGE;
  return "That didn't work. Please try again.";
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

/** A message that is always safe to show to a customer. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return SERVER_MESSAGE;
}

type RequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  cartToken?: string;
  authToken?: string;
  signal?: AbortSignal;
  /** Skip the X-Store-Slug header for network-wide endpoints (directory, code resolution). */
  skipStoreHeader?: boolean;
  /** Name a shop explicitly instead of deriving it from the URL (the studio preview). */
  storeSlug?: string | null;
};

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, cartToken, authToken, signal, skipStoreHeader = false } = options;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (cartToken) headers["X-Cart-Token"] = cartToken;
  if (authToken) headers.Authorization = `Bearer ${authToken}`;
  const storeSlug = skipStoreHeader ? null : options.storeSlug !== undefined ? options.storeSlug : currentStoreSlug();
  if (storeSlug) headers["X-Store-Slug"] = storeSlug;

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new ApiError(NETWORK_MESSAGE, 0);
  }

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const payload = (data ?? {}) as ErrorPayload;
    const message = typeof payload.error === "string" && payload.error.trim() ? payload.error : fallbackMessage(response.status);
    const fieldErrors =
      payload.fieldErrors && typeof payload.fieldErrors === "object" ? payload.fieldErrors : undefined;
    throw new ApiError(message, response.status, fieldErrors);
  }

  return data as T;
}

/* ------------------------------------------------------------------ cart token */

const memoryTokens = new Map<string, string>();

function randomToken(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === "function") return cryptoObj.randomUUID();
  // Fallback for browsers without crypto.randomUUID (older Safari, insecure contexts).
  const bytes = new Uint8Array(16);
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") cryptoObj.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Stable per-visitor cart identity, kept in localStorage under `dos_cart_token`. */
export function getCartToken(): string {
  const key = cartTokenKey();
  const cached = memoryTokens.get(key);
  if (cached) return cached;
  try {
    const stored = window.localStorage.getItem(key);
    if (stored) {
      memoryTokens.set(key, stored);
      return stored;
    }
  } catch {
    // localStorage can be blocked (private mode, disabled storage) — fall through.
  }
  const token = randomToken();
  memoryTokens.set(key, token);
  try {
    window.localStorage.setItem(key, token);
  } catch {
    // Keep the in-memory token for this session.
  }
  return token;
}

/* -------------------------------------------------------------------- endpoints */

export type ProductQuery = {
  category?: string;
  sort?: string;
  q?: string;
  channel?: "merch" | "dropshipping";
  signal?: AbortSignal;
};

export function listProducts(query: ProductQuery = {}): Promise<ProductListResponse> {
  const params = new URLSearchParams();
  if (query.category) params.set("category", query.category);
  if (query.sort) params.set("sort", query.sort);
  if (query.q) params.set("q", query.q);
  if (query.channel) params.set("channel", query.channel);
  const suffix = params.toString();
  return request<ProductListResponse>(`/api/products${suffix ? `?${suffix}` : ""}`, { signal: query.signal });
}

/** A named shop's shelf, used by the studio preview where the URL names no shop. */
export function listStoreProducts(shopSlug: string, query: ProductQuery = {}): Promise<ProductListResponse> {
  const params = new URLSearchParams();
  if (query.category) params.set("category", query.category);
  if (query.sort) params.set("sort", query.sort);
  if (query.q) params.set("q", query.q);
  if (query.channel) params.set("channel", query.channel);
  const suffix = params.toString();
  return request<ProductListResponse>(`/api/products${suffix ? `?${suffix}` : ""}`, {
    signal: query.signal,
    storeSlug: shopSlug,
  });
}

export async function getProduct(slug: string, signal?: AbortSignal): Promise<ProductDetail> {
  const data = await request<{ product: ProductDetail }>(`/api/products/${encodeURIComponent(slug)}`, { signal });
  return data.product;
}

export async function getPolicy(slug: string, signal?: AbortSignal): Promise<Policy> {
  return request<Policy>(`/api/policies/${encodeURIComponent(slug)}`, { signal });
}

export async function getCart(signal?: AbortSignal): Promise<Cart> {
  const data = await request<CartResponse>("/api/cart", { cartToken: getCartToken(), signal });
  return data.cart;
}

export async function addToCart(input: { productId: number; variantId?: number; qty: number }): Promise<Cart> {
  const data = await request<CartResponse>("/api/cart/items", {
    method: "POST",
    body: input,
    cartToken: getCartToken(),
  });
  return data.cart;
}

export async function updateCartLine(id: string | number, qty: number): Promise<Cart> {
  const data = await request<CartResponse>(`/api/cart/items/${encodeURIComponent(String(id))}`, {
    method: "PATCH",
    body: { qty },
    cartToken: getCartToken(),
  });
  return data.cart;
}

export async function removeCartLine(id: string | number): Promise<Cart> {
  const data = await request<CartResponse>(`/api/cart/items/${encodeURIComponent(String(id))}`, {
    method: "DELETE",
    cartToken: getCartToken(),
  });
  return data.cart;
}

export async function applyDiscountCode(code: string): Promise<Cart> {
  const data = await request<CartResponse>("/api/cart/discount", {
    method: "POST",
    body: { code },
    cartToken: getCartToken(),
  });
  return data.cart;
}

export async function submitCheckout(customer: CheckoutCustomer): Promise<CheckoutSuccess> {
  return request<CheckoutSuccess>("/api/checkout", {
    method: "POST",
    body: { customer },
    cartToken: getCartToken(),
  });
}

export type CheckoutCustomer = {
  name: string;
  email: string;
  line1: string;
  city: string;
  region: string;
  postal: string;
  country: string;
  notes?: string;
};

export async function getOrder(number: string, email: string): Promise<OrderResponse> {
  const params = new URLSearchParams({ email });
  return request<OrderResponse>(`/api/orders/${encodeURIComponent(number)}?${params.toString()}`);
}

export type AskAssistantOptions = {
  /** Prior turns, oldest first. The assistant uses these for follow-up questions. */
  history?: AssistantHistoryMessage[];
  /** Defaults to the visitor's cart token so cart questions resolve. */
  cartToken?: string;
  /** Conversation handle from a previous reply, so the server can keep context. */
  conversationId?: string;
  signal?: AbortSignal;
};

export async function askAssistant(message: string, options: AskAssistantOptions = {}): Promise<AssistantResponse> {
  const body: {
    message: string;
    cartToken: string;
    history?: AssistantHistoryMessage[];
    conversationId?: string;
  } = {
    message,
    cartToken: options.cartToken ?? getCartToken(),
  };
  if (options.history && options.history.length > 0) body.history = options.history;
  if (options.conversationId) body.conversationId = options.conversationId;
  return request<AssistantResponse>("/api/assistant", {
    method: "POST",
    body,
    signal: options.signal,
  });
}

/* ------------------------------------------------------- merchant workshop */

export const MERCHANT_TOKEN_KEY = "dos_merchant_token";

let merchantTokenCache: string | null = null;

/** The merchant bearer token, kept in localStorage so the workshop survives a reload. */
export function getMerchantToken(): string | null {
  if (merchantTokenCache) return merchantTokenCache;
  try {
    const stored = window.localStorage.getItem(MERCHANT_TOKEN_KEY);
    if (stored) merchantTokenCache = stored;
    return stored;
  } catch {
    return merchantTokenCache;
  }
}

export function setMerchantToken(token: string): void {
  merchantTokenCache = token;
  try {
    window.localStorage.setItem(MERCHANT_TOKEN_KEY, token);
  } catch {
    // Private mode: the in-memory token still works for this visit.
  }
}

export function clearMerchantToken(): void {
  merchantTokenCache = null;
  try {
    window.localStorage.removeItem(MERCHANT_TOKEN_KEY);
  } catch {
    // Nothing to clear.
  }
}

export type MerchantSignupInput = { storeName: string; email: string; password: string };

export function signupMerchant(input: MerchantSignupInput): Promise<MerchantSignupResult> {
  return request<MerchantSignupResult>("/api/merchants", { method: "POST", body: input });
}

export function merchantLogin(email: string, password: string): Promise<MerchantSessionResult> {
  return request<MerchantSessionResult>("/api/merchants/session", { method: "POST", body: { email, password } });
}

export type MerchantIdTokenSessionInput = { idToken: string; storeName?: string; name?: string };

/**
 * Trades a Firebase ID token for a merchant session. The server verifies the token; the
 * builder's password never leaves Firebase. Returns the same shape as `merchantLogin`.
 */
export function merchantSessionWithIdToken(input: MerchantIdTokenSessionInput): Promise<MerchantSessionResult> {
  return request<MerchantSessionResult>("/api/merchants/session", { method: "POST", body: input });
}

export function merchantLogout(token: string): Promise<void> {
  return request<void>("/api/merchants/session", { method: "DELETE", authToken: token });
}

export function getMerchantDashboard(token: string, signal?: AbortSignal): Promise<MerchantDashboard> {
  return request<MerchantDashboard>("/api/merchants/me", { authToken: token, signal });
}

export function payMerchantLicence(token: string): Promise<{ licence: MerchantLicence }> {
  return request<{ licence: MerchantLicence }>("/api/merchants/licence", { method: "POST", authToken: token });
}

export function createMerchantProduct(
  token: string,
  input: MerchantProductInput,
): Promise<{ product: { id: number; listingId: number } }> {
  return request<{ product: { id: number; listingId: number } }>("/api/merchants/products", {
    method: "POST",
    body: input,
    authToken: token,
    skipStoreHeader: true,
  });
}

export function addMerchantListing(token: string, productId: number, priceCents: number): Promise<{ listing: { id: number } }> {
  return request<{ listing: { id: number } }>("/api/merchants/catalogue", {
    method: "POST",
    body: { productId, priceCents },
    authToken: token,
  });
}

export function updateMerchantListing(
  token: string,
  listingId: number,
  patch: { priceCents?: number; visible?: boolean },
): Promise<{ listing: { id: number } }> {
  return request<{ listing: { id: number } }>(`/api/merchants/listings/${listingId}`, {
    method: "PATCH",
    body: patch,
    authToken: token,
  });
}

/** Public identity of a shop, used by the shop storefront and the post-purchase welcome page. */
export async function getStoreProfile(slug: string, signal?: AbortSignal): Promise<PublicStore> {
  const data = await request<{ store: PublicStore }>(`/api/stores/${encodeURIComponent(slug)}`, {
    signal,
    skipStoreHeader: true,
  });
  return data.store;
}

/** Every live shop in the network, master store excluded. */
export async function listStores(signal?: AbortSignal): Promise<StoreSummary[]> {
  const data = await request<{ stores: StoreSummary[] }>("/api/stores", { signal, skipStoreHeader: true });
  return Array.isArray(data.stores) ? data.stores : [];
}

/**
 * Turns a share code (SHOP-003, ITEM-0007) into the canonical shop or product path.
 * Used by /s/<code> addresses and by bare code segments.
 */
export function resolveAddress(ref: string, itemCode?: string, signal?: AbortSignal): Promise<ResolvedAddress> {
  const base = `/api/resolve/${encodeURIComponent(ref)}`;
  const path = itemCode ? `${base}/${encodeURIComponent(itemCode)}` : base;
  return request<ResolvedAddress>(path, { skipStoreHeader: true, signal });
}

/* ------------------------------------------------- merchant settings area */

/**
 * The shop's settings, discounts and supplier credentials. Every call is scoped by the
 * bearer token alone — no store id travels in a body or path — so the store header is
 * deliberately left off these requests.
 */
export function getMerchantSettings(token: string, signal?: AbortSignal): Promise<MerchantSettings> {
  return request<MerchantSettings>("/api/merchants/settings", {
    authToken: token,
    signal,
    skipStoreHeader: true,
  });
}

export function updateMerchantSettings(
  token: string,
  patch: MerchantSettingsPatch,
): Promise<MerchantSettings> {
  return request<MerchantSettings>("/api/merchants/settings", {
    method: "PATCH",
    body: patch,
    authToken: token,
    skipStoreHeader: true,
  });
}

export async function listMerchantDiscounts(token: string, signal?: AbortSignal): Promise<MerchantDiscount[]> {
  const data = await request<{ discounts: MerchantDiscount[] }>("/api/merchants/discounts", {
    authToken: token,
    signal,
    skipStoreHeader: true,
  });
  return Array.isArray(data.discounts) ? data.discounts : [];
}

export function createMerchantDiscount(token: string, input: MerchantDiscountInput): Promise<unknown> {
  return request<unknown>("/api/merchants/discounts", {
    method: "POST",
    body: input,
    authToken: token,
    skipStoreHeader: true,
  });
}

export function updateMerchantDiscount(
  token: string,
  id: number,
  patch: MerchantDiscountPatch,
): Promise<unknown> {
  return request<unknown>(`/api/merchants/discounts/${encodeURIComponent(String(id))}`, {
    method: "PATCH",
    body: patch,
    authToken: token,
    skipStoreHeader: true,
  });
}

export function deleteMerchantDiscount(token: string, id: number): Promise<void> {
  return request<void>(`/api/merchants/discounts/${encodeURIComponent(String(id))}`, {
    method: "DELETE",
    authToken: token,
    skipStoreHeader: true,
  });
}

export async function getMerchantCredentials(
  token: string,
  signal?: AbortSignal,
): Promise<MerchantCredentialsPayload> {
  const data = await request<MerchantCredentialsPayload>("/api/merchants/credentials", {
    authToken: token,
    signal,
    skipStoreHeader: true,
  });
  return {
    credentials: Array.isArray(data.credentials) ? data.credentials : [],
    configured: data.configured === true,
  };
}

export function createMerchantCredential(
  token: string,
  input: MerchantCredentialInput,
): Promise<unknown> {
  return request<unknown>("/api/merchants/credentials", {
    method: "POST",
    body: input,
    authToken: token,
    skipStoreHeader: true,
  });
}

export function deleteMerchantCredential(token: string, id: number): Promise<void> {
  return request<void>(`/api/merchants/credentials/${encodeURIComponent(String(id))}`, {
    method: "DELETE",
    authToken: token,
    skipStoreHeader: true,
  });
}

/* ------------------------------------------------------------ shop studio */

/** The merchant's own storefront layout. Scoped by the bearer token alone. */
export async function getMerchantLayout(token: string, signal?: AbortSignal): Promise<StoreLayout> {
  const data = await request<LayoutResponse>("/api/merchants/layout", { authToken: token, signal });
  return data.layout;
}

/** Save the whole layout. The API validates every field and names the ones it refused. */
export async function saveMerchantLayout(token: string, layout: StoreLayout): Promise<StoreLayout> {
  const data = await request<LayoutResponse>("/api/merchants/layout", {
    method: "PUT",
    body: layout,
    authToken: token,
  });
  return data.layout;
}

/** Drop the custom page and fall back to the default storefront. */
export async function resetMerchantLayout(token: string): Promise<StoreLayout> {
  const data = await request<LayoutResponse>("/api/merchants/layout", { method: "DELETE", authToken: token });
  return data.layout;
}

/** The public page for a shop, addressed by slug or store code. */
export async function getStoreLayout(address: string, signal?: AbortSignal): Promise<StoreLayout> {
  const data = await request<LayoutResponse>(`/api/stores/${encodeURIComponent(address)}/layout`, {
    signal,
    skipStoreHeader: true,
  });
  return data.layout;
}
