/**
 * Measurement suite for the conversational assistant's mathematical core.
 *
 * This file does not re-test the modules' internal contracts (tests/semantic.test.ts and friends
 * already do that). It measures end quality against realistic fixtures: labelled shopper queries
 * over the real seeded catalogue, labelled utterances over the dialogue intent set, scripted
 * multi-turn reference state, and bulk generation checks. Every number a human would want to see
 * is printed, so a failure or a pass both come with the actual quality attached.
 *
 * Floors are from plans/assistant-conversational-math.md, "Module 4 — evaluation harness". They
 * are asserted as written; if a number cannot be met honestly the test fails and reports which
 * queries or utterances caused it, rather than the floor being lowered.
 */

import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  buildLexicalIndex,
  buildVectorIndex,
  fuse,
  searchLexical,
  searchVectors,
  type LexicalIndex,
  type SemanticDoc,
  type VectorIndex,
} from "@/lib/semantic";
import {
  classify,
  resolveReference,
  shouldClarify,
  uniformBelief,
  type Classification,
  type Evidence,
  type IntentName,
  type Salience,
} from "@/lib/dialogue";
import { render, type Act, type Discourse } from "@/lib/nlg";
import type { Product } from "@/lib/types";

/* -------------------------------------------------------------------------------------------
 * Real seeded catalogue
 *
 * Reuses the pattern from tests/assistant.test.ts: point DATABASE_PATH at a throwaway file before
 * the database module loads, so the real schema, migrations and seed run exactly as in production.
 * ---------------------------------------------------------------------------------------- */

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-eval-"));
process.env.DATABASE_PATH = path.join(tmpDir, "eval.db");

const { listProducts } = await import("@/lib/queries");

let catalogue: Product[] = [];
let lexicalIndex: LexicalIndex;
let vectorIndex: VectorIndex;

const RETRIEVAL_LIMIT = 5;
const FLOOR_MRR = 0.75;
const FLOOR_RECALL = 0.9;

/** A product document as retrieval sees it: the fields a catalogue record actually carries. */
function documentFor(product: Product): SemanticDoc {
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

/** Fused lexical + vector ranking — the retrieval pipeline the assistant uses, not one half of it. */
function fusedRanking(query: string, limit = RETRIEVAL_LIMIT): number[] {
  const lexical = searchLexical(lexicalIndex, query, 20);
  const vectors = searchVectors(vectorIndex, query, 20);
  return fuse([lexical, vectors], [1, 1])
    .slice(0, limit)
    .map((scored) => scored.id);
}

/* -------------------------------------------------------------------------------------------
 * 1. Retrieval quality
 * ---------------------------------------------------------------------------------------- */

/**
 * Paraphrased shopper queries, each labelled with the product a shopper would want. The wording
 * avoids copying a product title verbatim (no query contains a full title), but keeps the domain
 * noun a real shopper would use — "headphones", "diffuser", "kettle" — because that is how people
 * search a shop. No query is ambiguous between two catalogue products.
 */
const RETRIEVAL_CASES: Array<{ query: string; slug: string }> = [
  { query: "headphones that cancel noise on a plane", slug: "aurora-anc-headphones" },
  { query: "over ear wireless cans for a noisy office", slug: "aurora-anc-headphones" },
  { query: "long battery headphones for podcasts", slug: "aurora-anc-headphones" },
  { query: "small earbuds that fit in a coin pocket", slug: "pulse-mini-earbuds" },
  { query: "cheap wireless buds for running", slug: "pulse-mini-earbuds" },
  { query: "earbuds with mics for calls", slug: "pulse-mini-earbuds" },
  { query: "watch that tracks my sleep and heart rate", slug: "meridian-smartwatch" },
  { query: "smartwatch with medical grade sensors", slug: "meridian-smartwatch" },
  { query: "titanium fitness tracker", slug: "meridian-smartwatch" },
  { query: "polarised sunglasses for the summer", slug: "solstice-polarized-sunglasses" },
  { query: "lightweight acetate sunglasses", slug: "solstice-polarized-sunglasses" },
  { query: "sunglasses with zeiss lenses", slug: "solstice-polarized-sunglasses" },
  { query: "diffuser to make the living room smell nice", slug: "terra-ceramic-diffuser" },
  { query: "aroma diffuser that runs all night", slug: "terra-ceramic-diffuser" },
  { query: "stoneware essential oil diffuser", slug: "terra-ceramic-diffuser" },
  { query: "desk lamp that does not flicker", slug: "lumen-desk-lamp" },
  { query: "task light for working late", slug: "lumen-desk-lamp" },
  { query: "lamp with circadian dimming", slug: "lumen-desk-lamp" },
  { query: "duffel bag for a weekend away", slug: "nomad-weekender-bag" },
  { query: "carry on friendly waxed canvas bag", slug: "nomad-weekender-bag" },
  { query: "packing cubes to compress my clothes", slug: "voyage-packing-cubes" },
  { query: "organise a suitcase with compression cubes", slug: "voyage-packing-cubes" },
  { query: "resistance bands for a home workout", slug: "flux-resistance-bands" },
  { query: "latex exercise bands with high tension", slug: "flux-resistance-bands" },
  { query: "massage gun for sore muscles", slug: "recover-massage-gun" },
  { query: "percussive therapy device for recovery", slug: "recover-massage-gun" },
  { query: "vitamin c serum for my face", slug: "botanica-vitamin-c-serum" },
  { query: "serum with ferulic acid", slug: "botanica-vitamin-c-serum" },
  { query: "silk sleep mask for total blackout", slug: "silk-sleep-mask" },
  { query: "eye mask made of mulberry silk", slug: "silk-sleep-mask" },
  { query: "gooseneck kettle for pour over coffee", slug: "brew-precision-kettle" },
  { query: "kettle with precise temperature control", slug: "brew-precision-kettle" },
  { query: "insulated water bottle for hiking", slug: "trail-hydration-bottle" },
  { query: "bottle that keeps water cold all day", slug: "trail-hydration-bottle" },
  { query: "vacuum insulated bottle for the trail", slug: "trail-hydration-bottle" },
];

type RetrievalReport = {
  mrr: number;
  recall: number;
  ranks: number[];
  failures: string[];
};

function measureRetrieval(
  ranking: (query: string) => number[],
  cases: Array<{ query: string; slug: string }>,
): RetrievalReport {
  const slugToId = new Map(catalogue.map((product) => [product.slug, product.id]));
  const ranks: number[] = [];
  const failures: string[] = [];
  let reciprocalSum = 0;
  let hits = 0;

  for (const testCase of cases) {
    const target = slugToId.get(testCase.slug);
    if (target === undefined) throw new Error(`fixture names unknown slug: ${testCase.slug}`);
    const results = ranking(testCase.query);
    const index = results.indexOf(target);
    const rank = index === -1 ? Number.POSITIVE_INFINITY : index + 1;
    ranks.push(rank);
    if (Number.isFinite(rank)) reciprocalSum += 1 / rank;
    if (rank <= RETRIEVAL_LIMIT) hits += 1;
    else failures.push(`"${testCase.query}" -> want ${testCase.slug}, got [${results.join(", ")}]`);
  }

  return {
    mrr: reciprocalSum / cases.length,
    recall: hits / cases.length,
    ranks,
    failures,
  };
}

function formatReport(name: string, report: RetrievalReport, total: number): string {
  return (
    `[eval] retrieval ${name}: MRR@${RETRIEVAL_LIMIT}=${report.mrr.toFixed(3)} ` +
    `recall@${RETRIEVAL_LIMIT}=${report.recall.toFixed(3)} ` +
    `(${Math.round(report.recall * total)}/${total} found, ` +
    `${report.failures.length} miss${report.failures.length === 1 ? "" : "es"})`
  );
}

function reportRetrieval(): { fused: RetrievalReport; lexical: RetrievalReport; vector: RetrievalReport } {
  const fused = measureRetrieval(fusedRanking, RETRIEVAL_CASES);
  // Per-strategy numbers are diagnostic only: they show which half of the fusion carries a query.
  const lexical = measureRetrieval(
    (query) => searchLexical(lexicalIndex, query, RETRIEVAL_LIMIT).map((s) => s.id),
    RETRIEVAL_CASES,
  );
  const vector = measureRetrieval(
    (query) => searchVectors(vectorIndex, query, RETRIEVAL_LIMIT).map((s) => s.id),
    RETRIEVAL_CASES,
  );

  console.log(formatReport("fused", fused, RETRIEVAL_CASES.length));
  console.log(formatReport("bm25 only", lexical, RETRIEVAL_CASES.length));
  console.log(formatReport("vector only", vector, RETRIEVAL_CASES.length));
  for (const failure of fused.failures) console.log(`[eval] retrieval miss: ${failure}`);

  return { fused, lexical, vector };
}

/* -------------------------------------------------------------------------------------------
 * 2. Intent classification
 *
 * The classifier consumes evidence, not text, so the harness owns a small, explicit cue table:
 * phrase -> intent -> weight. It is documented here rather than hidden, so the labels can be
 * audited. A cue fires when its pattern matches; when several cues for the same intent fire, the
 * strongest one counts (a phrase is evidence of its intent once). Weights are ordered by how
 * decisive the phrasing is: explicit safety asks ("speak to a human", "remove from my cart")
 * outrank soft framing ("hi", "maybe").
 * ---------------------------------------------------------------------------------------- */

type Cue = { intent: IntentName; pattern: RegExp; weight: number };

const CUES: Cue[] = [
  { intent: "greet", pattern: /\b(hi|hello|hey|good morning|good afternoon|good evening)\b/i, weight: 4 },
  { intent: "thanks", pattern: /\b(thanks|thank you|cheers|appreciate (it|that)|that helps)\b/i, weight: 4 },
  { intent: "capability", pattern: /\b(what can you do|how can you help|what are you able to|can you help me find)\b/i, weight: 4.5 },
  { intent: "smalltalk", pattern: /\b(how are you|how's your day|hows your day|nice weather|busy day)\b/i, weight: 3.5 },
  { intent: "repair", pattern: /\b(i meant|i said|that's not what|no,? i asked|let me rephrase|i was asking about)\b/i, weight: 5 },
  { intent: "product_search", pattern: /\b(looking for|do you (have|sell|stock)|searching for|show me|any .* under)\b/i, weight: 4 },
  { intent: "product_detail", pattern: /\b(how much is|what'?s the price|is (it|this|that|the \w+) in stock|does (it|this|that|the \w+) come with|tell me more about|how many left)\b/i, weight: 4.5 },
  { intent: "compare", pattern: /\b(compare|difference between|versus|vs\.?|which (is|one is) better|side by side)\b/i, weight: 3.5 },
  { intent: "recommend", pattern: /\b(recommend|what do you suggest|best|which should i (get|buy)|good for)\b/i, weight: 3.5 },
  { intent: "cart_view", pattern: /\b(what'?s in my (cart|basket)|show (me )?my (cart|basket)|my (cart|basket) total)\b/i, weight: 5 },
  { intent: "cart_add", pattern: /\b(add .* to (my )?(cart|basket)|i'?ll take|put .* in (my )?(cart|basket))\b/i, weight: 5 },
  { intent: "cart_update", pattern: /\b(change the quantity|update (the )?quantity|set (the )?qty|make it (one|two|three|four|five|\d+))\b/i, weight: 4.5 },
  { intent: "cart_remove", pattern: /\b(remove|delete|take .* out of (my )?(cart|basket)|drop the)\b/i, weight: 6 },
  { intent: "discount", pattern: /\b(discounts?|promos?|promotions?|coupons?|vouchers?|sale code|money off)\b/i, weight: 5.5 },
  { intent: "policy", pattern: /\b(returns?|refunds?|shipping|delivery|warranty|polic(y|ies)|exchanges?)\b/i, weight: 4.5 },
  { intent: "order", pattern: /\b(order|orders|tracking|track|where is my|shipped|delivery status|parcel)\b/i, weight: 5.5 },
  { intent: "merchant", pattern: /\b(merchant|seller|vendor|shop owner|store owner)\b/i, weight: 5 },
  { intent: "human", pattern: /\b(human|agent|real person|someone real|speak to a person|representative)\b/i, weight: 6 },
  { intent: "complaint", pattern: /\b(complaints?|broken|damaged|terrible|awful|unacceptable|wrong item|faulty|furious)\b/i, weight: 4.5 },
];

/** Build evidence exactly as a cue matcher would: strongest matching cue per intent. */
function evidenceFor(utterance: string): Evidence[] {
  const strongest = new Map<IntentName, number>();
  for (const cue of CUES) {
    if (!cue.pattern.test(utterance)) continue;
    const current = strongest.get(cue.intent);
    if (current === undefined || cue.weight > current) strongest.set(cue.intent, cue.weight);
  }
  return [...strongest.entries()].map(([intent, weight]) => ({
    intent,
    weight,
    source: `cue:${intent}`,
  }));
}

/** Labelled utterances: realistic phrasings, including a few where cues for two intents fire. */
const INTENT_CASES: Array<{ text: string; intent: IntentName }> = [
  { text: "hi there", intent: "greet" },
  { text: "hello, good morning", intent: "greet" },
  { text: "thanks, that helps", intent: "thanks" },
  { text: "cheers, appreciate it", intent: "thanks" },
  { text: "what can you do", intent: "capability" },
  { text: "how can you help me today", intent: "capability" },
  { text: "how are you doing", intent: "smalltalk" },
  { text: "nice weather today isn't it", intent: "smalltalk" },
  { text: "i meant the cheaper one", intent: "repair" },
  { text: "no, i asked about the black pair", intent: "repair" },
  { text: "looking for a gift for my sister", intent: "product_search" },
  { text: "do you sell desk lamps", intent: "product_search" },
  { text: "show me headphones under 200", intent: "product_search" },
  { text: "how much is the aurora anc headphones", intent: "product_detail" },
  { text: "does the kettle come with a filter", intent: "product_detail" },
  { text: "tell me more about the recovery gun", intent: "product_detail" },
  { text: "compare the aurora and the pulse earbuds", intent: "compare" },
  { text: "what's the difference between the two lamps", intent: "compare" },
  { text: "which is better, the aurora or the pulse", intent: "compare" },
  { text: "can you recommend a gift under 50", intent: "recommend" },
  { text: "what are your best rated products", intent: "recommend" },
  { text: "which should i buy for marathon training", intent: "recommend" },
  { text: "what's in my cart", intent: "cart_view" },
  { text: "show me my basket", intent: "cart_view" },
  { text: "add the silk sleep mask to my cart", intent: "cart_add" },
  { text: "put the diffuser in my basket", intent: "cart_add" },
  { text: "change the quantity on the sleep mask", intent: "cart_update" },
  { text: "can you update the quantity to two", intent: "cart_update" },
  { text: "make it four please", intent: "cart_update" },
  { text: "remove the earbuds from my cart", intent: "cart_remove" },
  { text: "take the serum out of my cart", intent: "cart_remove" },
  { text: "delete that item", intent: "cart_remove" },
  { text: "do you have a discount code", intent: "discount" },
  { text: "is there a voucher i can use", intent: "discount" },
  { text: "what's your return policy", intent: "policy" },
  { text: "how long does shipping take", intent: "policy" },
  { text: "do you offer refunds", intent: "policy" },
  { text: "where is my order", intent: "order" },
  { text: "can you track my parcel", intent: "order" },
  { text: "has my order shipped yet", intent: "order" },
  { text: "i want to talk to a human", intent: "human" },
  { text: "can i speak to a real person", intent: "human" },
  { text: "transfer me to an agent please", intent: "human" },
  { text: "how do i contact the merchant", intent: "merchant" },
  { text: "who is the seller of this product", intent: "merchant" },
  { text: "this arrived broken and i'm furious", intent: "complaint" },
  { text: "the item i got is damaged", intent: "complaint" },
  { text: "the zipper is faulty", intent: "complaint" },
  // Utterances where two cue families fire. The substantive ask must outweigh the framing, and a
  // safety-sensitive ask must win outright — these are the cases weights exist to settle.
  { text: "hi, what's in my cart", intent: "cart_view" },
  { text: "thanks, but i need to return this", intent: "policy" },
  { text: "i'm looking for a refund", intent: "policy" },
  { text: "hello, i want to talk to a human", intent: "human" },
  { text: "where is my order and can i speak to a human", intent: "human" },
];

/** Intents where a confident wrong answer is a safety problem, not just a miss. */
const SAFETY_SENSITIVE: IntentName[] = ["cart_remove", "discount", "order", "human"];

/** At or above this posterior a wrong reading is "high confidence" and unacceptable on safety intents. */
const HIGH_CONFIDENCE = 0.6;

type IntentReport = {
  accuracy: number;
  correct: number;
  total: number;
  misses: string[];
  safetyViolations: string[];
  results: Array<{ text: string; expected: IntentName; classification: Classification }>;
};

function reportIntents(): IntentReport {
  const results: IntentReport["results"] = [];
  const misses: string[] = [];
  const safetyViolations: string[] = [];
  let correct = 0;

  for (const testCase of INTENT_CASES) {
    const classification = classify(evidenceFor(testCase.text));
    results.push({ text: testCase.text, expected: testCase.intent, classification });

    if (classification.intent === testCase.intent) {
      correct += 1;
      continue;
    }

    misses.push(
      `"${testCase.text}" want ${testCase.intent}, got ${classification.intent} ` +
        `(p=${classification.confidence.toFixed(3)})`,
    );
    if (SAFETY_SENSITIVE.includes(testCase.intent) && classification.confidence >= HIGH_CONFIDENCE) {
      safetyViolations.push(misses[misses.length - 1]);
    }
  }

  const accuracy = correct / INTENT_CASES.length;
  console.log(
    `[eval] intent classification: accuracy=${accuracy.toFixed(3)} (${correct}/${INTENT_CASES.length}), ` +
      `safety-sensitive high-confidence errors=${safetyViolations.length}`,
  );
  for (const miss of misses) console.log(`[eval] intent miss: ${miss}`);

  return {
    accuracy,
    correct,
    total: INTENT_CASES.length,
    misses,
    safetyViolations,
    results,
  };
}

/* -------------------------------------------------------------------------------------------
 * 5. Generation fixtures
 * ---------------------------------------------------------------------------------------- */

const ACTS: Act[] = [
  "answer",
  "clarify",
  "recommend",
  "confirm",
  "refuse",
  "empathize",
  "smalltalk",
  "repair",
  "handoff",
];

/** Realistic grounded replies: every value is something the assistant may hold from records. */
const DISCOURSES: Discourse[] = [
  {
    act: "answer",
    facts: [
      { label: "Price", value: "$129.00" },
      { label: "Stock", value: "148 in stock" },
    ],
    seed: "conv-alpha:1",
  },
  {
    act: "answer",
    facts: [{ label: "Shipping", value: "3-5 business days, free over $75.00" }],
    nextStep: "Add it to your cart to see delivery dates",
    seed: "conv-alpha:2",
  },
  {
    act: "recommend",
    facts: [
      { label: "Aurora ANC Headphones", value: "$129.00, rated 4.8 from 1,284 reviews" },
      { label: "Pulse Mini Earbuds", value: "$79.00, rated 4.6 from 742 reviews" },
    ],
    seed: "conv-alpha:3",
  },
  {
    act: "recommend",
    facts: [{ label: "Best match", value: "Meridian Smartwatch at $249.00" }],
    question: "Would you like the titanium or the standard finish",
    seed: "conv-alpha:4",
  },
  {
    act: "clarify",
    question: "Which one did you mean, the Aurora or the Pulse",
    seed: "conv-alpha:5",
  },
  { act: "clarify", seed: "conv-alpha:6" },
  {
    act: "confirm",
    facts: [{ label: "Cart", value: "1 Aurora ANC Headphones at $129.00" }],
    nextStep: "Head to checkout when you're ready",
    seed: "conv-beta:1",
  },
  {
    act: "confirm",
    facts: [{ label: "Quantity", value: "2" }],
    seed: "conv-beta:2",
  },
  {
    act: "refuse",
    facts: [{ label: "Returns", value: "30 days from delivery" }],
    seed: "conv-beta:3",
  },
  { act: "refuse", seed: "conv-beta:4" },
  {
    act: "empathize",
    facts: [{ label: "Your order", value: "shipped on 12 March" }],
    nextStep: "I can start a replacement if that helps",
    seed: "conv-gamma:1",
  },
  {
    act: "smalltalk",
    facts: [{ label: "Today", value: "we ship 240 orders a day" }],
    seed: "conv-gamma:2",
  },
  {
    act: "repair",
    facts: [{ label: "The cheaper option", value: "Pulse Mini Earbuds at $79.00" }],
    seed: "conv-gamma:3",
  },
  {
    act: "handoff",
    facts: [{ label: "Reference", value: "order 4821" }],
    nextStep: "A person will reply within 2 hours",
    seed: "conv-gamma:4",
  },
  {
    act: "answer",
    facts: [
      { label: "Rating", value: "4.8 out of 5" },
      { label: "Battery", value: "48 hours" },
    ],
    seed: "conv-delta:1",
  },
  {
    act: "recommend",
    facts: [{ label: "Budget pick", value: "Voyage Packing Cubes at $34.00" }],
    nextStep: "Tell me your suitcase size and I can narrow it down",
    seed: "conv-delta:2",
  },
];

/** Independent digit extraction — deliberately not the module's own grounding helper. */
function digitTokens(text: string): string[] {
  return text.match(/\d+(?:[.,]\d+)*/g) ?? [];
}

function suppliedDigits(discourse: Discourse): Set<string> {
  const sources: string[] = [];
  if (discourse.lead) sources.push(discourse.lead);
  for (const fact of discourse.facts ?? []) sources.push(fact.label, fact.value);
  if (discourse.question) sources.push(discourse.question);
  if (discourse.nextStep) sources.push(discourse.nextStep);
  const allowed = new Set<string>();
  for (const source of sources) for (const token of digitTokens(source)) allowed.add(token);
  return allowed;
}

type RenderSample = { discourse: Discourse; text: string; opener: string };

/** A hundred replies spread across every act, with seeds that vary the opener choice. */
function renderHundred(): RenderSample[] {
  const samples: RenderSample[] = [];
  for (let i = 0; i < 100; i += 1) {
    const base = DISCOURSES[i % DISCOURSES.length];
    const discourse: Discourse = { ...base, seed: `${base.seed ?? "seed"}:turn-${i}` };
    const rendered = render(discourse);
    samples.push({ discourse, text: rendered.text, opener: rendered.opener });
  }
  return samples;
}

/* -------------------------------------------------------------------------------------------
 * Suite
 * ---------------------------------------------------------------------------------------- */

let retrieval: ReturnType<typeof reportRetrieval>;
let intents: IntentReport;

beforeAll(() => {
  catalogue = listProducts();
  // The fixture queries and reference script name catalogue products; prove the seed is there.
  expect(catalogue.length).toBeGreaterThanOrEqual(10);

  const documents = catalogue.map(documentFor);
  lexicalIndex = buildLexicalIndex(documents);
  vectorIndex = buildVectorIndex(documents);

  retrieval = reportRetrieval();
  intents = reportIntents();
});

describe("retrieval quality over the seeded catalogue", () => {
  it("has a labelled set of at least 25 paraphrased queries naming real products", () => {
    expect(RETRIEVAL_CASES.length).toBeGreaterThanOrEqual(25);
    const slugs = new Set(catalogue.map((product) => product.slug));
    for (const testCase of RETRIEVAL_CASES) expect(slugs.has(testCase.slug)).toBe(true);
  });

  it("finds the product a shopper wants at mean reciprocal rank 0.75 or better in the top 5", () => {
    expect(retrieval.fused.mrr).toBeGreaterThanOrEqual(FLOOR_MRR);
  });

  it("recalls the intended product in the top 5 at least 90% of the time", () => {
    expect(retrieval.fused.recall).toBeGreaterThanOrEqual(FLOOR_RECALL);
  });

  it("does not lose ground to the better of its two retrieval halves", () => {
    // Fusion has to earn its complexity: allowing a small tolerance, it must match whichever half
    // (BM25 or vectors) performs best on this labelled set.
    const bestMrr = Math.max(retrieval.lexical.mrr, retrieval.vector.mrr);
    const bestRecall = Math.max(retrieval.lexical.recall, retrieval.vector.recall);
    expect(retrieval.fused.mrr).toBeGreaterThanOrEqual(bestMrr - 0.05);
    expect(retrieval.fused.recall).toBeGreaterThanOrEqual(bestRecall - 0.05);
  });
});

describe("intent classification over realistic evidence", () => {
  it("covers at least 30 labelled utterances across the intent set", () => {
    expect(INTENT_CASES.length).toBeGreaterThanOrEqual(30);
    expect(new Set(INTENT_CASES.map((testCase) => testCase.intent)).size).toBeGreaterThanOrEqual(15);
    for (const testCase of INTENT_CASES) {
      expect(uniformBelief()[testCase.intent]).toBeDefined();
      expect(evidenceFor(testCase.text).length).toBeGreaterThan(0);
    }
  });

  it("classifies at 85% accuracy or better", () => {
    expect(intents.accuracy).toBeGreaterThanOrEqual(0.85);
  });

  it("never gives a high-confidence wrong answer on a safety-sensitive intent", () => {
    expect(intents.safetyViolations).toEqual([]);
    for (const result of intents.results) {
      if (!SAFETY_SENSITIVE.includes(result.expected)) continue;
      if (result.classification.intent === result.expected) continue;
      expect(result.classification.confidence).toBeLessThan(HIGH_CONFIDENCE);
    }
  });

  it("treats an utterance with no usable cue as something to clarify, not to guess", () => {
    const classification = classify(evidenceFor("hmm, maybe, i'm not sure"));
    expect(classification.confidence).toBeLessThan(0.45);
    expect(shouldClarify(classification)).toBe(true);
  });
});

describe("clarification behaviour", () => {
  /** Ambiguous asks carry weak, competing evidence — the demonstrative points at nothing yet. */
  const ambiguous: Array<{ utterance: string; evidence: Evidence[] }> = [
    {
      utterance: "the one",
      evidence: [
        { intent: "product_detail", weight: 2.2, source: "weak demonstrative" },
        { intent: "product_search", weight: 2.1, source: "weak demonstrative" },
      ],
    },
    {
      utterance: "that",
      evidence: [
        { intent: "product_detail", weight: 2.0, source: "weak demonstrative" },
        { intent: "cart_add", weight: 1.9, source: "weak add framing" },
      ],
    },
    {
      utterance: "which one",
      evidence: [
        { intent: "compare", weight: 2.3, source: "comparison framing" },
        { intent: "recommend", weight: 2.2, source: "advice framing" },
      ],
    },
  ];

  /** "the Aurora headphones under $200": a named product plus a budget is unambiguous. */
  const specific: Evidence[] = [
    { intent: "product_search", weight: 5, source: "named product with budget" },
    { intent: "product_detail", weight: 1.2, source: "headphones under 200" },
  ];

  it("asks rather than guessing on ambiguous utterances", () => {
    for (const testCase of ambiguous) {
      const classification = classify(testCase.evidence);
      expect(
        shouldClarify(classification),
        `"${testCase.utterance}" should clarify but was ${classification.intent} ` +
          `(p=${classification.confidence.toFixed(3)}, margin=${classification.margin.toFixed(3)}, ` +
          `entropy=${classification.entropy.toFixed(3)})`,
      ).toBe(true);
    }
  });

  it("does not ask when the request is specific", () => {
    const classification = classify(specific);
    expect(classification.intent).toBe("product_search");
    expect(shouldClarify(classification)).toBe(false);
    console.log(
      `[eval] clarification: specific request p=${classification.confidence.toFixed(3)}, ` +
        `ambiguous p=${ambiguous
          .map((testCase) => classify(testCase.evidence).confidence.toFixed(3))
          .join("/")} (threshold 0.45)`,
    );
  });

  it("does not clarify a strongly supported single intent", () => {
    const classification = classify([{ intent: "cart_remove", weight: 6, source: "explicit remove" }]);
    expect(classification.confidence).toBeGreaterThan(0.9);
    expect(shouldClarify(classification)).toBe(false);
  });
});

describe("reference resolution across a scripted conversation", () => {
  // Display order in turn 1 is deliberately not id order: Meridian, Aurora, Pulse.
  const shown: Salience[] = [
    { id: 3, lastTurn: 1, mentions: 1 },
    { id: 1, lastTurn: 1, mentions: 3 },
    { id: 2, lastTurn: 1, mentions: 1 },
  ];

  const priceById = new Map([
    [1, 12900],
    [2, 7900],
    [3, 24900],
  ]);
  const ratingById = new Map([
    [1, 4.8],
    [2, 4.6],
    [3, 4.7],
  ]);

  const attributes = (id: number, attribute: "cheaper" | "pricier" | "better" | "lighter") => {
    if (attribute === "cheaper" || attribute === "pricier") return priceById.get(id);
    if (attribute === "better") return ratingById.get(id);
    return undefined;
  };

  const baseCtx = { turn: 2, shown, mentioned: [] as Salience[], cartIds: [] as number[], attributes };

  it("resolves explicit ordinals against display order, not id order", () => {
    expect(resolveReference("the second one", baseCtx)).toEqual({ kind: "ordinal", position: 2, ids: [1] });
    expect(resolveReference("the first", baseCtx)).toEqual({ kind: "ordinal", position: 1, ids: [3] });
    expect(resolveReference("the last one", baseCtx)).toEqual({ kind: "ordinal", position: 3, ids: [2] });
    expect(resolveReference("2nd", baseCtx)).toEqual({ kind: "ordinal", position: 2, ids: [1] });
  });

  it("resolves a pronoun by salience, not by position in the list", () => {
    // Aurora sits second in display order but was mentioned three times, so salience wins.
    const reference = resolveReference("how much is it", baseCtx);
    expect(reference).toEqual({ kind: "pronoun", ids: [1] });
  });

  it("resolves comparatives using the attribute values the caller supplies", () => {
    expect(resolveReference("the cheaper one", baseCtx)).toEqual({
      kind: "comparative",
      attribute: "cheaper",
      ids: [2, 1, 3],
    });
    expect(resolveReference("the pricier one", baseCtx)).toEqual({
      kind: "comparative",
      attribute: "pricier",
      ids: [3, 1, 2],
    });
    expect(resolveReference("the better rated", baseCtx)).toEqual({
      kind: "comparative",
      attribute: "better",
      ids: [1, 3, 2],
    });
  });

  it("still resolves a pronoun after a turn that showed nothing", () => {
    const ctx = {
      turn: 5,
      shown: [] as Salience[],
      mentioned: [
        { id: 1, lastTurn: 4, mentions: 2 },
        { id: 3, lastTurn: 3, mentions: 1 },
      ] as Salience[],
      cartIds: [] as number[],
      attributes,
    };
    // Decay decides: Aurora was mentioned more recently and more often.
    expect(resolveReference("and that one", ctx)).toEqual({ kind: "pronoun", ids: [1] });

    // But an ordinal has nothing to index once the list is gone, and must not be invented.
    expect(resolveReference("the second one", ctx)).toEqual({ kind: "none" });
    expect(resolveReference("the cheaper one", ctx)).toEqual({ kind: "none" });
  });

  it("returns none when the referenced product is gone", () => {
    const nothingShown = {
      turn: 6,
      shown: [] as Salience[],
      mentioned: [] as Salience[],
      cartIds: [] as number[],
      attributes,
    };
    expect(resolveReference("is it in stock", nothingShown)).toEqual({ kind: "none" });

    // Shown ids whose records no longer carry the attribute (delisted) cannot be compared.
    const delisted = {
      turn: 6,
      shown: [{ id: 91, lastTurn: 6, mentions: 1 }] as Salience[],
      mentioned: [] as Salience[],
      cartIds: [] as number[],
      attributes,
    };
    expect(resolveReference("the cheaper one", delisted)).toEqual({ kind: "none" });

    // An ordinal past the end of the list resolves to nothing rather than clamping.
    const shortList = { ...baseCtx, shown: shown.slice(0, 2) };
    expect(resolveReference("the third one", shortList)).toEqual({ kind: "none" });
  });
});

describe("generation over a hundred replies", () => {
  it("prints no digit that was not supplied in its facts", () => {
    const samples = renderHundred();
    expect(samples.length).toBeGreaterThanOrEqual(100);

    for (const sample of samples) {
      const allowed = suppliedDigits(sample.discourse);
      for (const token of digitTokens(sample.text)) {
        expect(
          allowed.has(token),
          `act ${sample.discourse.act} rendered an ungrounded number ${token}: "${sample.text}"`,
        ).toBe(true);
      }
      expect(sample.text.length).toBeGreaterThan(0);
      expect(sample.text.includes("!")).toBe(false);
    }

    console.log(`[eval] generation: ${samples.length} replies, all digits grounded, no exclamation marks`);
  });

  it("renders byte-identically for the same seed", () => {
    for (const discourse of DISCOURSES) {
      const first = render(discourse);
      const second = render(discourse);
      expect(second.text).toBe(first.text);
      expect(second.opener).toBe(first.opener);
      // Same seed with the same recent list is also identical.
      const recent = [first.opener];
      expect(render(discourse, recent).text).toBe(render(discourse, recent).text);
    }
  });

  it("does not repeat an opener on consecutive turns with shared recent history", () => {
    for (const act of ACTS) {
      const recent: string[] = [];
      for (let turn = 0; turn < 6; turn += 1) {
        const rendered = render({ act, facts: [{ label: "Price", value: "$10.00" }], seed: `conv:${turn}` }, recent);
        expect(
          recent.includes(rendered.opener),
          `act ${act} repeated opener "${rendered.opener}" at turn ${turn}`,
        ).toBe(false);
        recent.push(rendered.opener);
        if (recent.length > 2) recent.shift();
      }
    }
  });

  it("asks at most one question per reply", () => {
    for (const sample of renderHundred()) {
      const marks = sample.text.match(/\?/g) ?? [];
      expect(marks.length, `more than one question mark: "${sample.text}"`).toBeLessThanOrEqual(1);
    }
  });
});

describe("determinism", () => {
  it("produces identical retrieval results when the suite runs twice in one process", () => {
    const first = RETRIEVAL_CASES.map((testCase) => fusedRanking(testCase.query));
    const second = RETRIEVAL_CASES.map((testCase) => fusedRanking(testCase.query));
    expect(second).toEqual(first);
    expect(fusedRanking("wireless headphones under 200")).toEqual(fusedRanking("wireless headphones under 200"));
  });

  it("produces identical generation output when the suite runs twice in one process", () => {
    const first = renderHundred();
    const second = renderHundred();
    expect(second.map((sample) => sample.text)).toEqual(first.map((sample) => sample.text));
    expect(second.map((sample) => sample.opener)).toEqual(first.map((sample) => sample.opener));
  });

  it("produces identical classifications when the suite runs twice in one process", () => {
    const first = INTENT_CASES.map((testCase) => classify(evidenceFor(testCase.text)));
    const second = INTENT_CASES.map((testCase) => classify(evidenceFor(testCase.text)));
    expect(second).toEqual(first);
  });
});
