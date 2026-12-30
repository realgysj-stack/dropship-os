/** Shapes returned by the Elberto Store JSON API. Money is always integer cents. */

export type Variant = {
  id: number;
  name: string;
  swatch: string;
  priceDeltaCents: number;
  inventory: number;
};

export type Product = {
  id: number;
  slug: string;
  title: string;
  subtitle: string;
  hero: string;
  priceCents: number;
  compareAtCents: number | null;
  rating: number;
  reviews: number;
  inventory: number;
  category: string;
  channel: "merch" | "dropshipping";
  badge: string | null;
};

export type ProductDetail = Product & {
  description: string;
  features: string[];
  images: string[];
  supplierName: string | null;
  variants: Variant[];
};

export type CategoryCount = { name: string; count: number };

export type ProductListResponse = {
  products: Product[];
  categories: CategoryCount[];
  total: number;
};

export type CartLine = {
  id: string | number;
  productId: number;
  slug: string;
  title: string;
  image: string;
  variantName: string;
  qty: number;
  unitPriceCents: number;
  lineTotalCents: number;
  inventory: number;
};

export type Cart = {
  lines: CartLine[];
  subtotalCents: number;
  discountCents: number;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
  freeShippingThresholdCents: number;
  discountCode: string | null;
  discountMessage: string | null;
};

export type CartResponse = { cart: Cart };

export type Policy = {
  title: string;
  updatedAt: string;
  body: string[];
};

export type OrderItem = {
  title: string;
  variantName: string;
  qty: number;
  unitPriceCents: number;
  image: string;
};

export type OrderTimelineStep = { label: string; at: string | null; done: boolean };

export type Order = {
  number: string;
  status: string;
  paymentStatus: string;
  createdAt: string;
  totalCents: number;
  subtotalCents: number;
  shippingCents: number;
  taxCents: number;
  discountCents: number;
  items: OrderItem[];
  timeline: OrderTimelineStep[];
};

export type OrderResponse = { order: Order };

export type CheckoutPayload = {
  customer: {
    name: string;
    email: string;
    line1: string;
    city: string;
    region: string;
    postal: string;
    country: string;
    notes?: string;
  };
};

export type CheckoutSuccess = { order: { number: string; totalCents: number; email: string }; cart: Cart };

export type AssistantProduct = Product;

export type AssistantAction = {
  label: string;
  kind: "prompt" | "link";
  value: string;
};

export type AssistantHandoff = {
  email: string;
  subject: string;
};

export type AssistantHistoryMessage = {
  role: "user" | "assistant";
  text: string;
};

/** A pending write action the shopper must approve before it runs. */
export type AssistantConfirmation = {
  prompt: string;
  confirmText: string;
  cancelText: string;
  action?: AssistantAction;
};

export type AssistantResponse = {
  reply: string;
  products: AssistantProduct[];
  suggestions: string[];
  actions?: AssistantAction[];
  intent?: string;
  handoff?: AssistantHandoff | null;
  source?: "rules" | "model";
  /** The confirmed cart after an add or change, when the server returns one. */
  cart?: Cart;
  /** Present when the reply proposes a destructive action that needs a yes. */
  confirmation?: AssistantConfirmation;
  /** Server-issued conversation handle, sent back on the next turn. */
  conversationId?: string;
};

export type ErrorPayload = {
  error?: string;
  fieldErrors?: Record<string, string>;
};

/* --------------------------------------------------------- merchant workshop */

export type PublicStore = {
  slug: string;
  name: string;
  tagline: string;
  description: string;
  themeColor: string;
  currency: string;
  /** Absent from the public profile response; kept optional for older payloads. */
  isMaster?: boolean;
  code: string;
};

/** One row of the public shop directory (`GET /api/stores`), master store excluded. */
export type StoreSummary = {
  slug: string;
  name: string;
  tagline: string;
  themeColor: string;
  currency: string;
  code: string;
  itemCount: number;
};

/** A share code resolved to its canonical path (`GET /api/resolve/...`). */
export type ResolvedAddress = {
  kind: "store" | "item";
  path: string;
};

export type MerchantLicence = {
  status: "unpaid" | "paid";
  feeCents: number;
  reference: string;
  paidAt: string | null;
};

export type MerchantStore = {
  id: number;
  slug: string;
  name: string;
  tagline: string;
  status: string;
  currency: string;
};

export type MerchantListing = {
  id: number;
  productId: number;
  title: string;
  priceCents: number;
  masterPriceCents: number;
  visible: boolean;
  channel: "merch" | "dropshipping";
  supplierName: string | null;
};

export type MerchantCatalogueItem = {
  id: number;
  slug: string;
  title: string;
  category: string;
  masterPriceCents: number;
  channel: "merch" | "dropshipping";
  supplierName: string | null;
  listing: { id: number; priceCents: number; visible: boolean } | null;
};

export type MerchantAnalytics = {
  revenueCents: number;
  orders: number;
  units: number;
  averageOrderCents: number;
  last30RevenueCents: number;
  last30Orders: number;
  topProducts: { productId: number | null; title: string; units: number; revenueCents: number }[];
  recentOrders: { number: string; customerName: string; totalCents: number; status: string; createdAt: string }[];
  daily: { day: string; revenueCents: number; orders: number }[];
};

export type MerchantDashboard = {
  merchant: { email: string; name: string };
  store: MerchantStore;
  licence: MerchantLicence;
  analytics: MerchantAnalytics;
  listings: MerchantListing[];
  catalogue: MerchantCatalogueItem[];
};

export type MerchantProductInput = {
  title: string;
  subtitle: string;
  description: string;
  category: string;
  priceCents: number;
  costCents: number;
  inventory: number;
  imageUrl: string;
};

export type MerchantSignupResult = {
  token: string;
  merchant: { id: number; email: string; name: string; storeId: number };
  store: MerchantStore;
  licence: MerchantLicence;
};

export type MerchantSessionResult = { token: string; store: MerchantStore };

/* --------------------------------------------------------- merchant settings */

/** The shop's public face, as the settings page edits it (`GET /api/merchants/settings`). */
export type SettingsStore = {
  slug: string;
  name: string;
  tagline: string;
  description: string;
  themeColor: string;
  currency: string;
  code: string;
};

/** Shipping, handling and dropship automation for one shop. */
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

export type MerchantSettings = { store: SettingsStore; settings: StorePolicy };

/** The flat body `PATCH /api/merchants/settings` accepts: any subset of these fields. */
export type MerchantSettingsPatch = Partial<{
  name: string;
  tagline: string;
  description: string;
  themeColor: string;
  currency: string;
  flatRateCents: number;
  freeShippingThresholdCents: number;
  processingDays: number;
  shipsFromCountry: string;
  autoFulfil: boolean;
  autoSyncStock: boolean;
  supportEmail: string;
  returnWindowDays: number;
}>;

/** One of the shop's own discount codes. `value` is a percentage or cents, per `type`. */
export type MerchantDiscount = {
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

export type MerchantDiscountInput = {
  code: string;
  type: string;
  value: number;
  minSubtotalCents: number;
  maxUses: number | null;
  expiresAt: string | null;
};

export type MerchantDiscountPatch = Partial<{
  active: boolean;
  expiresAt: string | null;
  maxUses: number | null;
  value: number;
}>;

/** A stored supplier secret, masked: the plaintext is write-only and never returned. */
export type MerchantCredential = {
  id: number;
  provider: string;
  label: string;
  last4: string;
  createdAt: string;
  updatedAt: string;
};

export type MerchantCredentialsPayload = { credentials: MerchantCredential[]; configured: boolean };

export type MerchantCredentialInput = { provider: string; label: string; secret: string };

/* --------------------------------------------------------- storefront layout */

export type LayoutTheme = {
  accent: string;
  mode: "light" | "dark";
  backgroundEffect: "none" | "creator-glow" | "ignacio-flame";
  font: "sans" | "serif" | "mono";
  radius: "sharp" | "soft" | "round";
  density: "compact" | "comfortable";
  contentWidth: "standard" | "wide" | "full";
  sectionSpacing: "tight" | "balanced" | "airy";
  textScale: "normal" | "large" | "largest";
  contrast: "standard" | "high";
  reduceMotion: boolean;
};

export type LayoutListItem = Record<string, string | number | boolean>;
export type LayoutPropValue = string | number | boolean | LayoutListItem[];

export type LayoutSection = {
  id: string;
  type: string;
  visible: boolean;
  props: Record<string, LayoutPropValue>;
};

export type FreeformNodeType =
  | "container"
  | "grid"
  | "card"
  | "heading"
  | "text"
  | "image"
  | "button"
  | "badge"
  | "divider"
  | "spacer"
  | "shape";

export type FreeformScalar = string | number | boolean;
export type FreeformNode = {
  id: string;
  type: FreeformNodeType;
  props: Record<string, FreeformScalar>;
  children: FreeformNode[];
};
export type FreeformDocument = { version: 1; nodes: FreeformNode[] };

export type StorefrontChromeLink = { label: string; href: string };
export type StorefrontChrome = {
  headerLinks: StorefrontChromeLink[];
  footerLinks: StorefrontChromeLink[];
  footerNote: string;
  showStoreName: boolean;
  showCart: boolean;
  showChannelSwitcher: boolean;
};

export type StoreLayout = {
  version: number;
  theme: LayoutTheme;
  chrome: StorefrontChrome;
  sections: LayoutSection[];
};

export type LayoutResponse = { layout: StoreLayout };
