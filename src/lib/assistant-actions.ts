/**
 * Deterministic cart actions for the storefront assistant.
 *
 * The rules engine can describe a cart but cannot change one, and the planner — the only layer
 * that can execute a cart write — needs a configured model. A storefront with no model therefore
 * had no way to honour "add the bottle to my cart", and the old "cart" keyword match answered it
 * as a cart view ("Your cart is empty right now"), which is a wrong answer to a clear request.
 *
 * This module closes that gap without a model and without a second write path:
 *
 * - Detection is conservative and textual. It fires only when the message asks for an add the
 *   shopper could mean: an add verb aimed at a cart, an add of a pronoun ("add it"), an
 *   add/take of an ordinal ("I'll take the first one"), or an add of a referring "one"
 *   ("add the other one", "add the small one"). A bare "add", a cart question and the other cart
 *   verbs (empty, remove, quantity, discount) are deliberately left to the existing engine.
 * - An add with no object of its own ("add to my cart") is still an add request, and answering it
 *   as a cart view is a wrong answer. It is answered from what the conversation just established:
 *   the single product most recently discussed or added is named back in a question, two or more
 *   recent products become a "which one" question, and nothing recent becomes "what would you
 *   like to add". It never adds on an objectless request: the house rule is that a write must be
 *   explicit, so an implied object is confirmed rather than acted on.
 * - Resolution never invents a product. It uses, in order: a product title the shopper named
 *   from this store's own catalogue, a distinctive word of one title, a referring "one" ("the
 *   other one" against exactly two recent products), an ordinal against the conversation's
 *   stored `shownIds` in display order, then a pronoun against the most recently shown product.
 *   Anything else asks. Size and attribute wording is not resolved: the catalogue has no size or
 *   colour attribute, so "the small one" is answered honestly instead of guessed.
 * - Execution goes through `executeTool("add_to_cart", ...)`, so store scoping, listing prices,
 *   stock, cart ownership and the authoritative cart read-back are the tool layer's own, not a
 *   parallel implementation. Nothing here writes to the database directly.
 * - The reply is an `AssistantReply`: the confirmation sentence, the tool's read-back cart, no
 *   suggestions, and `source: "rules"` because no model produced it.
 */

import type { AssistantReply } from "./assistant";
import { executeTool } from "./assistant-tools";
import { db } from "./db";
import { listStoreProducts } from "./stores";
import type { Cart, Product, Store } from "./types";

/* -------------------------------- detection ------------------------------- */

/** Lowercase, punctuation reduced to spaces, so patterns never depend on commas or capitals. */
function normaliseMessage(message: string): string {
  return message
    .toLowerCase()
    .replace(/[^a-z0-9']+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The verbs that can ask for an add. Deliberately narrow: "empty", "remove", "clear" are not here. */
const ADD_VERB = /\b(?:add|put|drop|throw|stick|toss|place)\b/;

/**
 * "Can I get an item to my cart" is an add, but "how do I get to my cart" is navigation. Only the
 * shape that names a thing to get counts; the bare verb was turning cart questions into failed adds.
 */
const GET_ITEM = /\b(?:can|could|may)\s+i\s+get\s+(?:an?\s+)?(?:item|product|something|anything)\b/;

/** A cart or basket named as the destination of an add. */
const CART_DESTINATION = /\b(?:to|in|into|on)\s+(?:my|the|your|a|our)?\s*(?:cart|basket)\b/;

/**
 * "add all of them", "add both to my cart", "put everything in my basket" — a collective object
 * means every product the conversation has in play, not one of them.
 */
const ADD_ALL =
  /\b(?:add|put|drop|throw|stick|toss|place)\b[^.]*\b(?:all|both|everything)\b|\b(?:all|both)\s+of\s+(?:them|those|these)\b/;
/** "that's all", "that is all I need" - a sign-off that must never be read as "add everything". */
const THATS_ALL = /\b(?:that'?s|that is|this is)\s+all\b/;

/** "add it", "add that", "add this one" — a pronoun object needs no destination to be an add. */
const PRONOUN_ADD = /\b(?:add|put)\s+(?:it|that|this|them|those|these)\b/;

/** "add the second one", "put the first in", "I'll take the first one". */
const ORDINAL_ADD =
  /\b(?:add|put|take)\s+(?:the\s+)?(?:first|second|third|fourth|1st|2nd|3rd|4th|last)\b/;
const INTENT_ORDINAL = /\bi'?ll\s+(?:take|have|get)\s+(?:the\s+)?(?:first|second|third|fourth|1st|2nd|3rd|4th|last)\b/;

/**
 * "add the other one", "add the small one" — an adjective plus "one" refers to something in play
 * without naming it. The words here are the ones this layer can either resolve against real data
 * ("other", against exactly two candidates) or honestly admit it cannot ("small", because the
 * catalogue stores no size). Price words are deliberately absent: they are left to the engine.
 */
const ATTRIBUTE_ONE = /\b(?:other|small|smaller|smallest|large|larger|largest|big|bigger|biggest|medium|tiny|compact|slimmer|slimmest)\b/;
const ONE_ADD =
  /\b(?:add|put|take|get)\s+(?:(?:me|us)\s+)?(?:the\s+|that\s+|this\s+)?(?:other|small|smaller|smallest|large|larger|largest|big|bigger|biggest|medium|tiny|compact|slimmer|slimmest)\s+one\b/;

/**
 * Other cart operations. These are separate actions with their own confirmation and safety rules,
 * so an add request detection must never capture them.
 */
const OTHER_CART_ACTION =
  /\b(?:discount|promo|coupon|code|remove|delete|empty|clear|quantity|qty|update|change|checkout|pay)\b/;

/**
 * Words that carry no object by themselves. Removing them leaves what the shopper actually wants
 * added, which is how a bare "add to my cart" is told apart from "pick the bottle and add to my
 * cart".
 */
const FILLER = new Set([
  "add",
  "put",
  "drop",
  "throw",
  "stick",
  "toss",
  "place",
  "to",
  "in",
  "into",
  "on",
  "my",
  "our",
  "your",
  "the",
  "a",
  "an",
  "cart",
  "basket",
  "please",
  "can",
  "could",
  "would",
  "you",
  "me",
  "and",
  "also",
  "just",
  "now",
  "for",
  "i",
  "i'd",
  "i'll",
  "like",
  "want",
  "need",
  "go",
  "ahead",
]);

/** The words of a message that remain once the add phrasing is stripped. */
function contentWords(normalised: string): string[] {
  return normalised.split(" ").filter((word) => word.length > 0 && !FILLER.has(word));
}

/**
 * Does this message clearly ask to add something to the cart?
 *
 * Exported because it is the whole gate on the deterministic path: if it says no, the existing
 * engine answers exactly as it did before. Conservative by construction — a cart question has no
 * add verb, a bare "add" names no destination, and a pronoun, ordinal or referring "one" has to
 * name one. An add verb aimed at the cart with no other object ("add to my cart") does fire: the
 * object is implicit in the conversation, and answering it as a cart view is a wrong answer.
 */
export function detectCartAddRequest(message: string): boolean {
  const normalised = normaliseMessage(message);
  if (!normalised) return false;
  if (OTHER_CART_ACTION.test(normalised)) return false;

  if (PRONOUN_ADD.test(normalised)) return true;
  if (ORDINAL_ADD.test(normalised) || INTENT_ORDINAL.test(normalised)) return true;
  if (GET_ITEM.test(normalised)) return true;
  // A collective object ("add all of them") is an add without needing a cart destination. "that's
  // all" is a sign-off, not an object, so it never counts.
  if (ADD_ALL.test(normalised) && !THATS_ALL.test(normalised)) return true;
  if (ONE_ADD.test(normalised)) return true;

  // An add verb aimed at the cart is an add request whether or not it carries its own object;
  // what the object is, or that there isn't one, is decided by resolution below.
  return ADD_VERB.test(normalised) && CART_DESTINATION.test(normalised);
}

/* ----------------------------- conversation context ------------------------ */

/** Transcript turns kept for a reference: enough to cover a just-added product, not a session. */
const RECENT_TURNS = 6;

/** How many products a reference is allowed to have in play before the answer becomes a question. */
const MAX_RECENT = 3;

type TranscriptTurn = { role: "user" | "assistant"; text: string };

/**
 * The conversation's most recent transcript turns, read from the stored state.
 *
 * Read-only on purpose: `loadOrStartConversation` starts a fresh conversation when an id does not
 * match, and a resolution must never write. The row is scoped exactly as the conversation module
 * scopes it — the id, the cart token and the store all have to agree — and an expired row is not
 * history. A read that fails is no history, which only makes the answer more cautious.
 */
function recentTranscript(
  conversationId: string | null | undefined,
  cartToken: string | null,
  storeId: number,
): TranscriptTurn[] {
  if (typeof conversationId !== "string" || !conversationId.trim()) return [];
  let raw: unknown;
  try {
    const row = db()
      .prepare(
        `SELECT transcript FROM assistant_conversations
          WHERE id = ? AND cart_token IS ? AND store_id IS ? AND expires_at > datetime('now')`,
      )
      .get(conversationId.trim(), cartToken, storeId) as { transcript?: unknown } | undefined;
    raw = row?.transcript;
  } catch {
    return [];
  }
  if (typeof raw !== "string" || !raw.trim()) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const turns: TranscriptTurn[] = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const role = record.role === "user" || record.role === "assistant" ? record.role : null;
    const text = typeof record.text === "string" ? record.text.trim() : "";
    if (role && text) turns.push({ role, text });
  }
  return turns.slice(-RECENT_TURNS);
}

/**
 * The products this conversation has most recently put in front of the shopper, newest first.
 *
 * A product is in play when a transcript turn names its title, or when it was shown (the stored
 * `shownIds`, in display order). Within one turn the last title mentioned counts as the most
 * recent reference, and a product named in several turns keeps its newest position. Only exact
 * catalogue titles count here: guessing what a fragment of text referred to is precisely what this
 * layer must not do.
 */
function recentProducts(
  catalogue: Product[],
  transcript: TranscriptTurn[],
  shownIds: number[],
): Product[] {
  const byId = new Map(catalogue.map((product) => [product.id, product]));
  const ordered: Product[] = [];
  const seen = new Set<number>();
  const push = (product: Product) => {
    if (seen.has(product.id) || ordered.length >= MAX_RECENT) return;
    seen.add(product.id);
    ordered.push(product);
  };

  for (let i = transcript.length - 1; i >= 0; i -= 1) {
    const text = ` ${normaliseMessage(transcript[i].text)} `;
    const mentioned: { at: number; product: Product }[] = [];
    for (const product of catalogue) {
      const at = text.lastIndexOf(` ${normalisedTitle(product)} `);
      if (at >= 0) mentioned.push({ at, product });
    }
    mentioned.sort((a, b) => b.at - a.at).forEach(({ product }) => push(product));
  }

  // Products the conversation displayed, most recently displayed first.
  for (let i = shownIds.length - 1; i >= 0; i -= 1) {
    const product = byId.get(shownIds[i]);
    if (product) push(product);
  }

  return ordered;
}

/* -------------------------------- resolution ------------------------------- */

const ORDINAL_WORDS: Record<string, number> = {
  first: 0,
  "1st": 0,
  second: 1,
  "2nd": 1,
  third: 2,
  "3rd": 2,
  fourth: 3,
  "4th": 3,
};

/** The ordinal a message names, where "last" means the final product shown. */
function ordinalIndex(normalised: string, shownCount: number): number | null {
  const match = normalised.match(/\b(first|second|third|fourth|1st|2nd|3rd|4th|last)\b/);
  if (!match) return null;
  if (match[1] === "last") return shownCount > 0 ? shownCount - 1 : null;
  return ORDINAL_WORDS[match[1]] ?? null;
}

const PRONOUN = /\b(?:it|that|this|them|those|these)\b/;

type Resolution =
  | { kind: "product"; product: Product }
  | { kind: "ambiguous"; titles: string[] }
  /** A reference the catalogue has no data to resolve, with whatever really is in play. */
  | { kind: "unsupported"; titles: string[] }
  | { kind: "none" };

/** Title words that describe a whole catalogue rather than one product. */
const GENERIC_TITLE_WORD = new Set([
  "and",
  "the",
  "for",
  "with",
  "pack",
  "set",
  "one",
  "two",
  "new",
  "pro",
  "plus",
]);

function normalisedTitle(product: Product): string {
  return normaliseMessage(product.title);
}

/** Distinctive words of a title a shopper might use on their own ("the bottle"). */
function titleWords(product: Product): string[] {
  return normalisedTitle(product)
    .split(" ")
    .filter((word) => word.length >= 4 && !GENERIC_TITLE_WORD.has(word));
}

/**
 * Which product does the shopper mean? In priority order: a title they named, a distinctive word
 * of one title, a referring "one" against the products in play, an ordinal against the
 * conversation's shown products, then a pronoun for the most recently shown one. Anything else
 * resolves to nothing rather than a guess.
 */
function resolveProduct(
  normalised: string,
  catalogue: Product[],
  shownIds: number[],
  recent: Product[],
): Resolution {
  const padded = ` ${normalised} `;
  const byId = new Map(catalogue.map((product) => [product.id, product]));

  // 1. An explicit product: a title exactly as the store lists it, then a single distinctive word
  //    from one title ("the bottle") when exactly one product matches the strongest such word.
  const named = catalogue.filter((product) => padded.includes(` ${normalisedTitle(product)} `));
  if (named.length === 1) return { kind: "product", product: named[0] };
  if (named.length > 1) return { kind: "ambiguous", titles: named.slice(0, 2).map((p) => p.title) };
  const worded = matchTitleWord(normalised, catalogue);
  if (worded) return worded;

  // 2. "the other one". Answerable only when exactly two products are in play: it is the one that
  //    was not the most recent reference, which `recent` holds last. One candidate has no other,
  //    and three or more have too many, so both become a question naming the real candidates.
  if (/\bother\s+one\b/.test(normalised)) {
    if (recent.length === 2) return { kind: "product", product: recent[1] };
    if (recent.length > 2) return { kind: "ambiguous", titles: recent.map((p) => p.title) };
    return { kind: "none" };
  }

  // 3. Size or attribute wording ("the small one"). This catalogue stores no size and no colour
  //    attribute — a variant has a name, a sku, a price delta, stock and a swatch, none of which
  //    says which product is the smaller one — so the honest answer is that it cannot be told,
  //    naming whatever really is in play. It is never a silent pick of the first product.
  if (ATTRIBUTE_ONE.test(normalised) && /\bone\b/.test(normalised)) {
    return { kind: "unsupported", titles: recent.map((p) => p.title) };
  }

  // 4. An ordinal against what the conversation showed, in display order. A product that is not
  //    in this store's catalogue is never resolved: a stale id must not become a cross-store add.
  const index = ordinalIndex(normalised, shownIds.length);
  if (index != null) {
    const product = byId.get(shownIds[index]);
    if (product) return { kind: "product", product };
    return { kind: "none" };
  }

  // 5. A pronoun for the most recently shown product.
  if (PRONOUN.test(normalised) && shownIds.length > 0) {
    const product = byId.get(shownIds[shownIds.length - 1]);
    if (product) return { kind: "product", product };
    return { kind: "none" };
  }

  // 6. Nothing recognised: ask rather than guess.
  return { kind: "none" };
}

/**
 * A single distinctive word from one catalogue title ("the bottle"). Only a unique match at the
 * strongest word resolves; two products sharing it is a question, not a choice.
 */
function matchTitleWord(normalised: string, catalogue: Product[]): Resolution | null {
  // "two bottles" names the same thing as "the bottle", so a plain plural is folded to its
  // singular before matching a title word.
  const words = new Set(
    normalised
      .split(" ")
      .filter((word) => word.length >= 4)
      .flatMap((word) => (word.endsWith("s") && word.length > 4 ? [word, word.slice(0, -1)] : [word])),
  );
  let best = 0;
  let matches: Product[] = [];
  for (const product of catalogue) {
    for (const word of titleWords(product)) {
      if (!words.has(word)) continue;
      if (word.length > best) {
        best = word.length;
        matches = [product];
      } else if (word.length === best && !matches.includes(product)) {
        matches.push(product);
      }
    }
  }
  if (matches.length === 1) return { kind: "product", product: matches[0] };
  if (matches.length > 1) return { kind: "ambiguous", titles: matches.slice(0, 2).map((p) => p.title) };
  return null;
}

/* -------------------------------- quantities ------------------------------- */

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

/**
 * A quantity only when the shopper states one explicitly ("2 x", "qty 2", "three of them").
 * Anything else is one, which is what a shopper means by "add it". The value is passed through
 * unchecked so the tool's own schema is the single authority on what is acceptable.
 */
function requestedQty(normalised: string): number {
  for (const pattern of [
    /\b(?:qty|quantity)\s*(\d{1,2})\b/,
    /\b(\d{1,2})\s*x\b/,
    /\b(\d{1,2})\s+of\s+(?:them|those|these|it|the)\b/,
  ]) {
    const match = normalised.match(pattern);
    if (match) return Number(match[1]);
  }
  const worded = normalised.match(
    /\b(two|three|four|five|six|seven|eight|nine|ten)\b\s+(?:of\s+)?(?:the\s+|my\s+|these\s+|those\s+|more\s+)?[a-z]/,
  );
  if (worded) return NUMBER_WORDS[worded[1]];
  return 1;
}

/* ---------------------------------- replies -------------------------------- */

/** No suggestions and no products: everything the shopper sees comes from the tool or a question. */
function actionReply(input: {
  reply: string;
  cart?: Cart;
  actions?: AssistantReply["actions"];
}): AssistantReply {
  const reply: AssistantReply = {
    reply: input.reply,
    products: [],
    suggestions: [],
    actions: input.actions ?? [],
    handoff: null,
    intent: "cart",
    source: "rules",
  };
  if (input.cart) reply.cart = input.cart;
  return reply;
}

const BROWSE = { label: "Browse products", kind: "link" as const, value: "/products" };
const VIEW_CART = { label: "View cart", kind: "link" as const, value: "/cart" };

/** "A", "A or B", "A, B or C" — real catalogue titles only, never a description. */
function joinTitles(titles: string[]): string {
  if (titles.length <= 1) return titles[0] ?? "";
  if (titles.length === 2) return `${titles[0]} or ${titles[1]}`;
  return `${titles.slice(0, -1).join(", ")} or ${titles[titles.length - 1]}`;
}

/** "A", "A and B", "A, B and C" — for a sentence about what was added, not a choice. */
function joinAnd(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function askWhichProduct(titles: string[]): AssistantReply {
  return actionReply({
    reply: `I'm not sure which one you mean — did you mean ${joinTitles(titles)}? Tell me the product name and I'll add it.`,
    actions: [BROWSE],
  });
}

/**
 * The objectless add with exactly one product in play. The product is named back rather than
 * ordered again: an implied object is not an explicit instruction, so the shopper confirms it.
 */
function askAnother(title: string): AssistantReply {
  return actionReply({
    reply: `Do you mean another ${title}? Nothing has been added yet — tell me "${title}" and I'll add it, or name the product you'd like instead.`,
    actions: [BROWSE],
  });
}

/** The objectless add with nothing in play: ask what to add instead of answering as a cart view. */
function askWhatToAdd(): AssistantReply {
  return actionReply({
    reply:
      "What would you like me to add to your cart? Tell me the product name, or add it from the product page.",
    actions: [BROWSE],
  });
}

/**
 * A reference this catalogue cannot resolve, such as "the small one" — the store holds no size
 * data at all, so it says so rather than picking something and calling it small.
 */
function askAboutReference(titles: string[]): AssistantReply {
  const choices =
    titles.length > 0
      ? ` The products in play are ${joinTitles(titles)} — tell me which by name.`
      : " Tell me the product name, or add it from the product page.";
  return actionReply({
    reply: `I can't tell which one you mean: this store's catalogue doesn't list sizes, so I can't tell them apart that way, and I haven't added anything.${choices}`,
    actions: [BROWSE],
  });
}

function askWhichProductPlain(): AssistantReply {
  return actionReply({
    reply:
      "I couldn't tell which product you meant, so I haven't added anything. Tell me the product name, or add it from the product page.",
    actions: [BROWSE],
  });
}

function missingCart(product: Product): AssistantReply {
  return actionReply({
    reply: `I can't add ${product.title} to your cart from here because this session hasn't got a cart yet. Use Add to cart on the product page, or open your cart and it will start one.`,
    actions: [
      { label: `View ${product.title}`, kind: "link", value: `/products/${product.slug}` },
      VIEW_CART,
    ],
  });
}

function addFailed(reason: string): AssistantReply {
  return actionReply({
    reply: `${reason} Nothing was added to your cart.`,
    actions: [BROWSE],
  });
}

function isCart(value: unknown): value is Cart {
  return (
    value != null &&
    typeof value === "object" &&
    Array.isArray((value as { lines?: unknown }).lines)
  );
}

function appliedQty(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}

/* ---------------------------------- entry --------------------------------- */

export type CartActionInput = {
  message: string;
  /** The store this turn belongs to, already resolved by the route. */
  store: Store;
  cartToken?: string | null;
  conversationId?: string | null;
  idempotencyKey?: string | null;
  /** Products previously shown in this conversation, in display order. */
  shownIds?: number[];
};

/**
 * Answer an actionable cart request deterministically, or return null so the caller keeps its
 * existing path. Never throws on a refused add: a refusal is an honest reply.
 */
export async function runCartAction(input: CartActionInput): Promise<AssistantReply | null> {
  if (!detectCartAddRequest(input.message)) return null;

  const normalised = normaliseMessage(input.message);
  const catalogue = listStoreProducts(input.store.id, { limit: 1000 });
  const token = typeof input.cartToken === "string" ? input.cartToken.trim() : "";
  const shownIds = input.shownIds ?? [];
  const recent = recentProducts(
    catalogue,
    recentTranscript(input.conversationId, token || null, input.store.id),
    shownIds,
  );

  // A collective object ("all of them") is an instruction for every product in play. Each add goes
  // through the same tool as a single add, so stock caps and pricing stay the server's answer.
  if (ADD_ALL.test(normalised) && !THATS_ALL.test(normalised)) {
    // "Both" means two, not every product in play: adding three because two were meant is a wrong
    // cart the shopper has to undo.
    const collective = /\bboth\b/.test(normalised) && !/\ball\b/.test(normalised) ? 2 : MAX_RECENT;
    const targets = recent.slice(0, collective);
    if (targets.length === 0) return askWhatToAdd();
    if (!token) return missingCart(targets[0]);

    const added: string[] = [];
    const refused: string[] = [];
    let cart: Cart | null = null;
    for (const product of targets) {
      const result = await executeTool(
        "add_to_cart",
        { productId: product.id, qty: 1 },
        {
          cartToken: token,
          storeSlug: input.store.slug,
          conversationId: input.conversationId ?? null,
          idempotencyKey: input.idempotencyKey
            ? `${input.idempotencyKey}:${product.id}`
            : null,
        },
      );
      if (!result.ok) {
        refused.push(product.title);
        continue;
      }
      const data = result.data as { cart?: unknown };
      if (isCart(data.cart)) cart = data.cart;
      added.push(product.title);
    }

    if (added.length === 0) {
      return addFailed("I couldn't add any of those to your cart just now.");
    }
    const sentence =
      added.length === 1
        ? `Added ${added[0]} to your cart.`
        : `Added ${joinAnd(added)} to your cart.`;
    const tail =
      refused.length === 0
        ? ""
        : ` I couldn't add ${joinAnd(refused)} — open the product page to see why.`;
    return actionReply({
      reply: `${sentence}${tail}`,
      ...(cart ? { cart } : {}),
      actions: [VIEW_CART],
    });
  }

  // An add with no object of its own can only be answered from what the conversation just
  // established. It names the product back, asks which one, or asks what to add — it never writes
  // on an implied object, and it never answers as a cart view.
  if (contentWords(normalised).length === 0) {
    if (recent.length === 0) return askWhatToAdd();
    if (recent.length === 1) return askAnother(recent[0].title);
    return askWhichProduct(recent.map((product) => product.title));
  }

  const resolution = resolveProduct(normalised, catalogue, shownIds, recent);

  if (resolution.kind === "ambiguous") return askWhichProduct(resolution.titles);
  if (resolution.kind === "unsupported") return askAboutReference(resolution.titles);
  if (resolution.kind === "none") return askWhichProductPlain();

  const product = resolution.product;
  const qty = requestedQty(normalised);

  if (!token) return missingCart(product);

  const result = await executeTool(
    "add_to_cart",
    { productId: product.id, qty },
    {
      cartToken: token,
      storeSlug: input.store.slug,
      conversationId: input.conversationId ?? null,
      idempotencyKey: input.idempotencyKey ?? null,
    },
  );

  // The tool never throws; a refusal carries the store's own reason, which is what the shopper
  // is told. Nothing is claimed as added on this path.
  if (!result.ok) return addFailed(result.error);

  const data = result.data as { cart?: unknown; appliedQty?: unknown; clamped?: unknown };
  const cart = isCart(data.cart) ? data.cart : null;
  if (!cart) {
    return actionReply({
      reply:
        "That went through, but I couldn't read your cart back just now, so please open your cart to confirm it.",
      actions: [VIEW_CART],
    });
  }

  // The read-back is authoritative: the quantity sentence describes what the cart actually holds,
  // not what was requested.
  const applied = appliedQty(data.appliedQty) ?? qty;
  const unit = applied === 1 ? product.title : `${applied} × ${product.title}`;
  const clamped = data.clamped != null && typeof data.clamped === "object";
  const cap = clamped
    ? " The store capped the quantity at what it has in stock."
    : "";

  return actionReply({
    reply: `Added ${unit} to your cart.${cap}`,
    cart,
    actions: [VIEW_CART],
  });
}
