import { db } from "./db";
import { getCartLines, getCategories, getOrderByNumber, getSettings, listProducts } from "./queries";
import type { CartLine, Product } from "./types";
import { catalogueForModel, composeModelReply, intentIsModelEligible } from "./assistant-model";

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
const ORDER_NUMBER = /\bNW-?\d{4,6}\b/i;

export function detectIntent(message: string): Intent {
  const text = message.toLowerCase().trim();
  const words = text.split(/\s+/).filter(Boolean).length;

  if (GREETING.test(text) && words <= 4) return "greeting";
  if (THANKS.test(text) && words <= 6) return "thanks";
  if (IDENTITY.test(text)) return "identity";
  if (HUMAN.test(text)) return "human";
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
 * Largest price the shopper named, in cents. Only explicit ceiling phrasings count, so
 * "under $100" or "$30 max" register but a bare "$100" mention does not.
 */
export function parseBudgetCents(message: string): number | null {
  const text = message.toLowerCase();
  const amount = "(\\d+(?:\\.\\d{1,2})?)";
  const patterns = [
    new RegExp(`(?:under|below|less than|cheaper than|up to|within|no more than|budget of|max(?:imum)?(?: of)?)\\s*\\$?\\s*${amount}`),
    new RegExp(`\\$\\s*${amount}\\s*(?:or less|or under|max|maximum|budget)`),
    new RegExp(`${amount}\\s*dollars?\\s*(?:or less|max|maximum|budget)`),
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) {
      const value = Number.parseFloat(match[1]);
      if (Number.isFinite(value) && value > 0) return Math.round(value * 100);
    }
  }
  return null;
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

/** Relevance score for one product, 0 when nothing about the query touches it. */
export function scoreProduct(product: Product, keywords: string[], category: string | null): number {
  return matchProduct(product, keywords, category).score;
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

function stockSentence(product: Product): string {
  if (product.inventory <= 0) return " It's out of stock right now.";
  if (product.inventory < 10) return ` Only ${product.inventory} left in stock.`;
  return "";
}

function pricePhrase(product: Product): string {
  const sale = product.compareAt != null && product.compareAt > product.price;
  return sale ? `${dollars(product.price)} (down from ${dollars(product.compareAt as number)})` : dollars(product.price);
}

function productLine(product: Product): string {
  return `${product.title} at ${dollars(product.price)}`;
}

/* ---------------------------------- data --------------------------------- */

/** Cart lines for a client token, or null when the token is unknown. */
export function cartLinesForToken(token: string | null | undefined): { cartId: number; lines: CartLine[] } | null {
  if (!token) return null;
  const row = db().prepare("SELECT id FROM carts WHERE token = ?").get(token) as { id: number } | undefined;
  if (!row) return null;
  return { cartId: row.id, lines: getCartLines(row.id) };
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
  const stockLine = (product: Product) =>
    product.inventory <= 0 ? "out of stock" : product.inventory < 10 ? `${product.inventory} left` : "in stock";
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
  const maxPrice = parseBudgetCents(message);
  const hint = categoryHint(keywords);

  const products = listProducts();
  const categories = getCategories();
  const settings = getSettings();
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

  if (intent === "greeting") {
    const stockCount = products.filter((product) => product.inventory > 0).length;
    const topPick = bestRated(products.filter((product) => product.inventory > 0), 1)[0];
    const shelves = categoryList(categories);
    const pickLine = topPick
      ? ` If you want a starting point, ${topPick.title} is our best-rated piece at ${dollars(topPick.price)}.`
      : "";
    return empty(
      `Hi, welcome to ${settings.storeName}. I can search the ${stockCount} products we have in stock, check a price or size, explain shipping and returns, or look up an order. We currently carry ${shelves}.${pickLine}`,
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
      `I'm ${settings.storeName}'s shopping assistant. I answer from this store's own catalogue and policies — I can't browse the wider web, and I won't guess at a price or a delivery date I don't have. For anything I can't resolve, ${settings.supportEmail} reaches a person.`,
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
      `US orders usually arrive in 3-5 business days, UK and EU in 4-8, and the rest of the world in 6-12. Standard shipping is free over ${threshold}, otherwise it's a flat $6.95, and you'll get a tracking number by email when the supplier dispatches.`,
      suggestionsFor("Returns policy", "What's in my cart", "Best rated products"),
      { actions: [actionsLink("Read the shipping policy", "/policies/shipping")] },
    );
  }

  if (intent === "returns") {
    return empty(
      `You can return any unused item in its original packaging within 30 days of delivery for a full refund or exchange, though opened personal care and final-sale items are excluded. Email ${settings.supportEmail} with your order number and we'll get a prepaid label to you within one business day.`,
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
    const cart = cartLinesForToken(input.cartToken);
    if (!input.cartToken) {
      return empty(
        "I can't see a cart without a cart token, so add something from a product page and ask me again. I can still help you find products or explain shipping and returns.",
        suggestionsFor("Best rated products", "Anything under $50?", "Shipping details"),
        { actions: [actionsLink("Browse products", "/products")] },
      );
    }
    if (!cart || cart.lines.length === 0) {
      return empty("Your cart is empty right now. Want me to suggest something to start with?", suggestionsFor("Best rated products", "Anything under $50?", "Shipping details"), {
        actions: [actionsLink("Browse products", "/products")],
      });
    }
    const quantity = cart.lines.reduce((sum, line) => sum + line.qty, 0);
    const subtotal = cart.lines.reduce((sum, line) => sum + line.unitPrice * line.qty, 0);
    const shownLines = cart.lines.slice(0, 3).map((line) => {
      const variant = line.variantName ? ` (${line.variantName})` : "";
      return `${line.title}${variant} x${line.qty} (${dollars(line.unitPrice * line.qty)})`;
    });
    const more = cart.lines.length - shownLines.length;
    const itemText = more > 0 ? `${listJoin(shownLines)} and ${count(more, "more line", "more lines")}` : listJoin(shownLines);
    const shipping =
      subtotal >= settings.freeShippingThreshold
        ? "That qualifies for free standard shipping."
        : `Add ${dollars(settings.freeShippingThreshold - subtotal)} more for free standard shipping.`;
    const cartProducts: AssistantProduct[] = [];
    for (const line of cart.lines) {
      const product = products.find((candidate) => candidate.id === line.productId);
      if (product && !cartProducts.some((entry) => entry.id === product.id)) {
        cartProducts.push(toAssistantProduct(product));
      }
    }
    return {
      reply: `Your cart has ${count(quantity, "item", "items")}: ${itemText}. Subtotal is ${dollars(subtotal)}, with ${settings.taxRate}% sales tax added at checkout. ${shipping}`,
      products: cartProducts.slice(0, 3),
      suggestions: suggestionsFor("Best rated products", "Anything under $50?", "Shipping details"),
      actions: [actionsLink("Open my cart", "/cart"), actionsPrompt("Anything cheaper?", "Anything cheaper?")],
      handoff: null,
      intent,
      source: "rules",
    };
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
    const availability =
      product.inventory <= 0
        ? "out of stock right now"
        : product.inventory < 10
          ? `only ${product.inventory} left in stock`
          : `${product.inventory} in stock`;
    return {
      reply: `${product.title}: ${pricePhrase(product)}, ${availability}.`,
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
      const scoped =
        keywords.length > 0 || hint != null
          ? rankProducts(inStock, { keywords, category: hint, maxPriceCents: maxPrice, limit: 20 })
          : inStock;
      const picks = bestRated(scoped.length > 0 ? scoped : inStock, 3);
      if (picks.length === 0) {
        return empty("Nothing is in stock to recommend right now, sorry. Try checking back shortly.", DEFAULT_SUGGESTIONS, {
          actions: [actionsLink("Browse everything", "/products")],
        });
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
      : `${maxPrice != null ? `Here's what fits under ${dollars(maxPrice)}` : "Here's what I found"}: ${listJoin(matches.map(productLine))}.`;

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
