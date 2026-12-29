import type { Supplier } from "../setup-types";

/**
 * Sourcing platforms, group B. Populated from vendor pricing pages.
 * Verified 2026-12-29. Every price string is quoted from the vendor page listed
 * in `sources`; anything the vendor does not publish is marked "not published".
 */
export const SUPPLIERS_B: Supplier[] = [
  {
    name: "Printful",
    url: "https://www.printful.com/pricing",
    bestFor:
      "Brands that want in-house print production and are willing to pay a monthly fee for deeper product discounts.",
    pricing:
      "Free plan at $0/month; Printful Growth at $24.99/month, free when you reach $12K/year in sales; Enterprise custom pricing.",
    plans: [
      {
        name: "Printful Free",
        price: "$0 /month",
        note: "636 custom products, unlimited stores and 10 Quick Stores, 24/7 support.",
      },
      {
        name: "Printful Growth",
        price: "$24.99 /month",
        note: "Free when you reach $12K/year in sales; 14-day trial; up to 33% off product pricing.",
      },
      {
        name: "Enterprise",
        price: "Custom pricing",
        note: "Dedicated success manager and custom solutions for high-volume brands.",
      },
    ],
    fees:
      "Per-item extras on top of the base price: printed inside apparel labels $0.99 per label, printed outside apparel labels $2.49 per label, Premium Images $1 per image, placement and item sold, embroidery digitization $2.95-$6.50 per design (one-time), extra embroidery placements $2.95 each. Shipping and taxes are billed separately.",
    freeTier:
      "636 custom products, unlimited stores and 10 Quick Stores, free Design Maker and Mockup Generator, selling on 20+ ecommerce platforms and marketplaces, 24/7 customer support.",
    shipping:
      "Fulfillment takes 2-5 business days. US and Canada domestic flat rate arrives 3-4 business days after fulfillment, international 5-20 business days, express 1-3 business days. Orders ship from the fulfillment center nearest the customer. A $0.40 surcharge applies to all US-destination orders from Oct 15, 2026 to Jan 17, 2027.",
    integration:
      "Sell on 20+ ecommerce platforms and marketplaces; public developer API and private tokens.",
    apiDocs: "https://developers.printful.com/",
    niches: ["custom apparel (DTG)", "embroidery", "all-over print"],
    pros: [
      "No monthly fee to start: the Free plan includes 636 products and in-house production with a 3-step quality check, and Printful covers a free reprint or refund on manufacturing errors.",
      "Growth at $24.99/month unlocks up to 33% off product pricing and is waived once you hit $12K/year in sales, so the discount becomes free at volume.",
      "Per-item add-on costs are published (labels $0.99 inside / $2.49 outside, $1 premium images), so you can model true landed cost per SKU instead of guessing.",
      "In-house fulfillment with a published 2-5 business day production window makes delivery promises easier to defend than a marketplace of independent printers.",
    ],
    cons: [
      "Every extra is charged per item: an outside label at $2.49 plus a $1 premium image adds $3.49 to a single unit, which can wipe out margin on low-ticket products.",
      "The 33% product discount is locked behind Growth, so on the Free plan your per-item cost stays at full catalog price until you either pay $24.99/month or reach $12K/year in sales.",
      "International flat-rate shipping is quoted at 5-20 business days after fulfillment, so non-US customers face long delivery windows unless you pay for express.",
      "The base price covers only one print or embroidery placement; additional placements and embroidery digitization ($2.95-$6.50 one-time per design) are billed on top.",
    ],
    sources: [
      { label: "Printful pricing", url: "https://www.printful.com/pricing" },
      { label: "Printful shipping speeds and pricing", url: "https://www.printful.com/shipping" },
      { label: "Printful Developers", url: "https://developers.printful.com/" },
    ],
  },
  {
    name: "Printify",
    url: "https://printify.com/pricing/",
    bestFor:
      "Operators who want the widest product catalog and will compare print providers per SKU to squeeze out the lowest base cost.",
    pricing:
      "Free plan at $0 a month; Premium at $39/month billed monthly or $24.99/month billed yearly ($299 a year); Enterprise custom pricing.",
    plans: [
      {
        name: "Free",
        price: "$0 a month",
        note: "5 stores per account, unlimited product designs, 25 AI Studio credits per month.",
      },
      {
        name: "Premium",
        price: "$39/month",
        note: "Billed monthly; up to 20% off most Catalog products, 10 stores, 1,000 AI Studio credits per month.",
      },
      {
        name: "Premium (yearly)",
        price: "$24.99/month",
        note: "Billed at $299/year, saving 36%.",
      },
      {
        name: "Enterprise",
        price: "Custom pricing",
        note: "Unlimited stores, additional discounts, custom API integration and a dedicated account manager.",
      },
    ],
    fees:
      "No listing fees or hidden charges published; you pay the production cost plus shipping and taxes for each order. Plan comparison lists custom API integration as Enterprise-only.",
    freeTier:
      "5 stores per account, unlimited product designs, product creator, integration with Shopify, Etsy, eBay and more, manual order creation, 24/7 merchant support and 25 AI Studio credits per month.",
    shipping:
      "Orders are produced after they are placed by a network of more than 70 Print Providers across 140+ print facilities, and Printify Choice routes each order to a top-scoring provider. Delivery windows and shipping rates vary by provider and destination.",
    integration:
      "Native integrations with Shopify, Etsy, eBay and more; REST API with webhooks for custom builds.",
    apiDocs: "https://developers.printify.com/",
    niches: [
      "apparel and tees",
      "hoodies and sweatshirts",
      "socks",
      "phone cases",
      "posters",
    ],
    pros: [
      "No upfront cost: the Free plan gives 5 stores, unlimited product designs and 24/7 support, so you can validate products before paying anything.",
      "2,000+ products from 70+ print providers means you can shop the same blank across providers and pick the lowest per-item fulfillment cost.",
      "Premium does up to 20% off most Catalog products and up to 33% off newly launched ones, which compounds on high-volume bestsellers.",
      "Printify Choice auto-routes orders to a top-scoring provider at a competitive price, which removes manual provider selection as you scale.",
    ],
    cons: [
      "Base cost and shipping are set by each independent provider, so the same product can carry very different per-item costs and you must compare manually per SKU.",
      "Premium only pays for itself at roughly $195 in monthly product costs on monthly billing (about $125 on yearly), so low-volume stores lose money on it.",
      "Quality control is distributed across independent print providers rather than one in-house facility, so defect rates vary by provider and product.",
      "The Free plan caps you at 5 stores, and custom API integration is listed as an Enterprise feature even though a public REST API exists.",
    ],
    sources: [
      { label: "Printify pricing", url: "https://printify.com/pricing/" },
      { label: "Printify API reference", url: "https://developers.printify.com/" },
    ],
  },
  {
    name: "SaleHoo",
    url: "https://www.salehoo.com/pricing",
    bestFor:
      "Beginners who want a vetted directory of wholesalers and dropshippers rather than a print-on-demand catalog.",
    pricing:
      "Starter $9 USD/mo billed annually (or $299 one-time); Pro $49 USD/mo billed annually (or $1,699 one-time); Enterprise $499 USD/mo billed annually on a 1-year term.",
    plans: [
      {
        name: "Starter",
        price: "$9 USD/mo",
        note: "Billed annually; $299 one-time option. 200 product imports/month, contact up to 100 suppliers/month, 1 Shopify store.",
      },
      {
        name: "Pro",
        price: "$49 USD/mo",
        note: "Billed annually; $1,699 one-time option. 600 product imports/month, unlimited supplier contacts, up to 3 stores, 3 sub-users.",
      },
      {
        name: "Enterprise",
        price: "$499 USD/mo",
        note: "Billed annually on a 1-year term. Unlimited imports and supplier access, custom store build, dedicated account manager.",
      },
    ],
    fees:
      "No per-order or commission fee is published; the subscription plus published import and supplier-contact caps are the cost model.",
    freeTier:
      "No free plan is published. Paid plans carry a 60-day money-back guarantee.",
    shipping:
      "Not published: SaleHoo is a supplier directory, so each vetted supplier sets its own shipping rates, regions and delivery windows.",
    integration:
      "Shopify connection included (1 store on Starter, up to 3 on Pro) with bulk product import; no public API is listed.",
    pros: [
      "Supplier vetting is the core product: 8,000+ verified, hand-checked global suppliers, which saves weeks of cold-checking wholesalers yourself.",
      "Entry price is $9 USD/mo billed annually, and the $299 one-time Starter option removes the recurring fee entirely.",
      "Product research is bundled in: 2.5 million winning products plus market insights on demand, competition and seasonality by category.",
      "Pro adds unlimited supplier contacts and a concierge supplier research service, useful when you need a category nobody lists publicly.",
    ],
    cons: [
      "Import caps bite quickly: 200 product imports/month on Starter and 600 on Pro throttle catalog expansion compared with unlimited-import competitors.",
      "No free tier and no public API, so you cannot validate the supplier database or automate imports before paying.",
      "Starter limits you to contacting 100 suppliers per month, which is restrictive if you are vetting multiple categories at once.",
      "Because suppliers ship independently, you inherit inconsistent shipping rates and delivery windows that SaleHoo does not standardise.",
    ],
    sources: [{ label: "SaleHoo pricing", url: "https://www.salehoo.com/pricing" }],
  },
  {
    name: "Syncee",
    url: "https://syncee.com/pricing/",
    bestFor:
      "Stores that want to sell other brands' products from a curated marketplace with supplier approval workflows.",
    pricing:
      "Free plan at $0; Basic $39.99/month; Pro $59.99/month; Business $99.99/month; Plus $299.99/month, all billed monthly with annual plans around 25% off.",
    plans: [
      {
        name: "Free",
        price: "$0",
        note: "Browse products, see wholesale prices, add to favorites; product management not included.",
      },
      {
        name: "Basic",
        price: "$39.99 / month",
        note: "100 products to import, 1 supplier, 5 import lists, 0% transaction fee.",
      },
      {
        name: "Pro",
        price: "$59.99 / month",
        note: "250 products to import, unlimited suppliers, 20 import lists, 0% transaction fee.",
      },
      {
        name: "Business",
        price: "$99.99 / month",
        note: "10,000 products to import, 50 import lists, 24/7 support, 0% transaction fee.",
      },
      {
        name: "Plus",
        price: "$299.99 / month",
        note: "50,000 product limit, 24/7 support, 0% transaction fee.",
      },
    ],
    fees:
      "Transaction fee: 0% on every paid plan; the subscription is the only platform charge published.",
    freeTier:
      "Browse an 8 million+ product marketplace, see wholesale prices, save favorites, limited supplier details and free support. Uploading does not include product management.",
    shipping:
      "Suppliers fulfil and ship directly to your customer on dropshipping orders (or to you on wholesale orders); Syncee syncs orders and tracking automatically and publishes no shipping rates.",
    integration:
      "Marketplace app for Shopify, WooCommerce, Wix, Squarespace, BigCommerce and more; the DataFeed Manager is limited to Shopify, ShopRenter and Jumpseller. No public API is published.",
    niches: ["multi-category marketplace", "local and independent brands"],
    pros: [
      "0% transaction fee on paid plans means your only platform cost is the subscription, so margin depends purely on supplier pricing.",
      "Supplier approval and private supplier options let you work with brands that gate access, which is closer to real wholesale than open-marketplace sourcing.",
      "Annual plans run around 25% off monthly pricing, and a 3-day free trial applies to every plan.",
      "Pricing scales by product count rather than variant SKU, so a product with ten size variants still counts as one product against your limit.",
    ],
    cons: [
      "The free plan cannot manage listings at all, so you must subscribe before you can actually import and sell.",
      "Basic caps you at 100 products and a single supplier, which is too tight to test more than one niche.",
      "DataFeed Manager only supports Shopify, ShopRenter and Jumpseller, so WooCommerce and BigCommerce users lose that workflow.",
      "No public API is published, which limits custom automation and multi-channel sync outside the supported apps.",
    ],
    sources: [
      { label: "Syncee pricing", url: "https://syncee.com/pricing/" },
      {
        label: "Syncee Help Center: pricing and plans",
        url: "https://help.syncee.com/en/articles/8885830-pricing-and-plans",
      },
    ],
  },
  {
    name: "Dropified",
    url: "https://www.dropified.com/pricing",
    bestFor:
      "Solo operators who want one flat subscription covering unlimited AliExpress, eBay and Alibaba product imports.",
    pricing:
      "Monthly $50/month; Annual $41.66/month ($500 billed annually) with two months free; entry is a $1 trial for 14 days.",
    plans: [
      {
        name: "Monthly",
        price: "$50/month",
        note: "1 ecommerce store, unlimited products, full AI and automation suite; $1 trial for 14 days.",
      },
      {
        name: "Annual",
        price: "$41.66/month",
        note: "$500 billed annually; two months free versus monthly.",
      },
    ],
    fees:
      "No product caps or hidden fees are published; every plan includes 1 store with unlimited products, and AI usage is subject to abuse guardrails.",
    freeTier: "No free plan; access starts with a $1 trial for 14 days.",
    shipping:
      "Not published: Dropified forwards each order to the AliExpress, eBay or Alibaba supplier, which ships directly to your customer, and tracking is synced back to your store.",
    integration:
      "Builds and connects one ecommerce store per plan, with automated order placement and tracking sync for AliExpress, eBay and Alibaba.",
    niches: ["AliExpress general merchandise", "eBay US-shipped products", "Alibaba sourcing"],
    pros: [
      "Flat $50/month with unlimited product imports and no tier caps, which is simpler to model than platforms that meter imports or stores.",
      "Sources from eBay as well as AliExpress and Alibaba, and many eBay sellers ship from inside the US, so you can offer faster domestic delivery.",
      "Annual billing at $41.66/month ($500/year) saves two months versus paying monthly.",
      "Order placement and tracking sync are automated across all three supplier sources from one dashboard.",
    ],
    cons: [
      "Every plan includes only 1 store, so a multi-store or multi-brand strategy requires a second subscription.",
      "Supplier vetting is on you: AliExpress, eBay and Alibaba sellers are not pre-vetted, so per-item quality and defect risk sit with your store.",
      "No public API is published, which blocks custom automation beyond the built-in integrations.",
      "Product cost is whatever the supplier charges per item with no catalog price control, so margins move with supplier pricing and shipping.",
    ],
    sources: [
      { label: "Dropified pricing", url: "https://www.dropified.com/pricing" },
      { label: "Dropified homepage", url: "https://www.dropified.com/" },
    ],
  },
  {
    name: "BigBuy",
    url: "https://www.bigbuy.eu/en/wholesaler-packs.html",
    bestFor:
      "European sellers who need EU-based stock, fast local delivery and single-unit wholesale pricing with an API.",
    pricing:
      "Wholesale pack fees are not published; the 360º Dropshipping Shop is 990€ per theme as a one-off purchase.",
    plans: [
      {
        name: "Pack B2B",
        price: "not published",
        note: "Single units at wholesaler price, up to 3 dropshipping shipments per month, minimum order €1.50.",
      },
      {
        name: "Pack Ecommerce",
        price: "not published",
        note: "Unlimited dropshipping shipments, API for catalogue, orders, carriers and tracking, minimum order €0.01.",
      },
      {
        name: "Pack Marketplaces",
        price: "not published",
        note: "Adds marketplace connector compatibility on top of the Ecommerce pack.",
      },
      {
        name: "360º Dropshipping Shop",
        price: "990€",
        note: "One-off per theme; a turnkey 360º store fully synchronised with BigBuy.",
      },
    ],
    fees:
      "Minimum order €1.50 on the B2B pack and €0.01 on the Ecommerce pack. An automatic discount of up to 10% of the wholesale price applies depending on cart total.",
    freeTier:
      "No free tier published; you must activate a wholesale pack to buy at wholesale prices.",
    shipping:
      "Ships from stock in Europe through more than 50 couriers, with storage, picking and packing handled in-house; dropshipping orders go direct to your customer.",
    integration:
      "API plus FTP, CSV and XML catalogue feeds, ecommerce software connectors and marketplace connectors; multi-channel integration platform included with higher packs.",
    niches: [
      "home & decor",
      "electronics",
      "toys",
      "perfumery & cosmetics",
      "watches",
      "licensed brands",
    ],
    pros: [
      "European stock across 400,000 catalogue references in 24 categories, which shortens delivery for EU customers compared with China-shipped dropshipping.",
      "Single-unit wholesale pricing with a €0.01 minimum order on the Ecommerce pack means no inventory commitment per SKU.",
      "API plus FTP, CSV and XML feeds give real catalogue, stock and tracking sync options rather than a single app integration.",
      "Automatic discounts of up to 10% off the wholesale price scale with cart total, improving per-item cost as order volume grows.",
    ],
    cons: [
      "Pack pricing is not published, so you cannot compute total cost of ownership without contacting sales.",
      "The entry B2B pack caps you at 3 dropshipping shipments per month and a €1.50 minimum order, which is unusable for real volume.",
      "Unlimited dropshipping shipments and API access require the higher Ecommerce pack, whose fee is also unpublished.",
      "The catalog is EU-centric, so delivery to US and other non-European customers is not the design centre.",
    ],
    sources: [
      { label: "BigBuy wholesale packs", url: "https://www.bigbuy.eu/en/wholesaler-packs.html" },
      { label: "BigBuy homepage", url: "https://www.bigbuy.eu/en/" },
      {
        label: "BigBuy 360º Dropshipping Shop",
        url: "https://www.bigbuy.eu/en/bigbuy-full-catalogue-dropshipping-shop.html",
      },
    ],
  },
];
