import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-assistant-followups-"));
process.env.DATABASE_PATH = path.join(tmpDir, "assistant-followups.db");

const BASE_URL = "http://localhost/api/assistant";

async function freshRoute() {
  vi.resetModules();
  return await import("@/app/api/assistant/route");
}

function post(body: unknown): Request {
  return new Request(BASE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

type Reply = {
  reply: string;
  intent: string;
  products: { id: number; title: string; priceCents: number }[];
  conversationId?: string;
  cart?: { lines: { id: number; productId: number; qty: number }[] };
};

async function ask(route: { POST: (r: Request) => Promise<Response> }, body: unknown) {
  const response = await route.POST(post(body));
  return { status: response.status, payload: (await response.json()) as Reply };
}

const { db } = await import("@/lib/db");

let counter = 0;
function cart(): string {
  counter += 1;
  const token = `followup-cart-${counter}-${Date.now()}`;
  db().prepare("INSERT OR IGNORE INTO carts (token) VALUES (?)").run(token);
  return token;
}

/** The capability blurb is what a conversational dead end looked like. */
const CAPABILITY = "I can help with product search";
function expectNoCapabilityDump(reply: string): void {
  expect(reply).not.toContain(CAPABILITY);
}

describe("conversational follow-ups", () => {
  it("answers 'how are you' like a person, not a search engine", async () => {
    const { POST } = await freshRoute();
    const answer = await ask({ POST }, { message: "how are you", cartToken: cart() });
    expect(answer.payload.intent).toBe("smalltalk");
    expect(answer.payload.reply.toLowerCase()).toContain("doing well");
    expectNoCapabilityDump(answer.payload.reply);
  });

  it("answers a damaged delivery with an apology and a real next step", async () => {
    const { POST } = await freshRoute();
    const answer = await ask({ POST }, { message: "my delivery arrived damaged", cartToken: cart() });
    expect(answer.payload.intent).toBe("damaged");
    expect(answer.payload.reply.toLowerCase()).toContain("sorry");
    expect(answer.payload.reply).toContain("@");
    expectNoCapabilityDump(answer.payload.reply);
  });

  it("compares the cheapest of everything shown for 'which is cheaper'", async () => {
    const { POST } = await freshRoute();
    const token = cart();
    const shown = await ask({ POST }, { message: "recommend something", cartToken: token });
    expect(shown.payload.products.length).toBeGreaterThanOrEqual(3);

    const compare = await ask({ POST }, {
      message: "which is cheaper",
      cartToken: token,
      conversationId: shown.payload.conversationId,
    });

    expectNoCapabilityDump(compare.payload.reply);
    const cheapest = [...shown.payload.products].sort((a, b) => a.priceCents - b.priceCents)[0];
    expect(compare.payload.reply).toContain(cheapest.title);
    expect(compare.payload.reply.toLowerCase()).toContain("cheaper");
  });

  it("continues a cheaper request as a price answer, not a capability blurb", async () => {
    const { POST } = await freshRoute();
    const token = cart();
    const shown = await ask({ POST }, { message: "recommend something", cartToken: token });
    const cheaper = await ask({ POST }, {
      message: "do you have anything cheaper",
      cartToken: token,
      conversationId: shown.payload.conversationId,
    });
    expectNoCapabilityDump(cheaper.payload.reply);
    expect(cheaper.payload.reply.toLowerCase()).toContain("cheaper");
  });

  it("reads a worded quantity as a quantity", async () => {
    const { POST } = await freshRoute();
    const token = cart();
    const added = await ask({ POST }, {
      message: "add two of the silk sleep mask to my cart",
      cartToken: token,
    });
    expect(added.payload.reply).toContain("2 × Silk Sleep Mask");
    const line = added.payload.cart?.lines.find((entry) => entry.qty === 2);
    expect(line).toBeTruthy();
  });

  it("resolves a plural product name to the product", async () => {
    const { POST } = await freshRoute();
    const token = cart();
    const added = await ask({ POST }, { message: "put two bottles in my cart", cartToken: token });
    expect(added.payload.reply).toContain("2 × Trail Hydration Bottle");
  });

  it("adds exactly two items for 'add both to my cart'", async () => {
    const { POST } = await freshRoute();
    const token = cart();
    const shown = await ask({ POST }, { message: "recommend something", cartToken: token });
    expect(shown.payload.products.length).toBeGreaterThanOrEqual(3);

    const added = await ask({ POST }, {
      message: "add both to my cart",
      cartToken: token,
      conversationId: shown.payload.conversationId,
    });

    expect(added.payload.cart?.lines.length).toBe(2);
  });
});

describe("follow-up context without a client transcript", () => {
  it("compares products the previous turn showed from the stored conversation", async () => {
    const { answerAssistant } = await import("@/lib/assistant");
    const reply = answerAssistant({
      message: "which is cheaper",
      priorShownIds: [1, 7, 12],
    });
    expect(reply.reply.toLowerCase()).toContain("cheaper");
    expect(reply.reply).not.toContain(CAPABILITY);
  });
});
