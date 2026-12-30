import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-assistant-lifecycle-"));
process.env.DATABASE_PATH = path.join(tmpDir, "assistant-lifecycle.db");

const { loadOrStartConversation, saveConversation } = await import("@/lib/assistant-conversations");
const { db, closeDb } = await import("@/lib/db");

/** True when the token already owns a cart row, i.e. it can be bound as a foreign key. */
function tokenOwnsCart(token: string): boolean {
  return db().prepare("SELECT 1 FROM carts WHERE token = ?").get(token) !== undefined;
}

let storeId: number;

beforeAll(() => {
  const store = db().prepare("SELECT id FROM stores ORDER BY id LIMIT 1").get() as { id: number } | undefined;
  expect(store).toBeTruthy();
  storeId = store!.id;
});

/**
 * A first-time visitor holds a cart token before the shops table has a cart for it, so the
 * conversation is stored id-keyed with a null cart token. Those turns must still share state,
 * otherwise shown-product order, constraints and a pending confirmation restart every message.
 */
describe("resuming an id-keyed conversation", () => {
  it("resumes a first-time visitor's conversation by id across turns", () => {
    const token = "lifecycle-visitor-01";
    expect(tokenOwnsCart(token)).toBe(false);

    const started = loadOrStartConversation({ cartToken: token, storeId: null });
    expect(started.cartToken).toBeNull();
    saveConversation(started, {
      transcript: [{ role: "user", text: "a gift under $45" }],
      shownIds: [9, 4],
      constraints: { maxPriceCents: 4500 },
      pending: { kind: "question", prompt: "Which one?", options: ["First", "Second"] },
      turnCount: 1,
    });

    const second = loadOrStartConversation({ id: started.id, cartToken: token, storeId: null });
    expect(second.id).toBe(started.id);
    expect(second.shownIds).toEqual([9, 4]);
    expect(second.constraints).toEqual({ maxPriceCents: 4500 });
    expect(second.pending).toEqual({ kind: "question", prompt: "Which one?", options: ["First", "Second"] });
    expect(second.turnCount).toBe(1);

    saveConversation(second, { turnCount: 2, pending: null });

    const third = loadOrStartConversation({ id: started.id, cartToken: token, storeId: null });
    expect(third.id).toBe(started.id);
    expect(third.turnCount).toBe(2);
    expect(third.pending).toBeNull();
    expect(third.shownIds).toEqual([9, 4]);
  });

  it("keeps an id-keyed conversation when the token's first add creates the cart", () => {
    const token = "lifecycle-visitor-02";
    const started = loadOrStartConversation({ cartToken: token, storeId: null });
    saveConversation(started, { shownIds: [2, 5], turnCount: 1 });

    // The shopper adds an item, so a real cart row now exists for the token.
    db().prepare("INSERT INTO carts (token) VALUES (?)").run(token);
    expect(tokenOwnsCart(token)).toBe(true);

    const reloaded = loadOrStartConversation({ id: started.id, cartToken: token, storeId: null });
    expect(reloaded.id).toBe(started.id);
    expect(reloaded.cartToken).toBe(token);
    expect(reloaded.shownIds).toEqual([2, 5]);
    expect(reloaded.turnCount).toBe(1);

    // The row is bound to the token that presented its own secret id, so the context survives.
    const stored = db()
      .prepare("SELECT cart_token FROM assistant_conversations WHERE id = ?")
      .get(started.id) as { cart_token: string | null } | undefined;
    expect(stored).toBeTruthy();
    expect(stored!.cart_token).toBe(token);
  });

  it("still starts fresh when the store does not match", () => {
    const token = "lifecycle-visitor-03";
    const started = loadOrStartConversation({ cartToken: token, storeId });
    saveConversation(started, { shownIds: [3], turnCount: 1 });

    const otherStore = loadOrStartConversation({ id: started.id, cartToken: token, storeId: null });
    expect(otherStore.id).not.toBe(started.id);
    expect(otherStore.storeId).toBeNull();
    expect(otherStore.shownIds).toEqual([]);
    expect(otherStore.turnCount).toBe(0);

    // The matching store still resumes the same conversation.
    const sameStore = loadOrStartConversation({ id: started.id, cartToken: token, storeId });
    expect(sameStore.id).toBe(started.id);
    expect(sameStore.shownIds).toEqual([3]);
  });

  it("still treats an expired id-keyed conversation as gone", () => {
    const token = "lifecycle-visitor-04";
    const started = loadOrStartConversation({ cartToken: token, storeId: null });
    saveConversation(started, { shownIds: [6], turnCount: 1 });
    db()
      .prepare("UPDATE assistant_conversations SET expires_at = datetime('now', '-1 hour') WHERE id = ?")
      .run(started.id);

    const reloaded = loadOrStartConversation({ id: started.id, cartToken: token, storeId: null });
    expect(reloaded.id).not.toBe(started.id);
    expect(reloaded.shownIds).toEqual([]);
    expect(reloaded.turnCount).toBe(0);
  });
});

/**
 * The unique index is created on every boot. A database that predates it can hold two live rows
 * for the same (cart token, store); that used to abort the schema exec, which rethrows out of the
 * database open and fails every request.
 */
describe("booting a database with legacy duplicate conversation rows", () => {
  it("opens without throwing, keeps the newest row per pair and leaves the table usable", () => {
    const token = "lifecycle-legacy-dupe-01";
    db().prepare("INSERT INTO carts (token, store_id) VALUES (?, ?)").run(token, storeId);

    // A database written before the index existed has no index to enforce the pairing.
    db().exec("DROP INDEX IF EXISTS idx_assistant_conv_live");

    const insert = db().prepare(
      `INSERT INTO assistant_conversations
         (id, cart_token, store_id, shown_ids, expires_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, datetime('now', ?), datetime('now', ?), datetime('now', ?))`,
    );
    insert.run("legacy-duplicate-older", token, storeId, "[1]", "+1 hours", "-2 hours", "-2 hours");
    insert.run("legacy-duplicate-newer", token, storeId, "[2]", "+20 hours", "-1 hours", "-1 hours");

    closeDb();

    expect(() => db()).not.toThrow();

    const survivors = db()
      .prepare("SELECT id FROM assistant_conversations WHERE cart_token = ?")
      .all(token) as { id: string }[];
    expect(survivors.map((row) => row.id)).toEqual(["legacy-duplicate-newer"]);

    // The index the dedupe was guarding is now in place.
    const index = db()
      .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_assistant_conv_live'")
      .get();
    expect(index).toBeTruthy();

    // Read path: the surviving conversation is still resumable.
    const resumed = loadOrStartConversation({ id: "legacy-duplicate-newer", cartToken: token, storeId });
    expect(resumed.id).toBe("legacy-duplicate-newer");
    expect(resumed.shownIds).toEqual([2]);

    // Write path: the table still accepts and returns new conversations.
    const freshToken = "lifecycle-legacy-fresh-01";
    db().prepare("INSERT INTO carts (token, store_id) VALUES (?, ?)").run(freshToken, storeId);
    const fresh = loadOrStartConversation({ cartToken: freshToken, storeId });
    saveConversation(fresh, { shownIds: [8], turnCount: 1 });
    const reread = loadOrStartConversation({ id: fresh.id, cartToken: freshToken, storeId });
    expect(reread.id).toBe(fresh.id);
    expect(reread.shownIds).toEqual([8]);
  });

  it("still enforces the cart foreign key, so real errors are not swallowed", () => {
    expect(() =>
      db()
        .prepare("INSERT INTO assistant_conversations (id, cart_token, expires_at) VALUES (?, ?, datetime('now', '+1 hour'))")
        .run("lifecycle-orphan", "no-such-cart-token"),
    ).toThrow(/FOREIGN KEY/i);
  });
});
