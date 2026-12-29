/**
 * Shared types for the admin setup guide.
 *
 * The guide is content, not code: research modules export plain data that the
 * /admin/setup page renders. Every factual claim about a third-party price must
 * carry at least one `sources` entry pointing at the page it was read from.
 */

export type Source = {
  label: string;
  url: string;
};

export type Supplier = {
  /** Display name, e.g. "CJ Dropshipping". */
  name: string;
  /** Canonical marketing or pricing URL. */
  url: string;
  /** One line on who this fits. */
  bestFor: string;
  /** Headline pricing in plain words, e.g. "Free plan; $1.50 per fulfilled order on Plus". */
  pricing: string;
  /** Named plans with their price, when the vendor publishes them. */
  plans?: { name: string; price: string; note?: string }[];
  /** Fees charged on top of the plan, e.g. payment or transaction fees. */
  fees?: string;
  /** What you get without paying. */
  freeTier?: string;
  /** Shipping model, regions and typical delivery window. */
  shipping: string;
  /** How it connects to a store, e.g. "Shopify app, WooCommerce plugin, REST API". */
  integration: string;
  /** Public API documentation, when it exists. */
  apiDocs?: string;
  /** Product niches the supplier is strongest in. */
  niches?: string[];
  pros: string[];
  cons: string[];
  /** Where every claim above came from. Required. */
  sources: Source[];
};

export type PaymentProvider = {
  name: string;
  url: string;
  /** Headline rate, e.g. "2.9% + 30¢ per successful card charge". */
  pricing: string;
  /** Fixed and percentage fees broken out. */
  fees: { label: string; amount: string; note?: string }[];
  /** How long money takes to reach the bank. */
  payout: string;
  /** Countries supported, in plain words. */
  availability: string;
  /** What the merchant must supply to activate the account. */
  requirements: string[];
  /** Chargeback, reserve or hold behaviour worth knowing before launch. */
  risks: string[];
  sources: Source[];
};

export type CostItem = {
  label: string;
  /** Low end of the monthly or per-order cost, in USD, as published. */
  amount: string;
  cadence: "monthly" | "annual" | "per-order" | "one-off" | "percent";
  note?: string;
  sources: Source[];
};

export type SetupStep = {
  /** Stable id, used as the checklist key. */
  id: string;
  /** Phase label, e.g. "Foundations", "Payments", "Launch". */
  phase: string;
  title: string;
  /** What to do, in one or two sentences. */
  detail: string;
  /** Concrete acceptance check so the step can be marked done honestly. */
  doneWhen: string;
  /** Realistic effort. */
  time: string;
  /** What it costs, in plain words. */
  cost?: string;
  links?: Source[];
  /** Anything that bites people who skip this. */
  gotcha?: string;
};

export type EconomicsAssumption = {
  label: string;
  /** Typical or benchmark value, with units, e.g. "2.5%". */
  value: string;
  note?: string;
  sources: Source[];
};
