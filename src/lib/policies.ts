/**
 * The single source of truth for store policy content.
 *
 * Both the `GET /api/policies/[slug]` endpoint and the customer-facing policy page read from
 * this module, and the assistant grounds policy answers in `policyFactsBlock()`. Nothing else
 * in the codebase should hold a copy of this prose.
 *
 * Wording here is the published copy. It is moved verbatim from the policy page and the policies
 * API; only formatting has been normalised. Do not reword it without publishing a new
 * `updatedAt` date.
 */

export type PolicyDoc = {
  slug: string;
  title: string;
  updatedAt: string;
  sections: { heading: string; body: string }[];
};

/** The order the policy pages are listed and statically generated in. */
export const POLICY_SLUGS: string[] = ["shipping", "returns", "sourcing", "contact", "privacy", "terms"];

/** The date the current policy wording was published. Static, like the copy itself. */
const POLICY_UPDATED_AT = "2026-12-01T00:00:00.000Z";

/**
 * A policy's opening paragraph has no heading on the published page, so it is stored as a
 * section with an empty heading. Consumers render that section as the lead paragraph and
 * concatenate the headed sections after it.
 */
const INTRO_HEADING = "";

/**
 * Flat standard shipping in cents, as published in the Shipping policy ("a flat $6.95 applies").
 * src/lib/pricing.ts is the pricing source of truth and charges the same figure; keep the two in
 * step. Never hardcode this number in the assistant — read it from here.
 */
export const POLICY_FLAT_SHIPPING_CENTS = 695;

/**
 * The free-shipping threshold published in the Shipping policy ("free standard shipping on orders
 * over $75"), in cents. The live threshold is the `freeShippingThreshold` store setting, whose
 * seeded value matches this figure; the published copy is prose and must be edited deliberately
 * if the setting changes.
 */
export const POLICY_FREE_SHIPPING_CENTS = 7500;

type PolicySource = { slug: string; title: string; intro: string; sections: { heading: string; body: string }[] };

const POLICY_SOURCES: PolicySource[] = [
  {
    slug: "shipping",
    title: "Shipping",
    intro: "Every order is routed to the warehouse that can reach you fastest, then shipped with a tracked carrier.",
    sections: [
      { heading: "Delivery windows", body: "US orders typically arrive in 3-5 business days. UK and EU orders in 4-8 business days. Rest of world 6-12 business days. Handing time is under 24 hours on business days." },
      { heading: "Costs", body: "Free standard shipping on orders over $75. Below that a flat $6.95 applies. Express options are quoted at checkout where the supplier supports them." },
      { heading: "Tracking", body: "A tracking number is emailed as soon as the supplier dispatches. You can also track any order from the Track order page using your order number and email." },
      { heading: "Customs", body: "Duties and import taxes for non-domestic shipments are the responsibility of the recipient unless collected at checkout." },
    ],
  },
  {
    slug: "returns",
    title: "Returns & refunds",
    intro: "If something isn't right, we'll fix it. Thirty days, no interrogation.",
    sections: [
      { heading: "The window", body: "Return any unused item in its original packaging within 30 days of delivery for a full refund or exchange." },
      { heading: "How to start", body: "Email support with your order number and a photo if the item arrived damaged. We issue a prepaid label within one business day." },
      { heading: "Refund timing", body: "Refunds are issued to the original payment method within 3-5 business days of the returned item being scanned by the carrier." },
      { heading: "Exceptions", body: "Personal care items that have been opened, and final-sale items, can't be returned for hygiene reasons." },
    ],
  },
  {
    slug: "sourcing",
    title: "How we source",
    intro: "A small catalogue is a deliberate choice. Everything here has been ordered, used and re-ordered.",
    sections: [
      { heading: "Supplier vetting", body: "We only work with suppliers with a reliability score above 90, verified business registration and a track record of dispatch within 24 hours." },
      { heading: "Sample testing", body: "Each product is ordered to our office and used for at least two weeks before it goes live. Anything that feels disposable doesn't make the cut." },
      { heading: "Ongoing checks", body: "Reliability, lead time and defect rate are reviewed monthly. Suppliers below threshold are paused and their products re-routed." },
      { heading: "Pricing honesty", body: "We price on a fixed markup over landed cost, not on what the market will bear. Compare-at prices reflect genuine prior pricing." },
    ],
  },
  {
    slug: "contact",
    title: "Contact",
    intro: "Real people, usually within a few hours.",
    sections: [
      { heading: "Support", body: "Email support@elbertostore.com or use the chat widget on any product page. Hours are 8am-8pm UTC, seven days." },
      { heading: "Order changes", body: "Need to change an address? Reply to your confirmation email within 60 minutes and we'll intercept the supplier order." },
      { heading: "Wholesale", body: "For volumes above 50 units email wholesale@elbertostore.com with your company details." },
      { heading: "Press", body: "Product samples and imagery: press@elbertostore.com." },
    ],
  },
  {
    slug: "privacy",
    title: "Privacy",
    intro: "We collect the minimum needed to ship an order and improve the store.",
    sections: [
      { heading: "What we collect", body: "Name, email, shipping address, order history and basic analytics. Payment details are handled by our payment processor and never stored on our servers." },
      { heading: "How we use it", body: "To fulfil orders, provide support, prevent fraud and send order updates. Marketing email is opt-in only." },
      { heading: "Sharing", body: "We share the shipping details required with the supplier fulfilling your order and with the carrier. We never sell personal data." },
      { heading: "Your rights", body: "Request a copy or deletion of your data any time by emailing privacy@elbertostore.com. We respond within 30 days." },
    ],
  },
  {
    slug: "terms",
    title: "Terms",
    intro: "The short version: we sell goods, you pay for them, both sides act in good faith.",
    sections: [
      { heading: "Orders", body: "An order is an offer to buy. We accept it when we send the confirmation email. If an item is mispriced or unavailable we may cancel and refund in full." },
      { heading: "Pricing", body: "All prices are in USD and include applicable sales tax where required. Shipping is calculated at checkout." },
      { heading: "Liability", body: "Our liability is limited to the value of the order. Nothing here limits rights you have under consumer law." },
      { heading: "Governing law", body: "These terms are governed by the laws of the jurisdiction in which the store operator is registered." },
    ],
  },
];

/** Every policy, in `POLICY_SLUGS` order, with the opening paragraph as a headingless section. */
export const ALL_POLICIES: PolicyDoc[] = POLICY_SOURCES.map((source) => ({
  slug: source.slug,
  title: source.title,
  updatedAt: POLICY_UPDATED_AT,
  sections: [{ heading: INTRO_HEADING, body: source.intro }, ...source.sections],
}));

/** Look a policy up by slug; unknown slugs return null so callers can answer 404 or notFound(). */
export function getPolicy(slug: string): PolicyDoc | null {
  return ALL_POLICIES.find((policy) => policy.slug === slug) ?? null;
}

/** True for a headingless section, i.e. the policy's opening paragraph. */
export function isLeadSection(section: { heading: string }): boolean {
  return section.heading === INTRO_HEADING;
}

function dollars(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

/**
 * Plain-text policy facts for grounding an assistant reply. No markdown, stable wording, and no
 * figures invented here: the rates come from the constants above and the windows from the
 * published Shipping and Returns copy.
 */
export function policyFactsBlock(): string {
  return [
    `STORE POLICIES, published ${POLICY_UPDATED_AT.slice(0, 10)}`,
    `DELIVERY WINDOWS: US orders typically arrive in 3-5 business days, UK and EU orders in 4-8 business days, and the rest of the world in 6-12 business days. Handling time is under 24 hours on business days.`,
    `SHIPPING COST: standard shipping is free on orders over ${dollars(POLICY_FREE_SHIPPING_CENTS)}; below that a flat ${dollars(
      POLICY_FLAT_SHIPPING_CENTS,
    )} applies. Express options are quoted at checkout where the supplier supports them.`,
    `RETURN WINDOW: return any unused item in its original packaging within 30 days of delivery for a full refund or exchange.`,
    `RETURN EXCLUSIONS: personal care items that have been opened, and final-sale items, cannot be returned for hygiene reasons.`,
    `RETURN LABELS: email support with your order number and a photo if the item arrived damaged; a prepaid label is issued within one business day.`,
    `REFUND TIMING: refunds are issued to the original payment method within 3-5 business days of the returned item being scanned by the carrier.`,
    `SUPPORT ADDRESS: support@elbertostore.com, published on the Contact policy page. Hours are 8am-8pm UTC, seven days.`,
  ].join("\n");
}
