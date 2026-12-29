import type { CostItem, EconomicsAssumption } from "../setup-types";

/**
 * Recurring and per-order costs to budget for.
 *
 * Every figure below was read from the page linked in `sources` on 2026-12-29.
 * Prices are USD unless the note says otherwise; where a vendor publishes a
 * range (monthly vs yearly billing, plan tiers) the range is given as published.
 */
export const COSTS: CostItem[] = [
  {
    label: "Store platform subscription (Shopify Basic)",
    amount: "$29–$39 per month",
    cadence: "monthly",
    note: "Basic is $29/month billed yearly or $39/month billed monthly. Card rates on Basic start at 2.9% + 30¢. Grow is $79–$105 and Advanced $299–$399 per month.",
    sources: [{ label: "Shopify pricing", url: "https://www.shopify.com/pricing" }],
  },
  {
    label: "Domain name (.com, at cost)",
    amount: "$11.17 per year",
    cadence: "annual",
    note: "Cloudflare Registrar sells .com at the registry plus ICANN fee with no markup; registration, renewal and transfer are all $11.17. Requires using Cloudflare nameservers.",
    sources: [
      { label: "Cloudflare Registrar domain prices", url: "https://pricing.registrar.cloudflare.com/" },
    ],
  },
  {
    label: "Business email (Google Workspace Business Starter)",
    amount: "$7–$8.40 per user per month",
    cadence: "monthly",
    note: "$7/user/month on the annual plan, $8.40/user/month on the flexible month-to-month plan, before tax. Zoho Mail Lite is a cheaper option at $1/user/month billed yearly.",
    sources: [
      {
        label: "Google Workspace billing plans",
        url: "https://knowledge.workspace.google.com/admin/billing/compare-flexible-and-annual-fixed-term-payment-plans",
      },
      { label: "Zoho Mail pricing", url: "https://www.zoho.com/mail/zohomail-pricing.html" },
    ],
  },
  {
    label: "Paid ads (Meta) — minimum viable daily budget",
    amount: "$25+ per day",
    cadence: "monthly",
    note: "Meta sets no single minimum: it varies by country, objective, bid strategy and budget type, and Ads Manager shows the exact floor. Meta's stated best practice is a daily budget at least 5× your cost per result goal, so a $5 goal needs $25/day.",
    sources: [
      {
        label: "Meta Business Help — best practices for minimum budgets",
        url: "https://business.facebook.com/business/help/203183363050448/",
      },
    ],
  },
  {
    label: "Email marketing app (Klaviyo)",
    amount: "$0–$20 per month",
    cadence: "monthly",
    note: "Free up to 250 active profiles and 500 email sends a month. The Email plan is $20/month at 500 active profiles with 5,000 sends, and rises with list size ($30 at 1,000, $100 at 5,000, $150 at 10,000).",
    sources: [{ label: "Klaviyo pricing", url: "https://www.klaviyo.com/uk/pricing" }],
  },
  {
    label: "3PL pick and pack",
    amount: "$3.21 per order + $0.48 per extra item",
    cadence: "per-order",
    note: "2026 survey average for a one-item direct-to-consumer order, before postage; $0.48 for each additional item. Storage averages $19.37 per pallet per month and, where a monthly minimum applies, $752.08. Returns processing averages $3.56 per single-item return.",
    sources: [
      { label: "Fulfill.com 3PL pricing benchmark", url: "https://www.fulfill.com/3pl-pricing" },
    ],
  },
  {
    label: "Virtual assistant (Philippines)",
    amount: "$480–$900 per month",
    cadence: "monthly",
    note: "Beginner full-time virtual assistant, equivalent to $3–$5/hour. Intermediate VAs run $800–$1,100 a month and experts $1,200–$2,000. An ecommerce VA specifically is $4.50–$7/hour at beginner level.",
    sources: [
      {
        label: "OnlineJobs.ph virtual assistant salary guide",
        url: "https://blog.onlinejobs.ph/comprehensive-guide-to-virtual-assistant-salaries-in-the-philippines/",
      },
    ],
  },
  {
    label: "Accounting software (QuickBooks Online Simple Start)",
    amount: "$38 per month",
    cadence: "monthly",
    note: "List price for one user, billed monthly; QuickBooks was advertising 50% off for the first three months at $19/month. Includes profit and loss reporting and automated bookkeeping.",
    sources: [
      { label: "QuickBooks Online pricing", url: "https://quickbooks.intuit.com/pricing/" },
    ],
  },
];

/**
 * Benchmarks that drive the profit calculator defaults.
 *
 * Each value states the benchmark as published, with the unit. Where the
 * underlying source reports a distribution, the spread is included in `value`
 * or `note` rather than collapsed to a single invented number.
 */
export const ASSUMPTIONS: EconomicsAssumption[] = [
  {
    label: "Product cost as a share of retail price",
    value: "50%–80% of retail (20%–50% gross margin)",
    note: "Shopify describes dropshipping margins as sitting around 20% to 50% depending on supplier and category, which leaves product cost at half to four-fifths of the sale price. That is gross margin: it excludes shipping, payment fees and ad spend, which come out on top.",
    sources: [
      {
        label: "Shopify — is dropshipping worth it",
        url: "https://www.shopify.com/blog/is-dropshipping-worth-it",
      },
    ],
  },
  {
    label: "Payment processing fee",
    value: "2.9% + $0.30 per transaction",
    note: "Stripe's standard rate for successful domestic card charges. Shopify Payments on the Basic plan starts at the same 2.9% + 30¢.",
    sources: [
      { label: "Stripe pricing", url: "https://stripe.com/pricing" },
      { label: "Shopify pricing", url: "https://www.shopify.com/pricing" },
    ],
  },
  {
    label: "Return and refund rate (online retail)",
    value: "19.3% of online sales",
    note: "NRF and Happy Returns project 19.3% of online sales returned in 2025, against $849.9 billion of total retail returns. Category matters far more than the average: apparel runs several times the rate of beauty or food.",
    sources: [
      {
        label: "NRF 2025 Retail Returns Landscape",
        url: "https://nrf.com/research/2025-retail-returns-landscape",
      },
    ],
  },
  {
    label: "Chargeback rate",
    value: "0.6%–1.0% of transactions",
    note: "Stripe puts average ecommerce chargeback rates in this band and warns that crossing the 1.5% threshold enforced by Visa and Mastercard triggers penalties and monitoring programmes.",
    sources: [
      {
        label: "Stripe — what is an average chargeback rate",
        url: "https://stripe.com/resources/more/what-is-an-average-chargeback-rate-a-guide-for-ecommerce-businesses",
      },
    ],
  },
  {
    label: "Average conversion rate",
    value: "1.3% of sessions; 2.8%+ for the top 20%",
    note: "Littledata's Shopify benchmark study, cited by Shopify in November 2026. Category averages range from 1.1% for fashion and home to 2.8% for beauty and skincare.",
    sources: [
      { label: "Shopify ecommerce benchmarks", url: "https://www.shopify.com/blog/ecommerce-benchmarks" },
    ],
  },
  {
    label: "Average order value",
    value: "$107 median; $289+ for the top 20%",
    note: "Median across 530 Shopify stores over the 90 days to 19 December 2026. Category medians run from $61 (beauty and skincare) to $203 (home and furniture), so pick the band that matches the niche.",
    sources: [
      { label: "Littledata average order value benchmarks", url: "https://www.littledata.io/benchmarks/average-order-value" },
    ],
  },
  {
    label: "Break-even ROAS",
    value: "1 ÷ gross profit margin",
    note: "Break-even ROAS = 1 / gross profit margin, where gross profit margin = (revenue − variable costs) / revenue and variable costs include COGS, shipping and fees. Shopify's worked example: 40% margin gives 1 / 0.40 = 2.5, so 2.5 is the break-even ROAS. Using contribution margin instead of gross margin gives a higher, stricter floor.",
    sources: [
      {
        label: "Shopify break-even ROAS calculator",
        url: "https://www.shopify.com/blog/break-even-roas-calculator",
      },
    ],
  },
];
