import type { Supplier } from "../setup-types";

/**
 * Sourcing platforms, group A. Populated from vendor pricing pages.
 *
 * Prices and fees verified 2026-12-29 against each vendor's own pricing or
 * help pages. Every figure below is quoted as the vendor publishes it; where a
 * vendor does not publish a price, the entry says "not published" instead of
 * estimating. Each supplier carries the exact pages the claims were read from.
 */
export const SUPPLIERS_A: Supplier[] = [
  {
    name: "AliExpress + DSers",
    url: "https://www.dsers.com/pricing",
    bestFor:
      "Testing products on the thinnest possible budget, where you accept long transit times in exchange for the widest catalogue.",
    pricing:
      "DSers automation is free on Basic, then $19.9, $49.90 and $499.9 per month; AliExpress orders are paid per item at the supplier's listed price plus shipping.",
    plans: [
      {
        name: "Basic",
        price: "Free",
        note: "3 stores, 3K products, 1 sales channel, 1 supplier account, manual pricing tools and 7-day tracking sync.",
      },
      {
        name: "Advanced",
        price: "$19.9/month",
        note: "10 stores, 20K products, auto pricing and stock sync, 14-day tracking sync.",
      },
      {
        name: "Pro",
        price: "$49.90/month",
        note: "25 stores, 75K products, 3 sales channels, 50 AI optimisations a month, 21-day tracking sync.",
      },
      {
        name: "Enterprise",
        price: "$499.9/month",
        note: "50 stores, 100K products, 5 sales channels, 200 AI optimisations a month, top-priority support.",
      },
    ],
    fees: "DSers publishes no per-order or commission fee; you pay the AliExpress supplier's listed price plus shipping on each order.",
    freeTier:
      "DSers Basic is free with 3 stores and 3K products, but it has manual pricing tools only — automatic price and stock sync start on Advanced.",
    shipping:
      "Supplier-dependent: DSers previews each supplier's shipping methods and costs before you order, and the AliExpress supplier ships direct to your customer.",
    integration:
      "Shopify or Wix store connection, a Chrome extension product importer, and an Open API for custom apps.",
    apiDocs: "https://www.dsers.com/developers",
    niches: [
      "Consumer electronics",
      "Home & garden",
      "Toys & hobbies",
      "Women's clothing",
      "Jewelry & accessories",
    ],
    pros: [
      "The only genuinely $0 route here: free DSers plan plus no AliExpress subscription, so your first test costs product and shipping only.",
      "Bulk order processing and supplier mapping are built for AliExpress, which is where most of the catalogue sits.",
      "Shipping cost and method are shown per supplier before you commit, so you can avoid the slowest lines.",
      "Paid tiers are cheap relative to competitors — $19.9/month already adds automatic price and stock sync.",
    ],
    cons: [
      "You are buying from marketplace sellers, not a vetted supplier network; product and packaging quality varies listing by listing.",
      "Transit times are whatever the AliExpress listing quotes and can run for weeks, which drives refunds and chargebacks.",
      "Free and Advanced plans support only one sales channel, so multi-store operators jump to Pro.",
      "DSers automates orders but does not hold stock or inspect goods, so quality control is entirely on you.",
    ],
    sources: [
      { label: "DSers pricing", url: "https://www.dsers.com/pricing" },
      { label: "DSers developer programme", url: "https://www.dsers.com/developers" },
      { label: "DSers MCP connection requirements", url: "https://www.dsers.com/mcp-server" },
      {
        label: "AliExpress dropshipping guide",
        url: "https://www.aliexpress.com/s/spot/article/aliexpress-for-dropshipping-1373762169",
      },
      { label: "AliExpress Dropshipping Center", url: "https://ds.aliexpress.com/" },
    ],
  },
  {
    name: "CJ Dropshipping",
    url: "https://cjdropshipping.com/prime",
    bestFor:
      "Sellers who want one supplier for sourcing, warehousing and fulfilment, including custom sourcing requests and print on demand.",
    pricing:
      "Core platform is $0.00/month; optional CJ Prime memberships are $15.99, $19.99 and $59.99 per month.",
    plans: [
      {
        name: "Free",
        price: "$0.00/month",
        note: "5 daily sourcing requests, free and unlimited listing, unlimited employee accounts and store authorisation, order monitoring, quality inspection.",
      },
      {
        name: "Plus",
        price: "$15.99/month (shown against a $59 reference price)",
        note: "10 extra daily sourcing requests, 5 VIP products, two $3-off-$10 coupons.",
      },
      {
        name: "Prime",
        price: "$19.99/month (shown against a $299 reference price)",
        note: "20 extra daily sourcing requests, 10 VIP products, 15 recommended products, five $3-off-$10 coupons.",
      },
      {
        name: "Advanced",
        price: "$59.99/month (shown against a $599 reference price)",
        note: "50 extra daily sourcing requests, 20 VIP products, 25 recommended products, ten $3-off-$10 coupons.",
      },
    ],
    fees: "CJ publishes no set-up fee, monthly fee, storage fee or per-item fee on the core service; the Prime memberships above are optional.",
    freeTier:
      "Free at $0.00/month with 5 daily sourcing requests, unlimited listing, unlimited store authorisation, order monitoring and quality inspection.",
    shipping:
      "CJ ships from China and overseas warehouses: its CJPacket line averages under 8 days to the USA, and local warehouse shipping is quoted at 2–4 days.",
    integration:
      "Connect a store from the CJ dashboard, or build against the documented CJ API; ERP connections are also listed.",
    apiDocs: "https://developers.cjdropshipping.com/",
    niches: ["General merchandise", "Print on demand", "Products needing custom sourcing"],
    pros: [
      "Free core account with unlimited product listing and unlimited store authorisation — no listing cap to work around.",
      "Quality inspection and order monitoring are included even on the free tier.",
      "Sourcing requests let you ask CJ to find or quote products that are not in the catalogue.",
      "Overseas warehouses cut delivery to 2–4 days for stocked items, which is a different league from marketplace shipping.",
    ],
    cons: [
      "Paid memberships mostly buy coupons, VIP products and more sourcing requests, not lower unit prices.",
      "The headline membership prices sit against much higher reference prices, so treat them as promotional and check renewal terms.",
      "Per-order product, shipping and warehouse service costs sit outside the membership and are the real cost driver.",
      "You are dependent on CJ's own stock and warehouse coverage, which varies by SKU and region.",
    ],
    sources: [
      { label: "CJ Prime membership pricing", url: "https://cjdropshipping.com/prime" },
      { label: "CJ developer documentation", url: "https://developers.cjdropshipping.com/" },
      { label: "CJ service and shipping overview", url: "https://cjdropshipping.com/ouroffers" },
      { label: "CJ Dropshipping homepage", url: "https://cjdropshipping.com/" },
    ],
  },
  {
    name: "Zendrop",
    url: "https://www.zendrop.com/pricing/",
    bestFor:
      "US-facing stores that want automated fulfilment and faster domestic delivery without managing supplier accounts themselves.",
    pricing:
      "Free plan at $0; Pro is $49/month or $399/year; Plus is $79/month or $549/year.",
    plans: [
      {
        name: "Free",
        price: "$0/month ($0/year)",
        note: "Limited access, 1M+ products, $100 in order credits, unlimited orders; no automated fulfilment listed.",
      },
      {
        name: "Pro",
        price: "$49/month or $399/year",
        note: "Automated fulfilment, custom branding, US products, print on demand, Zendrop AI, chargeback management.",
      },
      {
        name: "Plus",
        price: "$79/month or $549/year",
        note: "Everything in Pro plus live weekly coaching calls and Zendrop Academy.",
      },
    ],
    fees: "Product and shipping costs are paid per order; the pricing page publishes no separate transaction fee.",
    freeTier:
      "Free at $0/month with catalogue access, $100 in order credits, unlimited orders and 24/7 AI support, but automated fulfilment is not listed.",
    shipping:
      "Most orders ship from China at 10–15 business days to the US; US suppliers deliver in 3–5 business days to US addresses only.",
    integration:
      "Shopify app with automated fulfilment and tracking sync back to the store.",
    niches: ["US-warehoused products", "Print on demand", "Trending consumer products"],
    pros: [
      "US suppliers give 3–5 business day delivery to American customers, which is the main reason to pay for Zendrop.",
      "Automated fulfilment and tracking sync remove the manual supplier-order step that AliExpress/DSers still involves.",
      "Print on demand and custom branding sit inside the same catalogue and subscription.",
      "Free plan includes unlimited orders, so you can browse and test the workflow before paying.",
    ],
    cons: [
      "Automated fulfilment appears only on the paid Pro and Plus cards; the Free plan does not list it.",
      "China-fulfilled products still take 10–15 business days to the US, so the fast-shipping pitch only applies to US suppliers.",
      "US suppliers ship within the United States only, which rules them out for UK or EU customers.",
      "You are paying a monthly subscription before you have order volume to justify it.",
    ],
    sources: [
      { label: "Zendrop pricing", url: "https://www.zendrop.com/pricing/" },
      {
        label: "Zendrop shipping times by country",
        url: "https://support.zendrop.com/en/articles/8487356-zendrop-shipping-times-by-country",
      },
      { label: "Zendrop on the Shopify App Store", url: "https://apps.shopify.com/zendrop" },
    ],
  },
  {
    name: "Spocket",
    url: "https://www.spocket.co/pricing",
    bestFor:
      "Brands selling to US and EU customers who will pay a subscription for vetted local suppliers and branded invoices.",
    pricing:
      "Starter $39.99/month; Professional $59.99/month or $24/month billed annually; Empire $99.99/month or $57/month billed annually; Unicorn $299.99/month or $79/month billed annually.",
    plans: [
      {
        name: "Starter",
        price: "$39.99/month",
        note: "25 unique products, 0% transaction fee, AliExpress dropshipping, 24/7 chat and email support.",
      },
      {
        name: "Professional",
        price: "$59.99/month, or $24/month billed annually (Save $432)",
        note: "250 unique products, 25 premium products, supplier chat, branded invoice, VIP chat support.",
      },
      {
        name: "Empire",
        price: "$99.99/month, or $57/month billed annually (Save $516)",
        note: "10,000 unique and 10,000 premium products, eBay and Amazon dropshipping, Spocket Academy, unlimited orders.",
      },
      {
        name: "Unicorn",
        price: "$299.99/month, or $79/month billed annually (Save $2563)",
        note: "25,000 unique and 25,000 premium products, plus bulk checkout.",
      },
    ],
    fees: "0% transaction fee is published on every plan.",
    freeTier:
      "A free Basic plan exists, but paid features start after a 7-day trial; the free plan does not publish product allowances.",
    shipping:
      "Varies by product and supplier location; each listing shows processing and shipping time, and most suppliers are in the US and Europe.",
    integration:
      "Shopify app with one-click product import and automatic order sync with tracking.",
    niches: ["US and EU supplier catalogue", "Print on demand", "AliExpress-sourced products"],
    pros: [
      "0% transaction fee on every plan, so Spocket takes no cut of each order beyond the subscription.",
      "Supplier base is concentrated in the US and EU, which shortens delivery for Western customers.",
      "Branded invoices and supplier chat are included from Professional, which matters for a branded storefront.",
      "Annual billing is dramatically cheaper — Professional drops from $59.99 to $24/month.",
    ],
    cons: [
      "Entry price is high for the allowance: $39.99/month buys only 25 unique products.",
      "Each store needs its own subscription, so multi-store operators pay repeatedly.",
      "The free plan's product access is not published, making it hard to evaluate before the trial ends.",
      "The 7-day trial is short for judging supplier quality and delivery times.",
    ],
    sources: [
      { label: "Spocket pricing", url: "https://www.spocket.co/pricing" },
      {
        label: "Spocket help centre: which subscription",
        url: "https://help.spocket.co/en/articles/3018489-which-subscription-is-the-right-one-for-me",
      },
      {
        label: "Spocket help centre: shipping time",
        url: "https://help.spocket.co/en/articles/2622890-how-long-is-the-shipping-time",
      },
      { label: "Spocket on the Shopify App Store", url: "https://apps.shopify.com/spocket" },
    ],
  },
  {
    name: "AutoDS",
    url: "https://www.autods.com/pricing/",
    bestFor:
      "Marketplace sellers running eBay, Amazon, Etsy or TikTok Shop alongside a store, who need one automation layer across channels.",
    pricing:
      "Import $19.90/month billed annually or $26.90/month billed monthly; Starter $29.90 or $39.90; Advanced $49.90 or $66.90; Enterprise custom.",
    plans: [
      {
        name: "Import",
        price: "$19.90/month billed annually; $26.90/month billed monthly",
        note: "Up to 200 products, 200 variations, fully-built store, 800M+ products, product and order management.",
      },
      {
        name: "Starter",
        price: "$29.90/month billed annually; $39.90/month billed monthly",
        note: "201–500 products, 500 variations, custom sourcing, bulk importer, automatic tracking updates.",
      },
      {
        name: "Advanced",
        price: "$49.90/month billed annually; $66.90/month billed monthly",
        note: "501–1,000 products, 1,000 variations, up to 3 stores, VIP support.",
      },
      {
        name: "Enterprise",
        price: "Custom",
        note: "1,000+ products and 2,000+ variations, with packages from Advanced 2K up to Master 100K.",
      },
    ],
    fees:
      "Optional add-ons: Auto ordering system $9.90 per month, VA Access $14.97 per month, Product finding hub $14.97 per month, Mentor $39.97 per month.",
    freeTier: "No free plan; a 3-day trial costs $0.99.",
    shipping:
      "No single shipping model — AutoDS orders from 25+ worldwide suppliers, so delivery time depends on the supplier behind each product.",
    integration:
      "Shopify app, plus selling-channel connections for eBay, Amazon, Etsy, TikTok Shop, Wix and WooCommerce.",
    niches: ["US and EU supplier products", "Trending and winning products", "Print on demand"],
    pros: [
      "One dashboard across eBay, Amazon, Etsy, TikTok Shop, Shopify, Wix and WooCommerce, which is rare among sourcing tools.",
      "Imports from 25+ suppliers, so you can compare US, EU and China sources without separate accounts.",
      "Automatic tracking updates and price/stock monitoring are core features rather than upsells.",
      "Annual billing is 25% off, and the $0.99 trial lets you test the workflow cheaply.",
    ],
    cons: [
      "Subscriptions are per selling channel and billed independently, so a Shopify plus eBay operation pays twice.",
      "Plan price is set by product count, which punishes large catalogues even at low order volume.",
      "There is no free tier, and Enterprise pricing is custom, so costs are hard to forecast at scale.",
      "The paid add-ons can quietly exceed the subscription if you need auto-ordering or extra team access.",
    ],
    sources: [
      { label: "AutoDS pricing", url: "https://www.autods.com/pricing/" },
      {
        label: "AutoDS help centre: sign-up, plans and billing",
        url: "https://help.autods.com/en/articles/16393506-sign-up-for-autods-how-to-create-an-account-subscription-plan-prices-trial-and-payment-methods",
      },
      { label: "AutoDS on the Shopify App Store", url: "https://apps.shopify.com/AutoDS" },
    ],
  },
  {
    name: "Printful",
    url: "https://www.printful.com/pricing",
    bestFor:
      "Print-on-demand brands that want in-house production and branding control rather than reselling someone else's catalogue.",
    pricing:
      "Free plan at $0/month; Printful Growth is $24.99/month and becomes free at $12K/year in sales; Enterprise is custom.",
    plans: [
      {
        name: "Free",
        price: "$0/month",
        note: "636 custom products, unlimited stores and 10 Quick Stores, free Design Maker, 20+ platform integrations.",
      },
      {
        name: "Printful Growth",
        price: "$24.99/month",
        note: "Free when you reach $12K/year in sales; up to 33% off product pricing, 9% off branding, 25% off samples.",
      },
      {
        name: "Enterprise",
        price: "Custom",
        note: "High-volume brands; includes a dedicated Success Manager and custom solutions.",
      },
    ],
    fees:
      "The product base price covers the blank, one print or embroidery placement and fulfilment; extra placements, embroidery digitization, premium images, custom labels and branded packaging cost extra.",
    freeTier:
      "Free at $0/month with 636 products, unlimited stores, 10 Quick Stores and 24/7 support; you pay only when an order is placed.",
    shipping:
      "Fulfilment takes 2–5 business days; US flat rate arrives 3–4 business days after fulfilment, international flat rate 5–20 business days, express 1–3.",
    integration:
      "Sells through 20+ ecommerce platforms and marketplaces, with a developer API for custom apps.",
    apiDocs: "https://developers.printful.com/",
    pros: [
      "No monthly fee to start, and no inventory risk — every item is produced after the order.",
      "In-house production with a 3-step quality check, and Printful covers a free reprint or refund on manufacturing errors.",
      "Branding controls (packing slips, inside labels, packaging) are stronger than most reseller catalogues.",
      "Growth pays for itself at volume: it is free once you reach $12K/year in sales.",
    ],
    cons: [
      "It is print on demand, not a general dropshipping catalogue — you cannot source electronics or homeware here.",
      "Base prices are higher than AliExpress equivalents, so margins depend on design and brand, not arbitrage.",
      "International flat-rate shipping is quoted at 5–20 business days after fulfilment, which is slow for EU or AU buyers.",
      "The discounts that justify Growth only matter if you are already selling enough to use them.",
    ],
    sources: [
      { label: "Printful pricing", url: "https://www.printful.com/pricing" },
      { label: "Printful shipping speeds and pricing", url: "https://www.printful.com/shipping" },
      { label: "Printful developer portal", url: "https://developers.printful.com/" },
    ],
  },
];
