/**
 * Probabilistic dialogue state.
 *
 * Decides what the shopper is doing (intent classification over a proper
 * distribution), resolves references across turns (ordinals, pronouns,
 * comparatives) and knows when to ask instead of guess.
 *
 * Leaf module: standard library only, no imports from the assistant stack, no
 * network, no `Math.random`, no `Date`. Identical input always produces
 * identical output.
 */

export type IntentName =
  | "greet"
  | "thanks"
  | "capability"
  | "smalltalk"
  | "repair"
  | "product_search"
  | "product_detail"
  | "compare"
  | "recommend"
  | "cart_view"
  | "cart_add"
  | "cart_update"
  | "cart_remove"
  | "discount"
  | "policy"
  | "order"
  | "merchant"
  | "human"
  | "complaint"
  | "unknown";

/** Canonical intent order. Also the deterministic argmax tie-break order. */
const INTENTS: readonly IntentName[] = [
  "greet",
  "thanks",
  "capability",
  "smalltalk",
  "repair",
  "product_search",
  "product_detail",
  "compare",
  "recommend",
  "cart_view",
  "cart_add",
  "cart_update",
  "cart_remove",
  "discount",
  "policy",
  "order",
  "merchant",
  "human",
  "complaint",
  "unknown",
];

/** Number of intents, K. */
const K = INTENTS.length;

const INTENT_SET = new Set<string>(INTENTS);

export type Evidence = { intent: IntentName; weight: number; source: string };

/** Per-intent log-odds. Read as a distribution through `softmax(belief)`. */
export type Belief = Record<IntentName, number>;

export type Classification = {
  intent: IntentName;
  confidence: number;
  entropy: number;
  margin: number;
  belief: Belief;
};

/* -------------------------------------------------------------------------- */
/* Beliefs                                                                    */
/* -------------------------------------------------------------------------- */

/** Uniform belief: every log-odds is 0, so the softmax is uniform. */
export function uniformBelief(): Belief {
  const belief = {} as Belief;
  for (const intent of INTENTS) belief[intent] = 0;
  return belief;
}

function readLogits(prior: Belief | undefined): Belief {
  const logits = {} as Belief;
  for (const intent of INTENTS) {
    const value = prior ? Number(prior[intent]) : 0;
    logits[intent] = Number.isFinite(value) ? value : 0;
  }
  return logits;
}

/**
 * Log-odds Bayesian update.
 *
 * For each evidence item of weight `w` on intent `i`, `i` gains `w` and every
 * other intent gains `-w / (K - 1)`. The K changes sum to exactly zero, so the
 * evidence redistributes belief instead of inflating it: the posterior stays a
 * proper distribution. Items are applied independently, so the result is the
 * same regardless of evidence order.
 *
 * `temperature` (> 0, default 1) scales the resulting log-odds by `1 / T`,
 * which is exactly softmax with temperature `T` on the unscaled logits.
 */
export function updateBelief(prior: Belief, evidence: Evidence[], temperature = 1): Belief {
  const logits = readLogits(prior);

  for (const item of evidence) {
    if (!item || !INTENT_SET.has(item.intent)) continue;
    const weight = Number(item.weight);
    if (!Number.isFinite(weight) || weight === 0) continue;

    logits[item.intent] += weight;
    const spread = weight / (K - 1);
    for (const other of INTENTS) {
      if (other !== item.intent) logits[other] -= spread;
    }
  }

  const t = Number.isFinite(temperature) && temperature > 0 ? temperature : 1;
  if (t !== 1) {
    for (const intent of INTENTS) logits[intent] /= t;
  }

  return logits;
}

/** Softmax over the log-odds, max-subtracted for numerical stability. */
function posterior(belief: Belief): number[] {
  const logits = INTENTS.map((intent) => {
    const value = Number(belief[intent]);
    return Number.isFinite(value) ? value : 0;
  });
  let max = -Infinity;
  for (const value of logits) if (value > max) max = value;
  if (!Number.isFinite(max)) max = 0;

  const exps = logits.map((value) => Math.exp(value - max));
  let total = 0;
  for (const value of exps) total += value;
  if (!(total > 0) || !Number.isFinite(total)) {
    return exps.map(() => 1 / K);
  }
  return exps.map((value) => value / total);
}

/** Shannon entropy in bits, normalised by log2(K) so it lies in 0..1. */
function normalisedEntropy(probabilities: number[]): number {
  let bits = 0;
  for (const p of probabilities) {
    if (p > 0) bits -= p * (Math.log(p) / Math.log(2));
  }
  const normaliser = Math.log(K) / Math.log(2);
  return normaliser > 0 ? bits / normaliser : 0;
}

function argmaxIndex(probabilities: number[]): number {
  let best = 0;
  for (let i = 1; i < probabilities.length; i += 1) {
    if (probabilities[i] > probabilities[best]) best = i;
  }
  return best;
}

/**
 * Classify a conversation turn.
 *
 * Confidence is the argmax posterior, entropy is the normalised Shannon
 * entropy of the posterior, margin is `p1 - p2` (top two posteriors). Argmax
 * ties resolve to the earliest intent in the canonical order, so the result is
 * deterministic.
 */
export function classify(evidence: Evidence[], prior?: Belief): Classification {
  const belief = updateBelief(prior ?? uniformBelief(), evidence);
  const probabilities = posterior(belief);

  const sorted = probabilities.slice().sort((a, b) => b - a);
  const best = argmaxIndex(probabilities);

  return {
    intent: INTENTS[best],
    confidence: probabilities[best],
    entropy: normalisedEntropy(probabilities),
    margin: (sorted[0] ?? 0) - (sorted[1] ?? 0),
    belief,
  };
}

/** Margin below which the top two readings are too close to call. */
const CLARIFY_MARGIN = 0.08;

/**
 * Whether the assistant should ask instead of acting.
 *
 * Defaults: confidence < 0.45, or normalised entropy > 0.75, or margin < 0.08.
 * All three comparisons are strict, so a value sitting exactly on a threshold
 * does not trigger clarification. A dominant single intent always has high
 * confidence, low entropy and a wide margin, so this never fires for one.
 */
export function shouldClarify(
  c: Classification,
  opts?: { minConfidence?: number; maxEntropy?: number },
): boolean {
  const minConfidence = opts?.minConfidence ?? 0.45;
  const maxEntropy = opts?.maxEntropy ?? 0.75;
  return c.confidence < minConfidence || c.entropy > maxEntropy || c.margin < CLARIFY_MARGIN;
}

/* -------------------------------------------------------------------------- */
/* Salience                                                                   */
/* -------------------------------------------------------------------------- */

export type Salience = { id: number; lastTurn: number; mentions: number };

/** Number of turns after which a mention counts for half as much. */
const SALIENCE_HALF_LIFE = 2;

/**
 * Exponentially decayed mention strength:
 * `mentions * 0.5 ** ((currentTurn - lastTurn) / halfLife)`.
 */
export function salienceScore(s: Salience, currentTurn: number, halfLife = SALIENCE_HALF_LIFE): number {
  const halo = Number.isFinite(halfLife) && halfLife > 0 ? halfLife : SALIENCE_HALF_LIFE;
  const age = currentTurn - s.lastTurn;
  const strength = Number.isFinite(s.mentions) ? s.mentions : 0;
  return strength * Math.pow(0.5, age / halo);
}

/**
 * Rank ids by salience, most salient first. Ties break by most recent turn,
 * then by lowest id, so the ordering is total and stable (never depends on
 * input array order).
 */
export function rankBySalience(items: Salience[], currentTurn: number): number[] {
  const scored = items.map((item) => ({
    id: item.id,
    lastTurn: item.lastTurn,
    score: salienceScore(item, currentTurn),
  }));

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.lastTurn !== a.lastTurn) return b.lastTurn - a.lastTurn;
    return a.id - b.id;
  });

  return scored.map((item) => item.id);
}

/* -------------------------------------------------------------------------- */
/* Reference resolution                                                       */
/* -------------------------------------------------------------------------- */

export type ComparativeAttribute = "cheaper" | "pricier" | "better" | "lighter";

export type Reference =
  | { kind: "ordinal"; position: number; ids: number[] }
  | { kind: "pronoun"; ids: number[] }
  | { kind: "comparative"; attribute: ComparativeAttribute; ids: number[] }
  | { kind: "none" };

/**
 * Attribute values are supplied by the caller. The module never invents an
 * attribute: it only compares numbers it is handed.
 */
export type AttributeAccessor = (id: number, attribute: ComparativeAttribute) => number | undefined;

export type ReferenceContext = {
  turn: number;
  shown: Salience[];
  mentioned: Salience[];
  cartIds: number[];
  attributes?: AttributeAccessor;
};

const ORDINAL_WORDS: Record<string, number> = {
  first: 1,
  "1st": 1,
  second: 2,
  "2nd": 2,
  third: 3,
  "3rd": 3,
  fourth: 4,
  "4th": 4,
  fifth: 5,
  "5th": 5,
  sixth: 6,
  "6th": 6,
  seventh: 7,
  "7th": 7,
  eighth: 8,
  "8th": 8,
  ninth: 9,
  "9th": 9,
  tenth: 10,
  "10th": 10,
};

const ORDINAL_PATTERN =
  /\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|[1-9]0?th|[12]nd|[13]rd|last)\b/i;

const COMPARATIVES: Array<{ pattern: RegExp; attribute: ComparativeAttribute }> = [
  { pattern: /\bcheaper\b|\bcheapest\b|\bless expensive\b/i, attribute: "cheaper" },
  { pattern: /\bpricier\b|\bpricey\b|\bmore expensive\b|\bmost expensive\b/i, attribute: "pricier" },
  { pattern: /\bbetter\b|\bbest rated\b|\bhighest rated\b|\bhigher rated\b/i, attribute: "better" },
  { pattern: /\blighter\b|\blightest\b/i, attribute: "lighter" },
];

const PRONOUN_PATTERN = /\b(it|that|this|that one|this one)\b/i;

/** Comparative attributes where a larger value wins; the rest prefer smaller. */
const PREFER_HIGH: Record<ComparativeAttribute, boolean> = {
  cheaper: false,
  pricier: true,
  better: true,
  lighter: false,
};

function ordinalPosition(utterance: string, shownCount: number): number | null {
  const match = ORDINAL_PATTERN.exec(utterance);
  if (!match) return null;
  const token = match[1].toLowerCase();
  if (token === "last") return shownCount > 0 ? shownCount : null;
  const position = ORDINAL_WORDS[token];
  return position === undefined ? null : position;
}

/**
 * Resolve a reference in an utterance against the conversation state.
 *
 * - Ordinals ("first", "second", "third", "last", "1st", "2nd") index the
 *   shown list in display order (1-based). An out-of-range position, or an
 *   empty shown list, resolves to `none` — a position is never invented.
 * - Comparatives ("the cheaper one", "the better rated", "the pricier")
 *   select among the shown ids using the caller's attribute accessor. Without
 *   usable attribute values they resolve to `none`; the module does not
 *   fabricate attributes. `ids` is the candidate list, best first.
 * - Pronouns ("it", "that", "that one", "this") take the top-salience item
 *   across shown and mentioned items.
 *
 * `ids` carries the resolved id(s): one entry for ordinals and pronouns, the
 * ranked candidate list for comparatives. When nothing resolves, the result is
 * `{ kind: "none" }` rather than a guess.
 */
export function resolveReference(
  utterance: string,
  ctx: {
    turn: number;
    shown: Salience[];
    mentioned: Salience[];
    cartIds: number[];
    attributes?: AttributeAccessor;
  },
): Reference {
  const text = typeof utterance === "string" ? utterance : "";
  const shown = Array.isArray(ctx?.shown) ? ctx.shown : [];

  const position = ordinalPosition(text, shown.length);
  if (position !== null) {
    if (position < 1 || position > shown.length) return { kind: "none" };
    return { kind: "ordinal", position, ids: [shown[position - 1].id] };
  }

  for (const comparative of COMPARATIVES) {
    if (!comparative.pattern.test(text)) continue;
    const { attribute } = comparative;
    const accessor = ctx?.attributes;
    if (shown.length === 0 || typeof accessor !== "function") return { kind: "none" };

    const rated: Array<{ id: number; value: number; order: number }> = [];
    shown.forEach((item, order) => {
      const raw = accessor(item.id, attribute);
      if (typeof raw === "number" && Number.isFinite(raw)) {
        rated.push({ id: item.id, value: raw, order });
      }
    });
    if (rated.length === 0) return { kind: "none" };

    const preferHigh = PREFER_HIGH[attribute];
    rated.sort((a, b) => {
      if (a.value !== b.value) return preferHigh ? b.value - a.value : a.value - b.value;
      return a.order - b.order;
    });

    return { kind: "comparative", attribute, ids: rated.map((entry) => entry.id) };
  }

  if (PRONOUN_PATTERN.test(text)) {
    // Merge shown and mentioned by id, keeping the stronger entry, so decay
    // decides between "what I just showed you" and "what we discussed".
    const pool = new Map<number, Salience>();
    for (const item of [...(ctx?.mentioned ?? []), ...shown]) {
      if (!item || typeof item.id !== "number") continue;
      const existing = pool.get(item.id);
      if (!existing || salienceScore(item, ctx.turn) > salienceScore(existing, ctx.turn)) {
        pool.set(item.id, item);
      }
    }
    const ranked = rankBySalience([...pool.values()], ctx.turn);
    if (ranked.length === 0) return { kind: "none" };
    return { kind: "pronoun", ids: [ranked[0]] };
  }

  return { kind: "none" };
}

/* -------------------------------------------------------------------------- */
/* Constraints                                                                */
/* -------------------------------------------------------------------------- */

/**
 * Constraint vocabulary. Deliberately small; anything else is ignored.
 *
 * - `budget`: number, a price ceiling in the store's currency units.
 * - `category`: string, the category word the shopper named explicitly.
 * - `recipient`: string, who the item is for ("my sister", "a friend").
 * - `interest`: string, a stated interest/preference ("running").
 * - `excludeIds`: number[], product ids the shopper ruled out.
 *
 * Only explicit statements are extracted. A constraint is never inferred, and
 * a previous constraint is never dropped for not being repeated.
 */
const BUDGET_PATTERNS: RegExp[] = [
  /\b(?:under|below|less than|cheaper than|max|maximum|up to|at most)\s*[$£€]?\s*(\d+(?:[.,]\d+)?)/i,
  /\bbudget(?:\s*(?:is|of|:))?\s*[$£€]?\s*(\d+(?:[.,]\d+)?)/i,
  /[$£€]\s*(\d+(?:[.,]\d+)?)/,
];

const CATEGORY_PATTERNS: RegExp[] = [
  /\bcategory\s*(?:is|:)?\s*([a-z][a-z-]*)/i,
  /\bin\s+(?:the\s+)?([a-z][a-z-]*)\s+category\b/i,
];

const RECIPIENT_PATTERN = /\bfor\s+(my|a|an|his|her|their|our|your)\s+([a-z][a-z-]*)/i;

const INTEREST_PATTERN = /\b(?:interested in|into|i like|i love)\s+([a-z][a-z ,-]{0,40})/i;

const EXCLUDE_PATTERN = /\b(?:exclude|excluding|without|other than|not)\s+((?:#?\d+[\s,]*(?:and\s+)?)+)/i;

function parseNumber(raw: string): number | undefined {
  const value = Number(raw.replace(",", "."));
  return Number.isFinite(value) ? value : undefined;
}

function parseExplicitConstraints(utterance: string): Record<string, unknown> {
  const found: Record<string, unknown> = {};
  const text = utterance.trim();
  if (!text) return found;

  for (const pattern of BUDGET_PATTERNS) {
    const match = pattern.exec(text);
    if (!match) continue;
    const value = parseNumber(match[1]);
    if (value !== undefined) found.budget = value;
    break;
  }

  for (const pattern of CATEGORY_PATTERNS) {
    const match = pattern.exec(text);
    if (!match) continue;
    found.category = match[1].toLowerCase();
    break;
  }

  const recipient = RECIPIENT_PATTERN.exec(text);
  if (recipient) found.recipient = `${recipient[1].toLowerCase()} ${recipient[2].toLowerCase()}`;

  const interest = INTEREST_PATTERN.exec(text);
  if (interest) {
    const value = interest[1]
      .replace(/\b(?:and|but|under|below|cheaper than|for|please)\b.*$/i, "")
      .trim()
      .replace(/[,\s]+$/, "");
    if (value) found.interest = value;
  }

  const exclude = EXCLUDE_PATTERN.exec(text);
  if (exclude) {
    const ids = (exclude[1].match(/\d+/g) ?? [])
      .map((raw) => Number(raw))
      .filter((id) => Number.isInteger(id) && id >= 0);
    if (ids.length > 0) found.excludeIds = ids;
  }

  return found;
}

/**
 * Merge explicit new constraints into the previous map.
 *
 * Previous constraints survive unless the shopper explicitly restates them
 * with a new value; `excludeIds` accumulates (union, previous order first).
 * Keys outside the documented vocabulary are ignored.
 */
export function propagateConstraints(
  previous: Record<string, unknown>,
  utterance: string,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...(previous ?? {}) };
  const found = parseExplicitConstraints(typeof utterance === "string" ? utterance : "");

  for (const [key, value] of Object.entries(found)) {
    if (key === "excludeIds") {
      const priorIds = Array.isArray(merged.excludeIds)
        ? (merged.excludeIds as unknown[]).filter((id): id is number => typeof id === "number")
        : [];
      const additions = (value as number[]).filter((id) => !priorIds.includes(id));
      merged.excludeIds = [...priorIds, ...additions];
      continue;
    }
    merged[key] = value;
  }

  return merged;
}
