import { db } from "./db";
import {
  getCartLines,
  getCategories,
  getOrderByNumber,
  getProductBySlug,
  getSettings,
} from "./queries";
import { getStoreCategories, listStoreProducts, resolveStore } from "./stores";
import { buildCart, cartScopeForToken } from "./api";
import { POLICY_FLAT_SHIPPING_CENTS, getPolicy } from "./policies";
import type { Cart, CartLine, Product, Variant } from "./types";
import { catalogueForModel, composeModelReply, intentIsModelEligible } from "./assistant-model";
import { MERCHANT_TOPICS, getMerchantAnswer, type MerchantTopic } from "./merchant-info";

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
  "be", "been", "best", "box", "budget", "but", "buy", "can", "cheap", "cheaper", "could", "couple",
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

const GREETING = /^(hi|hiya|hello|hey|yo|good (?:morning|afternoon|evening))\b/;
const THANKS = /\b(thanks|thank you|thx|cheers|appreciate it)\b/;
const CART = /\b(cart|basket)\b/;
const ORDER_TRACKING = /\b(track|tracking|tracked|shipment|where(?:'s| is| are)? my (?:order|parcel|package)|order status|my order|order number)\b/;
const RETURNS = /\b(return|returns|returned|refund|refunds|exchange|send it back|money back)\b/;
const SHIPPING = /\b(ship|ships|shipping|delivery|deliver|delivered|dispatch|dispatched|postage|arrive|arrives|arrival)\b/;
const DISCOUNT = /\b(discount|discounts|coupon|coupons|promo|promotion|voucher|code|sale)\b/;
const PRICE_STOCK = /\b(price|priced|cost|costs|how much|in stock|stock|stocked|stock levels|available|availability|inventory|how many)\b/;
const RECOMMEND = /\b(best|top|recommend|recommended|recommendation|popular|favourite|favorite|highest rated|top rated|suggest)\b/;
const COMPARE = /\b(compare|comparison|difference between|versus|vs\.?)\b/;
const HUMAN = /\b(human|real person|live agent|speak to someone|talk to someone|support team|complaint|complain|manager)\b/;
const IDENTITY = /\b(are you (?:a )?(?:bot|robot|human|ai|real)|who are you|what are you)\b/;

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

  if (GREETING.test(text) && words <= 4) return "greeting";
  if (THANKS.test(text) && words <= 6) return "thanks";
  if (IDENTITY.test(text)) return "identity";
  if (COMPLAINT.test(text)) return "complaint";
  if (HUMAN.test(text)) return "human";
  // Merchant hosting is tested before the shopping intents: "how much does it cost to sell
  // here" contains "cost" but is not a price question. A message that talks about a cart is a
  // shopper's turn, so it is never read as a merchant one.
  if (MERCHANT.test(text) && !CART.test(text)) return "merchant";
  if (ORDER_NUMBER.test(message) || (words <= 12 && /\border\b/.test(text) && /[\w.+-]+@[\w-]+\.[\w.-]+/.test(message)))
    return "order_lookup";
  if (CART.test(text)) return "cart";
  if (ORDER_TRACKING.test(text)) return "order_tracking";
  if (RETURNS.test(text)) return "returns";
  if (SHIPPING.test(text)) return "shipping";
  if (DISCOUNT.test(text)) return "discount";
  if (PRICE_STOCK.test(text)) return "price_stock";
  if (COMPARE.test(text) && words <= 24) return "compare";
  if (RECOMMEND.test(text)) return "recommend";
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
  const amount = `(?<amount>\\d+(?:\\.\\d{1,2})?|(?:${WORD_NUMBER_PATTERN}))`;
  const currency = "(?<currency>[$\u00a3\u20ac])?";
  const patterns = [
    // "under 40 pounds", "budget of $20", "budget 50", "max 30"
    new RegExp(
      `\\b(?:under|below|less than|cheaper than|up to|within|no more than|budget(?:\\s*of)?|max(?:imum)?)\\b\\s*${currency}\\s*${amount}`,
    ),
    // "$30 max", "40 euros or less"
    new RegExp(`${currency}\\s*${amount}\\s*(?:or less|or under|max(?:imum)?|budget)`),
    // "45 dollars", "fifty pounds", "around forty euros"
    new RegExp(`${amount}\\s*(?<unit>dollars?|pounds?|euros?)`),
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match?.groups) continue;
    const raw = match.groups.amount ?? "";
    const value = /^\d/.test(raw) ? Number.parseFloat(raw) : wordNumberOf(raw);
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

type Match = { score: number; matched: number; strong: boolean };

/**
 * Relevance for one product. `strong` means a title, tag, category or category-hint hit, which is
 * what separates a real match from a stray word buried in marketing copy.
 */
function matchProduct(product: Product, keywords: string[], category: string | null): Match {
  const hay = haystack(product);
  let score = 0;
  let matched = 0;
  let strong = false;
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
    score += 3;
    strong = true;
  }
  return { score, matched, strong };
}

export type RankOptions = {
  keywords?: string[];
  category?: string | null;
  maxPriceCents?: number | null;
  limit?: number;
};

/**
 * Rank the catalogue for a query. With no keywords or category the catalogue is simply ordered
 * by popularity, which is what a browse-style ask ("something for the kitchen" with no hits) wants.
 */
export function rankProducts(products: Product[], options: RankOptions = {}): Product[] {
  const keywords = options.keywords ?? [];
  const category = options.category ?? null;
  const narrow = keywords.length > 0 || category != null;

  const scored = products
    .map((product) => ({ product, ...matchProduct(product, keywords, category) }))
    // One word from a long description is noise: demand a strong hit or two words in agreement.
    .filter((entry) => (narrow ? entry.score >= 2 && (entry.strong || entry.matched >= 2) : true))
    .filter((entry) => (options.maxPriceCents == null ? true : entry.product.price <= options.maxPriceCents));

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const stockDelta = Number(b.product.inventory > 0) - Number(a.product.inventory > 0);
    if (stockDelta !== 0) return stockDelta;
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

const CHEAPER = /^(?:anything )?(?:cheaper|more affordable|less expensive|lower budget)|something cheaper|cheaper option/;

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
const ORDINAL = /\b(first|second|third|1st|2nd|3rd)\b/;

function ordinalIndex(message: string): number | null {
  const match = message.toLowerCase().match(ORDINAL);
  if (!match) return null;
  const word = match[1];
  if (word === "first" || word === "1st") return 0;
  if (word === "second" || word === "2nd") return 1;
  return 2;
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

    // The products shown immediately after that question, when the transcript still has them.
    const reply = history[index + 1];
    let shown: Product[] = [];
    if (reply && reply.role === "assistant") {
      for (const product of products) {
        if (reply.text.toLowerCase().includes(product.title.toLowerCase())) shown.push(product);
      }
    }
    return { keywords, category, maxPriceCents: maxPrice, shown };
  }
  return null;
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
  const message = (input.message ?? "").trim();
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
  const context = buildContext(input.history, products);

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
  // so the reply can never promise a signup flow, fee, payout or timeline the product lacks.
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
          "Self-serve onboarding isn't available, so I can't send you a sign-up link.",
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

  if (intent === "greeting") {
    const stockCount = products.filter((product) => product.inventory > 0).length;
    const topPick = bestRated(products.filter((product) => product.inventory > 0), 1)[0];
    const shelves = categoryList(categories);
    const pickLine = topPick
      ? ` If you want a starting point, ${topPick.title} is our best-rated piece at ${dollars(topPick.price)}.`
      : "";
    return empty(
      `Hi, welcome to ${storeName}. I can search the ${stockCount} products we have in stock, check a price or size, explain shipping and returns, or look up an order. We currently carry ${shelves}.${pickLine}`,
      suggestionsFor("Best rated products", "What ships free?", "Track my order"),
      {
        actions: [actionsPrompt("Find a gift", "Help me find a gift"), actionsLink("Browse everything", "/products")],
      },
    );
  }

  if (intent === "thanks") {
    return empty("Happy to help. Anything else you'd like to look at?", DEFAULT_SUGGESTIONS, {
      actions: [actionsLink("Keep shopping", "/products")],
    });
  }

  if (intent === "identity") {
    return empty(
      `I'm ${storeName}'s shopping assistant. I answer from this store's own catalogue and policies — I can't browse the wider web, and I won't guess at a price or a delivery date I don't have. For anything I can't resolve, ${settings.supportEmail} reaches a person.`,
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

  if (intent === "returns") {
    return empty(
      `${policyParagraph("returns", ["The window", "Exceptions", "How to start"])} You can reach us at ${settings.supportEmail}.`,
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
    if (!order) {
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

  if (intent === "price_stock") {
    const matches = rankProducts(products, { keywords, category: hint, maxPriceCents: maxPrice, limit: 1 });
    if (matches.length === 0) {
      const label = keywords.length > 0 ? keywords.join(" ") : "that";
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

  // "Which is cheaper?" right after two products were shown compares those two,
  // rather than falling back to a fresh catalogue search.
  if (CHEAPER_COMPARE.test(message.toLowerCase()) && context && context.shown.length >= 2) {
    return compareAnswer(context.shown[0], context.shown[1], intent);
  }

  // A bare "yes", "no" or "I don't like those" is a conversational turn, not a product word.
  // Without pending-question state the honest answer acknowledges it and asks one clarifying
  // question; quoting the token back as a missing SKU is nonsense.
  const bare = lower.replace(/[\u2019]/g, "'").replace(/[^a-z' ]/g, " ").replace(/\s+/g, " ").trim();
  if (BARE_AFFIRMATION.test(bare) || BARE_NEGATION.test(bare)) {
    return empty(
      `Understood. I can search the catalogue, check a price or stock, explain shipping and returns, or look up an order. What would you like me to look for?`,
      DEFAULT_SUGGESTIONS,
      { actions: [actionsLink("Browse everything", "/products")] },
    );
  }

  /* ------------------------- conversational follow-ups ------------------------ */

  const ordinal = ordinalIndex(message);
  if (ordinal !== null && context) {
    const ranked = rankProducts(products, {
      keywords: context.keywords,
      category: context.category,
      maxPriceCents: context.maxPriceCents,
      limit: 3,
    });
    const pick = ranked[ordinal] ?? ranked[0];
    if (pick) {
      return {
        reply: `${pick.title} is ${pricePhrase(pick)}, rated ${pick.rating.toFixed(1)} from ${pick.reviews.toLocaleString("en-US")} reviews.${stockSentence(pick)}`,
        products: [toAssistantProduct(pick)],
        suggestions: suggestionsFor("Show similar products", "Anything cheaper?", "Shipping details"),
        actions: [actionsLink(`View ${pick.title}`, `/products/${pick.slug}`)],
        handoff: null,
        intent,
        source: "rules",
      };
    }
  }

  if ((CHEAPER.test(message.toLowerCase()) || MORE_LIKE.test(message.toLowerCase())) && context) {
    const cheaper = CHEAPER.test(message.toLowerCase());
    const ceiling = cheaper ? context.maxPriceCents : null;
    const ranked = rankProducts(products, {
      keywords: context.keywords,
      category: context.category,
      maxPriceCents: ceiling,
      limit: 12,
    });
    const reference = context.shown.length > 0 ? Math.min(...context.shown.map((product) => product.price)) : null;
    const pool = cheaper && reference != null ? ranked.filter((product) => product.price < reference) : ranked;
    const picks = (pool.length > 0 ? pool : ranked).slice(0, 3);
    if (picks.length > 0) {
      const label = context.keywords.length > 0 ? context.keywords.join(" ") : "that";
      return {
        reply: cheaper
          ? `Here's what costs less than what I showed you for ${label}: ${listJoin(picks.map(productLine))}.`
          : `More ${label} options: ${listJoin(picks.map(productLine))}.`,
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
      const lines = picks.map(
        (product) => `${product.title} at ${dollars(product.price)} (${product.rating.toFixed(1)} from ${product.reviews.toLocaleString("en-US")} reviews)`,
      );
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
      `I can help with product search, prices and stock, shipping, returns, discounts or order tracking. Try a category like ${categories[0]?.name ?? "Audio"}, or tell me your budget.`,
      DEFAULT_SUGGESTIONS,
      { actions: [actionsLink("Browse everything", "/products")] },
    );
  }

  // Product search.
  const matches = rankProducts(products, { keywords, category: hint, maxPriceCents: maxPrice, limit: 3 });
  if (matches.length === 0) {
    // Never quote a conversational token back as a missing SKU: a message that only talks about
    // the conversation (or is contraction residue like the "re" in "you're") gets an honest
    // capability answer instead of "nothing matches re conversational assistance".
    const contentWords = keywords.filter((word) => !CONTRACTION_RESIDUE.has(word));
    if (contentWords.length > 0 && contentWords.every((word) => META_WORDS.has(stem(word)))) {
      return empty(
        `I'm ${storeName}'s shopping assistant, so I stick to what this catalogue and our policies actually say. I can search products, check a price or stock, explain shipping and returns, or look up an order. What would you like me to look at?`,
        DEFAULT_SUGGESTIONS,
        { actions: [actionsLink("Browse everything", "/products")] },
      );
    }
    const label = keywords.length > 0 ? `"${keywords.join(" ")}"` : "that";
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
  const reply =
    matches.length === 1
      ? `${top.title}: ${pricePhrase(top)}, rated ${top.rating.toFixed(1)} from ${top.reviews.toLocaleString("en-US")} reviews.${stockSentence(top)}`
      : `${maxPrice != null ? `Here's what fits under ${dollars(maxPrice)}` : "Here's what I found"}: ${listJoin(matches.map(productLine))}.${budgetCaveat(budget)}`;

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
