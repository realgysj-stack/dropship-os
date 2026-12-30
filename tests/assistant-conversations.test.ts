import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-assistant-conversations-"));
process.env.DATABASE_PATH = path.join(tmpDir, "assistant-conversations.db");

const { loadOrStartConversation, saveConversation, purgeExpiredConversations } = await import(
  "@/lib/assistant-conversations"
);
const { db } = await import("@/lib/db");

function insertCart(token: string) {
  db().prepare("INSERT INTO carts (token) VALUES (?)").run(token);
}

beforeAll(() => {
  // Each token must exist in carts: assistant_conversations.cart_token is a foreign key.
  insertCart("cart-alpha");
  insertCart("cart-beta");
  insertCart("cart-gamma");
  insertCart("cart-delta");
});

describe("starting a conversation", () => {
  it("creates a conversation and loads it back by id and cart token", () => {
    const started = loadOrStartConversation({ cartToken: "cart-alpha", storeId: null });
    expect(started.id).toBeTruthy();
    expect(started.cartToken).toBe("cart-alpha");
    expect(started.transcript).toEqual([]);
    expect(started.shownIds).toEqual([]);
    expect(started.turnCount).toBe(0);

    const loaded = loadOrStartConversation({ id: started.id, cartToken: "cart-alpha", storeId: null });
    expect(loaded.id).toBe(started.id);
  });

  it("starts a fresh conversation when the id is unknown", () => {
    const started = loadOrStartConversation({ cartToken: "cart-beta", storeId: null });
    const fresh = loadOrStartConversation({ id: "not-a-real-conversation", cartToken: "cart-beta" });
    expect(fresh.id).not.toBe(started.id);
    expect(fresh.id).toBeTruthy();
  });

  it("rejects a conversation id presented with a different cart token", () => {
    const started = loadOrStartConversation({ cartToken: "cart-alpha", storeId: null });
    const swapped = loadOrStartConversation({ id: started.id, cartToken: "cart-beta", storeId: null });
    expect(swapped.id).not.toBe(started.id);
    expect(swapped.cartToken).toBe("cart-beta");
  });

  it("treats an expired conversation as gone", () => {
    const started = loadOrStartConversation({ cartToken: "cart-gamma", storeId: null });
    db()
      .prepare("UPDATE assistant_conversations SET expires_at = datetime('now', '-1 hour') WHERE id = ?")
      .run(started.id);

    const reloaded = loadOrStartConversation({ id: started.id, cartToken: "cart-gamma", storeId: null });
    expect(reloaded.id).not.toBe(started.id);
  });

  it("supports a conversation keyed by id alone when there is no cart token", () => {
    const started = loadOrStartConversation({ storeId: null });
    expect(started.cartToken).toBeNull();
    const loaded = loadOrStartConversation({ id: started.id, storeId: null });
    expect(loaded.id).toBe(started.id);
  });

  it("does not throw when the cart token has no cart row yet", () => {
    // A first-time visitor can hold a cart token before carts has a matching record; the
    // foreign key would reject it, so the conversation falls back to being id-keyed.
    const started = loadOrStartConversation({ cartToken: "cart-never-created", storeId: null });
    expect(started.id).toBeTruthy();
    expect(started.cartToken).toBeNull();

    saveConversation(started, { turnCount: 1, shownIds: [4, 8] });

    const loaded = loadOrStartConversation({ id: started.id, storeId: null });
    expect(loaded.id).toBe(started.id);
    expect(loaded.shownIds).toEqual([4, 8]);
    expect(loaded.turnCount).toBe(1);
  });
});

describe("saving conversation state", () => {
  it("preserves shown product ids in display order across a save", () => {
    const started = loadOrStartConversation({ cartToken: "cart-delta", storeId: null });
    saveConversation(started, { shownIds: [7, 2, 11], turnCount: 2 });

    const loaded = loadOrStartConversation({ id: started.id, cartToken: "cart-delta", storeId: null });
    expect(loaded.shownIds).toEqual([7, 2, 11]);
    expect(loaded.turnCount).toBe(2);
  });

  it("round-trips constraints, transcript and a pending question", () => {
    const started = loadOrStartConversation({ storeId: null });
    saveConversation(started, {
      transcript: [
        { role: "user", text: "a gift under $50" },
        { role: "assistant", text: "Which of these two?" },
      ],
      rejectedIds: [3],
      constraints: {
        maxPriceCents: 5000,
        category: "Audio",
        attributes: ["wireless"],
        keywords: ["gift"],
      },
      pending: { kind: "question", prompt: "Which one?", options: ["First", "Second"] },
    });

    const loaded = loadOrStartConversation({ id: started.id });
    expect(loaded.transcript).toEqual([
      { role: "user", text: "a gift under $50" },
      { role: "assistant", text: "Which of these two?" },
    ]);
    expect(loaded.rejectedIds).toEqual([3]);
    expect(loaded.constraints).toEqual({
      maxPriceCents: 5000,
      category: "Audio",
      attributes: ["wireless"],
      keywords: ["gift"],
    });
    expect(loaded.pending).toEqual({ kind: "question", prompt: "Which one?", options: ["First", "Second"] });
  });

  it("clears a pending question when saved as null", () => {
    const started = loadOrStartConversation({ storeId: null });
    saveConversation(started, { pending: { kind: "confirmation", prompt: "Add it?" } });
    saveConversation(started, { pending: null });

    const loaded = loadOrStartConversation({ id: started.id });
    expect(loaded.pending).toBeNull();
  });

  it("falls back to empty state when JSON columns are malformed", () => {
    const started = loadOrStartConversation({ cartToken: "cart-delta", storeId: null });
    db()
      .prepare(
        `UPDATE assistant_conversations
           SET transcript = 'not json',
               shown_ids = '{oops',
               rejected_ids = 'null',
               constraints_json = '[]',
               pending_kind = 'question',
               pending_payload = 'broken'
         WHERE id = ?`,
      )
      .run(started.id);

    const loaded = loadOrStartConversation({ id: started.id, cartToken: "cart-delta", storeId: null });
    expect(loaded.id).toBe(started.id);
    expect(loaded.transcript).toEqual([]);
    expect(loaded.shownIds).toEqual([]);
    expect(loaded.rejectedIds).toEqual([]);
    expect(loaded.constraints).toEqual({});
    expect(loaded.pending).toBeNull();
  });

  it("ignores malformed transcript entries and non-numeric product ids", () => {
    const started = loadOrStartConversation({ storeId: null });
    db()
      .prepare(
        `UPDATE assistant_conversations
           SET transcript = '[{"role":"system","text":"x"},{"role":"user","text":"hi"},null]',
               shown_ids = '[4,"5","nope",null]'
         WHERE id = ?`,
      )
      .run(started.id);

    const loaded = loadOrStartConversation({ id: started.id });
    expect(loaded.transcript).toEqual([{ role: "user", text: "hi" }]);
    expect(loaded.shownIds).toEqual([4, 5]);
  });

  it("extends the expiry on every save", () => {
    const started = loadOrStartConversation({ storeId: null });
    db()
      .prepare("UPDATE assistant_conversations SET expires_at = datetime('now', '+1 minute') WHERE id = ?")
      .run(started.id);

    saveConversation(started, { turnCount: 1 });

    const row = db().prepare("SELECT expires_at FROM assistant_conversations WHERE id = ?").get(started.id) as {
      expires_at: string;
    };
    const remainingHours =
      (new Date(`${row.expires_at.replace(" ", "T")}Z`).getTime() - Date.now()) / (60 * 60 * 1000);
    expect(remainingHours).toBeGreaterThan(23);
  });
});

describe("purging", () => {
  it("removes only expired conversations", () => {
    const live = loadOrStartConversation({ storeId: null });
    const stale = loadOrStartConversation({ storeId: null });
    db()
      .prepare("UPDATE assistant_conversations SET expires_at = datetime('now', '-2 hours') WHERE id = ?")
      .run(stale.id);

    purgeExpiredConversations();

    const ids = db()
      .prepare("SELECT id FROM assistant_conversations WHERE id IN (?, ?)")
      .all(live.id, stale.id) as { id: string }[];
    expect(ids.map((row) => row.id)).toEqual([live.id]);
  });
});
