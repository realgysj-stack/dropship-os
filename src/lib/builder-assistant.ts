/**
 * The shop-builder assistant: the helper a merchant talks to while setting up their store.
 *
 * It shares the shop assistant's safety posture but not its facts. In local mode it answers from
 * `merchant-info`, which is the same source the storefront uses, so it can never contradict the
 * product or quote a licence figure the code does not know. In API mode the same facts are put in
 * front of the admin's chosen model, with retrieval over that assistant's knowledge base and the
 * prompt rules from `composeSystemPrompt`.
 *
 * The function never throws and always returns plain text.
 */
import { getMerchantAnswer, merchantFactsBlock, type MerchantTopic } from "./merchant-info";
import { hasAiConfig, resolveAssistantModel } from "./ai/config";
import { searchKnowledge } from "./ai/rag";
import { composeSystemPrompt } from "./ai/prompt";
import { chatComplete, type ChatMessage } from "./ai/client";

export type BuilderTurn = { role: "user" | "assistant"; text: string };

export type BuilderRequest = {
  message: string;
  history?: BuilderTurn[];
};

export type BuilderReply = { reply: string; source: "local" | "model" };

const MAX_MESSAGE_CHARS = 600;
const MAX_HISTORY_TURNS = 6;
const MAX_HISTORY_CHARS = 400;

const TOPIC_HINTS: { topic: MerchantTopic; pattern: RegExp }[] = [
  { topic: "fees", pattern: /\b(fee|fees|cost|costs|price|licence|license|charge|subscription|commission)\b/i },
  { topic: "payouts", pattern: /\b(payout|payouts|paid out|settle|settlement|balance|transfer|withdraw)\b/i },
  { topic: "listings", pattern: /\b(list|listing|listings|product|products|sell|catalogue|catalog|inventory|stock|price my)\b/i },
  { topic: "requirements", pattern: /\b(need|require|requirements|eligib\w*|allowed|qualify|document)\b/i },
  { topic: "open_shop", pattern: /\b(open|start|sign ?up|create|register|launch|begin|setup|set up)\b/i },
];

const BASE_PROMPT = [
  "You are the shop-builder assistant inside Elberto Shops. You help a merchant who is opening and configuring their own store.",
  "Use ONLY the MERCHANT FACTS provided. They are the authoritative description of how this product works.",
  "Never quote or estimate the licence fee amount; say that the Open a shop page shows the current amount. Never promise approval, a launch date, payouts, or features the facts do not describe.",
  "If the facts do not cover the question, say so and give the support email. Prefer concrete steps over encouragement.",
].join(" ");

/** Pick the merchant topic a question is about, or null when nothing matches clearly. */
export function classifyBuilderQuestion(message: string): MerchantTopic | null {
  for (const hint of TOPIC_HINTS) {
    if (hint.pattern.test(message)) return hint.topic;
  }
  return null;
}

/** Deterministic answer used in local mode and as the fallback whenever a model is unavailable. */
export function localBuilderReply(message: string): string {
  const topic = classifyBuilderQuestion(message);
  if (!topic) {
    return "I can walk you through opening a shop, the one-off licence, your listings, how orders are recorded, or what a shop needs before it can sell. Ask about any of those, or email support and a person will reply.";
  }
  const answer = getMerchantAnswer(topic);
  if (!answer) {
    return "I do not have that detail here. Email support and a person will reply.";
  }
  const detail = answer.details[0] ?? "";
  return detail ? `${answer.summary} ${detail}` : answer.summary;
}

function historyMessages(history: BuilderTurn[] | undefined): ChatMessage[] {
  if (!Array.isArray(history)) return [];
  return history
    .filter((turn) => turn && typeof turn.text === "string" && turn.text.trim())
    .slice(-MAX_HISTORY_TURNS)
    .map((turn) => ({
      role: turn.role === "assistant" ? ("assistant" as const) : ("user" as const),
      content: turn.text.trim().slice(0, MAX_HISTORY_CHARS),
    }));
}

/**
 * Answer one builder question. API mode is attempted only when an admin has saved a configuration
 * with mode "api"; every failure falls back to the deterministic answer so the merchant always
 * gets a usable response.
 */
export async function answerBuilderQuestion(request: BuilderRequest): Promise<BuilderReply> {
  const message = (request.message ?? "").trim().slice(0, MAX_MESSAGE_CHARS);
  if (!message) {
    return {
      reply: "Ask me anything about opening your shop, your licence, listings or how orders work.",
      source: "local",
    };
  }

  const local = localBuilderReply(message);
  try {
    if (!hasAiConfig()) return { reply: local, source: "local" };
    const model = resolveAssistantModel("builder");
    if (!model) return { reply: local, source: "local" };

    const knowledge = model.ragEnabled ? searchKnowledge(message, "builder", model.ragTopK) : [];
    const system = composeSystemPrompt({
      role: "builder",
      base: BASE_PROMPT,
      extra: model.systemPrompt,
      rules: model.rules,
      context: knowledge.map((entry) => ({ title: entry.title, body: entry.body })),
    });

    const result = await chatComplete({
      protocol: model.protocol,
      baseUrl: model.baseUrl,
      apiKey: model.apiKey,
      model: model.model,
      temperature: model.temperature,
      maxTokens: model.maxTokens,
      system: `${system}\n\nMERCHANT FACTS:\n${merchantFactsBlock()}`,
      messages: [...historyMessages(request.history), { role: "user", content: message }],
    });
    if (!result.ok) return { reply: local, source: "local" };

    // A money figure the facts do not contain is the one thing the builder must never say, because
    // the licence amount is configuration. Reject the draft rather than risk a wrong number.
    // Catch every way a model writes an amount: decimal, symbol-prefixed, ISO code before or
    // after the number, and worded currencies ("49 dollars").
    if (
      /\d[\d,]*\.\d{2}|[$£€]\s?\d|\b\d+\s?(?:usd|gbp|eur|dollars?|pounds?|euros?)\b|\b(?:usd|gbp|eur)\s?\d|\b(?:dollars?|pounds?|euros?)\b/i.test(
        result.text,
      )
    ) {
      return { reply: local, source: "local" };
    }
    return { reply: result.text, source: "model" };
  } catch {
    return { reply: local, source: "local" };
  }
}
