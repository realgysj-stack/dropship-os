export type Variant = {
  id: number;
  name: string;
  sku: string;
  priceDelta: number;
  inventory: number;
  swatch: string;
};

export type Product = {
  id: number;
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  category: string;
  tags: string[];
  price: number;
  compareAt: number | null;
  cost: number;
  supplierId: number | null;
  ownerStoreId: number | null;
  supplierName: string | null;
  supplierSku: string;
  inventory: number;
  status: string;
  rating: number;
  reviews: number;
  hero: string;
  images: string[];
  features: string[];
  variants: Variant[];
  createdAt: string;
};

export type Store = {
  id: number;
  slug: string;
  name: string;
  tagline: string;
  description: string;
  isMaster: boolean;
  ownerUserId: number | null;
  status: string;
  themeColor: string;
  currency: string;
  createdAt: string;
};

export type StoreListing = {
  id: number;
  storeId: number;
  productId: number;
  price: number;
  visible: boolean;
  createdAt: string;
};

export type CartLine = {
  id: number;
  productId: number;
  slug: string;
  title: string;
  variantId: number | null;
  variantName: string;
  image: string;
  qty: number;
  unitPrice: number;
  inventory: number;
};

export type OrderStatus = "pending" | "processing" | "shipped" | "delivered" | "cancelled";

export type OrderSummary = {
  id: number;
  number: string;
  email: string;
  customerName: string;
  status: OrderStatus;
  paymentStatus: string;
  total: number;
  itemCount: number;
  createdAt: string;
  trackingNumber: string | null;
  carrier: string | null;
};

export type OrderItem = {
  id: number;
  productId: number | null;
  slug: string | null;
  title: string;
  variant: string;
  image: string;
  qty: number;
  unitPrice: number;
  cost: number;
  fulfillmentStatus: string;
  supplierName: string | null;
  supplierOrderId: string | null;
};

export type OrderDetail = OrderSummary & {
  subtotal: number;
  shipping: number;
  discount: number;
  tax: number;
  cost: number;
  discountCode: string | null;
  notes: string;
  address: { line1?: string; city?: string; region?: string; postal?: string; country?: string };
  items: OrderItem[];
};

/**
 * The confirmed cart shape the cart API returns and the storefront client mirrors. The assistant
 * carries this on a reply after a cart-changing tool call so the UI can update without a reload.
 */
export type Cart = {
  lines: {
    id: number;
    productId: number;
    slug: string;
    title: string;
    image: string;
    variantName: string;
    qty: number;
    unitPriceCents: number;
    lineTotalCents: number;
    inventory: number;
  }[];
  subtotalCents: number;
  discountCents: number;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
  freeShippingThresholdCents: number;
  discountCode: string | null;
  discountMessage: string | null;
};
