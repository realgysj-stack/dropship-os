import { describe, expect, it } from "vitest";
import { calculateProfit, type ProfitInput } from "@/lib/profit";

function input(overrides: Partial<ProfitInput> = {}): ProfitInput {
  return {
    priceCents: 4000,
    productCostCents: 1200,
    shippingChargedCents: 0,
    shippingPaidCents: 500,
    paymentFeePercent: 2.9,
    paymentFeeFixedCents: 30,
    platformFeePercent: 0,
    refundRatePercent: 0,
    adCostPerOrderCents: 800,
    ordersPerMonth: 100,
    ...overrides,
  };
}

describe("calculateProfit", () => {
  it("computes contribution margin from every cost", () => {
    // 4000 revenue - 1200 product - 500 shipping - (116 + 30 fee) - 800 ads = 1354
    const result = calculateProfit(input());
    expect(result.grossRevenueCents).toBe(4000);
    expect(result.paymentFeeCents).toBe(146);
    expect(result.contributionCents).toBe(1354);
    expect(result.marginPercent).toBeCloseTo(33.85, 2);
  });

  it("adds shipping charged to revenue and shipping paid to cost", () => {
    const result = calculateProfit(input({ shippingChargedCents: 695, shippingPaidCents: 900 }));
    expect(result.grossRevenueCents).toBe(4695);
    // fee = round(4695 * 2.9%) + 30 = 136 + 30
    expect(result.paymentFeeCents).toBe(166);
    expect(result.contributionCents).toBe(4695 - 1200 - 900 - 166 - 800);
  });

  it("rounds percentage fees to the nearest cent", () => {
    const result = calculateProfit(input({ priceCents: 1999, paymentFeePercent: 2.9, paymentFeeFixedCents: 30 }));
    // 1999 * 0.029 = 57.971 -> 58
    expect(result.paymentFeeCents).toBe(88);
  });

  it("rounds refund loss to the nearest cent", () => {
    const result = calculateProfit(input({ priceCents: 1999, refundRatePercent: 3 }));
    // 1999 * 3% = 59.97 -> 60
    expect(result.refundLossCents).toBe(60);
    expect(result.netRevenueCents).toBe(1939);
  });

  it("charges platform fees on gross revenue", () => {
    const result = calculateProfit(input({ platformFeePercent: 2, refundRatePercent: 10 }));
    // 4000 * 2% = 80, refund loss 400
    expect(result.platformFeeCents).toBe(80);
    expect(result.refundLossCents).toBe(400);
    expect(result.netRevenueCents).toBe(3600);
    expect(result.contributionCents).toBe(3600 - 1200 - 500 - 146 - 80 - 800);
  });

  it("handles a zero price without dividing by zero", () => {
    const result = calculateProfit(
      input({ priceCents: 0, shippingChargedCents: 0, adCostPerOrderCents: 0, productCostCents: 500 }),
    );
    expect(result.grossRevenueCents).toBe(0);
    expect(result.paymentFeeCents).toBe(0);
    expect(result.marginPercent).toBe(0);
    expect(result.breakevenRoas).toBeNull();
  });

  it("reports a negative margin when costs exceed revenue", () => {
    const result = calculateProfit(input({ priceCents: 1000, productCostCents: 900, adCostPerOrderCents: 1200 }));
    expect(result.contributionCents).toBeLessThan(0);
    expect(result.marginPercent).toBeLessThan(0);
    expect(result.breakevenRoas).toBeNull();
  });

  it("can lose money on paper even with no ad spend", () => {
    const result = calculateProfit(
      input({ priceCents: 500, productCostCents: 400, shippingPaidCents: 300, adCostPerOrderCents: 0 }),
    );
    expect(result.contributionCents).toBeLessThan(0);
    expect(result.breakevenRoas).toBeNull();
  });

  it("computes breakeven ROAS from pre-ad profit", () => {
    // affordable ad spend = 4000 - 1200 - 500 - 146 = 2154
    const result = calculateProfit(input({ adCostPerOrderCents: 0 }));
    expect(result.breakevenRoas).toBeCloseTo(4000 / 2154, 6);
  });

  it("projects monthly profit at the chosen order volume", () => {
    const result = calculateProfit(input({ ordersPerMonth: 250 }));
    expect(result.ordersPerMonth).toBe(250);
    expect(result.monthlyProfitCents).toBe(1354 * 250);
    expect(result.monthlyRevenueCents).toBe(4000 * 250);
  });

  it("treats invalid or negative input as zero", () => {
    const result = calculateProfit(
      input({
        priceCents: Number.NaN,
        productCostCents: -500,
        shippingPaidCents: Number.POSITIVE_INFINITY,
        paymentFeePercent: -1,
        ordersPerMonth: -10,
      }),
    );
    expect(result.grossRevenueCents).toBe(0);
    expect(result.variableCostCents).toBe(0);
    expect(result.ordersPerMonth).toBe(0);
    expect(result.monthlyProfitCents).toBe(0);
    expect(Number.isFinite(result.marginPercent)).toBe(true);
  });

  it("omits the fixed fee when nothing is charged", () => {
    const result = calculateProfit(input({ priceCents: 0, shippingChargedCents: 0 }));
    expect(result.paymentFeeCents).toBe(0);
  });
});
