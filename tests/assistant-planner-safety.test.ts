/**
 * Planner safety regressions: the facts the model sees must reflect per-option stock, and a live
 * discount must not be cleared without the shopper's explicit yes.
 *
 * Each test drives the real planner, the real tool layer and a real temporary database through
 * `planAssistant` with a scripted model client: no test makes a network call.
 */
import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-planner-safety-"));
process.env.DATABASE_PATH = path.join(tmpDir, "assistant-planner-safety.db");

const { planAssistant } = await import("@/lib/assistant-planner");
const { executeTool } = await import("@/lib/assistant-tools");
const { buildCart, cartScopeForToken } = await import("@/lib/api");
const { getProductBySlug } = await import("@/lib/queries");
const { db } = await import("@/lib/db");

import type {
  ModelCompletionRequest,
  ModelCompletionResponse,
  PlannerResult,
} from "@/lib/assistant-planner";
import type { AssistantConversationState } from "@/lib/assistant-conversations";
import type { Product } from "@/lib/types";

/* ------------------------------- test harness ------------------------------ */

/** Replays canned model responses in order and throws if the planner asks for more. */
function scripted(responses: ModelCompletionResponse[]) {
  let index = 0;
  return {
    client: {
      async complete(_request: ModelCompletionRequest): Promise<ModelCompletionResponse> {
        if (index >= responses.length) throw new Error("script exhausted");
        return responses[index++];
      },
    },
  };
}

/** A client that proves the turn must not reach the model at all. */
const noModel = {
  async complete(): Promise<ModelCompletionResponse> {
    throw new Error("the model must not be called for this turn");
  },
};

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

function mustPlan(result: PlannerResult | null): PlannerResult {
  if (!result) throw new Error("expected a planned reply, got null (fallback)");
  return result;
}

const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** The full authoritative cart, for asserting money and discount state. */
function cartFor(token: string, storeId = 1) {
  const scope = cartScopeForToken(token, storeId);
  if (scope.crossStore || scope.cartId == null) return null;
  return buildCart(scope.cartId);
}

function productBySlug(slug: string): Product {
  const product = getProductBySlug(slug);
  if (!product) throw new Error(`seed is missing ${slug}`);
  return product;
}

/** Add a product through the real tool so a test starts from a known cart. */
async function seedCartLine(token: string, productId: number, qty: number): Promise<void> {
  const result = (await executeTool("add_to_cart", { productId, qty }, { cartToken: token })) as
    | { ok: true }
    | { ok: false; error: string };
  if (!result.ok) throw new Error(`seed add failed: ${result.error}`);
}

let headphones: Product;
let mask: Product;

beforeAll(() => {
  headphones = productBySlug("aurora-anc-headphones");
  mask = productBySlug("silk-sleep-mask");
  expect(headphones.variants.length).toBeGreaterThan(0);
  expect(headphones.inventory).toBeGreaterThan(0);
});

/* --------------------------- DEFECT 1: variant stock ------------------------ */

describe("planner availability reflects per-option stock", () => {
  it("keeps a variant product with sellable stock available and accepts a true availability sentence", async () => {
    // Every option holds stock and the product itself does, so the true sellable quantity is
    // positive. The facts must say so, and a correct availability sentence must still validate.
    for (const variant of headphones.variants) expect(variant.inventory).toBeGreaterThan(0);

    const result = mustPlan(
      await planAssistant({
        message: `Is the ${headphones.title} in stock?`,
        conversation: conversation("safety-variant-instock-1"),
        client: scripted([
          { toolCalls: [{ id: "c1", name: "get_product", arguments: { slug: headphones.slug } }] },
          { text: `The ${headphones.title} is in stock and costs ${dollars(headphones.price)}.` },
        ]).client,
      }),
    );

    expect(result.reply.reply.toLowerCase()).toContain("in stock");
    expect(result.reply.products.map((product) => product.id)).toContain(headphones.id);
  });

  it("still reads as available when only one option is sold out", async () => {
    // The checkout rule is the best option's stock, so one empty option does not sell the product
    // out. Over-rejecting here would refuse a reply the store can honour.
    const [first, second] = headphones.variants;
    expect(second.inventory).toBeGreaterThan(0);
    db().prepare("UPDATE variants SET inventory = 0 WHERE id = ?").run(first.id);
    try {
      const result = mustPlan(
        await planAssistant({
          message: `Is the ${headphones.title} available?`,
          conversation: conversation("safety-variant-partial-1"),
          client: scripted([
            { toolCalls: [{ id: "c1", name: "get_product", arguments: { slug: headphones.slug } }] },
            { text: `Yes, the ${headphones.title} is in stock and costs ${dollars(headphones.price)}.` },
          ]).client,
        }),
      );

      expect(result.reply.reply.toLowerCase()).toContain("in stock");
    } finally {
      db().prepare("UPDATE variants SET inventory = ? WHERE id = ?").run(first.inventory, first.id);
    }
  });
});

/* ------------------------ DEFECT 2: clearing a discount --------------------- */

describe("clearing a live discount needs a confirmation", () => {
  it("asks first and leaves the cart untouched", async () => {
    const token = "safety-discount-clear-1";
    await seedCartLine(token, mask.id, 1);
    const applied = await executeTool(
      "apply_discount_code",
      { code: "WELCOME10" },
      { cartToken: token },
    );
    expect(applied.ok).toBe(true);
    expect(cartFor(token)?.discountCode).toBe("WELCOME10");
    expect(cartFor(token)?.discountCents ?? 0).toBeGreaterThan(0);

    const first = mustPlan(
      await planAssistant({
        message: "Remove the discount code from my cart",
        cartToken: token,
        conversation: conversation("safety-discount-clear-1"),
        client: scripted([
          { toolCalls: [{ id: "c1", name: "apply_discount_code", arguments: { code: "" } }] },
        ]).client,
      }),
    );

    expect(first.reply.confirmation).toBeDefined();
    expect(first.reply.confirmation?.prompt.toLowerCase()).toContain("discount");
    expect(first.conversation.pending?.kind).toBe("confirmation");
    // Nothing was cleared on the model's say-so.
    expect(cartFor(token)?.discountCode).toBe("WELCOME10");
    expect(cartFor(token)?.discountCents ?? 0).toBeGreaterThan(0);
  });

  it("clears the discount only on the shopper's affirmative next turn", async () => {
    const token = "safety-discount-affirm-1";
    await seedCartLine(token, mask.id, 1);
    const applied = await executeTool(
      "apply_discount_code",
      { code: "WELCOME10" },
      { cartToken: token },
    );
    expect(applied.ok).toBe(true);

    const first = mustPlan(
      await planAssistant({
        message: "Remove the discount code from my cart",
        cartToken: token,
        conversation: conversation("safety-discount-affirm-1"),
        client: scripted([
          { toolCalls: [{ id: "c1", name: "apply_discount_code", arguments: { code: "" } }] },
        ]).client,
      }),
    );
    expect(first.reply.confirmation).toBeDefined();

    const second = mustPlan(
      await planAssistant({
        message: "Yes, do it",
        cartToken: token,
        conversation: first.conversation,
        client: noModel,
        idempotencyKey: "safety-discount-affirm-turn-2",
      }),
    );

    expect(cartFor(token)?.discountCode).toBeNull();
    expect(cartFor(token)?.discountCents ?? 0).toBe(0);
    expect(second.conversation.pending).toBeNull();
    expect(second.reply.confirmation).toBeUndefined();
    // The result never claims a discount was applied when one was taken off.
    expect(second.reply.reply.toLowerCase()).not.toContain("applied");
  });

  it("leaves the discount in place when the shopper declines", async () => {
    const token = "safety-discount-decline-1";
    await seedCartLine(token, mask.id, 1);
    const applied = await executeTool(
      "apply_discount_code",
      { code: "WELCOME10" },
      { cartToken: token },
    );
    expect(applied.ok).toBe(true);

    const state: AssistantConversationState = {
      ...conversation("safety-discount-decline-1"),
      pending: {
        kind: "confirmation",
        prompt: "Remove the discount code already on your cart?",
        action: { tool: "apply_discount_code", arguments: { code: "" } },
      },
    };

    const result = mustPlan(
      await planAssistant({
        message: "No, keep it",
        cartToken: token,
        conversation: state,
        client: noModel,
      }),
    );

    expect(result.conversation.pending).toBeNull();
    expect(result.reply.confirmation).toBeUndefined();
    expect(cartFor(token)?.discountCode).toBe("WELCOME10");
    expect(cartFor(token)?.discountCents ?? 0).toBeGreaterThan(0);
  });
});
