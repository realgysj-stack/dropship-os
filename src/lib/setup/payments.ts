import type { PaymentProvider } from "../setup-types";

/**
 * Payment providers and their published rates.
 *
 * Every figure below was read from the linked vendor page on 2026-12-29.
 * Where a vendor does not publish a price, the entry says "not published"
 * rather than estimating.
 */
export const PAYMENT_PROVIDERS: PaymentProvider[] = [
  {
    name: "Stripe",
    url: "https://stripe.com/pricing",
    pricing:
      "2.9% + $0.30 per successful domestic card transaction, plus 1.5% for international cards and 1% when currency conversion is required. Pay as you go, with no setup fee.",
    fees: [
      {
        label: "Percentage fee (domestic cards)",
        amount: "2.9%",
        note: "Per successful transaction for domestic cards.",
      },
      {
        label: "Fixed fee (domestic cards)",
        amount: "$0.30",
        note: "Per successful transaction for domestic cards.",
      },
      {
        label: "Manually entered cards",
        amount: "+0.5%",
        note: "Added to the standard card rate.",
      },
      {
        label: "Cross-border / international cards",
        amount: "+1.5%",
        note: "Added to the standard card rate for international card transactions.",
      },
      {
        label: "Currency conversion",
        amount: "+1%",
        note: "Charged if currency conversion is required.",
      },
      {
        label: "Chargeback fee (dispute received)",
        amount: "$15.00",
        note: "Per dispute received. A separate $15.00 dispute countered fee applies when you respond manually and is returned for won disputes.",
      },
      {
        label: "Subscription / monthly platform fee",
        amount: "None",
        note: "Pay-as-you-go pricing; Stripe states it does not charge setup fees or hidden fees such as closure fees.",
      },
      {
        label: "Sales tax automation (Stripe Tax Basic)",
        amount: "0.5%",
        note: "Per transaction for no-code integration.",
      },
      {
        label: "Sales tax automation (Stripe Tax Complete)",
        amount: "From $90.00/month",
        note: "1-year contract.",
      },
    ],
    payout:
      "The first payout typically completes within 7–14 days after your first live payment; later payouts follow your payout schedule and settlement timing (US standard settlement is T+2). Your bank may take additional time to make funds available.",
    availability:
      "Merchant accounts are supported in the countries listed on Stripe's global page, including the US, UK, Canada, Australia, Japan, Singapore, Mexico, Brazil, most EU member states, and extended-network markets such as Côte d'Ivoire, Ghana, Kenya, Nigeria and South Africa; India and Indonesia are marked Preview. Once supported in your country you can sell to customers anywhere.",
    requirements: [
      "Business name and website URL, support email, phone number and address, and a statement descriptor shown to customers.",
      "Information about your business, product, and your relationship to the business for Know Your Customer verification.",
      "A bank account for payouts, with the details required for that bank's country (for the US, routing number and account number).",
    ],
    risks: [
      "Stripe can place a reserve — a temporary hold on part of your funds — when it judges your business to present increased risk; published factors include longer-than-average delivery windows, elevated dispute or refund activity, a sharp unexplained rise in volume, and a history of negative balances.",
      "Disputed amounts and dispute fees are debited from your Stripe balance; if the balance is insufficient, the reserve covers the difference.",
      "Cross-border and currency conversion surcharges stack on top of the base rate, so international orders cost 1.5%–2.5% more than domestic ones.",
    ],
    sources: [
      { label: "Stripe pricing", url: "https://stripe.com/pricing" },
      { label: "Stripe Payments pricing", url: "https://stripe.com/payments/pricing" },
      {
        label: "Stripe local payment methods pricing",
        url: "https://stripe.com/pricing/local-payment-methods",
      },
      { label: "Stripe global availability", url: "https://stripe.com/global" },
      { label: "Stripe: receive payouts", url: "https://docs.stripe.com/payouts" },
      {
        label: "Stripe: set up your account",
        url: "https://docs.stripe.com/get-started/account/activate",
      },
      {
        label: "Stripe reserves FAQ",
        url: "https://support.stripe.com/questions/reserves-faq",
      },
    ],
  },
  {
    name: "PayPal (business)",
    url: "https://www.paypal.com/us/business/paypal-business-fees",
    pricing:
      "3.49% + fixed fee for PayPal Checkout and guest checkout, 2.99% + fixed fee for standard credit and debit card payments, plus 1.50% for international commercial transactions. The fixed fee is $0.49 USD for payments received in US dollars.",
    fees: [
      {
        label: "Percentage fee — PayPal Checkout (domestic)",
        amount: "3.49%",
        note: "Plus fixed fee; also applies to guest checkout and Pay with Venmo.",
      },
      {
        label: "Percentage fee — standard credit and debit cards (domestic)",
        amount: "2.99%",
        note: "Plus fixed fee.",
      },
      {
        label: "Fixed fee (USD)",
        amount: "$0.49",
        note: "Per commercial transaction received in US dollars; other currencies have their own published fixed fee.",
      },
      {
        label: "Cross-border / international transactions",
        amount: "+1.50%",
        note: "Added to the domestic rate for international commercial transactions.",
      },
      {
        label: "Currency conversion",
        amount: "4.00%",
        note: "Spread applied when converting payments in another currency; 3.00% for all other transactions.",
      },
      {
        label: "Chargeback fee",
        amount: "$20.00",
        note: "Per chargeback, in USD; other currencies have their own published fee.",
      },
      {
        label: "Dispute fee (standard)",
        amount: "$15.00",
        note: "Per dispute claim or chargeback processed through a PayPal account or checkout; high-volume dispute fee is $30.00.",
      },
      {
        label: "Subscription / monthly fee",
        amount: "None published",
        note: "The merchant fee page publishes no monthly fee for a standard business account; the Payflow Pro gateway is $25.00 USD per month.",
      },
    ],
    payout:
      "Standard withdrawals to a linked bank account carry no fee when no currency conversion is involved; instant transfers cost 1.50% of the amount with a $0.50 USD minimum. Bank settlement timing is not published on the merchant fees page.",
    availability:
      "PayPal lists availability in 200+ countries and regions and support for 25 currencies; the rates above are the published US merchant rates.",
    requirements: [
      "Your full legal name, home address (not a PO box), date of birth, SSN or ITIN, and email address.",
      "Business name, business address, business type/structure, industry category (Merchant Category Code), and your business website if you sell online.",
      "For a registered business: business legal name, country of incorporation, Business Tax ID (EIN), executive contact details, and details for every beneficial owner of 25% or more.",
      "A signed ownership statement (Beneficial Owner Certification) for registered businesses.",
      "Identity and business documents if PayPal cannot verify you automatically, such as a government photo ID, proof of address, and proof of business identity.",
    ],
    risks: [
      "PayPal may hold payments from new sellers or sellers who have not sold recently; holds can last up to 21 days, and adding tracking can release funds about 24 hours after the courier confirms delivery.",
      "Holds are also triggered by multiple customer reports or refund requests, unusual selling patterns, incomplete identity verification, and higher-risk items such as consumer electronics.",
      "Chargebacks cost $20.00 and disputes $15.00 in addition to the reversed payment, on top of the original processing fee, which is not returned on refunds.",
      "The 4.00% currency conversion spread on payments in another currency is materially higher than card-network FX margins.",
    ],
    sources: [
      {
        label: "PayPal merchant fees",
        url: "https://www.paypal.com/us/business/paypal-business-fees",
      },
      {
        label: "PayPal: information required to verify your business",
        url: "https://www.paypal.com/us/cshelp/article/information-required-to-verify-your-business-on-paypal-help1407",
      },
      {
        label: "PayPal global countries and currencies",
        url: "https://www.paypal.com/us/webapps/mpp/country-worldwide",
      },
      {
        label: "PayPal: why is my payment on hold or unavailable",
        url: "https://www.paypal.com/us/cshelp/article/why-is-my-payment-on-hold-or-unavailable-pcc105",
      },
    ],
  },
  {
    name: "Square",
    url: "https://squareup.com/us/en/pricing",
    pricing:
      "3.3% + 30¢ per online card payment on the free plan, or 2.9% + 30¢ online on Square Plus ($49/mo) and Square Premium ($149/mo). In-person tap, dip or swipe is 2.6% + 15¢ on the free plan.",
    fees: [
      {
        label: "Online card payments (Square Free)",
        amount: "3.3% + 30¢",
        note: "Applies to card payments made online or through an invoice.",
      },
      {
        label: "Online card payments (Square Plus / Premium)",
        amount: "2.9% + 30¢",
        note: "Lower online rate on the paid plans.",
      },
      {
        label: "Online API payments",
        amount: "2.9% + 30¢",
        note: "Card payments within a web or mobile app workflow using Square's payments APIs.",
      },
      {
        label: "In-person tap, dip or swipe",
        amount: "2.6% + 15¢",
        note: "Square Free; 2.5% + 15¢ on Plus and 2.4% + 15¢ on Premium.",
      },
      {
        label: "Manual entry or card on file",
        amount: "3.5% + 15¢",
        note: "Applies when a card number is keyed in or a saved card is charged.",
      },
      {
        label: "Cross-border / international cards",
        amount: "+1.5%",
        note: "Additional fee on cards issued outside the United States.",
      },
      {
        label: "Currency conversion",
        amount: "Not published",
        note: "Square's US pricing page publishes an international card fee but no separate currency conversion rate.",
      },
      {
        label: "Chargeback / dispute fee",
        amount: "$0",
        note: "Square states there are no fees for dispute management services for chargebacks; it covers the fee for every dispute it works with you to challenge.",
      },
      {
        label: "Subscription (Square Free)",
        amount: "$0/mo",
        note: "Per location.",
      },
      {
        label: "Subscription (Square Plus)",
        amount: "$49/mo",
        note: "Per location.",
      },
      {
        label: "Subscription (Square Premium)",
        amount: "$149/mo",
        note: "Per location.",
      },
    ],
    payout:
      "Funds can be transferred to an external bank account the next business day for free, or instantly for a fee; newly activated accounts send transfers on the Next Business Day schedule.",
    availability:
      "United States, based on Square's US pricing and US onboarding documentation; Square publishes separate pricing and onboarding pages for other markets.",
    requirements: [
      "Legal business name, DBA if used, Employer Identification Number (EIN), registered business address, estimated annual revenue, employee count, and optionally your business website.",
      "Personal identity details to activate the account: full legal name, SSN or ITIN, date of birth (18 or older), and US home mailing address.",
      "Beneficial ownership details for owners of 25% or more and any individual with significant responsibility to control or manage the business.",
      "A verified US bank account, which must be a transactional account that allows transfers and withdrawals.",
      "A government-issued photo ID and a selfie if Square requests additional verification.",
    ],
    risks: [
      "When a cardholder disputes a payment, Square immediately holds the disputed funds by withholding them from your Square balance or debiting your linked bank account.",
      "Once the cardholder's bank decides a dispute, the outcome is final and Square will not continue challenging it, so the disputed amount can be lost even after you supply evidence.",
      "If Square cannot verify your business information against IRS or state records, it cannot approve the account to take payments.",
      "The cheapest online rate requires a $49–$149 per month plan, so low-volume stores pay more per order on the free plan.",
    ],
    sources: [
      { label: "Square pricing", url: "https://squareup.com/us/en/pricing" },
      {
        label: "Square: manage payment disputes (US)",
        url: "https://squareup.com/help/us/en/article/3882-payment-disputes-walkthrough",
      },
      {
        label: "Square: onboard your registered business (US)",
        url: "https://squareup.com/help/us/en/article/7928-square-know-your-business-guide",
      },
      {
        label: "Square: link and edit your transfer methods (US)",
        url: "https://squareup.com/help/us/en/article/5086-set-up-a-square-account",
      },
    ],
  },
  {
    name: "Shopify Payments",
    url: "https://www.shopify.com/pricing",
    pricing:
      "2.9% + 30¢ per online card payment on Shopify Basic, 2.7% + 30¢ on Grow, 2.5% + 30¢ on Advanced and 2.25% + 30¢ on Plus, plus 1% for international cards.",
    fees: [
      {
        label: "Online standard card rate (Basic)",
        amount: "2.9% + 30¢",
        note: "Grow 2.7% + 30¢, Advanced 2.5% + 30¢, Plus 2.25% + 30¢.",
      },
      {
        label: "Online premium card rate (Basic)",
        amount: "3.5% + 30¢",
        note: "Grow 3.3% + 30¢, Advanced 3.1% + 30¢, Plus 2.95% + 30¢.",
      },
      {
        label: "Cross-border / international cards",
        amount: "+1%",
        note: "Online international rate, added on all plans.",
      },
      {
        label: "Currency conversion",
        amount: "Not published",
        note: "Shopify's public pricing page does not publish a Shopify Payments currency conversion rate.",
      },
      {
        label: "Chargeback fee",
        amount: "Not published",
        note: "Shopify states the cardholder's bank takes a chargeback fee, but the public pricing page does not publish the amount.",
      },
      {
        label: "Third-party transaction fee",
        amount: "2%",
        note: "Basic plan, charged when you use a payment provider other than Shopify Payments; 1% on Grow, 0.6% on Advanced, 0.2% on Plus.",
      },
      {
        label: "Subscription (Shopify Basic)",
        amount: "$39/mo",
        note: "Pay monthly; $29/mo when paid yearly. Grow $105/mo ($79 yearly), Advanced $399/mo ($299 yearly), Plus from $2,300/mo.",
      },
      {
        label: "Sales tax automation (Shopify Tax calculation)",
        amount: "0.35%",
        note: "Tax calculation fee after the introductory discount.",
      },
    ],
    payout:
      "Payouts can be scheduled daily, weekly or monthly, and settlement time varies by country — for example 2 business days in Australia, 3 in Canada and most EU countries, 4 in Hong Kong and Singapore, 5 in Japan and 7 in Mexico. After payout, funds can take an additional 1–3 days to display in your bank account.",
    availability:
      "Available to online stores in the countries listed in Shopify's payout-timing table, including the US, Canada, Australia, New Zealand, Japan, Singapore, Hong Kong, Mexico and most EU member states. Using it requires a Shopify plan and a secure sign-in method such as two-step authentication.",
    requirements: [
      "A store in a supported country with a Shopify plan and a secure sign-in method such as a passkey or two-step authentication.",
      "Verification of personal information and business information when you activate Shopify Payments.",
      "A payout bank account: a checking account that meets Shopify Payments' bank requirements for your country, or a Shopify Balance account.",
    ],
    risks: [
      "Shopify Payments can place a reserve — a temporary hold on part or all of transaction funds — citing factors such as industries with extended delivery timelines, elevated chargeback activity, increased refund rates and significant volume surges.",
      "A chargeback is deducted from your next available payout, and the cardholder's bank also takes a chargeback fee whose amount Shopify does not publish on its pricing page.",
      "Using a payment provider other than Shopify Payments triggers a third-party transaction fee of up to 2% on the Basic plan.",
      "Payout timing is not guaranteed: settlement varies by country and risk level, and banks can add 1–3 days.",
    ],
    sources: [
      { label: "Shopify pricing", url: "https://www.shopify.com/pricing" },
      {
        label: "Shopify Payments requirements",
        url: "https://help.shopify.com/en/manual/payments/shopify-payments/requirements",
      },
      {
        label: "Shopify Payments payout timing",
        url: "https://help.shopify.com/en/manual/payments/shopify-payments/payouts/payout-timing",
      },
      {
        label: "Shopify: getting paid with Shopify Payments",
        url: "https://help.shopify.com/en/manual/payments/shopify-payments/payouts",
      },
      {
        label: "Shopify: chargebacks and inquiries",
        url: "https://help.shopify.com/en/manual/payments/shopify-payments/chargebacks",
      },
      {
        label: "Shopify: reserves in Shopify Payments",
        url: "https://help.shopify.com/en/manual/payments/shopify-payments/payouts/reserves",
      },
      {
        label: "Shopify Payments for the United States",
        url: "https://help.shopify.com/en/manual/payments/shopify-payments/supported-countries/united-states",
      },
    ],
  },
];
