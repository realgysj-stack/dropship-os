import type { SetupStep } from "../setup-types";

/**
 * Ordered launch checklist for a solo operator taking DropShip OS from a
 * working codebase to a live store. Ordered by dependency: nothing later can
 * be finished honestly until the step above it is done.
 */
export const STEPS: SetupStep[] = [
  {
    id: "business-entity",
    phase: "Foundations",
    title: "Form the business and get an EIN",
    detail:
      "Register an LLC (or equivalent) in your home state, then apply for a free EIN from the IRS. Use the legal name and address from these documents everywhere: Stripe, the supplier accounts, and the store footer.",
    doneWhen:
      "You have the state approval letter and the IRS EIN confirmation notice as PDFs, and the legal entity name matches what you will enter in Stripe.",
    time: "1–2 hours of work, 1–10 business days of waiting",
    cost:
      "EIN is free from the IRS; state filing fees vary but usually total under $300. Stripe Atlas is $500 if you want Delaware incorporation and the EIN handled together.",
    links: [
      {
        label: "SBA: register your business",
        url: "https://www.sba.gov/business-guide/launch-your-business/register-your-business",
      },
      {
        label: "IRS: apply for an EIN online",
        url: "https://www.irs.gov/businesses/small-businesses-self-employed/apply-for-an-employer-identification-number-ein-online",
      },
      { label: "Stripe Atlas incorporation", url: "https://stripe.com/atlas" },
    ],
    gotcha:
      "Applying for an EIN on a third-party site that charges a fee, or forming in Delaware/Wyoming while operating from another state without registering there too. Both create cleanup work later when Stripe asks for documents.",
  },
  {
    id: "sales-tax-registration",
    phase: "Foundations",
    title: "Register for sales tax where you have nexus",
    detail:
      "Register for a sales tax permit in your home state before your first sale. Then track revenue per state: most states create an obligation at $100,000 in sales or 200 transactions, though California and Texas use $500,000.",
    doneWhen:
      "You hold an active sales tax permit in your home state and have a spreadsheet or dashboard column tracking 12-month sales by state against each threshold.",
    time: "1–2 hours, plus state processing time",
    cost: "Permit fees vary by state; many are free.",
    links: [
      {
        label: "Stripe: sales tax nexus laws by state",
        url: "https://stripe.com/resources/more/sales-tax-nexus-laws",
      },
      {
        label: "Stripe: introduction to economic nexus",
        url: "https://stripe.com/guides/introduction-to-us-sales-tax-and-economic-nexus",
      },
    ],
    gotcha:
      "Assuming you owe nothing because you have no office or staff in a state. Economic nexus is triggered by sales volume alone, and registration is not retroactive — tax you failed to collect is yours to pay.",
  },
  {
    id: "domain-and-email",
    phase: "Foundations",
    title: "Buy the domain and set up business email",
    detail:
      "Register the domain at an at-cost registrar, point DNS at your host, and create a real mailbox on that domain (plus support@ and returns@ aliases). Add SPF, DKIM and DMARC records before any transactional email goes out.",
    doneWhen:
      "Mail to hello@yourdomain.com lands in a real inbox, a reply from that address passes SPF/DKIM/DMARC in the headers, and the store's NEXT_PUBLIC_APP_URL resolves to the domain.",
    time: "1–2 hours",
    cost:
      "Domains start around $7.85 per domain-year at cost; Google Workspace Business Starter is $7 per user/month on annual billing, or Zoho Mail is free for up to 5 users on one domain.",
    links: [
      { label: "Cloudflare Registrar (at-cost domains)", url: "https://www.cloudflare.com/domains/" },
      { label: "Google Workspace pricing", url: "https://workspace.google.com/pricing" },
      { label: "Zoho Mail pricing", url: "https://www.zoho.com/mail/zohomail-pricing.html" },
    ],
    gotcha:
      "Running the store from a Gmail address and sending order confirmations from an unauthenticated domain. Gmail and Outlook will spam-folder those, and customers read that as a scam store.",
  },
  {
    id: "store-policies",
    phase: "Store",
    title: "Write policies you can actually honour",
    detail:
      "Rewrite the six policy pages — shipping, returns, sourcing, contact, privacy, terms — so every number matches reality: your real processing window, delivery estimate, return window and refund method. Add the legal entity name, address and a working contact route.",
    doneWhen:
      "A stranger can read the shipping and returns pages and know exactly when their order ships, when it arrives, and how to get a refund — and each claim matches what your supplier and payment processor will actually do.",
    time: "3–4 hours, plus legal review if you sell into the EU/UK",
    cost: "Free to draft; a lawyer or policy generator review typically costs $100–$500.",
    links: [
      {
        label: "Stripe: chargeback prevention basics",
        url: "https://stripe.com/resources/more/chargebacks-101",
      },
    ],
    gotcha:
      "Copying a competitor's 30-day free-returns promise while your supplier takes three weeks to ship and charges restocking fees. The policy is the evidence pack in every chargeback you lose.",
  },
  {
    id: "store-analytics",
    phase: "Store",
    title: "Install analytics and conversion tracking",
    detail:
      "Add Google Analytics 4 plus your ad platform's pixel, with a purchase event that fires once on the confirmation page and carries order value. Gate non-essential cookies behind consent for UK/EU visitors.",
    doneWhen:
      "A test purchase shows one purchase event with the correct value and currency in GA4 real-time, and no analytics cookie is set before consent for an EU/UK visitor.",
    time: "1–2 hours",
    cost: "Free with GA4's standard setup.",
    links: [
      { label: "Google Analytics", url: "https://analytics.google.com/" },
      { label: "Meta Events Manager", url: "https://business.facebook.com/events_manager" },
    ],
    gotcha:
      "Tracking add-to-cart but never verifying the purchase event, then wondering why ad platforms optimise for browsers instead of buyers. Duplicate purchase fires inflate revenue and wreck bidding.",
  },
  {
    id: "store-branding",
    phase: "Store",
    title: "Make the store look like one brand",
    detail:
      "Set the store name, logo, favicon, colour palette and type scale, then replace supplier photography with consistent images: same background, same crop, same lighting. Rewrite product titles and descriptions so none of them still read like an AliExpress listing.",
    doneWhen:
      "Ten product pages, the home page, the cart and the confirmation email all use the same logo, palette and tone, and no image carries a supplier watermark or another store's branding.",
    time: "1–3 days",
    cost: "Free with your own assets; stock or product photography typically $50–$300.",
    links: [
      { label: "Google Fonts", url: "https://fonts.google.com/" },
    ],
    gotcha:
      "Importing supplier images that still show competitor logos, price tags or watermarks. It is the fastest way to look like a reseller, and it gets ad accounts rejected.",
  },
  {
    id: "store-test-data",
    phase: "Store",
    title: "Strip the demo data and lock down production config",
    detail:
      "Reset the database so the seeded demo store, demo orders and demo customers are gone, set ADMIN_EMAIL and ADMIN_PASSWORD to real values, and point DATABASE_PATH at a persistent volume. Confirm the login page no longer advertises demo credentials.",
    doneWhen:
      "A fresh deploy contains zero demo products, orders or customers, the documented demo login fails, and your own admin account can sign in.",
    time: "30–60 minutes",
    cost: "No direct cost.",
    links: [
      { label: "Next.js deployment guidance", url: "https://nextjs.org/docs/app/building-your-application/deploying" },
    ],
    gotcha:
      "Shipping with the seeded 78 demo orders and the default admin password. Demo revenue pollutes every metric, and a public default password on an admin panel is an open door.",
  },
  {
    id: "payments-processor",
    phase: "Payments",
    title: "Get the payment processor live and payouts connected",
    detail:
      "Apply for Stripe with your legal entity details, add the bank account for payouts, complete identity verification, then wire the live secret key and webhook secret into the checkout action. Test with Stripe's test cards before switching to live keys.",
    doneWhen:
      "A real card is charged in live mode, the order records in the database, the webhook is confirmed delivered in the Stripe dashboard, and the payout schedule shows the correct bank account.",
    time: "2–3 hours, plus 1–3 days for verification",
    cost:
      "No monthly fee; 2.9% + 30¢ per successful domestic card charge, and $15 per dispute received.",
    links: [
      { label: "Stripe pricing", url: "https://stripe.com/pricing" },
      { label: "Stripe dashboard signup", url: "https://dashboard.stripe.com/register" },
    ],
    gotcha:
      "Leaving checkout in the repo's demo mode because the order flow looks fine without a real charge. Also common: signing up as an individual sole trader and then failing verification once volume arrives, which freezes payouts.",
  },
  {
    id: "payments-tax",
    phase: "Payments",
    title: "Turn on tax collection and map product tax codes",
    detail:
      "Configure tax in the processor for every state where you are registered, assign the right tax code to each product, and decide whether you calculate manually or use a tool. Publish tax-inclusive or tax-exclusive pricing consistently at checkout.",
    doneWhen:
      "A test order shipped to your home state shows the correct sales tax line, an order to a state where you are not registered shows zero, and the collected amount matches your filing export.",
    time: "2 hours",
    cost:
      "Stripe Tax Basic is 0.5% per transaction where you are registered to collect; Tax Complete is a monthly subscription.",
    links: [
      { label: "Stripe Tax pricing", url: "https://stripe.com/tax/pricing" },
      { label: "Stripe Tax documentation", url: "https://docs.stripe.com/tax" },
    ],
    gotcha:
      "Collecting tax in states where you are not registered, or forgetting your own home state because the warehouse is elsewhere. Both surface months later as either refunds owed or a filing backlog.",
  },
  {
    id: "payments-fraud",
    phase: "Payments",
    title: "Set fraud rules before the first ad click",
    detail:
      "Turn on the processor's fraud tooling, require CVC and postal code checks, block the highest-risk countries you do not ship to, and add a velocity rule for repeat small orders. Keep a manual review queue for high-value first orders.",
    doneWhen:
      "A card-testing pattern (several small declined attempts in a row) is blocked or flagged in test mode, and you know where to review and refund suspicious orders.",
    time: "1–2 hours",
    cost: "Stripe Radar starts at $10 per month, or pay as you go per screened transaction.",
    links: [
      { label: "Stripe Radar pricing", url: "https://stripe.com/radar/pricing" },
      { label: "Stripe Radar documentation", url: "https://docs.stripe.com/radar" },
    ],
    gotcha:
      "Blocking every international card to feel safe, which kills legitimate demand, while leaving cheap digital-goods-style velocity attacks wide open. Fraudsters test stolen cards on the cheapest item you sell.",
  },
  {
    id: "sourcing-supplier",
    phase: "Sourcing",
    title: "Open a supplier account and agree terms in writing",
    detail:
      "Pick one primary supplier (CJ Dropshipping or Zendrop are the usual starting points), open the account, and get written answers on processing time, stock-out handling, who pays for reships and lost parcels, and how price changes are notified. Get API or CSV access if you plan to sync inventory.",
    doneWhen:
      "You have the supplier's terms in writing covering processing time, reship/refund responsibility and price-change notice, plus working API credentials or a documented manual order process.",
    time: "2–3 hours",
    cost:
      "CJ Dropshipping is free to use and charges per order; Zendrop has a free plan with paid plans from $49 per month.",
    links: [
      { label: "CJ Dropshipping plans", url: "https://www.cjdropshipping.com/prime" },
      { label: "Zendrop pricing", url: "https://www.zendrop.com/pricing/" },
    ],
    gotcha:
      "Choosing on catalogue size instead of warehouse location and processing time, and never asking who eats the cost when a parcel is lost. That answer decides whether a 4% lost-parcel rate bankrupts a product.",
  },
  {
    id: "sourcing-sample",
    phase: "Sourcing",
    title: "Order samples of your first three products",
    detail:
      "Buy your top three candidates and ship them to yourself exactly as a customer would receive them, with whatever packaging and inserts you plan to use. Photograph what arrives and time the delivery from order to doorstep.",
    doneWhen:
      "You have held all three products, measured actual delivery days from order date, and rejected or approved each one on quality, packaging and whether it matches the listing photos.",
    time: "30 minutes to order, 1–3 weeks to arrive",
    cost: "Product cost plus shipping per sample, typically the same as one customer order each.",
    links: [
      { label: "CJ Dropshipping", url: "https://www.cjdropshipping.com/" },
      { label: "Zendrop", url: "https://www.zendrop.com/" },
    ],
    gotcha:
      "Skipping samples because the listing photos look fine. The two failures that kill stores are products that arrive broken and products that look nothing like the photo — both are invisible until you hold one.",
  },
  {
    id: "sourcing-shipping-time",
    phase: "Sourcing",
    title: "Verify real delivery times and publish them",
    detail:
      "Get the supplier's committed processing and transit window for each destination you sell to, then reconcile it against your own sample tracking and the estimate shown at checkout and in the shipping policy. If the honest number is three weeks, say three weeks.",
    doneWhen:
      "The delivery estimate on the product page, at checkout, in the confirmation email and in the shipping policy all state the same window, and it is supported by your sample tracking plus the supplier's written commitment.",
    time: "1–2 hours once sample data exists",
    cost: "No direct cost.",
    links: [
      { label: "Stripe: disputes and evidence",
        url: "https://docs.stripe.com/disputes/how-disputes-work" },
    ],
    gotcha:
      "Advertising fast shipping while the real route is a slow China Post line. Late delivery is the single most common chargeback reason, and 'item not received' disputes are close to unwinnable when your own policy promised faster.",
  },
  {
    id: "catalogue-first-products",
    phase: "Catalogue",
    title: "Load a focused first catalogue",
    detail:
      "Import 10–20 products in one niche with real variants, correct weights, and honest stock. Write your own titles and descriptions, set the hero image, and archive anything you cannot fulfil reliably this month.",
    doneWhen:
      "Every active product has its own copy, at least three images, correct variant pricing and weight, working stock, and a supplier you have verified can ship it.",
    time: "1–2 days",
    cost: "No direct cost beyond samples.",
    links: [
      { label: "CJ Dropshipping catalogue", url: "https://www.cjdropshipping.com/" },
    ],
    gotcha:
      "Importing 500 products to look established. Nobody browses a dropshipping store's catalogue; a narrow, coherent range converts better and is the only size you can actually keep in stock.",
  },
  {
    id: "catalogue-pricing",
    phase: "Catalogue",
    title: "Set the pricing formula and a margin floor",
    detail:
      "Build one formula that starts from landed cost (product plus shipping), adds payment fees, expected refund rate and a realistic ad cost per order, then applies your markup. Enter that markup as the store default and set a minimum gross margin below which nothing can be published.",
    doneWhen:
      "Every active product clears your margin floor after fees and shipping, the formula is written down, and a discounted order at your deepest coupon still lands above break-even.",
    time: "2–3 hours",
    cost: "No direct cost.",
    links: [
      { label: "Stripe pricing (fee inputs)", url: "https://stripe.com/pricing" },
    ],
    gotcha:
      "Pricing at a 3x markup on product cost and forgetting shipping, the 2.9% + 30¢ fee, refunds and ad spend. A store can look profitable on gross margin and lose money on every order.",
  },
  {
    id: "marketing-ads",
    phase: "Marketing",
    title: "Open the ads account, verify the business, ship first creative",
    detail:
      "Create the ad account in your business name, complete business verification, connect the pixel and conversions API, and produce a first batch of 3–5 creatives from your own sample footage. Launch with one campaign optimised for purchase, not clicks.",
    doneWhen:
      "The ads account is verified, a test purchase is attributed as a purchase conversion, and at least three creatives are approved and running to a product page with matching copy.",
    time: "1–2 days",
    cost: "Ad spend is your decision; start with a daily budget you can lose for two weeks.",
    links: [
      { label: "Meta Ads Manager", url: "https://www.facebook.com/business/tools/ads-manager" },
      { label: "Google Ads", url: "https://ads.google.com/" },
    ],
    gotcha:
      "Running supplier video with another brand's logo, or claiming results you cannot substantiate. Ad accounts get restricted for both, usually right after you start spending.",
  },
  {
    id: "marketing-email",
    phase: "Marketing",
    title: "Turn on the three email flows that pay for themselves",
    detail:
      "Build welcome, abandoned checkout and post-purchase flows, send them from your own domain with authentication in place, and make every marketing email have a working unsubscribe. Transactional order and shipping emails come first.",
    doneWhen:
      "An abandoned checkout triggers an email within an hour, a new subscriber gets a welcome email, and both inbox placement and unsubscribe links work from a real external address.",
    time: "1–2 days",
    cost:
      "Klaviyo is free up to 250 profiles and 500 emails per month, then from $20 per month; Resend's free tier covers 3,000 transactional emails per month.",
    links: [
      { label: "Klaviyo pricing", url: "https://www.klaviyo.com/pricing" },
      { label: "Resend pricing", url: "https://resend.com/pricing" },
    ],
    gotcha:
      "Buying an email list or importing customers who never opted in. One spam-trap hit damages your domain reputation and takes order confirmations down with it.",
  },
  {
    id: "marketing-affiliate",
    phase: "Marketing",
    title: "Recruit a small creator and affiliate bench",
    detail:
      "Set a commission you can afford after fees (10–20% of product revenue is common), pick a tracking method — coupon code or affiliate platform — and recruit 5–10 micro creators in the niche with a simple brief and a free sample. Require disclosure on every post.",
    doneWhen:
      "Five creators have accepted terms, each has a unique code or affiliate link, and you have seen at least one post carrying a clear paid-partnership disclosure.",
    time: "1 day to set up, 2–4 weeks to recruit",
    cost:
      "Free to start with codes; Refersion starts at $39 per month plus 3% of affiliate-driven sales.",
    links: [
      { label: "Refersion pricing", url: "https://www.refersion.com/pricing/" },
      { label: "FTC endorsement guides", url: "https://www.ftc.gov/business-guidance/resources/disclosures-101-social-media-influencers" },
    ],
    gotcha:
      "Paying creators on a coupon code that also gets scraped onto coupon sites, so you pay commission on sales you would have made anyway. And no disclosure means the creator — and you — are exposed, not just the platform.",
  },
  {
    id: "launch-test-order",
    phase: "Launch",
    title: "Place a live order and refund it end to end",
    detail:
      "Buy your own product with a real card in live mode, then walk the whole chain: confirmation email, order in admin, stock decrement, supplier order, tracking entry, delivery email. Then refund it and confirm the money and the stock both come back.",
    doneWhen:
      "One live order completes every status transition with the right emails, and a refund issued in the processor shows as refunded in admin, restores stock, and reaches the customer by email.",
    time: "1–2 hours",
    cost: "One product plus shipping, less the refund; you keep the payment fee.",
    links: [
      { label: "Stripe: refunds", url: "https://docs.stripe.com/refunds" },
    ],
    gotcha:
      "Only testing the happy path in test mode. Refunds, partial refunds, failed payments and out-of-stock at checkout are where real orders break, and each one costs a support ticket you cannot answer.",
  },
  {
    id: "launch-mobile-qa",
    phase: "Launch",
    title: "Run a mobile QA pass on real devices",
    detail:
      "On a real iPhone and a real Android phone, browse, search, add to bag, apply a coupon, check out and track an order on mobile data — not office wifi. Check tap targets, image weight, and that the keyboard does not cover the card fields.",
    doneWhen:
      "A full purchase completes on both devices over cellular data, checkout takes under a minute of typing, and no page shifts or clips text at 375px width.",
    time: "2–3 hours",
    cost: "No direct cost.",
    links: [
      { label: "PageSpeed Insights", url: "https://pagespeed.web.dev/" },
    ],
    gotcha:
      "Trusting a desktop browser resized to phone width. Most dropshipping traffic is mobile, and a broken card field on iOS Safari is invisible until it has already cost you the sale.",
  },
  {
    id: "launch-go-live",
    phase: "Launch",
    title: "Go live and watch the first orders manually",
    detail:
      "Point DNS at production, switch to live keys, confirm the webhook endpoint, set up a database backup and an uptime check, then remove any remaining demo affordances. Plan to review every order by hand for the first week.",
    doneWhen:
      "The public domain serves the production build with live payments, a backup has been restored successfully at least once, and you receive an alert when the store goes down.",
    time: "2 hours, plus daily checks for a week",
    cost: "Hosting and backup costs depend on your provider.",
    links: [
      { label: "Next.js deployment", url: "https://nextjs.org/docs/app/building-your-application/deploying" },
    ],
    gotcha:
      "Launching with a single SQLite file on ephemeral disk. One redeploy wipes your orders, and there is no backup because nobody tested a restore.",
  },
  {
    id: "post-support",
    phase: "Post-launch",
    title: "Stand up a support inbox with real macros",
    detail:
      "Route support@, returns@ and replies from the contact form into one shared inbox, then write macros for the five questions you will get most: where is my order, it arrived damaged, I want a refund, change my address, cancel my order. Set a 24-hour first-response target.",
    doneWhen:
      "An email from an outside address gets a reply from your domain within a day, all five macros exist with the policy language already correct, and every order has a tracking link you can paste in one step.",
    time: "2–3 hours",
    cost: "Gorgias helpdesk starts at $10 per month for 50 tickets; a shared mailbox is free.",
    links: [
      { label: "Gorgias pricing", url: "https://www.gorgias.com/pricing" },
    ],
    gotcha:
      "Using a personal inbox and answering from memory. Slow or inconsistent replies are what turn a fixable delay into a chargeback, and chargebacks cost $15 each before you lose the sale.",
  },
  {
    id: "post-reviews",
    phase: "Post-launch",
    title: "Collect reviews from real delivered orders",
    detail:
      "Automate a review request 7–14 days after delivery, ask for a photo, and reply to every review for the first month. Display reviews on product pages with the reviewer's consent and never edit or invent them.",
    doneWhen:
      "The request flow fires from a delivered order, at least ten verified reviews are live on product pages, and every review — including the bad ones — has a reply.",
    time: "1 hour to configure, 3–4 weeks to accumulate",
    cost: "Judge.me is free to start, or $15 per month for the full plan.",
    links: [
      { label: "Judge.me pricing", url: "https://judge.me/pricing" },
    ],
    gotcha:
      "Importing reviews from another store or offering a discount for five stars. Fake or incentivised reviews breach platform rules and consumer law, and shoppers spot them instantly.",
  },
  {
    id: "post-metrics",
    phase: "Post-launch",
    title: "Set a weekly metrics review you will keep",
    detail:
      "Build one page — revenue, orders, average order value, gross margin after fees and shipping, ad spend and return on ad spend, conversion rate, refund rate, and support response time — and review it every Monday with one decision attached.",
    doneWhen:
      "The dashboard shows the last four weeks for all eight metrics, and you have completed two consecutive weekly reviews with a written action from each.",
    time: "1 hour to build, 30 minutes a week",
    cost: "Free with your own database and a spreadsheet.",
    links: [
      { label: "Google Looker Studio", url: "https://lookerstudio.google.com/" },
    ],
    gotcha:
      "Watching revenue only. Revenue rises while margin falls is the normal failure mode of a discount-heavy store — the number that matters is contribution after fees, shipping and ads.",
  },
];
