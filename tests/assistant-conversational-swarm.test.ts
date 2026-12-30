import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-assistant-swarm-"));
process.env.DATABASE_PATH = path.join(tmpDir, "assistant-swarm.db");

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
  products: { id: number; title: string }[];
  conversationId?: string;
  cart?: { lines: { id: number; productId: number; qty: number }[]; totalCents: number };
};

async function ask(route: { POST: (r: Request) => Promise<Response> }, body: unknown) {
  const response = await route.POST(post(body));
  return { status: response.status, payload: (await response.json()) as Reply };
}

const { detectIntent } = await import("@/lib/assistant");
const { db } = await import("@/lib/db");

function cart(): string {
  const token = `swarm-cart-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  db().prepare("INSERT OR IGNORE INTO carts (token) VALUES (?)").run(token);
  return token;
}

describe("intent routing on conversational prefixes", () => {
  it("does not let a greeting swallow the request that follows it", () => {
    expect(detectIntent("hi where's my refund")).toBe("returns");
    expect(detectIntent("hey empty my cart")).toBe("cart");
    expect(detectIntent("hi there")).toBe("greeting");
  });

  it("does not let a thank-you swallow the request that follows it", () => {
    expect(detectIntent("thanks, where is my order")).toBe("order_tracking");
    expect(detectIntent("thanks, i need a refund")).toBe("returns");
    expect(detectIntent("thanks, that helps")).toBe("thanks");
  });

  it("reads tracking words as a product when no order is meant", () => {
    expect(detectIntent("i need a fitness tracking watch")).toBe("search");
  });

  it("answers a refund question about an order as a return, not as tracking", () => {
    expect(detectIntent("can i get a refund for my order")).toBe("returns");
  });

  it("treats a price comparison as a comparison", () => {
    expect(detectIntent("compare the price of the aurora headphones and the meridian watch")).toBe("compare");
  });

  it("recognises every way a shopper asks whether it is real", () => {
    for (const message of [
      "are you real",
      "are you a bot",
      "are you an ai",
      "is this a bot",
      "is this a real person",
      "am i talking to a bot",
    ]) {
      expect(detectIntent(message)).toBe("identity");
    }
    expect(detectIntent("i want to talk to a real person")).toBe("human");
    expect(detectIntent("email support")).toBe("human");
  });
});

describe("conversational cart requests", () => {
  it("adds every shown product for a bare 'add all of them'", async () => {
    const { POST } = await freshRoute();
    const cartToken = cart();
    const search = await ask({ POST }, { message: "recommend something", cartToken });
    const shown = search.payload.products.map((p) => p.id);
    expect(shown.length).toBeGreaterThanOrEqual(2);

    const added = await ask({ POST }, {
      message: "add all of them",
      cartToken,
      conversationId: search.payload.conversationId,
    });

    const inCart = (added.payload.cart?.lines ?? []).map((line) => line.productId);
    for (const id of shown) expect(inCart).toContain(id);
  });

  it("does not read 'that's all' as 'add everything'", async () => {
    const { POST } = await freshRoute();
    const cartToken = cart();
    const search = await ask({ POST }, { message: "recommend something", cartToken });

    const added = await ask({ POST }, {
      message: "add the first one to my cart, that's all I need",
      cartToken,
      conversationId: search.payload.conversationId,
    });

    expect(added.payload.cart?.lines.length ?? 0).toBe(1);
  });

  it("shows the cart instead of treating a navigation question as a failed add", async () => {
    const { POST } = await freshRoute();
    const cartToken = cart();

    const asked = await ask({ POST }, { message: "how do I get to my cart", cartToken });

    expect(asked.payload.reply).not.toMatch(/couldn't tell which product/i);
  });
});
