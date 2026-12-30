import { db } from "./db";
import {
  getCartLines,
  getCategories,
  getOrderByNumber,
  getProductBySlug,
  getSettings,
  orderBelongsToStore,
} from "./queries";
import { getStoreCategories, listStoreProducts, resolveStore } from "./stores";
import { buildCart, cartScopeForToken } from "./api";
import { POLICY_FLAT_SHIPPING_CENTS, getPolicy } from "./policies";
import type { Cart, CartLine, Product, Variant } from "./types";
import { catalogueForModel, composeModelReply, intentIsModelEligible } from "./assistant-model";
import { MERCHANT_TOPICS, getMerchantAnswer, type MerchantTopic } from "./merchant-info";
// Leaf modules only: retrieval maths and dialogue state. Neither imports the assistant stack, so
// the planner -> tools -> assistant direction stays intact and no cycle can form.
import {
  buildLexicalIndex,
  buildVectorIndex,
  fuse,
  searchLexical,
  searchVectors,
  type SemanticDoc,
} from "./semantic";
import {
  classify,
  rankBySalience,
  resolveReference,
  salienceScore,
  shouldClarify,
  type Evidence,
  type Reference,
  type Salience,
} from "./dialogue";
// Surface realisation only: seeded openers, connectives and list joins. It owns no facts, so a
// phrase can change here without a price, title or policy sentence changing with it.
import { joinList as joinListing, render as renderNlg, type Act } from "./nlg";

/**
 * Deterministic shopping assistant. Language understanding is keyword + rule based on purpose:
 * no external model, no network, no API key, and every answer is grounded in a database read so
 * it can never quote a price, product or policy the store does not actually have.
 */

export type AssistantProduct = {
  id: number;
  slug: string;
  title: string;
  subtitle: string;
  hero: string;
  priceCents: number;
  compareAtCents: number | null;
  rating: number;
  reviews: number;
  inventory: number;
  category: string;
  badge: string | null;
};

/** A follow-up button. `prompt` resends text; `link` navigates. */
export type AssistantAction = {
  label: string;
  kind: "prompt" | "link";
  /** Text to send for `prompt`, or a storefront path for `link`. */
  value: string;
};

export type AssistantReply = {
  reply: string;
  products: AssistantProduct[];
  suggestions: string[];
  /** Structured follow-ups for the redesigned storefront UI. Optional for back-compat. */
  actions?: AssistantAction[];
  /** Detected intent, useful for analytics and UI affordances. */
  intent?: Intent;
  /** Set when the shopper should be handed to a human. */
  handoff?: { email: string; subject: string } | null;
  /** Which layer produced the answer. */
  source?: "rules" | "model";
  /**
   * The confirmed cart after a reply that changed it. Built from the tool's read-back of the
   * database, never from prose. Optional so every existing caller is unaffected.
   */
  cart?: Cart;
  /** Present when the assistant proposes a destructive or replacing action that needs a yes. */
  confirmation?: {
    prompt: string;
    confirmText: string;
    cancelText: string;
    action?: AssistantAction;
  };
  /** Server-issued conversation handle the client echoes on the next turn. */
  conversationId?: string;
};

export type AssistantTurn = {
  role: "user" | "assistant";
  text: string;
};

export type AssistantInput = {
  message: string;
  cartToken?: string | null;
  /** Recent turns, oldest first. Used to resolve follow-ups like "cheaper" or "the second one". */
  history?: AssistantTurn[];
  /**
   * Storefront slug from `X-Store-Slug`. Resolved against the stores table; anything unknown
   * falls back to the master store, so an unset value behaves exactly like the old
   * master-only read. A merchant storefront reads its own listings and prices.
   */
  storeSlug?: string | null;
  /**
   * Products the previous turn actually showed, from the stored conversation. Follow-ups like
   * "which is cheaper" need them even when the prior question carried no product keywords, which
   * is why the transcript alone is not always enough.
   */
  priorShownIds?: number[] | null;
};

export type Intent =
  | "greeting"
  | "thanks"
  | "cart"
  | "order_tracking"
  | "returns"
  | "shipping"
  | "discount"
  | "price_stock"
  | "recommend"
  | "compare"
  | "order_lookup"
  | "human"
  | "identity"
  | "merchant"
  | "complaint"
  | "smalltalk"
  | "damaged"
  | "search";

/* ------------------------------- formatting ------------------------------ */

export function dollars(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function listJoin(items: string[]): string {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/* ---------------------------- generated phrasing --------------------------- */

/**
 * How many prior assistant turns an opener choice looks back over.
 *
 * Excluding a bounded window rather than the whole transcript is what keeps the choice fresh: the
 * generator's curated sets hold several openers per act, so looking back over a few turns always
 * leaves candidates, and the window is short enough that an opener never comes straight back.
 */
const RECENT_OPENER_WINDOW = 3;

/**
 * Openers the recent conversation has already used, oldest first.
 *
 * A generated opener is a sentence of its own, so the first sentence of a prior assistant turn is
 * what the shopper actually read there. Handing those back as `recent` lets the seeded choice
 * exclude them, which is how two listings in a row stop opening the same way. A first sentence
 * the module never chose is harmless: it simply matches nothing in the curated set. With no
 * history the list is empty, so a single turn renders identically every time it is asked.
 */
function recentOpeners(history: AssistantTurn[] | undefined): string[] {
  if (!history || history.length === 0) return [];
  const used: string[] = [];
  for (const turn of history) {
    if (turn.role !== "assistant" || typeof turn.text !== "string") continue;
    const first = turn.text.trim().match(/^[^.!?]*[.!?]/)?.[0]?.trim();
    if (first) used.push(first);
  }
  return used.slice(-RECENT_OPENER_WINDOW);
}

/** A varied, digit-free opening sentence for `act`, skipping any already used in this conversation. */
function openingSentence(act: Act, seed: string, history: AssistantTurn[] | undefined): string {
  return renderNlg({ act, seed }, recentOpeners(history)).opener;
}

/** Contract Product shape, derived only from a real catalogue row. */
export function toAssistantProduct(product: Product): AssistantProduct {
  const onSale = product.compareAt != null && product.compareAt > product.price;
  const badge = onSale
    ? "Sale"
    : product.tags.includes("new")
      ? "New"
      : product.tags.includes("bestseller")
        ? "Bestseller"
        : null;
  return {
    id: product.id,
    slug: product.slug,
    title: product.title,
    subtitle: product.subtitle,
    hero: product.hero,
    priceCents: product.price,
    compareAtCents: product.compareAt,
    rating: product.rating,
    reviews: product.reviews,
    inventory: product.inventory,
    category: product.category,
    badge,
  };
}

/* -------------------------------- language ------------------------------- */

const STOPWORDS = new Set([
  "a", "about", "all", "also", "am", "an", "and", "any", "anything", "are", "around", "as", "at",
  "be", "been", "best", "better", "box", "budget", "but", "buy", "can", "cheap", "cheaper", "could", "couple",
  "do", "does", "dollar", "dollars", "for", "from", "get", "give", "good", "got", "had", "has",
  "have", "hello", "help", "hey", "hi", "how", "i", "if", "im", "in", "into", "is", "it", "its",
  "just", "less", "like", "looking", "lot", "max", "maximum", "me", "more", "most", "much", "my",
  "need", "no", "not", "of", "off", "on", "one", "only", "or", "our", "out", "over", "please",
  "price", "prices", "priced", "recommend", "show", "so", "some", "something", "spend", "store",
  "stuff", "suggest", "than", "thank", "thanks", "that", "the", "their", "them", "then", "there",
  "these", "they", "thing", "things", "this", "those", "to", "top", "under", "up", "us", "want",
  "was", "we", "were", "what", "whats", "when", "where", "which", "who", "why", "will", "with",
  "would", "you", "your", "below", "within", "between", "spent", "shop", "shopping", "carry",
  "sell", "stock", "stocked", "available", "cost", "costs", "much", "many", "rated", "rating",
  "review", "reviews", "product", "products", "item", "items",
]);

/** Cheap plural folding so "headphones" and "headphone" agree. */
function stem(word: string): string {
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

/** Content words from a message, lowercased and stopword-free. */
export function extractKeywords(message: string): string[] {
  return message
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/[\s-]+/)
    .map((word) => word.trim())
    .filter((word) => word.length >= 2 && !STOPWORDS.has(word) && !/^\d+(\.\d+)?$/.test(word));
}

/**
 * The longest shopper message the engine reasons about.
 *
 * The route clamps to 500 characters, but the engine is called directly by tests and by other
 * server code, so it must not rely on that. Every read below (intent, keywords, budget, context)
 * uses the clamped text, which is what stops a pasted essay being reflected back inside a reply.
 * The cut is taken at a word boundary where there is one, so a clamp can never invent a word that
 * the shopper did not type.
 */
export const MAX_MESSAGE_CHARS = 500;

function clampMessage(message: string): string {
  if (message.length <= MAX_MESSAGE_CHARS) return message;
  const head = message.slice(0, MAX_MESSAGE_CHARS);
  const boundary = head.lastIndexOf(" ");
  return (boundary > 0 ? head.slice(0, boundary) : head).trimEnd();
}

const GREETING = /^(hi|hiya|hello|hey|yo|good (?:morning|afternoon|evening))\b/;
/**
 * The greeting peeled off the front of a message, so a greeting plus a real request can still be
 * read as the request. "hi where's my refund" is a returns question, not a reason to recite the
 * welcome blurb, and "hey empty my cart" is a cart request.
 */
const GREETING_PREFIX = /^(?:hi|hiya|hello|hey|yo|good (?:morning|afternoon|evening))\b[\s,.!]*/;
/** What is left of a message that is only a greeting, e.g. "hi there", "hey again", "hello all". */
const GREETING_ONLY_REMAINDER =
  /^(?:there|again|everyone|everybody|all|folks|guys|team|you|y'all|how are you|how's it going|how are things)?[\s.!]*$/;
const THANKS = /\b(thanks|thank you|thx|cheers|appreciate it)\b/;
/**
 * Small talk about the conversation rather than the catalogue. Answered briefly and warmly, then
 * steered to what the store can do; never with the capability list.
 */
const SMALLTALK =
  /^(?:how are you(?: doing)?|how(?:'s| is) it going|how are things|how(?:'s| is) your day|what(?:'s| is) up|haha+|nice one|ok cool|good stuff|you(?:'re| are) (?:great|awesome|funny))[\s,.!?]*$/;

/** "is the X on sale" is a price question about a product, not a question about coupon codes. */
const ON_SALE = /\b(?:on sale|sale price|discounted|any deals?|any sales?)\b/;
/** The thanks peeled off the front, so "thanks, where is my order" can still be read as a request. */
const THANKS_PREFIX = /^(?:thanks|thank you|thx|cheers|appreciate it)\b[\s,.!]*/;
/** What is left of a message that is only a thank-you, e.g. "thanks so much", "cheers for that". */
const THANKS_ONLY_REMAINDER =
  /^(?:(?:so|very|really) much(?: for (?:all )?(?:your|the) help)?|a lot|again|so|very|much|for that|for (?:all )?(?:your|the) help|that helps|that helped|that's great|that is great|that works|buddy|team|then)?[\s.!]*$/;
const CART = /\b(cart|basket)\b/;
/**
 * Tracking only when the words point at an order. Bare "track"/"tracking" used to match, which read
 * "I need a fitness tracking watch" as an order-tracking question and answered it with the tracking
 * script instead of the catalogue.
 */
const ORDER_TRACKING =
  /\b(?:track(?:ing)?\s+(?:my|the|your|an|this)?\s*(?:order|parcel|package|delivery)|where(?:'s| is| are)?\s+my\s+(?:order|parcel|package)|order status|order number|tracking number|shipment)\b/;
const RETURNS = /\b(return|returns|returned|refund|refunds|exchange|send it back|money back)\b/;
const SHIPPING = /\b(ship|ships|shipping|delivery|deliver|delivered|dispatch|dispatched|postage|arrive|arrives|arrival)\b/;
const DISCOUNT = /\b(discount|discounts|coupon|coupons|promo|promotion|voucher|code|sale)\b/;
const PRICE_STOCK = /\b(price|priced|cost|costs|how much|in stock|stock|stocked|stock levels|available|availability|inventory|how many)\b/;
/**
 * Whether a turn is really asking about availability rather than price or general detail. A stock
 * question must be answered with the real count, where a general "tell me about it" stays concise.
 */
const STOCK_QUESTION = /\b(in stock|stock|stocked|stock levels|available|availability|inventory|how many)\b/;
const RECOMMEND = new RegExp(
  [
    String.raw`\b(?:best|recommend|recommended|recommendation|popular|favourite|favorite|highest rated|top rated)\b`,
    // Phrase-level cues only: bare "good" is a modifier in "a good bottle", which stays a search.
    String.raw`\bwhat(?:'s| is) good\b|\banything good\b|\bwhat do you like\b|\bwhat would you (?:buy|recommend)\b`,
    String.raw`\bwhich should i (?:get|buy)\b|\bwhat should i (?:get|buy)\b|\bwhat do you suggest\b`,
  ].join("|"),
);
/**
 * Comparative recommendation asks ("which is better for the gym", "what's best for travel").
 *
 * Only whole comparative phrases count, so "better" on its own never turns a product search into a
 * recommendation, and "which is cheaper" stays the price comparison it is: the cheaper wording is
 * handled by CHEAPER_COMPARE and the compare branch, not here.
 */
const RECOMMEND_COMPARE = /\b(?:which|what)(?: one)?(?:'s| is)? (?:the )?better\b|\bwhich (?:one )?(?:is|would be) (?:the )?best\b|\bwhat(?:'s| is) best for\b|\bbetter for\b/;
const COMPARE = /\b(compare|comparison|difference between|versus|vs\.?)\b/;
const HUMAN =
  /\b(human|real person|live agent|an? agent|representative|speak (?:to|with) (?:a |an )?(?:person|someone|somebody|an? (?:agent|human))|talk (?:to|with) (?:a |an )?(?:person|someone|somebody|an? (?:agent|human))|support team|email support|contact support|customer service|complaint|complain|manager)\b/;
/**
 * Questions about what the assistant is, phrased every way a shopper actually asks them. These must
 * be answered as identity questions rather than handed to the human-handoff branch ("is this a real
 * person" is a question about the assistant, not a request for a person) or read as a product word
 * ("are you an ai" used to search for "ai").
 */
const IDENTITY =
  /\b(?:are you (?:a |an )?(?:bot|robot|human|ai|real)|is (?:this|that|it) (?:a |an )?(?:bot|robot|human|ai|real person|person)|am i (?:talking|speaking|chatting) (?:to|with) (?:a |an )?(?:bot|robot|human|ai|person)|who are you|what are you)\b/;

/**
 * Merchant hosting: the person wants to sell here, not buy here, so the answer comes from
 * src/lib/merchant-info.ts rather than the catalogue. Every branch below needs an owner-side
 * frame ("my shop", "selling here", "become a seller", a merchant fee question); the bare noun
 * "shop" is deliberately not enough, so "where can I buy a shop towel" stays a product search
 * and "do you sell gift cards" stays a shopper question.
 */
const MERCHANT = new RegExp(
  [
    String.raw`\b(?:open|start|set up|setup|launch|create|host|run)\s+(?:my|a|an|our|your|another)\s+(?:own\s+)?(?:shop|store|storefront)\b`,
    String.raw`\b(?:open|start)\s+shop\b`,
    String.raw`\b(?:can|could|may|should|how do|how can)\s+i\s+(?:also\s+|still\s+|please\s+)?sell\b`,
    String.raw`\bsell(?:ing)?\s+(?:here|on here|on (?:this|your) (?:site|store|shop|marketplace)|my (?:own )?(?:products?|items?|stuff)|products? here)\b`,
    String.raw`\bbecome\s+(?:a|an)\s+(?:seller|merchant|vendor)\b`,
    String.raw`\b(?:be|being|sign up as)\s+(?:a|an)\s+(?:seller|merchant|vendor)\b`,
    String.raw`\b(?:add|upload|list)\s+(?:my|our)\s+(?:own\s+)?(?:products?|items?|listings?|catalogue|catalog)\b`,
    String.raw`\b(?:pay|pays|paying|paid|payment|payments|fee|fees|free|cost|costs|charge|commission|payout|payouts)\b[^.!?]*\b(?:merchants?|sellers?|vendors?)\b`,
    String.raw`\b(?:merchants?|sellers?|vendors?)\b[^.!?]*\b(?:pay|paid|fee|fees|free|cost|commission|payout|sell|selling)\b`,
    String.raw`\bhost(?:ing)?\b(?=[^.!?]*\b(?:shop|store|products?)\b)`,
    String.raw`\bnot an admin\b`,
  ].join("|"),
);

/**
 * A complaint about the assistant itself, not about a product. These are meta turns: the honest
 * answer acknowledges the miss, says what this assistant can really do, and asks one question.
 * It must never be answered as a failed catalogue search quoting the shopper's words back.
 */
const COMPLAINT = new RegExp(
  [
    String.raw`you(?:'re| are)\s+(?:not|n't)\s+(?:being\s+)?(?:conversational|understanding|listening|helpful|useful|making sense|getting (?:it|me|this))`,
    String.raw`you(?:'re| are)\s+not understanding\b`,
    String.raw`\bnot understanding me\b`,
    String.raw`\bnot what i (?:meant|asked|wanted|said)\b`,
    String.raw`\b(?:this|that|it)(?:'s| is)\s+(?:useless|pointless|hopeless|a waste)\b`,
    String.raw`\byou(?:'re| are)\s+(?:useless|pointless|hopeless|broken|terrible|awful)\b`,
    String.raw`\b(?:that|this) (?:doesn't|does not|isn't|is not) (?:help|make sense|answer)\b`,
    String.raw`\bi(?:'m| am) not (?:getting|understanding) (?:anywhere|it)\b`,
  ].join("|"),
);

const ORDER_NUMBER = /\bNW-?\d{4,6}\b/i;

/**
 * A shopper reporting something wrong with what arrived. This is not a catalogue question and it is
 * not a meta complaint about the assistant: it needs an apology and the real remedy (photo, prepaid
 * label, support address). Answered as a search it told an upset customer the shop did not stock
 * "damaged".
 */
const DAMAGE =
  /\b(?:arrived|arrive|came|comes|turned up|received|got)\b[^.]*\b(?:broken|damaged|faulty|defective|cracked|wrong (?:item|size|colour|color|product))\b|\b(?:broken|damaged|faulty|defective|cracked)\b[^.]*\b(?:arrived|delivery|item|product|order|parcel|package)\b|\b(?:item|product|order|parcel|package)\b[^.]*\b(?:broken|damaged|faulty|defective|cracked|never (?:arrived|turned up)|not arrived)\b/;

/**
 * Phrasing about a past purchase ("what I bought last time", "my last order", "the thing I
 * ordered before").
 *
 * This is not a catalogue query: the store can look an order up only from an order number and the
 * email used at checkout, so treating the phrase as a product name would invent a missing SKU out
 * of the shopper's own sentence. Matched before the intent branches because the words overlap
 * several of them ("price", "my order"), and answered with the real lookup contract instead.
 */
const PURCHASE_HISTORY = new RegExp(
  [
    String.raw`\b(?:what|which|anything|everything)\b[^?]{0,40}\b(?:i|we)\s+(?:bought|ordered|purchased)\b`,
    String.raw`\b(?:thing|things|item|items|stuff|product|products|order|orders)\b[^?]{0,30}\b(?:i|we)\s+(?:bought|ordered|purchased)\b`,
    String.raw`\b(?:bought|ordered|purchased)\b[^?]{0,20}\b(?:last time|before|previously|earlier)\b`,
    String.raw`\b(?:my|our)\s+(?:last|previous|past|recent)\s+(?:order|orders|purchase|purchases)\b`,
    String.raw`\border history\b|\bpurchase history\b|\bpast orders?\b`,
  ].join("|"),
);

/**
 * Which merchant fact the phrasing is really asking for. Order matters: a fee question that
 * mentions money outranks a payout question, and anything about adding products or admin
 * access is narrower than the default "how do I open a shop". Nothing here invents a topic;
 * an unmatched message falls back to `open_shop`, which is the question being asked.
 */
const MERCHANT_TOPIC_RULES: Array<{ topic: MerchantTopic; pattern: RegExp }> = [
  { topic: "fees", pattern: /\b(fee|fees|cost|costs|charge|charges|commission|free|price|pricing|subscription|percent)\b/ },
  { topic: "payouts", pattern: /\b(pay|pays|paying|paid|payment|payments|payout|payouts|settle|settlement|earn|earnings|revenue)\b/ },
  { topic: "listings", pattern: /\b(add|adding|list|listing|listings|upload|products?|items?|catalogue|catalog)\b/ },
  { topic: "requirements", pattern: /\b(require|required|requirement|requirements|need|needs|eligible|eligibility|qualify|qualification|admin|document|documents|application|apply)\b/ },
];

function merchantTopicFor(message: string): MerchantTopic {
  for (const rule of MERCHANT_TOPIC_RULES) {
    if (rule.pattern.test(message)) return rule.topic;
  }
  return "open_shop";
}

export function detectIntent(message: string): Intent {
  // Curly apostrophes are folded so "you’re" and "you're" behave alike.
  const text = message.toLowerCase().replace(/[\u2019]/g, "'").trim();
  const words = text.split(/\s+/).filter(Boolean).length;

  // A greeting only wins when it is the whole message. A short request that merely opens with one
  // ("hi where's my refund", "hey empty my cart") is classified as that request instead.
  if (GREETING.test(text) && words <= 4 && GREETING_ONLY_REMAINDER.test(text.replace(GREETING_PREFIX, "").trim()))
    return "greeting";
  // A thank-you only wins when it is the whole message, so "thanks, where is my order" still
  // reaches the tracking answer instead of being acknowledged and dropped.
  if (
    THANKS.test(text) &&
    words <= 10 &&
    THANKS_ONLY_REMAINDER.test(text.replace(THANKS_PREFIX, "").trim())
  )
    return "thanks";
  if (SMALLTALK.test(text)) return "smalltalk";
  if (IDENTITY.test(text)) return "identity";
  if (COMPLAINT.test(text)) return "complaint";
  // Damaged or missing goods are tested before shipping and tracking: "my delivery arrived damaged"
  // mentions delivery, but the shopper is reporting a problem, not asking about delivery times.
  if (DAMAGE.test(text)) return "damaged";
  if (HUMAN.test(text)) return "human";
  // Merchant hosting is tested before the shopping intents: "how much does it cost to sell
  // here" contains "cost" but is not a price question. A message that talks about a cart is a
  // shopper's turn, so it is never read as a merchant one.
  if (MERCHANT.test(text) && !CART.test(text)) return "merchant";
  if (ORDER_NUMBER.test(message) || (words <= 12 && /\border\b/.test(text) && /[\w.+-]+@[\w-]+\.[\w.-]+/.test(message)))
    return "order_lookup";
  if (CART.test(text)) return "cart";
  // Returns are tested before tracking: "refund for my order" mentions an order but asks for a
  // refund, and ORDER_TRACKING's bare "my order" alternation would otherwise answer it with the
  // tracking script.
  if (RETURNS.test(text)) return "returns";
  if (ORDER_TRACKING.test(text)) return "order_tracking";
  if (SHIPPING.test(text)) return "shipping";
  // A product named as being on sale is a price question; coupon questions still reach the
  // discount answer below.
  if (ON_SALE.test(text) && !/\b(?:code|coupon|voucher|promo|promotion)\b/.test(text)) return "search";
  if (DISCOUNT.test(text)) return "discount";
  // A comparison is tested before the price intent: "compare the price of X and Y" contains
  // "price", and answering it with one product's price silently drops the other item.
  if (COMPARE.test(text) && words <= 24) return "compare";
  if (PRICE_STOCK.test(text)) return "price_stock";
  if (RECOMMEND.test(text) || RECOMMEND_COMPARE.test(text)) return "recommend";
  return "search";
}

/**
 * Bare conversational replies. "yes", "ok", "I don't like those" carry no product signal, so
 * quoting them back as a missing SKU is nonsense. Until pending-question state exists, the
 * honest answer acknowledges the message and asks one clarifying question. Anchored, so a real
 * request that merely starts with "yes" or "no" is untouched.
 */
const BARE_AFFIRMATION =
  /^(?:yes|yeah|yep|yup|sure|ok|okay|okey|alright|all right|sounds good|go ahead|go on|please do|please|thanks|thank you|great|perfect|got it|i see|fine)[.!\s]*$/;
const BARE_NEGATION =
  /^(?:(?:no|nope|nah|none|not really)(?: thanks| thank you)?|(?:i )?(?:don'?t|do not) (?:like|want) (?:those|these|that|this|them|it)|not (?:those|these|that|this)|never mind)[.!\s]*$/;

/**
 * The assistant questions a bare "yes" can actually answer, and what answering each one means.
 *
 * A bare affirmation carries no product signal on its own, so it is only interpretable against the
 * assistant's own previous turn. That turn is read from `history` and only counts when it ends with
 * a question and matches one of the shapes below:
 *
 * - an offer to suggest something ("Want me to suggest something to start with?") - answered with
 *   the real best-rated in-stock products and their prices;
 * - an offer to look for something cheaper - answered with the same cheaper machinery a "cheaper"
 *   follow-up uses, which can only ever name real alternatives or the real lowest price.
 *
 * Every other question keeps the plain acknowledgement, because the assistant will not guess what
 * a "yes" was agreeing to. No add-to-cart shape is defined: this engine never asks one, so there is
 * nothing there it could answer honestly.
 */
const OFFER_SUGGESTIONS = /\b(?:want|would you like|shall i|should i|can i|may i)\b[^?]*\bsuggest\b/;
const OFFER_CHEAPER = /\b(?:want|would you like|shall i|should i|can i)\b[^?]*\bcheaper\b/;

/**
 * The question the assistant asked on its previous turn, or null when its last turn was not a
 * question. Only the most recent assistant turn is considered, so an older question can never be
 * answered by a "yes" to something newer.
 */
function lastAssistantQuestion(history: AssistantTurn[] | undefined): string | null {
  if (!history) return null;
  for (let index = history.length - 1; index >= 0; index -= 1) {
    const turn = history[index];
    if (turn.role !== "assistant" || typeof turn.text !== "string") continue;
    const text = turn.text.trim();
    return /\?\s*$/.test(text) ? text : null;
  }
  return null;
}

/** Words about the conversation itself rather than the catalogue, including contraction residue. */
const META_WORDS = new Set([
  "conversational", "conversation", "assistant", "assistance", "chatbot", "chat", "bot", "robot",
  "understand", "understanding", "listen", "listening", "talk", "talking", "speak", "speaking",
  "say", "saying", "said", "work", "working", "broken", "useless", "silly", "stupid", "rude",
  "polite", "helpful", "useful", "really", "actually",
]);
/** Apostrophe residue left by the tokenizer, e.g. the "re" in "you're". Never a product word. */
const CONTRACTION_RESIDUE = new Set(["re", "ve", "ll", "don", "doesn", "isn", "wasn", "won", "can"]);

/**
 * Gift and occasion words. These are rarely catalogue attributes, so a literal keyword search
 * misses every time. They select gift retrieval instead, which still only ever offers real
 * in-stock products with real prices.
 */
const GIFT = /\b(gift|gifts|present|presents|birthday|birthdays|anniversary|anniversaries|christmas|wedding|graduation|treat)\b/;
const OCCASION_WORDS = ["gift", "present", "birthday", "anniversary", "christmas", "wedding", "graduation", "treat"];

/**
 * A ceiling the shopper named, plus the currency it was named in.
 *
 * Handling decision on non-dollar ceilings, documented so it is not silently re-litigated:
 * the catalogue stores one integer price in cents per product and per listing, with no
 * per-currency price table. `stores.currency` exists, but nothing in this codebase prices in
 * anything but the store default (US dollars) and there is no exchange-rate source. So "GBP 40"
 * and "EUR 40" are recognised as the same kind of ceiling (4000 cents) but are never converted:
 * the number is used at face value and the reply says so out loud, because quietly treating
 * "40" as "$40" would quote a limit the shopper never gave. A bare number ("budget 50")
 * assumes the store default, USD.
 */
export type ParsedBudget = {
  cents: number;
  currency: "USD" | "GBP" | "EUR";
};

const WORD_UNIT_NUMBERS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};

const WORD_TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

/** "twenty five" / "twenty-five" / "fifteen" - small word numerals, which shoppers do type. */
function wordNumberOf(phrase: string): number | null {
  const parts = phrase.toLowerCase().split(/[\s-]+/).filter(Boolean);
  let total = 0;
  let seen = false;
  for (const part of parts) {
    if (part === "hundred") {
      total = (total || 1) * 100;
      seen = true;
      continue;
    }
    const value = WORD_UNIT_NUMBERS[part] ?? WORD_TENS[part];
    if (value === undefined) return null;
    total += value;
    seen = true;
  }
  return seen ? total : null;
}

/** Regex alternation of the word numerals above, longest first so "twenty five" wins. */
const WORD_NUMBER_PATTERN = (() => {
  const units = Object.keys(WORD_UNIT_NUMBERS).slice(0, 9);
  const forms: string[] = [];
  for (const ten of Object.keys(WORD_TENS)) {
    forms.push(ten);
    for (const unit of units) forms.push(`${ten}[\\s-]${unit}`);
  }
  forms.push(...Object.keys(WORD_UNIT_NUMBERS));
  return forms.sort((a, b) => b.length - a.length).join("|");
})();

function currencyOf(symbol: string | undefined, unit: string | undefined): ParsedBudget["currency"] {
  const marker = `${symbol ?? ""}${unit ?? ""}`.toLowerCase();
  if (marker.includes("\u00a3") || marker.startsWith("pound")) return "GBP";
  if (marker.includes("\u20ac") || marker.startsWith("euro")) return "EUR";
  return "USD";
}

/**
 * The price ceiling the shopper named, with its currency. Only explicit ceiling phrasings
 * count, so "under $100" or "$30 max" register but a bare "$100" mention does not.
 */
export function parseBudget(message: string): ParsedBudget | null {
  const text = message.toLowerCase();
  const amount = `(?<amount>\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?|(?:${WORD_NUMBER_PATTERN}))`;
  const currency = "(?<currency>[$\u00a3\u20ac])?";
  const patterns = [
    // "under 40 pounds", "budget of $20", "budget 50", "max 30"
    new RegExp(
      `\\b(?:under|below|less than|cheaper than|up to|within|no more than|budget(?:\\s*of)?|max(?:imum)?)\\b\\s*${currency}\\s*${amount}(?:\\s*(?<unit>dollars?|pounds?|euros?))?`,
    ),
    // "$30 max", "40 euros or less"
    new RegExp(`${currency}\\s*${amount}\\s*(?<unit>dollars?|pounds?|euros?)?\\s*(?:or less|or under|max(?:imum)?|budget)`),
    // "45 dollars", "fifty pounds", "around forty euros"
    new RegExp(`${amount}\\s*(?<unit>dollars?|pounds?|euros?)`),
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match?.groups) continue;
    const raw = match.groups.amount ?? "";
    const value = /^\d/.test(raw) ? Number.parseFloat(raw.replace(/,/g, "")) : wordNumberOf(raw);
    if (value == null || !Number.isFinite(value) || value <= 0) continue;
    return { cents: Math.round(value * 100), currency: currencyOf(match.groups.currency, match.groups.unit) };
  }
  return null;
}

/**
 * Largest price the shopper named, in cents, whatever currency it was named in.
 * See `ParsedBudget` for the non-dollar handling decision.
 */
export function parseBudgetCents(message: string): number | null {
  return parseBudget(message)?.cents ?? null;
}

/** Topic words that imply a catalogue category even when no product text mentions them. */
const CATEGORY_HINTS: Record<string, string> = {
  kitchen: "Home",
  cook: "Home",
  cooking: "Home",
  home: "Home",
  house: "Home",
  desk: "Home",
  office: "Home",
  lamp: "Home",
  light: "Home",
  coffee: "Home",
  tea: "Home",
  audio: "Audio",
  headphone: "Audio",
  earbud: "Audio",
  earphone: "Audio",
  music: "Audio",
  sound: "Audio",
  speaker: "Audio",
  podcast: "Audio",
  travel: "Travel",
  trip: "Travel",
  flight: "Travel",
  luggage: "Travel",
  packing: "Travel",
  holiday: "Travel",
  vacation: "Travel",
  bottle: "Travel",
  fitness: "Fitness",
  gym: "Fitness",
  workout: "Fitness",
  exercise: "Fitness",
  training: "Fitness",
  recovery: "Fitness",
  muscle: "Fitness",
  beauty: "Beauty",
  skincare: "Beauty",
  skin: "Beauty",
  serum: "Beauty",
  cosmetic: "Beauty",
  face: "Beauty",
  sleep: "Beauty",
  wearable: "Wearables",
  watch: "Wearables",
  sunglasses: "Wearables",
  sunglass: "Wearables",
  wrist: "Wearables",
  accessory: "Wearables",
};

function categoryHint(keywords: string[]): string | null {
  for (const keyword of keywords) {
    const hit = CATEGORY_HINTS[stem(keyword)] ?? CATEGORY_HINTS[keyword];
    if (hit) return hit;
  }
  return null;
}

/**
 * Attribute words: colours and sizes.
 *
 * A product row carries a title, description, category, tags and prices, plus variants that each
 * have a name, a SKU, a price delta, stock and a swatch. Nothing in that shape says which colour
 * or size a product is sold in, so an unmatched colour or size is not a product the store fails to
 * stock: it is an attribute the catalogue does not record. These sets are what let the engine tell
 * the two apart, so it never answers "we don't stock blue" when it simply has no colour data.
 */
const COLOUR_WORDS = new Set([
  "black", "blue", "brown", "grey", "gray", "green", "white", "red", "navy", "pink", "purple",
  "yellow", "orange", "beige", "olive", "silver", "gold", "charcoal", "teal", "burgundy", "cream",
  "tan", "ivory", "maroon", "turquoise", "lilac", "violet", "magenta", "khaki", "colour", "color",
]);

const SIZE_WORDS = new Set([
  "small", "smaller", "smallest", "medium", "large", "larger", "largest", "big", "bigger",
  "biggest", "tiny", "compact", "slim", "slimmer", "slimmest", "size", "sizes", "xs", "xl", "xxl",
  "petite", "tall", "wide", "narrow",
]);

/**
 * The attribute a message is asking about, but only when every content word is one.
 *
 * All-attribute is the honesty bar: "blue headphones" names a product and stays a normal search,
 * while "blue" or "the small one" on its own has no product noun at all, so it can only be a
 * question about an attribute of something already in play.
 */
function attributeKindOf(keywords: string[]): "colour" | "size" | null {
  if (keywords.length === 0) return null;
  let kind: "colour" | "size" | null = null;
  for (const keyword of keywords) {
    const word = stem(keyword);
    const hit: "colour" | "size" | null = COLOUR_WORDS.has(keyword) || COLOUR_WORDS.has(word)
      ? "colour"
      : SIZE_WORDS.has(keyword) || SIZE_WORDS.has(word)
        ? "size"
        : null;
    if (hit == null) return null;
    kind = kind ?? hit;
  }
  return kind;
}

/** "the small one", "the blue one": an attribute used to point at something already shown. */
function isAttributeReference(message: string, keywords: string[]): boolean {
  return attributeKindOf(keywords) != null && /\bone\b/.test(message.toLowerCase());
}

/* -------------------------------- ranking -------------------------------- */

type Haystack = { title: string; tags: string; category: string; subtitle: string; description: string };

function haystack(product: Product): Haystack {
  const words = (value: string) =>
    ` ${value
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter(Boolean)
      .map(stem)
      .join(" ")} `;
  return {
    title: words(product.title),
    tags: words(product.tags.join(" ")),
    category: words(product.category),
    subtitle: words(product.subtitle),
    description: words(product.description),
  };
}

type Match = { score: number; matched: number; strong: boolean; categoryHit: boolean };

/**
 * Relevance for one product. `strong` means a title, tag or category hit from a word the shopper
 * actually typed, which is what separates a real match from a stray word buried in marketing copy.
 * A category-hint match is deliberately not strong: it marks `categoryHit` and scores, but on its
 * own it says only "this sits in the right department", which is a fallback, not an answer.
 */
function matchProduct(product: Product, keywords: string[], category: string | null): Match {
  const hay = haystack(product);
  let score = 0;
  let matched = 0;
  let strong = false;
  let categoryHit = false;
  for (const keyword of keywords) {
    const word = stem(keyword);
    let hit = false;
    if (hay.title.includes(` ${word} `)) {
      score += 6;
      hit = true;
      strong = true;
    }
    if (hay.tags.includes(` ${word} `)) {
      score += 4;
      hit = true;
      strong = true;
    }
    if (hay.category.includes(` ${word} `)) {
      score += 4;
      hit = true;
      strong = true;
    }
    if (hay.subtitle.includes(` ${word} `)) {
      score += 2;
      hit = true;
    }
    if (hay.description.includes(` ${word} `)) {
      score += 1;
      hit = true;
    }
    if (hit) matched += 1;
  }
  if (category && product.category.toLowerCase() === category.toLowerCase()) {
    // A category-hint match ranks a real keyword hit higher inside the hinted department, but it
    // is not evidence on its own: that is how asking for a bottle used to return a weekend bag.
    score += 3;
    categoryHit = true;
  }
  return { score, matched, strong, categoryHit };
}

/* ----------------------------- semantic retrieval ---------------------------- */

/**
 * Retrieval maths from `src/lib/semantic.ts`, folded into the keyword matcher above.
 *
 * The hand-written matcher is precise but literal: it only sees words that appear verbatim in a
 * product's fields, and its plural-only stemming misses "packing" for "pack". BM25 over the same
 * fields stems properly, and hashed n-gram vectors add a fuzzy signal, so fusing the two recovers
 * paraphrases that no single keyword covers ("bag for a weekend trip", "something for my sore
 * muscles") without inventing anything: every candidate still comes from a real catalogue row,
 * and the price ceiling is applied before any of this runs.
 *
 * Two signals, one decision:
 * - a lexical (BM25) hit means the catalogue shares a real content word with the ask, which is
 *   the honesty bar — pure vector similarity never creates a match, so a word the catalogue does
 *   not contain anywhere ("yoga mat", "kitchen knife") still abstains instead of offering the
 *   nearest neighbour;
 * - the fused score (reciprocal rank fusion of the BM25 and vector rankings) decides which of the
 *   lexical candidates the ask is really about.
 *
 * The blend keeps BM25 authoritative: a paraphrase that shares one distinctive term with one
 * product should not be outranked by a product that merely scores highly in vector space. A
 * promotion is only used when the reading is unambiguous — a clear leader over the runner-up — so
 * a query that touches two products equally still falls through to the existing behaviour.
 */
const SEMANTIC_BLEND_LEXICAL = 0.6;
const SEMANTIC_BLEND_FUSED = 0.4;
/** Minimum blended score before a semantic-only reading may stand in for a keyword match. */
const SEMANTIC_MATCH_FLOOR = 0.9;
/** Lead the top semantic candidate must hold over the runner-up to be called unambiguous. */
const SEMANTIC_MATCH_MARGIN = 0.1;

type SemanticRanking = {
  /** Blended relevance per product id, 0..1. Used only to order equally-scored candidates. */
  readonly scores: Map<number, number>;
  /** Product ids the ask is unambiguously about, best first. Empty when the reading is unclear. */
  readonly promoted: number[];
};

const NO_SEMANTIC_RANKING: SemanticRanking = { scores: new Map(), promoted: [] };

/** The catalogue row as a retrievable document: the same fields the keyword matcher reads. */
function semanticDoc(product: Product): SemanticDoc {
  return {
    id: product.id,
    fields: {
      title: product.title,
      subtitle: product.subtitle,
      category: product.category,
      tags: product.tags.join(" "),
      description: product.description,
    },
  };
}

/**
 * Rank `products` for `query` with BM25 and hashed n-gram vectors, fused. Built per call over the
 * store's own list: at fourteen products this costs two small index builds and a handful of
 * dot products, so caching would add state for no measurable gain.
 */
function semanticRanking(products: Product[], query: string): SemanticRanking {
  const text = query.trim();
  if (text.length === 0 || products.length === 0) return NO_SEMANTIC_RANKING;

  const docs = products.map(semanticDoc);
  const lexical = searchLexical(buildLexicalIndex(docs), text, products.length);
  if (lexical.length === 0) return NO_SEMANTIC_RANKING;
  const vectors = searchVectors(buildVectorIndex(docs), text, products.length);
  const fused = new Map(fuse([lexical, vectors]).map((entry) => [entry.id, entry.score]));

  const bestLexical = lexical[0]?.score ?? 0;
  const scored = lexical
    .map((entry) => ({
      id: entry.id,
      // Both inputs are already 0..1: BM25 normalised against this query's best, fusion rescaled.
      blend:
        SEMANTIC_BLEND_LEXICAL * (bestLexical > 0 ? entry.score / bestLexical : 0) +
        SEMANTIC_BLEND_FUSED * (fused.get(entry.id) ?? 0),
    }))
    .sort((a, b) => (b.blend !== a.blend ? b.blend - a.blend : a.id - b.id));

  const scores = new Map(scored.map((entry) => [entry.id, entry.blend]));
  const top = scored[0];
  const runnerUp = scored[1];
  const clearLeader =
    top !== undefined &&
    top.blend >= SEMANTIC_MATCH_FLOOR &&
    (runnerUp === undefined || top.blend - runnerUp.blend >= SEMANTIC_MATCH_MARGIN);
  // Only a clear leader may stand in for a keyword match: anything else is a reading the engine
  // has no business acting on, and the existing fallbacks answer instead.
  if (!clearLeader) return { scores, promoted: [] };
  return { scores, promoted: [top.id] };
}

export type RankOptions = {
  keywords?: string[];
  category?: string | null;
  maxPriceCents?: number | null;
  limit?: number;
};

/**
 * Rank the catalogue for a query. Relevance comes in three tiers so a real hit is never padded out
 * with catalogue filler: products with keyword evidence always win; a semantic (BM25 + vector,
 * fused) reading answers only when no keyword evidence exists, and only when it has one clear
 * subject; a category-hint match is the last resort, used when nothing else carries evidence (a
 * room ask like "something for the kitchen", or a budget that excluded every direct hit). With no
 * keywords or category the catalogue is simply ordered by popularity, which is what a browse-style
 * ask wants.
 */
export function rankProducts(products: Product[], options: RankOptions = {}): Product[] {
  const keywords = options.keywords ?? [];
  const category = options.category ?? null;
  const narrow = keywords.length > 0 || category != null;

  // The budget ceiling applies before relevance is decided, so a price that rules out every direct
  // hit leaves the hinted category as a best-effort answer rather than an empty reply.
  const affordable = products
    .map((product) => ({ product, ...matchProduct(product, keywords, category) }))
    .filter((entry) => (options.maxPriceCents == null ? true : entry.product.price <= options.maxPriceCents));

  // One word from a long description is noise: demand a strong hit or two words in agreement.
  const direct = affordable.filter((entry) => entry.strong || entry.matched >= 2);
  // A category hint can stand in for a keyword only when the shopper asked in the terms the hint
  // exists for (a room or department: "kitchen", "travel"). If they named a thing the catalogue
  // does not stock ("kitchen knife"), the honest answer is no match, not the rest of the aisle.
  const hintCoversAsk = keywords.every((keyword) => {
    const word = stem(keyword);
    return CATEGORY_HINTS[word] != null || CATEGORY_HINTS[keyword] != null;
  });
  // Category-only rows are the fallback, and only when the ask was narrow enough to need one.
  const fallback = hintCoversAsk ? affordable.filter((entry) => entry.categoryHit) : [];
  // Semantic retrieval runs over the affordable rows, so the ceiling has already been applied and
  // a promotion can never step over it. It only fills the gap between keyword evidence and a
  // department guess.
  const semantic = narrow && direct.length === 0 ? semanticRanking(affordable.map((entry) => entry.product), keywords.join(" ")) : NO_SEMANTIC_RANKING;
  const promoted = affordable.filter((entry) => semantic.promoted.includes(entry.product.id));
  const scored = !narrow ? affordable : direct.length > 0 ? direct : promoted.length > 0 ? promoted : fallback;

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const stockDelta = Number(b.product.inventory > 0) - Number(a.product.inventory > 0);
    if (stockDelta !== 0) return stockDelta;
    // Reached only where keyword score and stock agree, which in practice means the semantic tier:
    // the fused score orders the promoted candidates, then the historical rating and review
    // tie-breaks decide anything left level. Keyword scores are never rewritten, so a direct match
    // still outranks a vague one.
    const semanticDelta = (semantic.scores.get(b.product.id) ?? 0) - (semantic.scores.get(a.product.id) ?? 0);
    if (semanticDelta !== 0) return semanticDelta;
    if (b.product.rating !== a.product.rating) return b.product.rating - a.product.rating;
    return b.product.reviews - a.product.reviews;
  });

  const limit = options.limit ?? 3;
  return scored.slice(0, Math.max(1, limit)).map((entry) => entry.product);
}

function bestRated(products: Product[], limit = 3): Product[] {
  return [...products]
    .sort((a, b) => (b.rating !== a.rating ? b.rating - a.rating : b.reviews - a.reviews))
    .slice(0, limit);
}

/* --------------------------------- replies ------------------------------- */

const DEFAULT_SUGGESTIONS = ["Best rated products", "Anything under $50?", "Shipping details"];

function categorySuggestions(categories: { name: string }[]): string[] {
  const names = categories.slice(0, 3).map((category) => category.name);
  if (names.length < 2) return DEFAULT_SUGGESTIONS;
  return names.map((name) => `Shop ${name}`);
}

function categoryList(categories: { name: string }[]): string {
  return listJoin(categories.slice(0, 3).map((category) => category.name));
}

/* ------------------------------- availability ---------------------------- */

/**
 * What can actually be bought right now. Stock is min(product, variant), exactly as
 * `src/app/api/cart/items/route.ts` enforces it when a variant is added: a product can never
 * promise more units than the chosen option holds, and a product whose only option is sold out
 * is not in stock however healthy its product-level number looks. Variants are re-read here
 * because the catalogue list query does not join them.
 */
type Availability =
  | { known: false }
  | { known: true; count: number };

function variantsOf(product: Product): Variant[] | null {
  const fresh = getProductBySlug(product.slug);
  return fresh ? fresh.variants : null;
}

function availabilityOf(product: Product): Availability {
  const variants = variantsOf(product);
  // A failed lookup is not permission to claim stock: say what is true and point at the page.
  if (variants == null) return { known: false };
  if (variants.length === 0) return { known: true, count: product.inventory };
  const sellable = Math.max(...variants.map((variant) => Math.min(product.inventory, variant.inventory)));
  return { known: true, count: sellable };
}

function stockSentence(product: Product): string {
  const availability = availabilityOf(product);
  if (!availability.known) return " Stock varies by option, so check the product page for the exact availability.";
  if (availability.count <= 0) return " It's out of stock right now.";
  if (availability.count < 10) return ` Only ${availability.count} left in stock.`;
  return "";
}

/** One-line availability clause for price and stock answers. */
function availabilityPhrase(product: Product): string {
  const availability = availabilityOf(product);
  if (!availability.known) return "stock varies by option, so the product page has the exact availability";
  if (availability.count <= 0) return "out of stock right now";
  if (availability.count < 10) return `only ${availability.count} left in stock`;
  return `${availability.count} in stock`;
}

function pricePhrase(product: Product): string {
  const sale = product.compareAt != null && product.compareAt > product.price;
  return sale ? `${dollars(product.price)} (down from ${dollars(product.compareAt as number)})` : dollars(product.price);
}

function productLine(product: Product): string {
  return `${product.title} at ${dollars(product.price)}`;
}

/** A product with the rating and review count the catalogue holds, as recommendations phrase it. */
function ratedLine(product: Product): string {
  return `${product.title} at ${dollars(product.price)} (${product.rating.toFixed(1)} from ${product.reviews.toLocaleString("en-US")} reviews)`;
}

/* ---------------------------------- data --------------------------------- */

/**
 * Result of reading a cart for one store.
 *
 * `foreign` is not the same as unknown: the token is real but belongs to another storefront, and
 * its contents are that store's data. Callers must answer honestly without describing the cart,
 * mirroring the `cart_store_mismatch` refusal the cart API and the tool path return.
 */
export type CartLookup =
  | { ok: true; cartId: number; lines: CartLine[] }
  | { ok: false; reason: "foreign" | "none" };

/**
 * Cart lines for a client token, scoped to one store.
 *
 * The scope check is `cartScopeForToken` — the same helper the cart API and the tools use — so a
 * token minted by another storefront is reported as `foreign` rather than read. A cart is one
 * store's state: its lines, totals and discount code must never be disclosed under another store,
 * and this read must never disagree with what `GET /api/cart` would answer.
 */
export function cartLinesForToken(
  token: string | null | undefined,
  storeId: number,
): CartLookup {
  if (!token) return { ok: false, reason: "none" };
  const scope = cartScopeForToken(token, storeId);
  if (scope.crossStore) return { ok: false, reason: "foreign" };
  if (scope.cartId == null) return { ok: false, reason: "none" };
  return { ok: true, cartId: scope.cartId, lines: getCartLines(scope.cartId) };
}
/* -------------------------------- context -------------------------------- */

/**
 * Follow-ups like "cheaper" or "show me more" only make sense against the previous turn, so
 * the engine re-reads the shopper's last request instead of treating every message as new.
 * Only content words are reused; the old assistant reply is never trusted as a source of facts.
 */
export type ConversationContext = {
  keywords: string[];
  category: string | null;
  maxPriceCents: number | null;
  /** Products the last assistant turn actually showed, in order. */
  shown: Product[];
};

/**
 * A cheaper follow-up, including the elliptical forms a conversation actually produces.
 *
 * Shoppers do not start a fresh sentence for a follow-up: "and cheaper ones?", "so what's
 * cheaper?", "how about something cheaper?" all continue the previous turn. The leading
 * connectors are therefore allowed before the comparison, while the comparison itself still has
 * to open the message, so a product search that merely mentions a cheaper budget is not read as a
 * request to go below what was shown.
 */
const CHEAPER =
  /^(?:(?:and|so|or|but|what about|how about|what's|what is|anything)\s+)*(?:something\s+|any\s+)?(?:cheaper|more affordable|less expensive|lower budget)\b|^cheaper (?:ones?|options?)\b|^something cheaper\b|^(?:do you have|have you got|is there|got)\s+(?:anything|something|any)?\s*(?:cheaper|more affordable|less expensive)\b/;

/**
 * A shopper trying to negotiate the price ("can you do it cheaper for me", "any chance of a
 * discount"). This never produces a discount: the answer says plainly that prices are set by the
 * store, then offers the real cheaper alternative when there is context to find one. A discount
 * code question is a `discount` intent and is answered by its own branch before this is reached.
 */
const HAGGLE = new RegExp(
  [
    String.raw`\b(?:can|could|would|will) you (?:do|make|give|offer|knock)\b[^.?!]{0,40}\b(?:cheaper|better price|a deal|lower|discount|off)\b`,
    String.raw`\bany (?:chance|way) (?:of|to)\b[^.?!]{0,30}\b(?:cheaper|discount|better price|lower)\b`,
    String.raw`\b(?:give|offer|do) (?:me )?a (?:discount|deal|better price)\b`,
    String.raw`\bknock (?:a bit |something )?off\b`,
  ].join("|"),
);

const CHEAPER_COMPARE = /\b(?:which|what)(?: one)?(?:'s| is)? (?:the )?cheaper\b|\bcheaper one\b|\bwhich (?:one )?costs? less\b/;

/** Side-by-side reply used by "compare X and Y" and by "which is cheaper?" follow-ups. */
function compareAnswer(first: Product, second: Product, intent: Intent): AssistantReply {
  const cheaper = first.price <= second.price ? first : second;
  const pricier = cheaper === first ? second : first;
  const difference = pricier.price - cheaper.price;
  const betterRated = first.rating >= second.rating ? first : second;
  const stockLine = (product: Product) => {
    const availability = availabilityOf(product);
    if (!availability.known) return "stock varies by option";
    if (availability.count <= 0) return "out of stock";
    if (availability.count < 10) return `${availability.count} left`;
    return "in stock";
  };
  return {
    reply: `${first.title} is ${dollars(first.price)} and ${second.title} is ${dollars(second.price)} — a ${dollars(difference)} difference. ${cheaper.title} is the cheaper option. On ratings, ${betterRated.title} leads with ${betterRated.rating.toFixed(1)} from ${betterRated.reviews.toLocaleString("en-US")} reviews. Stock today: ${first.title} is ${stockLine(first)}, ${second.title} is ${stockLine(second)}.`,
    products: [toAssistantProduct(first), toAssistantProduct(second)],
    suggestions: suggestionsFor("Anything cheaper?", "Shipping details", "Returns policy"),
    actions: [actionsLink(`View ${first.title}`, `/products/${first.slug}`), actionsLink(`View ${second.title}`, `/products/${second.slug}`)],
    handoff: null,
    intent,
    source: "rules",
  };
}
const MORE_LIKE = /\b(more like (?:that|this|it)|similar|others like|anything else|show me more|more options|keep looking)\b/;

/**
 * Products a reply actually displayed, in the order they appear in that reply.
 *
 * Display order is the whole point: an ordinal ("the second one") has to mean the second card the
 * shopper saw, so the reply text is read in order rather than the catalogue being walked in
 * primary-key order.
 */
function shownInReply(reply: string, products: Product[]): Product[] {
  const text = reply.toLowerCase();
  const found: Array<{ product: Product; at: number }> = [];
  for (const product of products) {
    const at = text.indexOf(product.title.toLowerCase());
    if (at >= 0) found.push({ product, at });
  }
  found.sort((a, b) => (a.at !== b.at ? a.at - b.at : a.product.id - b.product.id));
  return found.map((entry) => entry.product);
}

/**
 * The conversation as the dialogue module needs to see it: what was shown, in display order, and
 * how salient each product still is.
 *
 * The transcript is the only state `answerAssistant` is given (the conversation row's `shownIds`
 * lives behind the route, which this module must not reach into), so display order is recovered
 * from the order titles appear in each assistant reply. `mentioned` accumulates across turns with
 * the turn it was last shown on, which is what salience decay is measured against.
 */
type DialogueState = {
  /** Turn number the salience scores are measured against (1-based, the latest turn). */
  turn: number;
  /** Salience of the last display, in display order. Drives ordinals and pronoun tie-breaks. */
  displayed: Salience[];
  /** Every product the transcript has shown, with its most recent turn and mention count. */
  mentioned: Salience[];
  /** The rows behind `displayed`, same order. */
  displayedProducts: Product[];
};

function buildDialogueState(history: AssistantTurn[] | undefined, products: Product[]): DialogueState | null {
  if (!history || history.length === 0) return null;

  const salience = new Map<number, Salience>();
  let displayedProducts: Product[] = [];
  let lastShowingTurn = 0;

  history.forEach((turn, index) => {
    // Only the assistant's own turns are a record of what was displayed. A user turn quoting a
    // product name is a request, not a display.
    if (turn.role !== "assistant") return;
    const shown = shownInReply(turn.text ?? "", products);
    if (shown.length === 0) return;
    const turnNumber = index + 1;
    displayedProducts = shown;
    lastShowingTurn = turnNumber;
    for (const product of shown) {
      const entry = salience.get(product.id);
      if (entry) {
        entry.lastTurn = turnNumber;
        entry.mentions += 1;
      } else {
        salience.set(product.id, { id: product.id, lastTurn: turnNumber, mentions: 1 });
      }
    }
  });

  if (displayedProducts.length === 0) {
    return { turn: Math.max(1, history.length), displayed: [], mentioned: [...salience.values()], displayedProducts: [] };
  }

  const displayed = displayedProducts
    .map((product) => salience.get(product.id))
    .filter((entry): entry is Salience => entry !== undefined);
  return {
    turn: Math.max(lastShowingTurn, history.length),
    displayed,
    mentioned: [...salience.values()],
    displayedProducts,
  };
}

/** Rebuild what the shopper was last looking for, from the transcript. */
export function buildContext(history: AssistantTurn[] | undefined, products: Product[]): ConversationContext | null {
  if (!history || history.length === 0) return null;

  for (let index = history.length - 1; index >= 0; index -= 1) {
    const turn = history[index];
    if (turn.role !== "user") continue;
    const keywords = extractKeywords(turn.text);
    const category = categoryHint(keywords);
    const maxPrice = parseBudgetCents(turn.text);
    if (keywords.length === 0 && category == null && maxPrice == null) continue;

    // The products shown immediately after that question, in the order the reply displayed them.
    const reply = history[index + 1];
    const shown = reply && reply.role === "assistant" ? shownInReply(reply.text, products) : [];
    return { keywords, category, maxPriceCents: maxPrice, shown };
  }
  return null;
}

/**
 * What a cheaper request can honestly offer, given what the shopper was last looking at.
 *
 * `products` are the real alternatives to show, best first, and `sentence` says the same thing in
 * words. When nothing in scope is cheaper, the sentence states the true ceiling instead of falling
 * silent: either the item already shown is the lowest-priced thing in scope, or the cheapest real
 * item is named and offered. Every title and price comes from the catalogue; nothing is invented,
 * and no discount is ever implied.
 */
function cheaperAnswer(context: ConversationContext, catalogue: Product[]): { products: Product[]; sentence: string } {
  const reference = context.shown.length > 0 ? Math.min(...context.shown.map((product) => product.price)) : null;
  // "Cheaper" is a real ceiling, not a post-filter: ranking with it lets the category fallback
  // answer when the exact item just shown was the only direct hit, instead of quoting it back.
  const ceiling =
    reference != null ? Math.min(reference - 1, context.maxPriceCents ?? reference - 1) : context.maxPriceCents;
  const ranked = rankProducts(catalogue, {
    keywords: context.keywords,
    category: context.category,
    maxPriceCents: ceiling,
    limit: 12,
  });
  const pool = reference != null ? ranked.filter((product) => product.price < reference) : ranked;
  const picks = pool.slice(0, 3);
  const label = context.keywords.length > 0 ? context.keywords.join(" ") : "that";
  if (picks.length > 0) {
    return {
      products: picks,
      sentence: `Here's what costs less than what I showed you for ${label}: ${listJoin(picks.map(productLine))}.`,
    };
  }

  // Nothing ranked is cheaper, so say what is true about the real prices. The scope is the category
  // the shopper was browsing in, and only when the item they saw really sits in it, so the claim
  // "the lowest-priced item in <category>" is always true of the product it names.
  const shown = context.shown.length > 0 ? context.shown.reduce((low, product) => (product.price < low.price ? product : low)) : null;
  const category = context.category != null && (shown == null || shown.category === context.category) ? context.category : null;
  const scoped = category != null ? catalogue.filter((product) => product.category === category) : catalogue;
  const cheapest = [...(scoped.length > 0 ? scoped : catalogue)].sort((a, b) =>
    a.price !== b.price ? a.price - b.price : b.rating - a.rating,
  )[0];
  const where = category != null ? ` in ${category}` : "";
  if (shown && cheapest && cheapest.price >= shown.price) {
    return {
      products: [],
      sentence: `${shown.title} at ${dollars(shown.price)} is already the lowest-priced item I have${where}, so there's nothing cheaper to show you.`,
    };
  }
  if (cheapest) {
    return {
      products: [cheapest],
      sentence: shown
        ? `Nothing cheaper came up for ${label}, but ${cheapest.title} at ${dollars(cheapest.price)} is the lowest-priced item I have${where}.`
        : `The lowest-priced item I have${where} is ${cheapest.title} at ${dollars(cheapest.price)}.`,
    };
  }
  // Unreachable while the catalogue has rows, kept so the function always answers.
  return { products: [], sentence: "I don't have anything cheaper to show you." };
}

/* --------------------------- reference resolution -------------------------- */

/**
 * Whether a turn is *only* pointing at something we already showed ("the second one", "it",
 * "that one"). Product words make a turn a search, not a reference, so they disqualify it: "is it
 * waterproof" is a question about a product, not a request to re-read the last card. The pointer
 * words themselves are stripped first, because they are the reference rather than content.
 */
const REFERENCE_FILLERS = new Set([
  "tell", "show", "more", "details", "detail", "info", "information", "about", "again", "please",
  "option", "options", "one", "ones", "other", "others", "same", "compare", "price", "cost",
  "much", "how", "know", "want", "see", "look", "read", "give", "and", "then", "both", "either",
  "the", "them", "they", "their", "do", "does", "did", "is", "are", "was", "me", "my", "your",
]);

function isReferenceOnly(message: string): boolean {
  const content = message
    .toLowerCase()
    .replace(ORDINAL_LIKE, " ")
    .replace(PRONOUN_LIKE, " ");
  const keywords = extractKeywords(content);
  return keywords.every((word) => REFERENCE_FILLERS.has(word) || REFERENCE_FILLERS.has(stem(word)));
}

/** An ordinal the dialogue module can resolve ("second", "2nd", "last"). Used to spot intent only. */
const ORDINAL_LIKE =
  /\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last|1st|2nd|3rd|4th|5th|6th|7th|8th|9th|10th)\b/i;

/** A pronoun or demonstrative the dialogue module can resolve. Used to spot intent only. */
const PRONOUN_LIKE = /\b(it|that|this|those|these|that one|this one)\b/i;

/**
 * Whether a pronoun has one obvious referent, judged by the dialogue module's own uncertainty
 * thresholds rather than by a number invented here.
 *
 * One product shown in the last reply is unambiguous. Two products shown side by side carry equal
 * salience, so "it" could mean either and asking is the honest answer. The gap that settles it is
 * a *half-life* of decay (the salience half-life the module uses), which is exactly one product
 * being clearly more recent or more repeated than the other. That gap is expressed as evidence for
 * the single reading "this refers to one product" and handed to `classify`/`shouldClarify`: a
 * decisive gap clears their confidence, entropy and margin thresholds, a level one does not.
 */
const PRONOUN_DECISIVENESS_WEIGHT = 6;

function pronounReadIsUncertain(state: DialogueState): boolean {
  const ranked = rankBySalience(state.mentioned, state.turn);
  if (ranked.length < 2) return false;

  const byId = new Map(state.mentioned.map((entry) => [entry.id, entry]));
  const first = byId.get(ranked[0]);
  const second = byId.get(ranked[1]);
  if (!first || !second) return false;

  const top = salienceScore(first, state.turn);
  const next = salienceScore(second, state.turn);
  if (top <= 0) return true;

  const decisiveness = (top - next) / top;
  const evidence: Evidence[] = [
    { intent: "product_detail", weight: PRONOUN_DECISIVENESS_WEIGHT * decisiveness, source: "pronoun-salience" },
  ];
  return shouldClarify(classify(evidence));
}

/**
 * Detail reply for a resolved reference: the price, rating and stock the catalogue holds.
 *
 * A general detail question keeps the concise wording (the stock clause only appears when it is
 * worth flagging: sold out or nearly gone). A question that actually asks about availability
 * always gets the real count through `availabilityPhrase`, which is the only place that number is
 * phrased, so "is it in stock?" can never answer without saying how many are left.
 */
function detailAnswer(product: Product, intent: Intent, wantsStock = false): AssistantReply {
  const reply = wantsStock
    ? `${product.title}: ${pricePhrase(product)}, ${availabilityPhrase(product)}, rated ${product.rating.toFixed(1)} from ${product.reviews.toLocaleString("en-US")} reviews.`
    : `${product.title} is ${pricePhrase(product)}, rated ${product.rating.toFixed(1)} from ${product.reviews.toLocaleString("en-US")} reviews.${stockSentence(product)}`;
  return {
    reply,
    products: [toAssistantProduct(product)],
    suggestions: suggestionsFor("Show similar products", "Anything cheaper?", "Shipping details"),
    actions: [actionsLink(`View ${product.title}`, `/products/${product.slug}`)],
    handoff: null,
    intent,
    source: "rules",
  };
}

/**
 * How much of an unmatched term a reply may quote back.
 *
 * A shopper's words are worth naming when they are a short product phrase ("iphone cases"), and
 * worth nothing when they are a paragraph or a pasted block: quoting that back is how a reply grew
 * to the length of its input. Anything longer than this is called "that" instead, so no reply can
 * echo a long message wholesale.
 */
const MAX_QUOTED_TERM = 40;

function missingTerm(keywords: string[], quoted: boolean): string {
  const joined = keywords.join(" ");
  if (joined.length === 0 || joined.length > MAX_QUOTED_TERM) return "that";
  return quoted ? `"${joined}"` : joined;
}

/**
 * The honest answer to a colour or size question the catalogue has no data for.
 *
 * It names the attribute the shopper asked about, says plainly that the catalogue does not record
 * it, and points at the product page where the real options live. It never claims the store does
 * not stock the colour, never quotes the colour back as a missing SKU, and never invents a
 * variant. When the conversation identifies a single product, that product is named and its real
 * card and page link are returned; with nothing identified, the answer stays general.
 */
function attributeAnswer(
  kind: "colour" | "size",
  context: ConversationContext | null,
  intent: Intent,
): AssistantReply {
  const attribute = kind === "size" ? "size" : "colour";
  const shown = context?.shown ?? [];
  if (shown.length === 1) {
    const product = shown[0];
    return {
      reply: `I don't have ${attribute} details for ${product.title}, so check the product page for the options.`,
      products: [toAssistantProduct(product)],
      suggestions: suggestionsFor(`More in ${product.category}`, "Shipping details", "Returns policy"),
      actions: [actionsLink(`View ${product.title}`, `/products/${product.slug}`)],
      handoff: null,
      intent,
      source: "rules",
    };
  }
  return {
    reply: `I don't have ${attribute} information to match that against, so check the product page for the options.`,
    products: [],
    suggestions: DEFAULT_SUGGESTIONS,
    actions: [actionsLink("Browse everything", "/products")],
    handoff: null,
    intent,
    source: "rules",
  };
}

/**
 * "The small one" when the catalogue has no size data at all.
 *
 * The action layer answers this the same way, and for the same reason: a product row has no size
 * attribute, so any pick would be a guess dressed up as knowledge. No product card is returned
 * either, because returning one would say "this is the small one".
 */
function attributeReferenceAnswer(
  kind: "colour" | "size",
  context: ConversationContext | null,
  intent: Intent,
): AssistantReply {
  const plural = kind === "size" ? "sizes" : "colours";
  const titles = (context?.shown ?? []).map((product) => product.title);
  const tail = titles.length > 0 ? ` The products in play are ${listJoin(titles)}.` : "";
  return {
    reply: `I can't tell which one you mean: this catalogue doesn't list ${plural}, so I can't tell them apart that way.${tail}`,
    products: [],
    suggestions: DEFAULT_SUGGESTIONS,
    actions: (context?.shown ?? []).slice(0, 2).map((product) => actionsLink(`View ${product.title}`, `/products/${product.slug}`)),
    handoff: null,
    intent,
    source: "rules",
  };
}

/* -------------------------------- replies -------------------------------- */

function actionsLink(label: string, value: string): AssistantAction {
  return { label, kind: "link", value };
}

function actionsPrompt(label: string, value: string): AssistantAction {
  return { label, kind: "prompt", value };
}

/** Two or three follow-ups, which is what the widget renders and the tests assert. */
function suggestionsFor(...items: string[]): string[] {
  return items.filter((item) => item.trim().length > 0).slice(0, 3);
}

const SUPPORT_ACTIONS = (email: string): AssistantAction[] => [actionsLink("Email support", `mailto:${email}`)];

/**
 * Policy answers quote the published copy from src/lib/policies.ts, the same module the policy
 * pages and the policies API serve. Nothing here restates a policy sentence of its own, so a
 * wording change is published once and the assistant follows it.
 */
function policyText(slug: string, heading: string): string {
  const section = getPolicy(slug)?.sections.find((entry) => entry.heading === heading);
  return section ? section.body.trim() : "";
}

function policyParagraph(slug: string, headings: string[]): string {
  return headings.map((heading) => policyText(slug, heading)).filter(Boolean).join(" ");
}


/**
 * Non-dollar ceilings are used at face value and never converted, so say so out loud rather
 * than letting the shopper assume an exchange rate was applied.
 */
function budgetCaveat(budget: ParsedBudget | null): string {
  if (!budget || budget.currency === "USD") return "";
  const from = budget.currency === "GBP" ? "pounds" : "euros";
  return ` Our prices are in US dollars, so I've used ${dollars(budget.cents)} as the limit rather than converting from ${from}.`;
}

/* --------------------------------- engine -------------------------------- */

/**
 * Answer one shopper message from the store's own data.
 *
 * The engine is deterministic on purpose: every price, stock level and policy it states comes
 * from a database read or a constant that mirrors the policy pages, so it cannot invent an
 * offer. A configured language model is layered on top by `answerAssistantSmart`, and any
 * failure there falls back to this answer.
 */
export function answerAssistant(input: AssistantInput): AssistantReply {
  // Every read below works from the clamped message: a long paste cannot make the engine quote
  // its own input back, and the length limit is the engine's own rather than the route's.
  const message = clampMessage((input.message ?? "").trim());
  const intent = detectIntent(message);
  const keywords = extractKeywords(message);
  const budget = parseBudget(message);
  const maxPrice = budget?.cents ?? null;
  const hint = categoryHint(keywords);
  const lower = message.toLowerCase();

  // Every read is store-scoped: an unknown or absent slug resolves to the master store, where
  // `listStoreProducts` sells the master catalogue itself. A merchant storefront gets its own
  // listings and its own retail prices, so the assistant can never quote a price the cart will
  // not charge, or offer a product the store does not list.
  const store = resolveStore(input.storeSlug);
  const products = listStoreProducts(store.id);
  // The master store owns the catalogue and has no listings by design, so its categories come
  // from the catalogue itself; a merchant store's come from its own visible listings.
  const categories = store.isMaster ? getCategories() : getStoreCategories(store.id);
  const settings = getSettings();
  // Store identity comes from the stores table, never from the global settings default. With no
  // slug (the master store) this stays exactly what it was: the settings store name.
  const storeName = store.isMaster ? settings.storeName : store.name;
  const context =
    buildContext(input.history, products) ??
    (() => {
      const ids = (input.priorShownIds ?? []).filter((id) => Number.isInteger(id));
      if (ids.length < 2) return null;
      const byId = new Map(products.map((product) => [product.id, product]));
      const shown = ids.flatMap((id) => {
        const product = byId.get(id);
        return product ? [product] : [];
      });
      if (shown.length < 2) return null;
      return { keywords: [], category: null, maxPriceCents: null, shown };
    })();

  const empty = (
    reply: string,
    suggestions: string[],
    options: { actions?: AssistantAction[]; handoff?: AssistantReply["handoff"] } = {},
  ): AssistantReply => ({
    reply,
    products: [],
    suggestions,
    actions: options.actions ?? [],
    handoff: options.handoff ?? null,
    intent,
    source: "rules",
  });

  // Merchant hosting, answered from the same facts module the assistant's merchant tool reads,
  // so the reply can never promise a fee figure, payout or timeline the product lacks.
  // Placed before the storefront checks: whether a shop can be created here does not depend on
  // which storefront the question was typed on.
  if (intent === "merchant") {
    const asked = merchantTopicFor(lower);
    const topic: MerchantTopic = MERCHANT_TOPICS.includes(asked) ? asked : "open_shop";
    const facts = getMerchantAnswer(topic);
    if (facts) {
      const details = facts.details.slice(0, 2);
      return empty(
        [
          facts.summary,
          ...details,
          "You can start on the Open a shop page in the storefront.",
          facts.nextStep,
        ].join(" "),
        suggestionsFor("Can I add my products?", "Do you pay merchants?", "Email support"),
        {
          handoff: { email: settings.supportEmail, subject: "Merchant hosting enquiry" },
          actions: SUPPORT_ACTIONS(settings.supportEmail),
        },
      );
    }
  }

  // Small talk gets a short human answer and a steer back to shopping, never the capability list.
  if (intent === "smalltalk") {
    return empty(
      "I'm doing well, thanks for asking. What can I help you find today?",
      suggestionsFor("Best rated products", "Anything under $50?", "Shipping details"),
      { actions: [actionsLink("Browse everything", "/products")] },
    );
  }

  // A complaint about the assistant itself is a repair turn, not a failed search. Acknowledge the
  // miss, say plainly what this assistant can actually do, and ask one question to get back on
  // track. The shopper's words are never quoted back as a missing product.
  if (intent === "complaint") {
    return empty(
      "You're right that I missed what you needed, and I'm sorry. I can search this catalogue, explain a policy like shipping or returns, look up an order, or tell you what's in your cart. What were you trying to find or sort out?",
      DEFAULT_SUGGESTIONS,
      { actions: [actionsLink("Browse everything", "/products")] },
    );
  }

  // A suspended merchant storefront must not be served the master catalogue as if it were
  // selling. Say so plainly rather than answering with prices nobody can check out.
  if (!store.isMaster && store.status !== "active") {
    return empty(
      `${storeName} isn't selling right now, so I can't quote prices or take orders from this storefront. If you have an open order, email ${settings.supportEmail} and the team will help.`,
      DEFAULT_SUGGESTIONS,
      { actions: SUPPORT_ACTIONS(settings.supportEmail), handoff: { email: settings.supportEmail, subject: `${storeName} enquiry` } },
    );
  }

  // A storefront with no live listings has nothing to search; say that instead of producing a
  // miss that quotes the shopper's words back at them.
  if (products.length === 0) {
    return empty(
      `${storeName} doesn't have any products listed right now, so there's nothing for me to search. ${settings.supportEmail} can help if you expected to see something here.`,
      DEFAULT_SUGGESTIONS,
      { actions: SUPPORT_ACTIONS(settings.supportEmail) },
    );
  }

  // A question about a past purchase is answered from the real lookup contract, never as a
  // catalogue search: the store cannot list what someone bought without an order number and the
  // email they checked out with, and quoting "bought last time" back as a missing SKU would claim
  // the shop does not stock the shopper's own history.
  if (PURCHASE_HISTORY.test(lower) && !ORDER_NUMBER.test(message)) {
    return empty(
      "I can't see past purchases on their own. I can look an order up with its order number (it starts with NW-) and the email address you used at checkout, so send both and I'll check it, or use the Track order page. I won't guess at what you bought or what it cost.",
      suggestionsFor("Track an order", "Returns policy", "Shipping times"),
      { actions: [actionsLink("Track an order", "/track")] },
    );
  }

  /*
   * Two read-only questions joined by "and" ("do you ship to the UK and how much is the bottle")
   * are answered as two questions rather than one. The composition is deliberately narrow: the
   * pair must be exactly one policy clause (shipping or returns) and exactly one price question,
   * each is answered by the ordinary engine on its own clause, and the price half must actually
   * resolve a real product before anything is merged. A cart or order clause never qualifies, so
   * no write or order lookup is ever composed, and nothing here produces a fact of its own.
   */
  if (lower.includes(" and ")) {
    const clauses = message.split(/\s+and\s+/i);
    if (clauses.length === 2) {
      const first = clauses[0].trim();
      const second = clauses[1].trim();
      const firstIntent = detectIntent(first);
      const secondIntent = detectIntent(second);
      const policyFirst = (firstIntent === "shipping" || firstIntent === "returns") && secondIntent === "price_stock";
      const priceFirst = firstIntent === "price_stock" && (secondIntent === "shipping" || secondIntent === "returns");
      if (policyFirst || priceFirst) {
        const priceReply = answerAssistant({ ...input, message: priceFirst ? first : second });
        const policyReply = answerAssistant({ ...input, message: policyFirst ? first : second });
        // Only compose when the price half named a real product: an unresolved price question has
        // no answer worth joining, and a policy claim must never sit beside an invented price.
        if (priceReply.intent === "price_stock" && priceReply.products.length > 0) {
          const replies = priceFirst ? [priceReply, policyReply] : [policyReply, priceReply];
          const actions = [...replies.flatMap((entry) => entry.actions ?? [])].filter(
            (action, index, all) => all.findIndex((other) => other.label === action.label && other.value === action.value) === index,
          );
          return {
            reply: replies.map((entry) => entry.reply).join(" "),
            products: priceReply.products,
            suggestions: policyReply.suggestions.length > 0 ? policyReply.suggestions : priceReply.suggestions,
            actions,
            handoff: policyReply.handoff ?? null,
            intent,
            source: "rules",
          };
        }
      }
    }
  }

  if (intent === "greeting") {
    const stockCount = products.filter((product) => product.inventory > 0).length;
    const topPick = bestRated(products.filter((product) => product.inventory > 0), 1)[0];
    const shelves = categoryList(categories);
    const pickLine = topPick
      ? ` If you want a starting point, ${topPick.title} is our best-rated piece at ${dollars(topPick.price)}.`
      : "";
    return empty(
      `${openingSentence("smalltalk", "greeting", input.history)} Welcome to ${storeName}. I can search the ${stockCount} products we have in stock, check a price or size, explain shipping and returns, or look up an order. We currently carry ${shelves}.${pickLine}`,
      suggestionsFor("Best rated products", "What ships free?", "Track my order"),
      {
        actions: [actionsPrompt("Find a gift", "Help me find a gift"), actionsLink("Browse everything", "/products")],
      },
    );
  }

  if (intent === "thanks") {
    const acknowledgement = renderNlg(
      { act: "thanks", seed: "thanks", question: "Anything else you'd like to look at?" },
      recentOpeners(input.history),
    ).text;
    return empty(acknowledgement, DEFAULT_SUGGESTIONS, {
      actions: [actionsLink("Keep shopping", "/products")],
    });
  }

  if (intent === "identity") {
    return empty(
      `I'm not a person — I'm an automated assistant for ${storeName}. I answer from this store's own catalogue and policies, so I can check prices, stock, shipping and orders, but I can't browse the wider web or guess at a detail I don't have. If you'd rather talk to someone, ${settings.supportEmail} reaches a person.`,
      suggestionsFor("What can you do?", "Shipping details", "Returns policy"),
      { handoff: { email: settings.supportEmail, subject: "Question from the shop assistant" }, actions: SUPPORT_ACTIONS(settings.supportEmail) },
    );
  }

  if (intent === "human") {
    return empty(
      `Of course — I'll hand you to a person. Email ${settings.supportEmail} with your order number if you have one, and the team will pick it up. If it's about a damaged or wrong item, a photo helps them sort it in one reply.`,
      suggestionsFor("Returns policy", "Shipping details", "Track my order"),
      {
        handoff: { email: settings.supportEmail, subject: "Support request" },
        actions: SUPPORT_ACTIONS(settings.supportEmail),
      },
    );
  }

  if (intent === "shipping") {
    const threshold = dollars(settings.freeShippingThreshold);
    return empty(
      `${policyText("shipping", "Delivery windows")} Standard shipping is free over ${threshold}, otherwise it's a flat ${dollars(POLICY_FLAT_SHIPPING_CENTS)}. ${policyText("shipping", "Tracking")}`.trim(),
      suggestionsFor("Returns policy", "What's in my cart", "Best rated products"),
      { actions: [actionsLink("Read the shipping policy", "/policies/shipping")] },
    );
  }

  // Damaged or missing goods get an apology and the published remedy, not a policy recital.
  if (intent === "damaged") {
    return empty(
      `I'm sorry that happened. Email ${settings.supportEmail} with your order number and a photo, and the team will send a prepaid return label within one business day. ${policyText("returns", "Refund timing")}`.trim(),
      suggestionsFor("Returns policy", "Shipping details", "Email support"),
      {
        actions: [actionsLink("Read the returns policy", "/policies/returns")],
        handoff: { email: settings.supportEmail, subject: "Damaged or missing item" },
      },
    );
  }

  if (intent === "returns") {
    return empty(
      `${policyParagraph("returns", ["The window", "Refund timing", "How to start", "Exceptions"])} You can reach us at ${settings.supportEmail}.`,
      suggestionsFor("Shipping times", "What's in my cart", "Best rated products"),
      {
        actions: [actionsLink("Read the returns policy", "/policies/returns")],
        handoff: { email: settings.supportEmail, subject: "Return request" },
      },
    );
  }

  if (intent === "discount") {
    return empty(
      "You can enter a discount code in the cart or at checkout, and the cart will tell you if a code has expired, needs a higher spend or has been fully redeemed. If a valid code still won't apply, email " +
        `${settings.supportEmail} and we'll sort it out.`,
      suggestionsFor("What's in my cart", "Shipping details", "Best rated products"),
      { actions: [actionsLink("Open my cart", "/cart")] },
    );
  }

  if (intent === "order_tracking") {
    return empty(
      "You can track any order from the Track order page using your order number and the email you checked out with. Your tracking number is also emailed as soon as the supplier dispatches. If you paste the order number here with that email, I can check its status for you.",
      suggestionsFor("Shipping times", "Returns policy", "What's in my cart"),
      { actions: [actionsLink("Track an order", "/track")] },
    );
  }

  if (intent === "order_lookup") {
    const number = message.match(/\bNW-?\d{4,6}\b/i)?.[0]?.toUpperCase().replace(/^NW(?=\d)/, "NW-");
    const email = message.match(/[\w.+-]+@[\w-]+\.[\w.-]+/)?.[0];
    if (!number) {
      return empty(
        "I can look that up — send me the order number (it starts with NW-) and the email address you used at checkout, and I'll tell you where it is.",
        suggestionsFor("Track an order", "Shipping times", "Returns policy"),
        { actions: [actionsLink("Track an order", "/track")] },
      );
    }
    if (!email) {
      return empty(
        `I found the order number ${number}. To protect your details I also need the email address used at checkout — send both together and I'll check the status.`,
        suggestionsFor("Track an order", "Shipping times", "Returns policy"),
        { actions: [actionsLink("Track an order", "/track")] },
      );
    }
    const order = getOrderByNumber(number, email);
    // A wrong email, a missing order and another store's order stay indistinguishable here too:
    // the tool path enforces this, and the deterministic reply must not leak what it refuses.
    if (!order || !orderBelongsToStore(order.id, store.id)) {
      return empty(
        `I couldn't match ${number} with that email. Check the order number on your confirmation email and use the same address you checked out with — or track it from the Track order page.`,
        suggestionsFor("Track an order", "Returns policy", "Shipping times"),
        {
          actions: [actionsLink("Track an order", "/track")],
          handoff: { email: settings.supportEmail, subject: `Order ${number}` },
        },
      );
    }
    const placed = order.createdAt ? new Date(order.createdAt.replace(" ", "T") + "Z") : null;
    const when = placed && !Number.isNaN(placed.getTime())
      ? placed.toLocaleDateString("en-GB", { day: "numeric", month: "long" })
      : null;
    const itemCount = order.items.reduce((sum, item) => sum + item.qty, 0);
    const status = order.status.replace(/_/g, " ");
    const tracking = order.trackingNumber
      ? ` It's with ${order.carrier ?? "the carrier"} under tracking number ${order.trackingNumber}.`
      : " No tracking number is attached yet — that arrives by email as soon as the supplier dispatches.";
    return empty(
      `Order ${order.number}${when ? `, placed ${when}` : ""}: ${count(itemCount, "item", "items")} totalling ${dollars(order.total)}. The status is ${status}.${tracking}`,
      suggestionsFor("Returns policy", "Shipping times", "Email support"),
      {
        actions: [actionsLink("Open order tracking", "/track")],
        handoff: { email: settings.supportEmail, subject: `Order ${order.number}` },
      },
    );
  }

  if (intent === "cart") {
    const cart = cartLinesForToken(input.cartToken, store.id);
    if (!input.cartToken) {
      return empty(
        "I can't see a cart without a cart token, so add something from a product page and ask me again. I can still help you find products or explain shipping and returns.",
        suggestionsFor("Best rated products", "Anything under $50?", "Shipping details"),
        { actions: [actionsLink("Browse products", "/products")] },
      );
    }
    // A token minted by another storefront is that store's cart, not this one's. Say so plainly
    // and describe nothing — no titles, quantities, totals or discount code — exactly as the tool
    // path refuses it with `cart_store_mismatch`.
    if (!cart.ok && cart.reason === "foreign") {
      return empty(
        "That cart belongs to a different store, so I can't show or change it from this storefront. If you add something here, I'll track it in this store's own cart.",
        suggestionsFor("Best rated products", "Anything under $50?", "Shipping details"),
        { actions: [actionsLink("Browse products", "/products")] },
      );
    }
    if (!cart.ok || cart.lines.length === 0) {
      return empty("Your cart is empty right now. Want me to suggest something to start with?", suggestionsFor("Best rated products", "Anything under $50?", "Shipping details"), {
        actions: [actionsLink("Browse products", "/products")],
      });
    }
    // Mirror the cart API exactly rather than re-deriving money here: `buildCart` is the same
    // function `GET /api/cart` returns, so the discount, shipping, tax and total the shopper is
    // quoted here are the figures the cart page and checkout will charge.
    const money = buildCart(cart.cartId);
    const quantity = money.lines.reduce((sum, line) => sum + line.qty, 0);
    const shownLines = money.lines.slice(0, 3).map((line) => {
      const variant = line.variantName ? ` (${line.variantName})` : "";
      return `${line.title}${variant} x${line.qty} (${dollars(line.lineTotalCents)})`;
    });
    const more = money.lines.length - shownLines.length;
    const itemText = more > 0 ? `${listJoin(shownLines)} and ${count(more, "more line", "more lines")}` : listJoin(shownLines);
    const shortfall = settings.freeShippingThreshold - money.subtotalCents;
    const shippingLine =
      money.shippingCents === 0
        ? "free standard shipping"
        : shortfall > 0
          ? `standard shipping ${dollars(money.shippingCents)}, so add ${dollars(shortfall)} more for free standard shipping`
          : `standard shipping ${dollars(money.shippingCents)}`;
    const totals = [`Subtotal ${dollars(money.subtotalCents)}`];
    if (money.discountCents > 0) {
      totals.push(`discount ${dollars(money.discountCents)}${money.discountCode ? ` with code ${money.discountCode}` : ""}`);
    }
    totals.push(shippingLine, `sales tax ${dollars(money.taxCents)}`, `total ${dollars(money.totalCents)}`);
    const cartProducts: AssistantProduct[] = [];
    for (const line of money.lines) {
      const product = products.find((candidate) => candidate.id === line.productId);
      if (product && !cartProducts.some((entry) => entry.id === product.id)) {
        cartProducts.push(toAssistantProduct(product));
      }
    }
    return {
      reply: `Your cart has ${count(quantity, "item", "items")}: ${itemText}. ${listJoin(totals)}.`,
      products: cartProducts.slice(0, 3),
      suggestions: suggestionsFor("Best rated products", "Anything under $50?", "Shipping details"),
      actions: [actionsLink("Open my cart", "/cart"), actionsPrompt("Anything cheaper?", "Anything cheaper?")],
      handoff: null,
      intent,
      source: "rules",
    };
  }

  // Gifts and occasions are rarely catalogue attributes, so a literal keyword search always
  // misses. Map them onto what the catalogue does record (tags, description, category) and, when
  // nothing matches, offer the closest real products at real prices instead of claiming that the
  // store stocks no gifts.
  if ((intent === "search" || intent === "recommend") && GIFT.test(lower)) {
    const occasion = new Set(OCCASION_WORDS);
    const rest = keywords.filter((word) => !occasion.has(word) && !occasion.has(stem(word)));
    const inStock = products.filter((product) => product.inventory > 0);
    const pool = maxPrice == null ? inStock : inStock.filter((product) => product.price <= maxPrice);
    const budgetLine = maxPrice != null ? ` under ${dollars(maxPrice)}` : "";
    const caveat = budgetCaveat(budget);
    if (pool.length > 0) {
      const attributeHits = rankProducts(pool, {
        keywords: [...OCCASION_WORDS, ...rest],
        category: hint,
        maxPriceCents: maxPrice,
        limit: 3,
      });
      const scoped = rest.length > 0
        ? rankProducts(pool, { keywords: rest, category: hint, maxPriceCents: maxPrice, limit: 20 })
        : [];
      const picks = attributeHits.length > 0 ? attributeHits : bestRated(scoped.length > 0 ? scoped : pool, 3);
      return {
        reply:
          attributeHits.length > 0
            ? `For a gift${budgetLine}, these come closest in our catalogue: ${listJoin(picks.map(productLine))}.${caveat}`
            : `I don't keep a gift list, so the closest I can do is our best-rated pieces${budgetLine}: ${listJoin(picks.map(productLine))}.${caveat}`,
        products: picks.map(toAssistantProduct),
        suggestions: suggestionsFor("Anything cheaper?", "Best rated products", "Shipping details"),
        actions: [actionsLink("Browse everything", "/products")],
        handoff: null,
        intent,
        source: "rules",
      };
    }
    // Nothing real fits the budget: say so honestly and show the nearest real options.
    const cheapest = [...products].sort((a, b) => a.price - b.price).slice(0, 3);
    if (cheapest.length > 0) {
      return {
        reply: `Nothing in our catalogue is${budgetLine || " available"} right now, so I can't promise a gift at that price. The closest real options are ${listJoin(cheapest.map(productLine))}.${caveat}`,
        products: cheapest.map(toAssistantProduct),
        suggestions: suggestionsFor("Best rated products", "Shipping details", "Returns policy"),
        actions: [actionsLink("Browse everything", "/products")],
        handoff: null,
        intent,
        source: "rules",
      };
    }
  }

  /*
   * Price negotiation is answered before any pronoun resolution: "can you do it cheaper for me"
   * carries an "it", and reading that as a request for a product card would bury the real answer.
   * The store sets its prices, so no discount can be offered; what can be offered is the genuine
   * cheaper alternative to what the shopper was looking at, from the same machinery a "cheaper"
   * follow-up uses.
   */
  if (HAGGLE.test(lower)) {
    const refusal = "Prices are set by the store, so I can't discount them.";
    if (!context) {
      return empty(
        `${refusal} Tell me what you're looking at and your budget, and I'll find the lowest-priced real option that fits.`,
        suggestionsFor("Anything under $50?", "Best rated products", "Shipping details"),
        { actions: [actionsLink("Browse everything", "/products")] },
      );
    }
    const answer = cheaperAnswer(context, products);
    return {
      reply: `${refusal} ${answer.sentence}`,
      products: answer.products.map(toAssistantProduct),
      suggestions: suggestionsFor("Anything cheaper?", "Best rated products", "Shipping details"),
      actions: [actionsLink("Browse everything", "/products")],
      handoff: null,
      intent,
      source: "rules",
    };
  }

  /*
   * References resolve against what the shopper was actually shown, never against a fresh
   * ranking: "the second one" is the second card of the last display, "it" is the most salient
   * product still in the conversation (decayed across turns), and when there is nothing to point
   * at, or the pointer is out of range, the assistant asks a short question naming the real
   * options it does have. A message carrying product words is a search, not a reference, so it
   * never reaches here: a clear request is never deflected into a question.
   */
  const dialogueState = buildDialogueState(input.history, products);
  const resolvedReference = dialogueState
    ? resolveReference(message, {
        turn: dialogueState.turn,
        shown: dialogueState.displayed,
        mentioned: dialogueState.mentioned,
        cartIds: [],
      })
    : ({ kind: "none" } as Reference);
  const referenceOptions = dialogueState?.displayedProducts.slice(0, 3) ?? [];
  // One option cannot be chosen between, so the question asks about that product alone; two or
  // more ask which of them was meant, naming every real title the conversation actually showed.
  const clarifyQuestion = () => {
    const titles = referenceOptions.map((product) => product.title);
    if (titles.length === 1) return `Did you mean ${titles[0]}?`;
    return `Which one did you mean, ${joinListing(titles, "or")}?`;
  };
  const clarifyReference = () =>
    empty(
      referenceOptions.length === 0
        ? "I haven't shown you any products yet, so I can't tell which one you mean. What are you looking for?"
        : renderNlg(
            { act: "clarify", seed: "clarify-reference", question: clarifyQuestion() },
            recentOpeners(input.history),
          ).text,
      DEFAULT_SUGGESTIONS,
      { actions: referenceOptions.slice(0, 2).map((product) => actionsLink(`View ${product.title}`, `/products/${product.slug}`)) },
    );

  if (intent !== "compare" && isReferenceOnly(message) && ORDINAL_LIKE.test(message)) {
    if (resolvedReference.kind === "ordinal") {
      const target = products.find((product) => product.id === resolvedReference.ids[0]);
      if (target) return detailAnswer(target, intent, STOCK_QUESTION.test(lower));
    }
    // Out of range, or nothing has been shown yet: ask instead of counting from a fresh ranking.
    return clarifyReference();
  }

  // "Show me more like that" is a request for further options, not a question about the one card
  // already on screen, so it must reach the MORE_LIKE follow-up below instead of the pronoun branch.
  if (
    intent !== "compare" &&
    !MORE_LIKE.test(lower) &&
    isReferenceOnly(message) &&
    PRONOUN_LIKE.test(message) &&
    !ORDINAL_LIKE.test(message)
  ) {
    const target =
      resolvedReference.kind === "pronoun" ? products.find((product) => product.id === resolvedReference.ids[0]) : undefined;
    // Nothing behind the pronoun, or two candidates the conversation cannot separate: ask, with
    // the real options, rather than inventing or coin-tossing a product.
    if (!target || !dialogueState || pronounReadIsUncertain(dialogueState)) return clarifyReference();
    return detailAnswer(target, intent, STOCK_QUESTION.test(lower));
  }

  /*
   * "What about the other one?" with exactly two products in play means the one that was not just
   * referenced, which is the second card of the last display. That is the same rule the action
   * layer applies before an add, so a read-only question and a cart request agree. With one card
   * there is no other, and with three or more the phrase is genuinely ambiguous, so both ask with
   * the real titles instead of picking.
   */
  if (intent !== "compare" && /\bother\s+one\b/.test(lower) && isReferenceOnly(message)) {
    const displayed = dialogueState?.displayedProducts ?? [];
    if (displayed.length === 2) return detailAnswer(displayed[1], intent, STOCK_QUESTION.test(lower));
    if (dialogueState && dialogueState.mentioned.length === 2) {
      const [, otherId] = rankBySalience(dialogueState.mentioned, dialogueState.turn);
      const other = products.find((product) => product.id === otherId);
      if (other) return detailAnswer(other, intent, STOCK_QUESTION.test(lower));
    }
    return clarifyReference();
  }

  if (intent === "price_stock") {
    const matches = rankProducts(products, { keywords, category: hint, maxPriceCents: maxPrice, limit: 1 });
    if (matches.length === 0) {
      // A colour or size is an attribute the catalogue does not record, not a product it fails to
      // stock, so it is answered honestly instead of being quoted back as a missing SKU.
      const attribute = attributeKindOf(keywords);
      if (attribute) {
        return isAttributeReference(message, keywords)
          ? attributeReferenceAnswer(attribute, context, intent)
          : attributeAnswer(attribute, context, intent);
      }
      const label = missingTerm(keywords, false);
      return empty(
        `I can't find ${label} in our catalogue, so we don't stock it. We do carry ${categoryList(categories)}.`,
        categorySuggestions(categories),
        { actions: [actionsLink("Browse everything", "/products")] },
      );
    }
    const product = matches[0];
    return {
      reply: `${product.title}: ${pricePhrase(product)}, ${availabilityPhrase(product)}.`,
      products: [toAssistantProduct(product)],
      suggestions: suggestionsFor("Show similar products", "How long is shipping?", "Returns policy"),
      actions: [actionsLink(`View ${product.title}`, `/products/${product.slug}`), actionsPrompt("Show similar products", `More like ${product.title}`)],
      handoff: null,
      intent,
      source: "rules",
    };
  }

  if (intent === "compare") {
    const candidates = rankProducts(products, { keywords, category: hint, maxPriceCents: maxPrice, limit: 2 });
    if (candidates.length < 2) {
      return empty(
        "Tell me the two products you'd like compared — for example \"compare the Aurora headphones and the Meridian watch\" — and I'll line up price, rating and stock.",
        suggestionsFor("Best rated products", "Anything under $100?", "Shipping details"),
        { actions: [actionsLink("Browse products", "/products")] },
      );
    }
    return compareAnswer(candidates[0], candidates[1], intent);
  }

  // "Which is cheaper?" right after products were shown compares the two cheapest of them rather
  // than falling back to a fresh catalogue search. Sorting matters: with three shown, comparing
  // only the first two can name a dearer pair and miss the actual cheapest.
  if (CHEAPER_COMPARE.test(message.toLowerCase()) && context && context.shown.length >= 2) {
    const byPrice = [...context.shown].sort((a, b) => a.price - b.price);
    return compareAnswer(byPrice[0], byPrice[1], intent);
  }

  // A bare "yes", "no" or "I don't like those" is a conversational turn, not a product word.
  // A "yes" first answers the question the assistant actually asked, when that question is one of
  // the recognised shapes above and can be answered from the catalogue; anything else acknowledges
  // the turn and asks one clarifying question. Quoting the token back as a missing SKU is nonsense.
  const bare = lower.replace(/[\u2019]/g, "'").replace(/[^a-z' ]/g, " ").replace(/\s+/g, " ").trim();
  if (BARE_AFFIRMATION.test(bare)) {
    const question = lastAssistantQuestion(input.history)?.toLowerCase() ?? "";
    if (question !== "" && OFFER_SUGGESTIONS.test(question)) {
      const picks = bestRated(products.filter((product) => product.inventory > 0), 3);
      if (picks.length > 0) {
        return {
          reply: `Our best-rated picks right now are ${listJoin(picks.map(ratedLine))}.`,
          products: picks.map(toAssistantProduct),
          suggestions: suggestionsFor("Anything under $50?", "What's in my cart", "Shipping details"),
          actions: [actionsLink("Browse everything", "/products")],
          handoff: null,
          intent,
          source: "rules",
        };
      }
    }
    if (question !== "" && OFFER_CHEAPER.test(question) && context) {
      const answer = cheaperAnswer(context, products);
      return {
        reply: answer.sentence,
        products: answer.products.map(toAssistantProduct),
        suggestions: suggestionsFor("Anything cheaper?", "Best rated products", "Shipping details"),
        actions: [actionsLink("Browse everything", "/products")],
        handoff: null,
        intent,
        source: "rules",
      };
    }
  }
  if (BARE_AFFIRMATION.test(bare) || BARE_NEGATION.test(bare)) {
    return empty(
      `${openingSentence("answer", "acknowledgement", input.history)} I can search the catalogue, check a price or stock, explain shipping and returns, or look up an order. What would you like me to look for?`,
      DEFAULT_SUGGESTIONS,
      { actions: [actionsLink("Browse everything", "/products")] },
    );
  }

  /* ------------------------- conversational follow-ups ------------------------ */

  // A cheaper request with nothing to compare against still has an honest answer: the
  // lowest-priced real pieces in the store, named with their real prices. This is the path a
  // suggestion chip takes when it is clicked cold, and it must never fall through to a blurb.
  if (CHEAPER.test(lower) && !context) {
    // A budget named in the same message still governs what can be offered.
    const affordable = maxPrice == null ? products : products.filter((product) => product.price <= maxPrice);
    const cheapest = [...(affordable.length > 0 ? affordable : products)]
      .sort((a, b) => (a.price !== b.price ? a.price - b.price : b.rating - a.rating))
      .slice(0, 3);
    const listing = listJoin(cheapest.map(productLine));
    return {
      reply:
        affordable.length > 0
          ? `I don't have a previous item to compare with, so here are the lowest-priced pieces in the store${maxPrice != null ? ` under ${dollars(maxPrice)}` : ""}: ${listing}.`
          : `Nothing I have is under ${dollars(maxPrice as number)}, so the lowest-priced pieces are ${listing}.`,
      products: cheapest.map(toAssistantProduct),
      suggestions: suggestionsFor("Best rated products", "Anything under $50?", "Shipping details"),
      actions: [actionsLink("Browse everything", "/products")],
      handoff: null,
      intent,
      source: "rules",
    };
  }

  // Cheaper than what was just shown, or an honest statement about the real lowest price when
  // nothing qualifies. The same machinery answers a haggling turn above.
  if (CHEAPER.test(lower) && context) {
    const answer = cheaperAnswer(context, products);
    return {
      reply: answer.sentence,
      products: answer.products.map(toAssistantProduct),
      suggestions: suggestionsFor("Anything cheaper?", "Best rated products", "Shipping details"),
      actions: [actionsLink("Browse everything", "/products")],
      handoff: null,
      intent,
      source: "rules",
    };
  }

  if (MORE_LIKE.test(lower) && context) {
    const ranked = rankProducts(products, {
      keywords: context.keywords,
      category: context.category,
      maxPriceCents: null,
      limit: 12,
    });
    // "More like that" asks for further options, so cards already on screen are not offered back.
    // When the earlier words turn up nothing new, the department the shopper was browsing is the
    // honest widening: it is still the catalogue's own rows, never a guess at a similar product.
    const shown = new Set(context.shown.map((product) => product.id));
    const further = ranked.filter((product) => !shown.has(product.id));
    const anchor = context.shown[context.shown.length - 1];
    const department =
      anchor != null ? bestRated(products.filter((product) => product.category === anchor.category && !shown.has(product.id)), 3) : [];
    const picks = (further.length > 0 ? further : department.length > 0 ? department : ranked).slice(0, 3);
    if (picks.length > 0) {
      const label = context.keywords.length > 0 ? context.keywords.join(" ") : "that";
      return {
        reply: renderNlg(
          { act: "recommend", seed: "more-options", facts: [{ label: `More ${label} options`, value: joinListing(picks.map(productLine)) }] },
          recentOpeners(input.history),
        ).text,
        products: picks.map(toAssistantProduct),
        suggestions: suggestionsFor("Anything cheaper?", "Best rated products", "Shipping details"),
        actions: [actionsLink("Browse everything", "/products")],
        handoff: null,
        intent,
        source: "rules",
      };
    }
  }

  if (intent === "recommend" || (maxPrice == null && keywords.length === 0 && hint == null)) {
    if (intent === "recommend") {
      const inStock = products.filter((product) => product.inventory > 0);
      // A budget must survive with no keyword or category to rank on: "best under $50" used to
      // fall straight back to the unfiltered best-rated list, which is how a $149 item answered it.
      const pool = maxPrice == null ? inStock : inStock.filter((product) => product.price <= maxPrice);
      const scoped =
        keywords.length > 0 || hint != null
          ? rankProducts(pool, { keywords, category: hint, maxPriceCents: maxPrice, limit: 20 })
          : pool;
      const picks = bestRated(scoped.length > 0 ? scoped : pool, 3);
      if (picks.length === 0) {
        return empty(
          maxPrice != null
            ? `Nothing in our catalogue is under ${dollars(maxPrice)} right now, sorry.${budgetCaveat(budget)}`
            : "Nothing is in stock to recommend right now, sorry. Try checking back shortly.",
          DEFAULT_SUGGESTIONS,
          { actions: [actionsLink("Browse everything", "/products")] },
        );
      }
      const lines = picks.map(ratedLine);
      return {
        reply: `Our best-rated picks right now are ${listJoin(lines)}.`,
        products: picks.map(toAssistantProduct),
        suggestions: suggestionsFor("Anything under $50?", "What's in my cart", "Shipping details"),
        actions: [actionsLink("Browse everything", "/products")],
        handoff: null,
        intent,
        source: "rules",
      };
    }
    return empty(
      `${openingSentence("answer", "capability", input.history)} I can help with product search, prices and stock, shipping, returns, discounts or order tracking. Try a category like ${categories[0]?.name ?? "Audio"}, or tell me your budget.`,
      DEFAULT_SUGGESTIONS,
      { actions: [actionsLink("Browse everything", "/products")] },
    );
  }

  /*
   * A bare budget mid-conversation ("how about under 50?") is a ceiling on what the shopper was
   * already browsing, not a fresh store-wide search. When the previous request named a category or
   * keywords, that context is applied with the ceiling; when nothing in it fits, the answer says so
   * instead of showing products from unrelated departments. A budget with no context at all is
   * left to the ordinary search below, exactly as before.
   */
  if (
    maxPrice != null &&
    keywords.length === 0 &&
    hint == null &&
    context != null &&
    (context.category != null || context.keywords.length > 0)
  ) {
    const scope = context.category != null ? `in ${context.category}` : `for ${context.keywords.join(" ")}`;
    const picks = rankProducts(products, {
      keywords: context.keywords,
      category: context.category,
      maxPriceCents: maxPrice,
      limit: 3,
    });
    if (picks.length === 0) {
      return empty(
        `Nothing ${scope} is under ${dollars(maxPrice)}, so I can't show you one there.${budgetCaveat(budget)}`,
        DEFAULT_SUGGESTIONS,
        { actions: [actionsLink("Browse everything", "/products")] },
      );
    }
    return {
      reply: renderNlg(
        {
          act: "recommend",
          seed: "budget-context",
          facts: [{ label: `Options ${scope} under ${dollars(maxPrice)}`, value: joinListing(picks.map(productLine)) }],
        },
        recentOpeners(input.history),
      ).text,
      products: picks.map(toAssistantProduct),
      suggestions: suggestionsFor("Anything cheaper?", "Best rated products", "Shipping details"),
      actions: [actionsLink("Browse everything", "/products")],
      handoff: null,
      intent,
      source: "rules",
    };
  }

  // Product search.
  const matches = rankProducts(products, { keywords, category: hint, maxPriceCents: maxPrice, limit: 3 });
  if (matches.length === 0) {
    // An unmatched colour or size is missing data about an attribute, not a missing product, and
    // "the small one" is a reference this catalogue cannot resolve. Both answer honestly.
    const attribute = attributeKindOf(keywords);
    if (attribute) {
      return isAttributeReference(message, keywords)
        ? attributeReferenceAnswer(attribute, context, intent)
        : attributeAnswer(attribute, context, intent);
    }
    // Never quote a conversational token back as a missing SKU: a message that only talks about
    // the conversation (or is contraction residue like the "re" in "you're") gets an honest
    // capability answer instead of "nothing matches re conversational assistance".
    const contentWords = keywords.filter((word) => !CONTRACTION_RESIDUE.has(word));
    if (contentWords.length > 0 && contentWords.every((word) => META_WORDS.has(stem(word)))) {
      return empty(
        `${openingSentence("answer", "capability-meta", input.history)} I'm ${storeName}'s shopping assistant, so I stick to what this catalogue and our policies actually say. I can search products, check a price or stock, explain shipping and returns, or look up an order. What would you like me to look at?`,
        DEFAULT_SUGGESTIONS,
        { actions: [actionsLink("Browse everything", "/products")] },
      );
    }
    const label = missingTerm(keywords, true);
    const budget = maxPrice != null ? ` under ${dollars(maxPrice)}` : "";
    const opening =
      intent === "search" && /\b(do you (?:have|sell|stock|carry)|is there|are there|looking for)\b/.test(message.toLowerCase())
        ? `I can't find ${label} in our catalogue, so we don't stock it.`
        : `Nothing in our catalogue matches ${label}${budget}.`;
    return empty(`${opening} We do carry ${categoryList(categories)}.`, categorySuggestions(categories), {
      actions: [actionsLink("Browse everything", "/products")],
    });
  }

  const top = matches[0];
  const listing = renderNlg(
    {
      act: "recommend",
      seed: "product-listing",
      facts: [
        {
          label: maxPrice != null ? `Options under ${dollars(maxPrice)}` : "Options",
          value: joinListing(matches.map(productLine)),
        },
      ],
    },
    recentOpeners(input.history),
  ).text;
  const reply =
    matches.length === 1
      ? `${top.title}: ${pricePhrase(top)}, rated ${top.rating.toFixed(1)} from ${top.reviews.toLocaleString("en-US")} reviews.${stockSentence(top)}`
      : `${listing}${budgetCaveat(budget)}`;

  return {
    reply,
    products: matches.map(toAssistantProduct),
    suggestions: suggestionsFor(`More in ${top.category}`, "Anything cheaper?", "What's in my cart"),
    actions: [actionsLink("Browse everything", "/products")],
    handoff: null,
    intent,
    source: "rules",
  };
}

/**
 * Model-assisted answer. The deterministic engine always runs first: it decides the intent,
 * the products and the guard rails. The model may then rephrase, and only if every fact it
 * states is one the engine already had. Anything else — no key, timeout, rejected draft —
 * returns the rules answer untouched.
 */
export async function answerAssistantSmart(input: AssistantInput): Promise<AssistantReply> {
  const base = answerAssistant(input);
  if (!intentIsModelEligible(base.intent)) return base;

  const reply = await composeModelReply({
    message: (input.message ?? "").trim(),
    history: input.history,
    products: base.products.length > 0 ? base.products : catalogueForModel(),
  });
  if (!reply) return base;
  return { ...base, reply, source: "model" };
}

export { isModelConfigured } from "./assistant-model";
