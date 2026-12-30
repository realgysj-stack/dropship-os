import { describe, expect, it } from "vitest";
import {
  classify,
  propagateConstraints,
  rankBySalience,
  resolveReference,
  salienceScore,
  shouldClarify,
  uniformBelief,
  updateBelief,
  type Belief,
  type Classification,
  type Evidence,
  type IntentName,
  type Salience,
} from "@/lib/dialogue";

const INTENTS = Object.keys(uniformBelief()) as IntentName[];
const K = INTENTS.length;
const LOG2K = Math.log2(K);

/** Softmax over a belief, used to check that the log-odds still form a distribution. */
function posteriorOf(belief: Belief): Record<string, number> {
  const max = Math.max(...INTENTS.map((intent) => belief[intent]));
  const exps = INTENTS.map((intent) => Math.exp(belief[intent] - max));
  const total = exps.reduce((sum, value) => sum + value, 0);
  const out: Record<string, number> = {};
  INTENTS.forEach((intent, i) => {
    out[intent] = exps[i] / total;
  });
  return out;
}

function classification(overrides: Partial<Classification>): Classification {
  return {
    intent: "unknown",
    confidence: 0.5,
    entropy: 0.5,
    margin: 0.5,
    belief: uniformBelief(),
    ...overrides,
  };
}

function shown(id: number, lastTurn = 1, mentions = 1): Salience {
  return { id, lastTurn, mentions };
}

describe("belief update", () => {
  it("starts uniform with all-zero log-odds", () => {
    const belief = uniformBelief();
    expect(Object.keys(belief)).toHaveLength(20);
    for (const intent of INTENTS) expect(belief[intent]).toBe(0);
  });

  it("adds weight to the evidence intent and spreads the negative across the rest", () => {
    const belief = updateBelief(uniformBelief(), [
      { intent: "greet", weight: 4, source: "test" },
    ]);
    expect(belief.greet).toBeCloseTo(4, 12);
    expect(belief.thanks).toBeCloseTo(-4 / 19, 12);
    expect(belief.unknown).toBeCloseTo(-4 / 19, 12);
  });

  it("keeps the log-odds sum unchanged so the belief stays a distribution", () => {
    const evidence: Evidence[] = [
      { intent: "product_search", weight: 2, source: "lexical" },
      { intent: "compare", weight: 1, source: "pattern" },
    ];
    const belief = updateBelief(uniformBelief(), evidence);
    const sum = INTENTS.reduce((acc, intent) => acc + belief[intent], 0);
    expect(sum).toBeCloseTo(0, 12);

    const probabilities = posteriorOf(belief);
    const total = Object.values(probabilities).reduce((acc, p) => acc + p, 0);
    expect(total).toBeCloseTo(1, 12);
  });

  it("is order independent across evidence items", () => {
    const a: Evidence[] = [
      { intent: "policy", weight: 1.5, source: "a" },
      { intent: "order", weight: 2.25, source: "b" },
    ];
    const forward = updateBelief(uniformBelief(), a);
    const backward = updateBelief(uniformBelief(), [...a].reverse());
    for (const intent of INTENTS) {
      expect(forward[intent]).toBeCloseTo(backward[intent], 12);
    }
  });

  it("scales log-odds by inverse temperature", () => {
    const evidence: Evidence[] = [{ intent: "greet", weight: 4, source: "test" }];
    expect(updateBelief(uniformBelief(), evidence, 1).greet).toBeCloseTo(4, 12);
    expect(updateBelief(uniformBelief(), evidence, 2).greet).toBeCloseTo(2, 12);
  });

  it("applies evidence to a non-uniform prior", () => {
    const prior = updateBelief(uniformBelief(), [{ intent: "order", weight: 3, source: "a" }]);
    const next = updateBelief(prior, [{ intent: "order", weight: 2, source: "b" }]);
    expect(next.order).toBeCloseTo(prior.order + 2, 12);
    // The other intents take the spread of both items.
    expect(next.greet).toBeCloseTo(-(3 + 2) / 19, 12);
  });
});

describe("classification", () => {
  // Hand-checked: K = 20, logits product_search = 2 - 1/19 = 1.9473684211,
  // compare = 1 - 2/19 = 0.8947368421, every other = -3/19 = -0.1578947368.
  const evidence: Evidence[] = [
    { intent: "product_search", weight: 2, source: "lexical" },
    { intent: "compare", weight: 1, source: "pattern" },
  ];

  it("produces the hand-computed posterior and statistics", () => {
    const result = classify(evidence);
    expect(result.intent).toBe("product_search");
    expect(result.confidence).toBeCloseTo(0.282353223929, 9);
    expect(result.entropy).toBeCloseTo(0.891834940449, 9);
    expect(result.margin).toBeCloseTo(0.183806846392, 9);
    expect(result.belief.product_search).toBeCloseTo(1.947368421053, 9);
    expect(result.belief.compare).toBeCloseTo(0.894736842105, 9);
    expect(result.belief.thanks).toBeCloseTo(-0.157894736842, 9);
  });

  it("has confidence equal to the argmax posterior", () => {
    const result = classify(evidence);
    expect(result.confidence).toBeCloseTo(posteriorOf(result.belief).product_search, 12);
  });

  it("gives a uniform posterior for no evidence", () => {
    const result = classify([]);
    expect(result.intent).toBe("greet"); // canonical order tie-break
    expect(result.confidence).toBeCloseTo(1 / 20, 12);
    expect(result.entropy).toBeCloseTo(1, 12);
    expect(result.margin).toBeCloseTo(0, 12);
  });

  it("gives normalised entropy 1 for a flat posterior", () => {
    const result = classify([], uniformBelief());
    expect(result.entropy).toBeCloseTo(1, 12);
    expect(result.entropy).toBeLessThanOrEqual(1);
  });

  it("gives normalised entropy ~0 for a one-hot posterior", () => {
    const result = classify([{ intent: "human", weight: 500, source: "keyword" }]);
    expect(result.intent).toBe("human");
    expect(result.confidence).toBeCloseTo(1, 12);
    expect(result.entropy).toBeCloseTo(0, 12);
    expect(result.margin).toBeCloseTo(1, 12);
  });

  it("computes margin as the gap between the top two posteriors", () => {
    const result = classify(evidence);
    const sorted = Object.values(posteriorOf(result.belief)).sort((a, b) => b - a);
    expect(result.margin).toBeCloseTo(sorted[0] - sorted[1], 12);
  });

  it("keeps entropy inside 0..1 for a range of evidence weights", () => {
    for (const weight of [0.1, 0.5, 1, 2, 5, 20]) {
      const result = classify([{ intent: "discount", weight, source: "test" }]);
      expect(result.entropy).toBeGreaterThanOrEqual(0);
      expect(result.entropy).toBeLessThanOrEqual(1 + 1e-12);
      expect(result.margin).toBeGreaterThanOrEqual(0);
      expect(result.margin).toBeLessThanOrEqual(1);
    }
  });

  it("is deterministic for identical input", () => {
    const first = classify(evidence);
    const second = classify(evidence);
    expect(second).toEqual(first);
  });

  it("handles a flat (all-equal) prior without dividing by zero", () => {
    const flat = uniformBelief();
    const result = classify([], flat);
    expect(Number.isFinite(result.confidence)).toBe(true);
    expect(LOG2K).toBeGreaterThan(0);
  });
});

describe("clarification", () => {
  it("clarifies on a uniform belief", () => {
    expect(shouldClarify(classify([]))).toBe(true);
  });

  it("clarifies on a single weak signal", () => {
    const result = classify([{ intent: "product_detail", weight: 1, source: "lexical" }]);
    expect(result.confidence).toBeCloseTo(0.131038528138, 9);
    expect(shouldClarify(result)).toBe(true);
  });

  it("does not clarify for a clearly dominant intent", () => {
    const result = classify([{ intent: "cart_remove", weight: 8, source: "keyword" }]);
    expect(result.intent).toBe("cart_remove");
    expect(result.confidence).toBeGreaterThan(0.9);
    expect(shouldClarify(result)).toBe(false);
  });

  it("does not clarify at moderate single-intent dominance", () => {
    // K = 20, one item of weight 4: confidence ~0.78, margin ~0.72.
    const result = classify([{ intent: "order", weight: 4, source: "keyword" }]);
    expect(result.confidence).toBeCloseTo(0.780072228786, 9);
    expect(result.entropy).toBeLessThan(0.75);
    expect(shouldClarify(result)).toBe(false);
  });

  it("never clarifies for a high-confidence single intent", () => {
    for (const weight of [6, 8, 12, 500]) {
      const result = classify([{ intent: "order", weight, source: "keyword" }]);
      expect(result.confidence).toBeGreaterThan(0.9);
      expect(shouldClarify(result)).toBe(false);
    }
  });

  it("treats the confidence threshold as strict at 0.45", () => {
    expect(shouldClarify(classification({ confidence: 0.45, entropy: 0.2, margin: 0.4 }))).toBe(false);
    expect(shouldClarify(classification({ confidence: 0.4499, entropy: 0.2, margin: 0.4 }))).toBe(true);
  });

  it("treats the entropy threshold as strict at 0.75", () => {
    expect(shouldClarify(classification({ confidence: 0.8, entropy: 0.75, margin: 0.6 }))).toBe(false);
    expect(shouldClarify(classification({ confidence: 0.8, entropy: 0.7501, margin: 0.6 }))).toBe(true);
  });

  it("treats the margin threshold as strict at 0.08", () => {
    expect(shouldClarify(classification({ confidence: 0.6, entropy: 0.3, margin: 0.08 }))).toBe(false);
    expect(shouldClarify(classification({ confidence: 0.6, entropy: 0.3, margin: 0.0799 }))).toBe(true);
  });

  it("honours overridden thresholds", () => {
    const borderline = classification({ confidence: 0.5, entropy: 0.5, margin: 0.3 });
    expect(shouldClarify(borderline)).toBe(false);
    expect(shouldClarify(borderline, { minConfidence: 0.6 })).toBe(true);
    expect(shouldClarify(borderline, { maxEntropy: 0.4 })).toBe(true);
  });
});

describe("salience", () => {
  it("decays with a two-turn half-life", () => {
    const item: Salience = { id: 1, lastTurn: 1, mentions: 4 };
    expect(salienceScore(item, 1)).toBeCloseTo(4, 12);
    expect(salienceScore(item, 3)).toBeCloseTo(2, 12);
    expect(salienceScore(item, 5)).toBeCloseTo(1, 12);
    expect(salienceScore(item, 7)).toBeCloseTo(0.5, 12);
  });

  it("honours a custom half-life", () => {
    const item: Salience = { id: 1, lastTurn: 0, mentions: 8 };
    expect(salienceScore(item, 4, 4)).toBeCloseTo(4, 12);
    expect(salienceScore(item, 4, 2)).toBeCloseTo(2, 12);
  });

  it("ranks by decayed score across turns", () => {
    const items: Salience[] = [
      { id: 10, lastTurn: 1, mentions: 3 },
      { id: 11, lastTurn: 4, mentions: 1 },
    ];
    // turn 4: id10 = 3 * 0.5^(3/2) = 1.0607, id11 = 1.
    expect(rankBySalience(items, 4)).toEqual([10, 11]);
    // turn 6: id10 = 3 * 0.5^(5/2) = 0.5303, id11 = 0.5.
    expect(rankBySalience(items, 6)).toEqual([10, 11]);
    // turn 8: id10 = 0.2652, id11 = 0.25.
    expect(rankBySalience(items, 8)).toEqual([10, 11]);
  });

  it("breaks equal-score ties by most recent turn", () => {
    // At turn 4 both score exactly 1: id 2 by mention count, id 1 by recency.
    const items: Salience[] = [
      { id: 2, lastTurn: 2, mentions: 2 },
      { id: 1, lastTurn: 4, mentions: 1 },
    ];
    expect(salienceScore(items[0], 4)).toBeCloseTo(1, 12);
    expect(salienceScore(items[1], 4)).toBeCloseTo(1, 12);
    expect(rankBySalience(items, 4)).toEqual([1, 2]);
  });

  it("breaks remaining ties by lowest id, independent of input order", () => {
    const items: Salience[] = [
      { id: 9, lastTurn: 3, mentions: 1 },
      { id: 4, lastTurn: 3, mentions: 1 },
      { id: 7, lastTurn: 3, mentions: 1 },
    ];
    expect(rankBySalience(items, 3)).toEqual([4, 7, 9]);
    expect(rankBySalience([...items].reverse(), 3)).toEqual([4, 7, 9]);
  });

  it("returns an empty ranking for no items", () => {
    expect(rankBySalience([], 5)).toEqual([]);
  });
});

describe("reference resolution", () => {
  const shownList: Salience[] = [
    { id: 101, lastTurn: 2, mentions: 1 },
    { id: 102, lastTurn: 2, mentions: 1 },
    { id: 103, lastTurn: 2, mentions: 1 },
  ];

  const baseCtx = {
    turn: 2,
    shown: shownList,
    mentioned: [],
    cartIds: [] as number[],
  };

  it("resolves word ordinals against display order", () => {
    expect(resolveReference("the second one", baseCtx)).toEqual({
      kind: "ordinal",
      position: 2,
      ids: [102],
    });
    expect(resolveReference("show me the third", baseCtx)).toEqual({
      kind: "ordinal",
      position: 3,
      ids: [103],
    });
    expect(resolveReference("the first please", baseCtx)).toEqual({
      kind: "ordinal",
      position: 1,
      ids: [101],
    });
  });

  it("resolves numeric ordinals and last", () => {
    expect(resolveReference("the 2nd one", baseCtx)).toEqual({
      kind: "ordinal",
      position: 2,
      ids: [102],
    });
    expect(resolveReference("the last one", baseCtx)).toEqual({
      kind: "ordinal",
      position: 3,
      ids: [103],
    });
  });

  it("never invents an out-of-range ordinal position", () => {
    expect(resolveReference("the fifth one", baseCtx)).toEqual({ kind: "none" });
    expect(resolveReference("the tenth one", baseCtx)).toEqual({ kind: "none" });
  });

  it("returns none for an ordinal against an empty shown list", () => {
    const empty = { turn: 4, shown: [], mentioned: [], cartIds: [] };
    expect(resolveReference("the second one", empty)).toEqual({ kind: "none" });
    expect(resolveReference("the last one", empty)).toEqual({ kind: "none" });
  });

  it("uses display order, not salience order, for ordinals", () => {
    const ranked: Salience[] = [
      { id: 7, lastTurn: 1, mentions: 1 },
      { id: 8, lastTurn: 1, mentions: 9 },
    ];
    expect(resolveReference("the first one", { ...baseCtx, shown: ranked })).toEqual({
      kind: "ordinal",
      position: 1,
      ids: [7],
    });
  });

  it("resolves pronouns to the top-salience item", () => {
    const shownMixed: Salience[] = [
      { id: 201, lastTurn: 1, mentions: 1 },
      { id: 202, lastTurn: 3, mentions: 1 },
    ];
    expect(resolveReference("is it in stock", { ...baseCtx, turn: 3, shown: shownMixed })).toEqual({
      kind: "pronoun",
      ids: [202],
    });
    expect(resolveReference("how much is that", { ...baseCtx, turn: 3, shown: shownMixed })).toEqual({
      kind: "pronoun",
      ids: [202],
    });
    expect(resolveReference("tell me about this", { ...baseCtx, turn: 3, shown: shownMixed })).toEqual({
      kind: "pronoun",
      ids: [202],
    });
  });

  it("lets a strongly mentioned earlier item outrank a freshly shown one", () => {
    const ctx = {
      turn: 3,
      shown: [{ id: 301, lastTurn: 3, mentions: 1 }],
      mentioned: [{ id: 302, lastTurn: 2, mentions: 4 }],
      cartIds: [],
    };
    // 302: 4 * 0.5^0.5 = 2.828; 301: 1.
    expect(resolveReference("what about that one", ctx)).toEqual({ kind: "pronoun", ids: [302] });
  });

  it("returns none for a pronoun when nothing has been shown or mentioned", () => {
    expect(
      resolveReference("is it in stock", { turn: 9, shown: [], mentioned: [], cartIds: [] }),
    ).toEqual({ kind: "none" });
  });

  it("returns none for a stale empty shown list with only pronoun language", () => {
    const stale = { turn: 12, shown: [], mentioned: [], cartIds: [5, 6] };
    expect(resolveReference("that one", stale)).toEqual({ kind: "none" });
  });

  it("resolves comparatives through the caller's attribute accessor", () => {
    const prices: Record<number, number> = { 101: 199, 102: 149, 103: 249 };
    const ctx = {
      ...baseCtx,
      attributes: (id: number) => prices[id],
    };
    expect(resolveReference("the cheaper one", ctx)).toEqual({
      kind: "comparative",
      attribute: "cheaper",
      ids: [102, 101, 103],
    });
    expect(resolveReference("the pricier one", ctx)).toEqual({
      kind: "comparative",
      attribute: "pricier",
      ids: [103, 101, 102],
    });
  });

  it("uses the attribute name to pick the winning direction", () => {
    const ratings: Record<number, number> = { 101: 4.1, 102: 4.8, 103: 4.5 };
    const ctx = { ...baseCtx, attributes: (id: number) => ratings[id] };
    const ref = resolveReference("the better rated", ctx);
    expect(ref).toEqual({ kind: "comparative", attribute: "better", ids: [102, 103, 101] });
  });

  it("does not fabricate attributes when the caller supplies none", () => {
    expect(resolveReference("the cheaper one", baseCtx)).toEqual({ kind: "none" });
    const undefinedAccessor = { ...baseCtx, attributes: () => undefined };
    expect(resolveReference("the cheaper one", undefinedAccessor)).toEqual({ kind: "none" });
  });

  it("returns none for a comparative against an empty shown list", () => {
    const ctx = {
      turn: 3,
      shown: [],
      mentioned: [],
      cartIds: [],
      attributes: (id: number) => id,
    };
    expect(resolveReference("the cheaper one", ctx)).toEqual({ kind: "none" });
  });

  it("returns none when the utterance carries no reference", () => {
    expect(resolveReference("do you sell headphones", baseCtx)).toEqual({ kind: "none" });
    expect(resolveReference("", baseCtx)).toEqual({ kind: "none" });
  });
});

describe("constraint propagation", () => {
  it("extracts a budget ceiling", () => {
    expect(propagateConstraints({}, "headphones under $200")).toEqual({ budget: 200 });
    expect(propagateConstraints({}, "something below 75")).toEqual({ budget: 75 });
    expect(propagateConstraints({}, "budget 120")).toEqual({ budget: 120 });
  });

  it("keeps the budget across a later turn that only adds a category", () => {
    const first = propagateConstraints({}, "headphones under $200");
    const second = propagateConstraints(first, "in the audio category");
    expect(second.budget).toBe(200);
    expect(second.category).toBe("audio");
    expect(first).toEqual({ budget: 200 });
  });

  it("never drops a constraint just because it was not repeated", () => {
    const state = propagateConstraints(
      propagateConstraints({ budget: 200 }, "in the audio category"),
      "show me more please",
    );
    expect(state).toEqual({ budget: 200, category: "audio" });
  });

  it("lets an explicitly restated constraint replace the old value", () => {
    const state = propagateConstraints({ budget: 200 }, "actually under $300");
    expect(state.budget).toBe(300);
  });

  it("accumulates excluded ids without duplicates", () => {
    const first = propagateConstraints({}, "exclude 3 and 7");
    expect(first.excludeIds).toEqual([3, 7]);
    const second = propagateConstraints(first, "without 7 and 12");
    expect(second.excludeIds).toEqual([3, 7, 12]);
  });

  it("captures recipient and interest", () => {
    expect(propagateConstraints({}, "a gift for my sister")).toMatchObject({
      recipient: "my sister",
    });
    expect(propagateConstraints({}, "i'm interested in running")).toMatchObject({
      interest: "running",
    });
  });

  it("ignores anything outside the documented vocabulary", () => {
    const previous = { budget: 150, category: "audio" };
    expect(propagateConstraints(previous, "hello there")).toEqual(previous);
    expect(propagateConstraints(previous, "ship it to mars")).toEqual(previous);
  });

  it("leaves the previous map untouched", () => {
    const previous = { budget: 150 };
    const next = propagateConstraints(previous, "in the audio category");
    expect(previous).toEqual({ budget: 150 });
    expect(next).toEqual({ budget: 150, category: "audio" });
  });

  it("is deterministic for identical input", () => {
    const a = propagateConstraints({ budget: 10 }, "in the audio category under $50");
    const b = propagateConstraints({ budget: 10 }, "in the audio category under $50");
    expect(a).toEqual(b);
  });
});
