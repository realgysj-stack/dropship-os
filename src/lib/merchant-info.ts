import { getSettings } from "@/lib/queries";

/**
 * Honest merchant-hosting facts for the assistant's merchant intent and its
 * get_merchant_info tool.
 *
 * Every statement here is grounded in what this codebase actually does today:
 * there is no signup, no merchant role, no self-serve store creation, no merchant
 * ownership write, no payouts, no merchant fees and no payment capture. Stores are
 * created by staff in the admin console, and a store sells the central catalogue
 * through listings with per-store prices and visibility.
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
          "You cannot open a shop here yourself. There is no sign-up flow and no merchant account, and storefronts are created only by staff inside the admin console.",
        details: [
          "A storefront is a store row with a name, a slug and a tagline. Staff create it in the admin console at /admin/stores, which requires an owner or admin login.",
          "A merchant store does not hold its own products, stock or database. It sells from the one central catalogue, and the master store owns that catalogue, stock and fulfilment.",
          "Store ownership is not recorded yet: the stores table has an owner_user_id column, but nothing in the product writes it when a store is created, so there is no merchant login tied to a store.",
          "Because there is no sign-up, the product also has no application form, no onboarding checklist for merchants and no way for a non-staff account to request a storefront from inside the app.",
        ],
        available: false,
        nextStep: supportStep("Tell support what you sell and that you would like a storefront; staff can create one for you and explain what happens next."),
      };
    case "fees":
      return {
        topic: "fees",
        summary:
          "There is no merchant fee schedule in this product. Nothing here calculates, displays or bills a merchant fee, because merchant billing does not exist.",
        details: [
          "No fee rate, subscription price or commission percentage is defined anywhere in the code, so any figure quoted to you would be invented.",
          "Checkout writes an order with its own totals and does not split revenue between the platform and a store, so there is no commission line to read.",
          "There are no merchant invoices, statements or billing records, and the admin console has no merchant billing screen.",
          "Because there is no fee model in place, fees cannot be quoted from the product. Ask support for the commercial terms that apply to you before you rely on any number.",
        ],
        available: false,
        nextStep: supportStep("Ask support for the current commercial terms in writing."),
      };
    case "listings":
      return {
        topic: "listings",
        summary:
          "Listings exist: a listing offers one catalogue product in one store at that store's own price, and it can be hidden or published. Only staff can create or change listings, so you cannot add your own.",
        details: [
          "A listing is a reference to a catalogue product, not a copy. It stores the store, the product, the store's price and whether it is visible.",
          "A store sells only products it has a visible listing for, at the listing's price. The cart and checkout re-check the listing so a product pulled from a store cannot be ordered.",
          "Listings are managed in the admin console at /admin/stores, where staff distribute a catalogue product into a store at a price and hide or publish each listing.",
          "Only products already in the central catalogue can be listed. There is no way to add your own product, your own stock or your own supplier to a store.",
        ],
        available: true,
        nextStep: supportStep("Send support the products you want listed and the price you want for each one; staff can add them to your store."),
      };
    case "payouts":
      return {
        topic: "payouts",
        summary:
          "There are no payouts in this product. No payout schedule, balance or transfer record exists, and no money moves to a store.",
        details: [
          "Checkout records an order and marks it paid, but no payment provider is called and no card is charged in this codebase, so there is no captured money to pay out.",
          "There is no payout table, no merchant balance, no transfer history and no payout settings screen.",
          "Orders carry a store reference so a sale can be attributed to a store, but attribution is reporting only and does not move funds.",
          "Because nothing is captured and nothing is paid out, no payout timing can be promised. Ask support how settlement would work for you.",
        ],
        available: false,
        nextStep: supportStep("Ask support how settlement and payment would work for a store like yours."),
      };
    case "requirements":
      return {
        topic: "requirements",
        summary:
          "There are no published requirements for hosting a shop, because merchants cannot sign up yet. What exists today is staff-created stores selling the central catalogue.",
        details: [
          "A store needs a name, a slug of lowercase letters, numbers and dashes, and optionally a tagline. Staff enter these in the admin console.",
          "The catalogue is shared. A store can only sell products that already exist centrally, so a store cannot bring its own products, inventory or supplier.",
          "A store has no owner login, no per-store theme builder and no per-store settings, so there is nothing for a merchant to configure directly.",
          "Because there is no merchant application, there are no eligibility rules, documents or approval steps defined in the product to point you to.",
        ],
        available: false,
        nextStep: supportStep("Describe your business to support and ask what they need from you to set up a store."),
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
    "This product does not let a merchant open a shop on their own. There is no sign-up, no merchant account and no self-serve store creation. Only staff with an owner or admin login can create a storefront, in the admin console.",
    "A store sells from the platform's one central catalogue. The master store owns the catalogue, stock and fulfilment. A merchant store sells catalogue products it has a visible listing for, at the price set on that listing, and a listing can be hidden or published by staff.",
    "Store ownership is not recorded: stores.owner_user_id exists in the database but nothing writes it, so no merchant login is attached to a store.",
    "There are no merchant fees. No fee rate, subscription or commission is defined or billed anywhere in the product, so no fee figure may be quoted.",
    "There are no payouts. Checkout records an order and marks it paid, but no payment provider is called, no card is charged, and there is no payout schedule, merchant balance or transfer record.",
    `For anything not covered here, including commercial terms and settlement, the honest next step is to email ${support} and speak to a person.`,
  ];
  return lines.join("\n");
}
