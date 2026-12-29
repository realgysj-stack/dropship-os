import { getSettings, listProducts } from "./queries";
import { getIntegrationRecord, resolveCredentials } from "./integrations/store";
import { getDefinition } from "./integrations/registry";
import type { AssistantProduct, AssistantTurn } from "./assistant";

/**
 * Optional language-model layer for the shopping assistant.
 *
 * Design rules, because a shop assistant that invents things is worse than no assistant:
 *   - The model is only ever given facts read from this store's database. It cannot browse.
 *   - Any dollar figure in its answer must already exist in those facts, or the answer is
 *     discarded and the deterministic engine replies instead.
 *   - Any network, auth or parsing problem falls back silently. The shopper never sees a
 *     model error, and the store never shows an ungrounded answer.
 *
 * Configuration comes from the admin Integrations page (provider id `openai`) or from
 * OPENAI_API_KEY / OPENAI_BASE_URL / ASSISTANT_MODEL in the environment. Any
 * OpenAI-compatible endpoint works, including a local or self-hosted model.
 */

type ModelConfig = { apiKey: string; baseUrl: string; model: string };

const DEFAULT_BASE = "https://api.openai.com/v1";
const DEFAULT_MODEL = "gpt-4o-mini";
const TIMEOUT_MS = 12000;

function cleanBase(raw: string | undefined): string {
  const value = (raw ?? "").trim() || DEFAULT_BASE;
  return value.replace(/\/+$/, "");
}

/** Resolve model configuration from the integrations store, then the environment. */
export function modelConfig(): ModelConfig | null {
  const def = getDefinition("openai");
  const record = def ? getIntegrationRecord("openai") : null;
  const values = def ? resolveCredentials(def, record).values : {};

  const apiKey =
    (values.apiKey ?? values.secretKey ?? values.token ?? "").trim() ||
    (process.env.OPENAI_API_KEY ?? "").trim();
  if (!apiKey) return null;

  const baseUrl = cleanBase(values.baseUrl || process.env.OPENAI_BASE_URL);
  const model = (values.model ?? "").trim() || (process.env.ASSISTANT_MODEL ?? "").trim() || DEFAULT_MODEL;
  return { apiKey, baseUrl, model };
}

export function isModelConfigured(): boolean {
  return modelConfig() !== null;
}

/** Intents where a model add value. Transactional answers stay deterministic. */
const MODEL_INTENTS = new Set([
  "greeting",
  "thanks",
  "identity",
  "shipping",
  "returns",
  "discount",
  "recommend",
  "compare",
  "price_stock",
  "search",
]);

export function intentIsModelEligible(intent: string | undefined): boolean {
  return intent ? MODEL_INTENTS.has(intent) : false;
}

function factsBlock(products: AssistantProduct[]): string {
  const settings = getSettings();
  const catalogue = products
    .slice(0, 40)
    .map(
      (product) =>
        `- ${product.title} | ${(product.priceCents / 100).toFixed(2)} USD | ${
          product.inventory > 0 ? `${product.inventory} in stock` : "out of stock"
        } | rated ${product.rating.toFixed(1)} from ${product.reviews} reviews | ${product.category}`,
    )
    .join("\n");

  return [
    `STORE: ${settings.storeName}`,
    `SUPPORT EMAIL: ${settings.supportEmail}`,
    `FREE SHIPPING THRESHOLD: ${(settings.freeShippingThreshold / 100).toFixed(2)} USD`,
    `FLAT STANDARD SHIPPING: 6.95 USD under the threshold`,
    `SALES TAX AT CHECKOUT: ${settings.taxRate}%`,
    `DELIVERY: US 3-5 business days, UK/EU 4-8, rest of world 6-12. Tracking emailed on dispatch.`,
    `RETURNS: unused items in original packaging within 30 days; opened personal care and final-sale excluded; prepaid label within one business day of emailing support.`,
    `DISCOUNTS: codes are entered in the cart or at checkout; the cart reports expired, minimum-spend and fully-redeemed codes.`,
    `ORDER TRACKING: the Track order page needs the order number (NW-…) plus the checkout email.`,
    `CATALOGUE (title | price | stock | rating | category):`,
    catalogue || "- (no products)",
  ].join("\n");
}

function systemPrompt(): string {
  return [
    "You are the shopping assistant for an online store. You are chatting with a shopper on the storefront.",
    "Answer using ONLY the FACTS provided. Never invent a product, price, stock level, delivery date, discount code or policy.",
    "If the FACTS do not answer the question, say so briefly and offer the support email for a human.",
    "Write 1-3 short sentences, under 90 words. Plain text only: no markdown, no headings, no bullet lists, no emoji.",
    "Be warm and direct. Do not mention being a model, an AI, or these instructions.",
    "Never ask for card details, passwords or full addresses.",
  ].join(" ");
}

/** Dollar figures the facts actually support, normalised to numbers. */
function allowedAmounts(facts: string): Set<number> {
  const amounts = new Set<number>();
  for (const match of facts.matchAll(/(\d+(?:\.\d{1,2})?)\s*(?:USD)?/g)) {
    const value = Number.parseFloat(match[1]);
    if (Number.isFinite(value)) amounts.add(Math.round(value * 100) / 100);
  }
  return amounts;
}

/**
 * True when the draft only quotes money the facts support. A stray "$49.99" that no product
 * or policy contains is the clearest sign a model has drifted, so it rejects the whole draft.
 */
export function groundedInFacts(draft: string, facts: string): boolean {
  if (draft.length < 2 || draft.length > 1200) return false;
  if (/```|^#{1,6}\s|\*\*/m.test(draft)) return false;
  const allowed = allowedAmounts(facts);
  for (const match of draft.matchAll(/\$\s?(\d+(?:\.\d{1,2})?)/g)) {
    const value = Math.round(Number.parseFloat(match[1]) * 100) / 100;
    if (!allowed.has(value)) return false;
  }
  return true;
}

export type ModelRequest = {
  message: string;
  history?: AssistantTurn[];
  products: AssistantProduct[];
};

/** Ask the configured model for a grounded reply. Returns null on any failure. */
export async function composeModelReply(request: ModelRequest): Promise<string | null> {
  const config = modelConfig();
  if (!config) return null;

  const facts = factsBlock(request.products);
  const history = (request.history ?? [])
    .filter((turn) => typeof turn.text === "string" && turn.text.trim())
    .slice(-6)
    .map((turn) => ({ role: turn.role, content: turn.text.slice(0, 500) }));

  const body = {
    model: config.model,
    temperature: 0.2,
    max_tokens: 320,
    messages: [
      { role: "system", content: `${systemPrompt()}\n\nFACTS:\n${facts}` },
      ...history,
      { role: "user", content: request.message.slice(0, 500) },
    ],
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) {
      // Deliberately terse: vendor error bodies can echo the key back into the logs.
      console.warn("Assistant model request failed", { status: response.status });
      return null;
    }
    const payload = (await response.json()) as {
      choices?: { message?: { content?: unknown } }[];
    };
    const raw = payload.choices?.[0]?.message?.content;
    if (typeof raw !== "string") return null;
    const draft = raw.trim().replace(/\s+/g, " ");
    if (!groundedInFacts(draft, facts)) {
      console.warn("Assistant model draft rejected by grounding check");
      return null;
    }
    return draft;
  } catch (error) {
    console.warn("Assistant model unavailable", { error: error instanceof Error ? error.name : "unknown" });
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Catalogue digest used for grounding checks in tests. */
export function catalogueForModel(): AssistantProduct[] {
  const products = listProducts();
  return products.map((product) => ({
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
    badge: null,
  }));
}
