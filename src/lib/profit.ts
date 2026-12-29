/**
 * Unit economics for a single dropshipping order.
 *
 * All money is integer cents; all rates are percentages (2.9 means 2.9%).
 * The model is deliberately simple so a merchant can audit it:
 *
 * - Gross revenue is what the customer pays, including shipping charged.
 * - Refunds are modelled as an expected loss: `refundRate` percent of gross
 *   revenue is returned to customers. Supplier and fee costs are not recovered
 *   on refunded orders, which makes the estimate conservative.
 * - Card and platform fees are charged on gross revenue, including refunded
 *   orders, for the same conservative reason (fixed fees are rarely returned).
 * - Ad spend is a per-order cost, so contribution margin is profit after ads.
 */

export type ProfitInput = {
  /** What the customer pays for the product, in cents. */
  priceCents: number;
  /** Supplier product cost, in cents. */
  productCostCents: number;
  /** Shipping charged to the customer, in cents. */
  shippingChargedCents: number;
  /** Shipping paid to the supplier or carrier, in cents. */
  shippingPaidCents: number;
  /** Payment processor percentage fee, e.g. 2.9. */
  paymentFeePercent: number;
  /** Payment processor fixed fee per order, in cents. */
  paymentFeeFixedCents: number;
  /** Marketplace or platform percentage fee, e.g. 2. */
  platformFeePercent: number;
  /** Share of orders expected to be refunded, e.g. 3. */
  refundRatePercent: number;
  /** Advertising cost attributed to one order, in cents. */
  adCostPerOrderCents: number;
  /** Orders per month used for the monthly projection. */
  ordersPerMonth?: number;
};

export type ProfitResult = {
  /** Revenue before refunds, in cents. */
  grossRevenueCents: number;
  /** Expected refunded revenue, in cents. */
  refundLossCents: number;
  /** Revenue kept after expected refunds, in cents. */
  netRevenueCents: number;
  /** Payment processor fee, in cents. */
  paymentFeeCents: number;
  /** Platform fee, in cents. */
  platformFeeCents: number;
  /** Payment plus platform fees, in cents. */
  totalFeesCents: number;
  /** Product plus shipping plus fee costs, before ad spend, in cents. */
  variableCostCents: number;
  /** Profit per order after every cost including ads, in cents. */
  contributionCents: number;
  /** Contribution as a share of gross revenue, in percent. */
  marginPercent: number;
  /** Revenue required per dollar of ad spend to break even, or null when impossible. */
  breakevenRoas: number | null;
  /** Contribution multiplied by orders per month, in cents. */
  monthlyProfitCents: number;
  /** Gross revenue multiplied by orders per month, in cents. */
  monthlyRevenueCents: number;
  /** Orders per month used in the projection. */
  ordersPerMonth: number;
};

/** Non-negative, finite cents. Bad input becomes zero rather than NaN. */
function cents(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

/** Non-negative, finite percentage. */
function rate(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** Collapse negative zero so callers never see -0 in totals. */
function zeroSafe(value: number): number {
  return value === 0 ? 0 : value;
}

export function calculateProfit(input: ProfitInput): ProfitResult {
  const price = cents(input.priceCents);
  const shippingCharged = cents(input.shippingChargedCents);
  const productCost = cents(input.productCostCents);
  const shippingPaid = cents(input.shippingPaidCents);
  const paymentFixed = cents(input.paymentFeeFixedCents);
  const adCost = cents(input.adCostPerOrderCents);
  const ordersPerMonth = Math.max(0, Math.round(Number.isFinite(input.ordersPerMonth ?? 0) ? (input.ordersPerMonth ?? 0) : 0));

  const grossRevenue = price + shippingCharged;
  const refundLoss = Math.round((grossRevenue * rate(input.refundRatePercent)) / 100);
  const netRevenue = grossRevenue - refundLoss;

  const paymentFee = Math.round((grossRevenue * rate(input.paymentFeePercent)) / 100) + (grossRevenue > 0 ? paymentFixed : 0);
  const platformFee = Math.round((grossRevenue * rate(input.platformFeePercent)) / 100);

  const variableCost = productCost + shippingPaid + paymentFee + platformFee;
  const contribution = netRevenue - variableCost - adCost;

  const marginPercent = grossRevenue > 0 ? (contribution / grossRevenue) * 100 : 0;

  // Ad spend the order can absorb before contribution reaches zero.
  const affordableAdSpend = netRevenue - variableCost;
  const breakevenRoas = affordableAdSpend > 0 ? grossRevenue / affordableAdSpend : null;

  return {
    grossRevenueCents: grossRevenue,
    refundLossCents: refundLoss,
    netRevenueCents: netRevenue,
    paymentFeeCents: paymentFee,
    platformFeeCents: platformFee,
    totalFeesCents: paymentFee + platformFee,
    variableCostCents: variableCost,
    contributionCents: contribution,
    marginPercent,
    breakevenRoas,
    monthlyProfitCents: zeroSafe(contribution * ordersPerMonth),
    monthlyRevenueCents: zeroSafe(grossRevenue * ordersPerMonth),
    ordersPerMonth,
  };
}
