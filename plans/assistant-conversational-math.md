# Conversational assistant upgrade — mathematical core

Goal: make the shopper assistant hold a conversation the way a language model does — any phrasing,
follow-ups, pronouns, ellipsis, repair, small talk — while every product, price, stock, discount and
policy claim stays grounded in records. The intelligence is algorithmic and local: retrieval maths,
probabilistic dialogue state and controlled natural-language generation, not vibes.

The model planner stays as the top layer when a model is configured. This upgrade makes the
deterministic path conversational in its own right, so the assistant never falls back to a bag of
keywords, and it improves what the planner retrieves and how replies read.

## Constraints

- No new runtime dependency. No network call in the deterministic path.
- Deterministic: the same input and state must produce the same output. No `Math.random`, no
  wall-clock in ranking. Any variation is seeded by a hash of the context.
- Grounding is unchanged and non-negotiable: these layers choose and phrase, they never invent.
  A generator may only render facts it is given.
- `src/lib/assistant.ts` must not import the planner or the tools. The new modules are leaves:
  they import nothing from the assistant stack except types, so no cycle can form.
- Every existing test keeps passing. New behaviour is additive until the integration step.

## Module 1 — `src/lib/semantic.ts` (retrieval maths)

Purpose: understand what a shopper means well enough to rank and match the catalogue, and to score
how close two utterances are.

Exports:

```ts
export type SemanticDoc = { id: number; fields: Record<string, string>; weight?: number };
export type Scored = { id: number; score: number };

export function tokenize(text: string): string[];            // lowercase, strip punctuation, stem
export function buildLexicalIndex(docs: SemanticDoc[]): LexicalIndex;
export function searchLexical(index: LexicalIndex, query: string, limit: number): Scored[];
export function embed(text: string, dims?: number): Float64Array;   // hashed n-gram vector, L2
export function cosine(a: Float64Array, b: Float64Array): number;
export function buildVectorIndex(docs: SemanticDoc[]): VectorIndex;
export function searchVectors(index: VectorIndex, query: string, limit: number): Scored[];
export function fuse(rankings: Scored[][], weights?: number[]): Scored[];  // RRF + normalised blend
export function normalise(scores: number[], temperature?: number): number[]; // softmax
export function similarity(a: string, b: string): number;    // cosine of embeds, 0..1
```

Math to implement exactly:

- BM25 with `k1 = 1.2`, `b = 0.75`: `idf = ln(1 + (N - df + 0.5)/(df + 0.5))`,
  `score = Σ idf * (tf*(k1+1)) / (tf + k1*(1 - b + b*dl/avgdl))`. Field boosts: title 3, tags 2,
  category 1.5, subtitle 1, description 1.
- Hashing trick embedding: for each token unigram, bigram and character 3-gram, hash to a bucket
  in `dims` (default 256) with a signed contribution (`+1`/`-1` from a second hash bit), weight
  1, 0.5, 0.3 respectively, then L2 normalise. Use a stable integer hash (FNV-1a 32-bit) so results
  never depend on insertion order.
- Cosine on normalised vectors is a dot product; guard zero vectors.
- Reciprocal rank fusion: `score = Σ w_i / (60 + rank_i)`, then rescale to 0..1 by dividing by the
  maximum possible for the given weights, so the fused score is comparable across queries.
- Softmax with temperature for confidence, computed with the max subtracted for stability.
- `similarity` returns `(cos + 1) / 2` clamped to 0..1 so it reads as a probability-like number.

## Module 2 — `src/lib/dialogue.ts` (probabilistic dialogue state)

Purpose: decide what the shopper is doing, resolve references across turns, and know when to ask
instead of guess.

Exports:

```ts
export type IntentName =
  | "greet" | "thanks" | "capability" | "smalltalk" | "repair"
  | "product_search" | "product_detail" | "compare" | "recommend"
  | "cart_view" | "cart_add" | "cart_update" | "cart_remove" | "discount"
  | "policy" | "order" | "merchant" | "human" | "complaint" | "unknown";

export type Evidence = { intent: IntentName; weight: number; source: string };
export type Belief = Record<IntentName, number>;             // log-odds, normalised on read
export type Classification = {
  intent: IntentName; confidence: number; entropy: number; margin: number; belief: Belief;
};

export function uniformBelief(): Belief;
export function updateBelief(prior: Belief, evidence: Evidence[], temperature?: number): Belief;
export function classify(evidence: Evidence[], prior?: Belief): Classification;
export function shouldClarify(c: Classification, opts?: {minConfidence?: number; maxEntropy?: number}): boolean;

export type Reference =
  | { kind: "ordinal"; position: number; ids: number[] }
  | { kind: "pronoun"; ids: number[] }
  | { kind: "comparative"; attribute: "cheaper" | "pricier" | "better" | "lighter"; ids: number[] }
  | { kind: "none" };

export type Salience = { id: number; lastTurn: number; mentions: number };
export function salienceScore(s: Salience, currentTurn: number, halfLife?: number): number;
export function rankBySalience(items: Salience[], currentTurn: number): number[];
export function resolveReference(
  utterance: string,
  ctx: { turn: number; shown: Salience[]; mentioned: Salience[]; cartIds: number[] },
): Reference;
export function propagateConstraints(
  previous: Record<string, unknown>,
  utterance: string,
): Record<string, unknown>;
```

Math and rules:

- Bayesian update in log-odds: `logit_i = logit_prior_i + Σ_j w_ij`, where each evidence item adds
  its weight to its own intent and a small negative `-w/(K-1)` to every other intent, so the belief
  stays a distribution. Softmax over logits with temperature 1 gives the posterior.
- Confidence is the posterior of the argmax; entropy is Shannon entropy in bits over the posterior,
  divided by `log2(K)` so it is 0..1; margin is `p1 - p2`.
- `shouldClarify` defaults: clarify when confidence < 0.45 or normalised entropy > 0.75 or margin
  < 0.08. It must never be true for a high-confidence single intent.
- Salience decays exponentially: `mentions * 0.5 ** ((currentTurn - lastTurn) / halfLife)` with
  half-life 2 turns; ties break by most recent, then lowest id, so ordering is total and stable.
- Reference resolution: explicit ordinals ("first", "second", "third", "last", "1st", "2nd")
  index the shown list in display order (1-based), never a re-ranked catalogue. Pronouns
  ("it", "that", "that one", "this") take the top salience item. Comparatives ("the cheaper one",
  "the better rated", "the pricier") select among the shown ids by an attribute comparison supplied
  by the caller through `ctx` — the module only orders candidates, it does not invent attributes.
- `propagateConstraints` keeps a previous constraint map (budget, category, recipient, interest,
  exclude ids) and merges only explicit new constraints found in the utterance; it must never drop
  a constraint because a later turn did not repeat it.

## Module 3 — `src/lib/nlg.ts` (controlled generation)

Purpose: make replies read like a person wrote them, without letting the generator state anything
that was not handed to it.

Exports:

```ts
export type Act =
  | "answer" | "clarify" | "recommend" | "confirm" | "refuse"
  | "empathize" | "smalltalk" | "repair" | "handoff";

export type Fact = { label: string; value: string };
export type Discourse = {
  act: Act;
  lead?: string;              // optional short opener, already grounded
  facts?: Fact[];
  question?: string;          // only when the reply asks something
  nextStep?: string;
  seed?: string;              // stable variation seed, e.g. conversation id + turn
};
export type Rendered = { text: string; opener: string };

export function render(d: Discourse, recent?: string[]): Rendered;
export function joinList(items: string[], conjunction?: "and" | "or"): string;
export function pluralise(count: number, singular: string, plural?: string): string;
export function money(cents: number): string;
```

Rules:

- Openers and connectives come from small curated sets per act, chosen by a stable hash of
  `seed`, and skipped if they appear in `recent` (the last few openers used in this conversation),
  so the assistant does not repeat itself turn after turn.
- The renderer may reorder and connect given facts; it may not add a fact, number, product name,
  policy or promise. Every digit in the output must already appear in a supplied fact or question.
  Enforce this with a self-check that throws in development and strips the offending sentence in
  production, covered by tests.
- One question maximum per reply. No exclamation marks. Plain, warm, concise sentences.
- `joinList` uses the Oxford comma for three or more items and no comma for two.
- `pluralise` handles 0 and 1 correctly ("0 items", "1 item").

## Module 4 — evaluation harness (`tests/assistant-conversational-eval.test.ts`)

A measurement suite, not a vibe check. It must report and assert:

- Retrieval: mean reciprocal rank of the intended product for a labelled set of at least 25
  paraphrased shopper queries against the seeded catalogue; assert MRR@5 >= 0.75 and recall@5 >= 0.9.
- Classification: at least 30 labelled utterances across the intent set; assert accuracy >= 0.85
  and that no high-confidence misclassification occurs on the safety-sensitive intents
  (cart_remove, discount, order, human).
- Clarification: ambiguous utterances ("the one", "that") must trigger clarification; a specific
  request ("the Aurora headphones under $200") must not.
- References: ordinals, pronouns and comparatives resolve to the intended shown product across a
  multi-turn scripted state, including after a turn that showed nothing.
- Generation: for 100 rendered replies, no digit appears that was not in the input facts; the same
  seed renders identically; consecutive turns do not repeat an opener; at most one question mark.
- Determinism: running each suite twice in one process yields byte-identical output.

Thresholds are floors, not targets. If a floor cannot be met without faking the fixture, report it
rather than lowering the assertion.

## Integration (after the modules land)

- Product search and category inference in `src/lib/assistant.ts` use `semantic.ts` ranking, fused
  with the existing score, keeping price ceiling, stock-first tiebreak and store scoping.
- Intent detection consults `dialogue.ts` evidence and only clarifies when the maths says the
  reading is genuinely uncertain; every existing deterministic branch keeps its priority so the
  safety behaviours (cart regex, human, order, policy) do not regress.
- Ordinal and pronoun handling uses stored display order and salience, never a fresh ranking.
- Reply phrasing for the deterministic branches moves to `nlg.ts` render calls with the same facts,
  so copy stays grounded and stops repeating.
- The planner keeps primacy when configured; the new modules improve its retrieval and its fallback.
