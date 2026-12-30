import { getSettings } from "@/lib/queries";

/**
 * Honest merchant-hosting facts for the assistant's merchant intent and its
 * get_merchant_info tool.
 *
 * Every statement here is grounded in what this codebase actually does today: anyone can
 * open a shop from the storefront's Open a shop page, no staff approval is required, the
 * shop stays closed until its one-off licence fee is paid, and the merchant then manages
 * their own listings and reads their own private workshop analytics. There are still no
 * payouts and no card processor: payment is recorded, not captured.
 *
 * No monetary figure is stated here on purpose — the licence fee is configuration and the
 * Open a shop page is the only place allowed to quote it.
 *
 * When a capability ships, change this module; the prompt and the tool stay the same.
 */

export type MerchantTopic = "open_shop" | "fees" | "listings" | "payouts" | "requirements";

export type MerchantAnswer = {
  topic: MerchantTopic;
  summary: string;
  details: string[];
  available: boolean;
  nextStep: string;
};

export const MERCHANT_TOPICS: MerchantTopic[] = ["open_shop", "fees", "listings", "payouts", "requirements"];

/** The support address comes from the store settings so a change in the console is reflected here. */
function supportContact(): string {
  const email = getSettings().supportEmail.trim();
  return email.length > 0 ? email : "the support address listed in the store settings";
}

function supportStep(action: string): string {
  return `${action} Email ${supportContact()} and a person will reply.`;
}

export function getMerchantAnswer(topic: string): MerchantAnswer | null {
  switch (topic) {
    case "open_shop":
      return {
        topic: "open_shop",
        summary:
          "You can open a shop yourself — no admin approval and no staff involvement. You name the shop, add an email and a password, then pay the one-off licence on the Open a shop page of the storefront.",
        details: [
          "The shop is created the moment you sign up, but it starts closed: it cannot sell or appear publicly until the licence fee is paid.",
          "Paying the licence opens the shop immediately and unlocks your private workshop, where you set your own prices and read your own sales.",
          "Nobody at Elberto creates shops any more and nobody can read a merchant's workshop, so the account you make is the only way in.",
          "The shop address is made from the shop name, so there is no separate address to choose or configure during sign-up.",
        ],
        available: true,
        nextStep: supportStep("Start on the Open a shop page in the storefront to start; if anything blocks you, ask support."),
      };
    case "fees":
      return {
        topic: "fees",
        summary:
          "Opening a shop costs a one-off licence fee, and the exact amount is shown on the Open a shop page before you pay. There is no monthly subscription and no commission is defined.",
        details: [
          "The fee is charged once per shop and recorded against that shop; paying it is what activates the storefront.",
          "The licence page shows the current amount before any payment, so nothing is charged without the figure being visible first.",
          "There are no recurring bills, no invoices and no commission deducted from orders in this product.",
          "Because the amount is part of the store's configuration, the Open a shop page is the only place that should be trusted to quote it.",
        ],
        available: true,
        nextStep: supportStep("Check the Open a shop page for the current licence amount, and ask support if any part of it is unclear."),
      };
    case "listings":
      return {
        topic: "listings",
        summary:
          "Once your licence is paid you manage your own listings: each one offers a catalogue product in your shop at your own price, and you can hide or publish it yourself.",
        details: [
          "A listing is a reference to a catalogue product, not a copy. It stores your shop, the product, your price and whether it is visible.",
          "Your shop sells only products it has a visible listing for, at your price. The cart and checkout re-check the listing, so a product you hide cannot be ordered.",
          "You add listings from your workshop, which shows the catalogue and your price for each piece; no staff member has to do it for you.",
          "Only products already in the central catalogue can be listed. There is no way to add your own product, stock or supplier.",
        ],
        available: true,
        nextStep: supportStep("Open your workshop to add or reprice a listing; ask support if a product you want is missing from the catalogue."),
      };
    case "payouts":
      return {
        topic: "payouts",
        summary:
          "There are no payouts in this product. No payout schedule, balance or transfer record exists, and no money moves to a shop.",
        details: [
          "Checkout records an order and marks it paid, but no payment provider is called and no card is charged in this codebase, so there is no captured money to pay out.",
          "There is no payout table, no merchant balance, no transfer history and no payout settings screen.",
          "Orders carry a store reference so a sale can be attributed to a shop, but attribution is reporting only and does not move funds.",
          "Because nothing is captured and nothing is paid out, no payout timing can be promised. Ask support how settlement would work for you.",
        ],
        available: false,
        nextStep: supportStep("Ask support how settlement and payment would work for a shop like yours."),
      };
    case "requirements":
      return {
        topic: "requirements",
        summary:
          "Opening a shop needs a shop name, a valid email address, a password and the one-off licence payment. There are no documents and no approval step.",
        details: [
          "The shop name can be anything readable; the public address is generated from it, so you do not choose a slug.",
          "Your email is your sign-in and your password must be at least eight characters.",
          "The catalogue is shared. A shop sells products that already exist centrally, so it cannot bring its own products, inventory or supplier.",
          "A shop has no owner login beyond your merchant account and no per-shop theme builder, so there is nothing else to configure before opening.",
        ],
        available: true,
        nextStep: supportStep("Start on the Open a shop page; if you are unsure whether your shop fits, ask support before paying."),
      };
    default:
      return null;
  }
}

/** Plain-text facts for model grounding. No markdown, no promises beyond what the code does. */
export function merchantFactsBlock(): string {
  const support = supportContact();
  const lines = [
    "MERCHANT HOSTING FACTS",
    "Anyone can open a shop themselves from the storefront's Open a shop page. No admin approval, invitation or staff action is involved. The sign-up takes a shop name, an email address and a password.",
    "A new shop starts closed as pending licence. It cannot sell or appear publicly until its one-off licence fee is paid. The exact fee is shown on the Open a shop page before payment; never quote a fee figure of your own.",
    "Paying the licence activates the shop and unlocks the merchant's private workshop. The workshop shows that merchant's own sales, orders, best sellers and listings, and no Elberto staff member can open it.",
    "A shop sells from the platform's one central catalogue. The master store owns the catalogue, stock and fulfilment. A merchant lists catalogue products at their own price and can hide or publish each listing; they cannot add their own products or stock.",
    "There are no payouts. Checkout records an order and marks it paid, but no payment provider is called, no card is charged, and there is no payout schedule, merchant balance or transfer record.",
    `For anything not covered here, including settlement and commercial terms, the honest next step is to email ${support} and speak to a person.`,
  ];
  return lines.join("\n");
}
