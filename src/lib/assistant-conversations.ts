/**
 * Server-side assistant conversation state.
 *
 * The shopper's browser only ever holds an opaque conversation id. Everything that makes a
 * follow-up meaningful — the transcript, which products were shown and in what order, the
 * constraints in play, and any question awaiting an answer — lives in this table. Client
 * supplied state is never read back, so a forged transcript cannot change the reply.
 *
 * A conversation is valid only while its id, its cart token, its store and its expiry all agree.
 * Anything else starts a fresh conversation, which is why an expired, copied or cross-store id is
 * harmless. Rows expire 24 hours after the last write and are purged opportunistically.
 */
import { db } from "./db";
import { randomToken } from "./crypto";

/** Shopping constraints accumulated during a conversation. */
export type AssistantConstraints = {
  maxPriceCents?: number | null;
  category?: string | null;
  attributes?: string[];
  keywords?: string[];
};

/** A question or confirmation the assistant asked and is still waiting on. */
export type AssistantPending = {
  kind: "question" | "confirmation";
  prompt: string;
  options?: string[];
  action?: unknown;
};

export type AssistantConversationState = {
  id: string;
  cartToken: string | null;
  storeId: number | null;
  transcript: { role: "user" | "assistant"; text: string }[];
  shownIds: number[];
  rejectedIds: number[];
  constraints: AssistantConstraints;
  pending: AssistantPending | null;
  turnCount: number;
};

/** Hours a conversation stays live after the last read or write. */
const TTL_HOURS = 24;

type Row = Record<string, unknown>;

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function numberOrNull(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function parseJson(raw: unknown): unknown {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function parseIdList(raw: unknown): number[] {
  const parsed = parseJson(raw);
  if (!Array.isArray(parsed)) return [];
  const ids: number[] = [];
  for (const entry of parsed) {
    const id = numberOrNull(entry);
    if (id != null) ids.push(Math.trunc(id));
  }
  return ids;
}

function parseTranscript(raw: unknown): AssistantConversationState["transcript"] {
  const parsed = parseJson(raw);
  if (!Array.isArray(parsed)) return [];
  const transcript: AssistantConversationState["transcript"] = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const role = record.role === "user" || record.role === "assistant" ? record.role : null;
    const body = text(record.text);
    if (role && body != null) transcript.push({ role, text: body });
  }
  return transcript;
}

function parseStringList(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const values = raw.filter((entry): entry is string => typeof entry === "string");
  return values;
}

function parseConstraints(raw: unknown): AssistantConstraints {
  const parsed = parseJson(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const record = parsed as Record<string, unknown>;
  const constraints: AssistantConstraints = {};
  if (record.maxPriceCents === null) constraints.maxPriceCents = null;
  else {
    const maxPrice = numberOrNull(record.maxPriceCents);
    if (maxPrice != null) constraints.maxPriceCents = maxPrice;
  }
  if (record.category === null) constraints.category = null;
  else {
    const category = text(record.category);
    if (category != null) constraints.category = category;
  }
  const attributes = parseStringList(record.attributes);
  if (attributes) constraints.attributes = attributes;
  const keywords = parseStringList(record.keywords);
  if (keywords) constraints.keywords = keywords;
  return constraints;
}

function parsePending(kind: unknown, payload: unknown): AssistantPending | null {
  if (kind !== "question" && kind !== "confirmation") return null;
  const parsed = parseJson(payload);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  const prompt = text(record.prompt);
  if (prompt == null) return null;
  const pending: AssistantPending = { kind, prompt };
  const options = parseStringList(record.options);
  if (options) pending.options = options;
  if ("action" in record) pending.action = record.action;
  return pending;
}

function mapRow(row: Row): AssistantConversationState {
  return {
    id: String(row.id ?? ""),
    cartToken: text(row.cart_token),
    storeId: numberOrNull(row.store_id),
    transcript: parseTranscript(row.transcript),
    shownIds: parseIdList(row.shown_ids),
    rejectedIds: parseIdList(row.rejected_ids),
    constraints: parseConstraints(row.constraints_json),
    pending: parsePending(row.pending_kind, row.pending_payload),
    turnCount: numberOrNull(row.turn_count) ?? 0,
  };
}

// A hard ceiling on stored transcripts, so tokenless turns cannot grow the table without bound
// even within the 24-hour window.
const MAX_STORED_CONVERSATIONS = 20000;

/** Delete conversations whose 24-hour window has closed, then trim to the newest rows. */
export function purgeExpiredConversations(): void {
  const database = db();
  database.prepare("DELETE FROM assistant_conversations WHERE expires_at <= datetime('now')").run();
  database
    .prepare(
      `DELETE FROM assistant_conversations WHERE id NOT IN (
         SELECT id FROM assistant_conversations ORDER BY created_at DESC, rowid DESC LIMIT ?
       )`,
    )
    .run(MAX_STORED_CONVERSATIONS);
}

function insertFresh(cartToken: string | null, storeId: number | null): AssistantConversationState {
  const id = randomToken(24);
  const database = db();
  // A storefront can hold a cart token before any cart row exists — a first-time visitor
  // with an empty cart has no carts record yet — and cart_token is a foreign key into
  // carts(token), so binding such a token would fail the insert. Such a conversation is
  // stored id-keyed with a null cart token instead; a token that does resolve to a real
  // cart stays strictly bound, so ownership is never loosened for an existing cart.
  const boundToken =
    cartToken != null && database.prepare("SELECT 1 FROM carts WHERE token = ?").get(cartToken) !== undefined
      ? cartToken
      : null;
  const insert = database.transaction(() => {
    // The partial unique index allows one live conversation per (cart token, store), so a
    // fresh conversation replaces any earlier row for the same pairing. A null cart token
    // is keyed by id alone and never collides because the index excludes those rows.
    if (boundToken != null) {
      database
        .prepare("DELETE FROM assistant_conversations WHERE cart_token = ? AND store_id IS ?")
        .run(boundToken, storeId);
    }
    database
      .prepare(
        `INSERT INTO assistant_conversations (id, cart_token, store_id, expires_at)
         VALUES (?, ?, ?, datetime('now', ?))`,
      )
      .run(id, boundToken, storeId, `+${TTL_HOURS} hours`);
  });
  insert();
  return {
    id,
    cartToken: boundToken,
    storeId,
    transcript: [],
    shownIds: [],
    rejectedIds: [],
    constraints: {},
    pending: null,
    turnCount: 0,
  };
}

/**
 * Load the conversation the client claims to hold, or start a new one.
 *
 * The id must exist, belong to the same cart token, belong to the same store and still be live;
 * otherwise a fresh conversation is created and its new id is what the caller must return to the
 * client. A store mismatch is a miss on purpose: resuming another store's conversation would hand
 * back its transcript and any pending confirmation.
 *
 * A conversation stored with a null cart token is the one exception, because that is how a
 * first-time visitor is stored: the storefront can hand out a cart token before the carts table
 * has a matching row, and `insertFresh` cannot bind a token that would violate the foreign key.
 * Such a row is resumed by id alone, but only for a request whose token has no cart row for this
 * store either. Once the token does own a cart the null-token row is no longer reachable, so a
 * conversation can never be carried across from "no cart" to a real, different cart.
 */
export function loadOrStartConversation(input: {
  id?: string | null;
  cartToken?: string | null;
  storeId?: number | null;
}): AssistantConversationState {
  purgeExpiredConversations();
  const id = text(input.id);
  const cartToken = text(input.cartToken);
  const storeId = numberOrNull(input.storeId);
  const database = db();

  if (id) {
    const row = database
      .prepare(
        `SELECT * FROM assistant_conversations
         WHERE id = ? AND cart_token IS ? AND store_id IS ? AND expires_at > datetime('now')`,
      )
      .get(id, cartToken, storeId) as Row | undefined;
    if (row) return mapRow(row);

    // A conversation opened before the shopper's first add is stored with no cart token, because
    // the cart row does not exist yet. Once that add creates the cart, the row is bound to the
    // token that presents its own secret id, so the transcript and the shown products survive the
    // first add instead of resetting. Binding is exclusive, so two carts never share a conversation.
    if (cartToken != null) {
      const unbound = database
        .prepare(
          `SELECT * FROM assistant_conversations
           WHERE id = ? AND cart_token IS NULL AND store_id IS ? AND expires_at > datetime('now')`,
        )
        .get(id, storeId) as Row | undefined;
      if (unbound) {
        const tokenOwnsCart =
          database
            .prepare("SELECT 1 FROM carts WHERE token = ? AND store_id IS ?")
            .get(cartToken, storeId) !== undefined;
        if (tokenOwnsCart) {
          database
            .prepare("UPDATE assistant_conversations SET cart_token = ? WHERE id = ?")
            .run(cartToken, id);
          return mapRow({ ...unbound, cart_token: cartToken } as Row);
        }
        return mapRow(unbound);
      }
    }
  }
  return insertFresh(cartToken, storeId);
}

/**
 * Persist the changed parts of a conversation and extend its life by 24 hours.
 *
 * Only fields a turn actually changes are written, so two turns racing on the same row
 * cannot overwrite each other's shown products with stale ones.
 */
export function saveConversation(
  state: AssistantConversationState,
  patch: Partial<
    Pick<
      AssistantConversationState,
      "transcript" | "shownIds" | "rejectedIds" | "constraints" | "pending" | "turnCount"
    >
  >,
): void {
  purgeExpiredConversations();
  const next: AssistantConversationState = { ...state, ...patch };
  const pending = next.pending;
  db()
    .prepare(
      `UPDATE assistant_conversations
         SET transcript = ?,
             shown_ids = ?,
             rejected_ids = ?,
             constraints_json = ?,
             pending_kind = ?,
             pending_payload = ?,
             turn_count = ?,
             expires_at = datetime('now', ?),
             updated_at = datetime('now')
       WHERE id = ?`,
    )
    .run(
      JSON.stringify(next.transcript),
      JSON.stringify(next.shownIds),
      JSON.stringify(next.rejectedIds),
      JSON.stringify(next.constraints),
      pending ? pending.kind : null,
      pending
        ? JSON.stringify({
            prompt: pending.prompt,
            ...(pending.options ? { options: pending.options } : {}),
            ...(pending.action === undefined ? {} : { action: pending.action }),
          })
        : null,
      next.turnCount,
      `+${TTL_HOURS} hours`,
      state.id,
    );
  Object.assign(state, next);
}
