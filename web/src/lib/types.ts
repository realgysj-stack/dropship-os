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

export type OrderTimelineStep = { label: string; at: string; done: boolean };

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
