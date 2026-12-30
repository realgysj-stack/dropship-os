import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-merchant-info-test-"));
process.env.DATABASE_PATH = path.join(tmpDir, "test.db");

const { MERCHANT_TOPICS, getMerchantAnswer, merchantFactsBlock } = await import("@/lib/merchant-info");
const { getSettings, setSettings } = await import("@/lib/queries");

const answers = MERCHANT_TOPICS.map((topic) => getMerchantAnswer(topic));

const allText = (value: { summary: string; details: string[]; nextStep: string }) =>
  [value.summary, ...value.details, value.nextStep].join(" ");

/** Sentences that mention signing up, so negation can be checked per sentence. */
function signUpSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => /sign[\s-]?up|create an account|apply now/i.test(sentence));
}

describe("merchant info facts", () => {
  it("exports the five topics in a stable order", () => {
    expect(MERCHANT_TOPICS).toEqual(["open_shop", "fees", "listings", "payouts", "requirements"]);
  });

  it("answers every topic with a complete, non-empty shape", () => {
    for (const topic of MERCHANT_TOPICS) {
      const answer = getMerchantAnswer(topic);
      expect(answer).not.toBeNull();
      expect(answer?.topic).toBe(topic);
      expect(answer?.summary.length).toBeGreaterThan(20);
      expect(answer?.details.length).toBeGreaterThan(0);
      for (const detail of answer?.details ?? []) expect(detail.trim().length).toBeGreaterThan(10);
      expect(answer?.nextStep.length).toBeGreaterThan(20);
      expect(typeof answer?.available).toBe("boolean");
    }
  });

  it("open_shop says self-serve onboarding is unavailable and offers a real next step", () => {
    const answer = getMerchantAnswer("open_shop");
    expect(answer?.available).toBe(false);
    expect(answer?.summary).toMatch(/cannot open a shop/i);
    expect(answer?.summary).toMatch(/no sign-up flow/i);
    expect(answer?.summary).toMatch(/staff/i);
    expect(answer?.nextStep).toContain(getSettings().supportEmail);
  });

  it("fees invents no fee amount or rate", () => {
    const answer = getMerchantAnswer("fees");
    expect(answer?.available).toBe(false);
    const text = allText(answer!);
    expect(text).not.toMatch(/\$\s?\d/);
    expect(text).not.toMatch(/\b\d+(\.\d+)?\s?%/);
    expect(text).not.toMatch(/\b(per month|per sale|commission of|flat fee of)\b/i);
    expect(answer?.summary).toMatch(/no merchant fee schedule/i);
  });

  it("payouts invents no payout schedule", () => {
    const answer = getMerchantAnswer("payouts");
    expect(answer?.available).toBe(false);
    const text = allText(answer!);
    expect(text).not.toMatch(/\b(weekly|monthly|fortnightly|biweekly|daily)\b/i);
    expect(text).not.toMatch(/within \d+ (business )?days/i);
    expect(answer?.summary).toMatch(/no payouts/i);
    expect(answer?.summary).toMatch(/no payout schedule/i);
  });

  it("listings describes what exists and that only staff manage listings", () => {
    const answer = getMerchantAnswer("listings");
    expect(answer?.available).toBe(true);
    expect(answer?.summary).toMatch(/only staff/i);
    expect(allText(answer!)).toMatch(/hide or publish/i);
    expect(answer?.nextStep).toContain(getSettings().supportEmail);
  });

  it("requirements states there are no published requirements because signup does not exist", () => {
    const answer = getMerchantAnswer("requirements");
    expect(answer?.available).toBe(false);
    expect(answer?.summary).toMatch(/no published requirements/i);
    expect(allText(answer!)).toMatch(/cannot bring its own products/i);
  });

  it("returns null for unknown or malformed topics", () => {
    expect(getMerchantAnswer("unknown")).toBeNull();
    expect(getMerchantAnswer("")).toBeNull();
    expect(getMerchantAnswer("OPEN_SHOP")).toBeNull();
    expect(getMerchantAnswer("constructor")).toBeNull();
  });

  it("never promises a signup or self-serve flow, only negates it", () => {
    for (const answer of answers) {
      for (const sentence of signUpSentences(allText(answer!))) {
        expect(sentence).toMatch(/\b(no|not|cannot|never|does not|isn't|is not)\b/i);
      }
      expect(allText(answer!)).not.toMatch(/you can (sign up|create an account|apply)/i);
      expect(allText(answer!)).not.toMatch(/easy|seamless|get started today|risk-free/i);
    }
  });

  it("every next step is a real, currently possible action naming the support address", () => {
    const email = getSettings().supportEmail;
    for (const answer of answers) {
      expect(answer!.nextStep).toContain(email);
      expect(answer!.nextStep.length).toBeGreaterThan(40);
    }
  });

  it("reads the support address from settings rather than hardcoding it", () => {
    const original = getSettings().supportEmail;
    setSettings({ supportEmail: "merchant-desk@example.test" });
    try {
      const answer = getMerchantAnswer("open_shop");
      expect(answer?.nextStep).toContain("merchant-desk@example.test");
      expect(answer?.nextStep).not.toContain(original);
      expect(merchantFactsBlock()).toContain("merchant-desk@example.test");
    } finally {
      setSettings({ supportEmail: original });
    }
  });

  it("merchantFactsBlock is plain text with the honest availability statement", () => {
    const block = merchantFactsBlock();
    expect(block).toMatch(/does not let a merchant open a shop on their own/i);
    expect(block).toMatch(/no sign-up/i);
    expect(block).toContain(getSettings().supportEmail);
    // No markdown: headings, emphasis, bullets, links, code fences.
    expect(block).not.toMatch(/^#{1,6}\s/m);
    expect(block).not.toMatch(/\*\*/);
    expect(block).not.toMatch(/(^|\s)[*-]\s/);
    expect(block).not.toMatch(/^\d+\.\s/m);
    expect(block).not.toMatch(/`/);
    expect(block).not.toMatch(/\[[^\]]*\]\([^)]*\)/);
    expect(block).not.toMatch(/<[a-z/][^>]*>/i);
  });
});
