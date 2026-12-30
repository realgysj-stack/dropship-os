import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-assistant-merchant-intent-"));
process.env.DATABASE_PATH = path.join(tmpDir, "assistant-merchant-intent.db");

const { answerAssistant, detectIntent } = await import("@/lib/assistant");
const { getSettings } = await import("@/lib/queries");
const { getMerchantAnswer } = await import("@/lib/merchant-info");

let supportEmail = "";

beforeAll(() => {
  supportEmail = getSettings().supportEmail;
});

/** Phrasings a person uses when they want to sell here rather than buy here. */
const MERCHANT_PHRASINGS = [
  "how do I open a shop",
  "can I sell here",
  "I want to host a shop",
  "how do I become a seller",
  "can I add my products",
  "is this free for sellers",
  "do you pay merchants",
  "I'm not an admin, can I still sell",
];

/** Shopper questions that mention shops, selling or shipping but are not merchant questions. */
const SHOPPER_PHRASINGS = ["where can I buy a shop towel", "do you sell gift cards", "how much is shipping"];

const COMPLAINTS = [
  "you're not conversational",
  "you're not understanding me",
  "that's not what I meant",
  "this is useless",
];

describe("merchant intent detection", () => {
  it("routes every hosting phrasing to merchant", () => {
    for (const message of MERCHANT_PHRASINGS) {
      expect(detectIntent(message)).toBe("merchant");
      expect(answerAssistant({ message }).intent).toBe("merchant");
    }
  });

  it("does not swallow ordinary shopping or shipping questions", () => {
    for (const message of SHOPPER_PHRASINGS) {
      expect(detectIntent(message)).not.toBe("merchant");
      expect(answerAssistant({ message }).intent).not.toBe("merchant");
    }
    expect(detectIntent("how much is shipping")).toBe("shipping");
  });

  it("still reads a cart turn as a cart turn", () => {
    expect(detectIntent("can I add my products to my cart")).toBe("cart");
  });
});

describe("merchant answers are honest", () => {
  it("never answers a hosting question with a catalogue miss", () => {
    for (const message of MERCHANT_PHRASINGS) {
      const result = answerAssistant({ message });
      expect(result.products).toHaveLength(0);
      expect(result.reply.toLowerCase()).not.toMatch(/matches|nothing in our catalogue/);
    }
  });

  it("states that self-serve onboarding is available and gives the real next step", () => {
    for (const message of MERCHANT_PHRASINGS) {
      const result = answerAssistant({ message });
      // Opening a shop is self-serve now: the reply points at the storefront, not at staff.
      expect(result.reply).toMatch(/open a shop|licence/i);
      // The next step is the support handoff from src/lib/merchant-info.ts, contact included.
      expect(result.reply).toContain(supportEmail);
      expect(result.reply).toMatch(/email/i);
      expect(result.handoff?.email).toBe(supportEmail);
    }
  });

  it("never invents a signup flow, fee, payout or timeline", () => {
    for (const message of MERCHANT_PHRASINGS) {
      const result = answerAssistant({ message });
      expect(result.reply).not.toMatch(/\$\s?\d/);
      expect(result.reply).not.toMatch(/\b\d+(\.\d+)?\s?(%|percent)\b/i);
      expect(result.reply).not.toMatch(/\b(?:sign up here|sign up now|create an account|register now|apply online)\b/i);
      expect(result.reply).not.toMatch(/\b(?:per month|per sale|commission of|flat fee of)\b/i);
      expect(result.reply).not.toMatch(/\b(?:within|in)\s+\d+\s+(?:business\s+)?days\b/i);
      expect(result.reply).not.toMatch(/\bnext business day\b/i);
    }
  });

  it("picks the topic the phrasing is actually asking about", () => {
    expect(answerAssistant({ message: "how do I open a shop" }).reply).toMatch(/open a shop/i);
    expect(answerAssistant({ message: "is this free for sellers" }).reply).toMatch(/one-off licence/i);
    expect(answerAssistant({ message: "do you pay merchants" }).reply).toMatch(/no payouts/i);
    expect(answerAssistant({ message: "can I add my products" }).reply).toMatch(/listing/i);
    expect(answerAssistant({ message: "I'm not an admin, can I still sell" }).reply).toMatch(/licence/i);
  });

  it("quotes the module rather than a second copy of the facts", () => {
    const result = answerAssistant({ message: "how do I open a shop" });
    const source = getMerchantAnswer("open_shop");
    expect(source).not.toBeNull();
    expect(result.reply).toContain(source!.summary);
    expect(result.reply).toContain(source!.nextStep);
    // Succinct: one or two details, not the whole list.
    expect(result.reply).toContain(source!.details[0]);
    expect(result.reply).not.toContain(source!.details[3]);
  });
});

describe("conversational repair for complaints about the assistant", () => {
  it("reads each complaint as a repair turn", () => {
    for (const message of COMPLAINTS) {
      expect(detectIntent(message)).toBe("complaint");
      expect(answerAssistant({ message }).intent).toBe("complaint");
    }
  });

  it("acknowledges the miss and asks exactly one question", () => {
    for (const message of COMPLAINTS) {
      const result = answerAssistant({ message });
      expect(result.reply).toMatch(/sorry|apolog/i);
      expect(result.reply.trim().endsWith("?")).toBe(true);
      expect(result.reply.match(/\?/g)).toHaveLength(1);
      expect(result.products).toHaveLength(0);
      expect(result.reply.toLowerCase()).not.toMatch(/matches|nothing in our catalogue/);
    }
  });

  it("names only capabilities that exist and never mentions being a model", () => {
    for (const message of COMPLAINTS) {
      const result = answerAssistant({ message });
      expect(result.reply).toMatch(/search this catalogue/i);
      expect(result.reply).toMatch(/policy/i);
      expect(result.reply).toMatch(/order/i);
      expect(result.reply).toMatch(/cart/i);
      expect(result.reply).not.toMatch(/\b(?:language model|large language|as an ai|i am an ai|i'm an ai|a model)\b/i);
    }
  });

  it("never quotes a complaint token back as a missing SKU", () => {
    for (const message of COMPLAINTS) {
      const result = answerAssistant({ message });
      expect(result.reply).not.toContain(`"${message}"`);
      expect(result.reply.toLowerCase()).not.toContain("nothing in our catalogue");
    }
  });

  it("leaves genuine product and policy questions alone", () => {
    expect(detectIntent("this is broken, can I return it")).toBe("returns");
    expect(detectIntent("hello")).toBe("greeting");
    expect(detectIntent("where is my order")).toBe("order_tracking");
  });
});
