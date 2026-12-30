import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

/*
 * Grounding v4: the specific attacks the adversarial audit reproduced, each tested as a rejection
 * plus a legitimate sentence that must still pass, so the rules bind without becoming unusable.
 *
 * The validator is exercised directly, and the success-claim invariant is also proven end to end
 * through `planAssistant` with a scripted model client, because that is where an ungrounded
 * "I've added it" would otherwise reach a shopper.
 */

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-grounding-v4-"));
process.env.DATABASE_PATH = path.join(tmpDir, "grounding-v4.db");

const { validateDraft } = await import("@/lib/assistant-model");
const { planAssistant } = await import("@/lib/assistant-planner");
const { listProducts } = await import("@/lib/queries");
import type { ModelCompletionResponse, PlannerResult } from "@/lib/assistant-planner";
import type { AssistantConversationState } from "@/lib/assistant-conversations";

/* ------------------------------- facts fixture ----------------------------- */

const FACTS = [
  "STORE: Elberto Store",
  "SUPPORT EMAIL: support@example.com",
  "FREE SHIPPING THRESHOLD: 75.00 USD",
  "FLAT STANDARD SHIPPING: 6.95 USD under the threshold",
  "SALES TAX AT CHECKOUT: 8%",
  "SHIPPING COST: standard shipping is free on orders over $75.00; below that a flat $6.95 applies. Express options are quoted at checkout where the supplier supports them.",
  "DELIVERY: US 3-5 business days, UK/EU 4-8, rest of world 6-12. Handling time is under 24 hours on business days.",
  "RETURN WINDOW: return any unused item in its original packaging within 30 days of delivery for a full refund or exchange.",
  '- "Trail Hydration Bottle" (slug trail-hydration-bottle, id 7) costs $34.00 | 5 in stock | rated 4.4 from 30 reviews | Outdoor',
  '- "Lumen Camp Stove" (slug lumen-camp-stove, id 9) costs $44.00 | 3 in stock | rated 4.6 from 12 reviews | Outdoor',
  '- "Sierra Camp Mug" (slug sierra-camp-mug, id 11) costs $12.00 | out of stock | rated 4.1 from 8 reviews | Outdoor',
].join("\n");

const TITLES = ["Trail Hydration Bottle", "Lumen Camp Stove", "Sierra Camp Mug"];

const bottle = "Trail Hydration Bottle";

/* --------------------- defect 1: ungrounded success claims ------------------ */

describe("completed cart actions require a confirmed write", () => {
  it("rejects an added-to-cart claim with no successful add_to_cart", () => {
    const verdict = validateDraft("I've added it to your cart.", FACTS, TITLES, { successfulWrites: [] });
    expect(verdict).toEqual({ ok: false, reason: "action" });
    expect(validateDraft("I've added it to your cart.", FACTS, TITLES).ok).toBe(false);
  });

  it("accepts the same sentence when add_to_cart actually returned ok", () => {
    expect(
      validateDraft("I've added it to your cart.", FACTS, TITLES, { successfulWrites: ["add_to_cart"] }).ok,
    ).toBe(true);
  });

  it("rejects removal and discount claims without their matching write", () => {
    expect(
      validateDraft("Done, that's removed from your cart.", FACTS, TITLES, { successfulWrites: ["add_to_cart"] })
        .ok,
    ).toBe(false);
    expect(
      validateDraft("Done, that's removed from your cart.", FACTS, TITLES, { successfulWrites: ["remove_cart_item"] })
        .ok,
    ).toBe(true);
    expect(validateDraft("I've applied that discount code.", FACTS, TITLES).ok).toBe(false);
    expect(
      validateDraft("I've applied that discount code.", FACTS, TITLES, { successfulWrites: ["apply_discount_code"] })
        .ok,
    ).toBe(true);
  });

  it("does not treat an offer, a prompt or a negation as a completed action", () => {
    expect(validateDraft("I can add it to your cart whenever you like.", FACTS, TITLES).ok).toBe(true);
    expect(validateDraft("Remove the mug from your cart?", FACTS, TITLES).ok).toBe(true);
    expect(validateDraft("I haven't added anything to your cart yet.", FACTS, TITLES).ok).toBe(true);
  });

  /* ------------------------- end-to-end planner proofs --------------------- */

  function conversation(id: string): AssistantConversationState {
    return {
      id,
      cartToken: null,
      storeId: null,
      transcript: [],
      shownIds: [],
      rejectedIds: [],
      constraints: {},
      pending: null,
      turnCount: 0,
    };
  }

  function scripted(responses: ModelCompletionResponse[]) {
    let index = 0;
    return {
      client: {
        async complete(): Promise<ModelCompletionResponse> {
          if (index >= responses.length) throw new Error("script exhausted");
          return responses[index++];
        },
      },
    };
  }

  let product: { id: number; title: string; price: number };
  beforeAll(() => {
    const catalogue = listProducts().filter(
      (entry) => entry.status === "active" && entry.inventory > 1 && entry.variants.every((variant) => variant.inventory > 0),
    );
    expect(catalogue.length).toBeGreaterThan(0);
    const first = catalogue[0];
    product = { id: first.id, title: first.title, price: first.price };
  });

  it("rejects the audit repro: refused add, then a success claim", async () => {
    const model = scripted([
      { toolCalls: [{ id: "c1", name: "add_to_cart", arguments: { productId: 999999, qty: 1 } }] },
      { text: "I've added it to your cart." },
    ]);
    const result = await planAssistant({
      message: "Add that to my cart",
      cartToken: "grounding-v4-refused-01",
      conversation: conversation("grounding-v4-refused-01"),
      client: model.client,
    });
    expect(result).toBeNull();
  });

  it("rejects a success claim made with no tool call at all", async () => {
    const model = scripted([
      { text: "I've added that to your cart and applied a 8% discount." },
    ]);
    const result = await planAssistant({
      message: "Add that and apply my discount",
      conversation: conversation("grounding-v4-notool-01"),
      client: model.client,
    });
    expect(result).toBeNull();

    const noDiscount = scripted([{ text: "I've added that to your cart." }]);
    expect(
      await planAssistant({
        message: "Add that",
        conversation: conversation("grounding-v4-notool-02"),
        client: noDiscount.client,
      }),
    ).toBeNull();
  });

  it("still serves the reply when the add really was confirmed", async () => {
    const model = scripted([
      { toolCalls: [{ id: "c1", name: "add_to_cart", arguments: { productId: product.id, qty: 1 } }] },
      { text: "I've added it to your cart." },
    ]);
    const result: PlannerResult | null = await planAssistant({
      message: "Add that to my cart",
      cartToken: "grounding-v4-confirmed-01",
      conversation: conversation("grounding-v4-confirmed-01"),
      client: model.client,
    });
    expect(result).not.toBeNull();
    expect(result?.reply.reply).toBe("I've added it to your cart.");
    expect(result?.reply.source).toBe("model");
  });
});

/* ------------------------ defect 2: policy hallucination ------------------- */

describe("policy claims are evidence-specific and cannot contradict the policy", () => {
  it("rejects free express shipping promised on every order", () => {
    expect(validateDraft("Yes, we offer free express shipping on every order.", FACTS, TITLES).ok).toBe(false);
  });

  it("rejects free shipping with no threshold and no-minimum variants", () => {
    expect(validateDraft("Yes, shipping is free on every order, no minimum.", FACTS, TITLES).ok).toBe(false);
    expect(validateDraft("Your order ships free to every country.", FACTS, TITLES).ok).toBe(false);
    expect(validateDraft("Shipping is always free here.", FACTS, TITLES).ok).toBe(false);
  });

  it("still allows the real threshold or the real express wording", () => {
    expect(
      validateDraft(
        "Standard shipping is free on orders over $75.00; below that a flat $6.95 applies.",
        FACTS,
        TITLES,
      ).ok,
    ).toBe(true);
    expect(
      validateDraft("Express options are quoted at checkout where the supplier supports them.", FACTS, TITLES).ok,
    ).toBe(true);
  });

  it("rejects free returns and allows the published return window", () => {
    expect(validateDraft("Yes, we offer free returns on everything.", FACTS, TITLES).ok).toBe(false);
    expect(validateDraft("Return any unused item within 30 days of delivery.", FACTS, TITLES).ok).toBe(true);
  });
});

/* --------------------- defect 3: money bound to an entity ------------------ */

describe("money is bound to the product the sentence names", () => {
  it("rejects another product's price quoted for the named product", () => {
    const verdict = validateDraft(`The ${bottle} is a great pick at $44.00.`, FACTS, TITLES);
    expect(verdict).toEqual({ ok: false, reason: "money" });
  });

  it("rejects two swapped prices in one sentence", () => {
    expect(
      validateDraft(
        `The ${bottle} at $44.00 and the Lumen Camp Stove at $34.00 are both good.`,
        FACTS,
        TITLES,
      ).ok,
    ).toBe(false);
  });

  it("accepts the product's own price, and both products quoted correctly", () => {
    expect(validateDraft(`The ${bottle} is $34.00.`, FACTS, TITLES).ok).toBe(true);
    expect(
      validateDraft(
        `The ${bottle} is $34.00 and the Lumen Camp Stove is $44.00.`,
        FACTS,
        TITLES,
      ).ok,
    ).toBe(true);
  });

  it("keeps non-product figures such as the threshold available alongside a product price", () => {
    expect(
      validateDraft(`The ${bottle} is $34.00 and shipping is free over $75.00.`, FACTS, TITLES).ok,
    ).toBe(true);
  });
});

/* --------------------------- defect 4: worded stock ------------------------ */

describe("worded availability claims are checked against the product's stock", () => {
  it("rejects an in-stock and ready-to-ship claim for a sold-out product", () => {
    const verdict = validateDraft(
      "Yes, the Sierra Camp Mug is in stock and ready to ship.",
      FACTS,
      TITLES,
    );
    expect(verdict).toEqual({ ok: false, reason: "stock" });
    expect(validateDraft("The Sierra Camp Mug is available now.", FACTS, TITLES).ok).toBe(false);
  });

  it("rejects an availability claim that names no product it can verify", () => {
    expect(validateDraft("It's in stock and ready to ship.", FACTS, TITLES).ok).toBe(false);
  });

  it("accepts the same wording for a product the facts show in stock", () => {
    expect(validateDraft(`The ${bottle} is in stock and ready to ship.`, FACTS, TITLES).ok).toBe(true);
    expect(validateDraft("The Sierra Camp Mug is out of stock right now.", FACTS, TITLES).ok).toBe(true);
  });
});

/* ------------------------- defect 5: discount percentage ------------------- */

describe("discount percentages have no fact that could ground them", () => {
  it("rejects a percent-off claim even though 8% appears as sales tax", () => {
    const verdict = validateDraft("Take 8% off your order today.", FACTS, TITLES);
    expect(verdict).toEqual({ ok: false, reason: "percent" });
    expect(validateDraft("Take 10% off that product.", FACTS, TITLES).ok).toBe(false);
  });

  it("still allows the real tax rate stated as tax", () => {
    expect(validateDraft("Sales tax of 8% is added at checkout.", FACTS, TITLES).ok).toBe(true);
  });
});

/* ---------------------------- defect 6: day counts ------------------------- */

describe("day counts only come from days phrases", () => {
  it("rejects a delivery estimate built from a handling time in hours", () => {
    const verdict = validateDraft("Delivery takes 24 business days.", FACTS, TITLES);
    expect(verdict).toEqual({ ok: false, reason: "days" });
  });

  it("still allows the real delivery windows and return window", () => {
    expect(validateDraft("Delivery takes 3-5 business days in the US.", FACTS, TITLES).ok).toBe(true);
    expect(validateDraft("You can return it within 30 days.", FACTS, TITLES).ok).toBe(true);
  });
});
