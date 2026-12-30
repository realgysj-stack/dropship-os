import { describe, expect, it } from "vitest";
import {
  buildLexicalIndex,
  buildVectorIndex,
  cosine,
  embed,
  fuse,
  normalise,
  searchLexical,
  searchVectors,
  similarity,
  tokenize,
  type SemanticDoc,
} from "@/lib/semantic";

/** Hand-computed BM25 idf from the spec formula: ln(1 + (N - df + 0.5) / (df + 0.5)). */
const idf = (n: number, df: number) => Math.log(1 + (n - df + 0.5) / (df + 0.5));

/** Hand-computed BM25 saturation term for tf, with dl/avgdl = 1 (k1 1.2, b 0.75). */
const saturatedTf = (tf: number, k1 = 1.2, b = 0.75) => (tf * (k1 + 1)) / (tf + k1 * (1 - b + b * 1));

describe("tokenize", () => {
  it("lowercases, strips punctuation and stems plurals", () => {
    // "The" is a stopword; "Headphones'" loses its apostrophe and stems to "headphone".
    expect(tokenize("The Headphones' sound")).toEqual(["headphone", "sound"]);
  });

  it("maps plural forms onto one term", () => {
    expect(tokenize("headphone headphones HEADPHONE")).toEqual(["headphone", "headphone", "headphone"]);
  });

  it("drops stopwords", () => {
    expect(tokenize("the a of to and is it")).toEqual([]);
  });

  it("keeps digits and splits on punctuation", () => {
    expect(tokenize("Aurora-2, earbuds!")).toEqual(["aurora", "2", "earbud"]);
  });

  it("light-stems common suffixes", () => {
    expect(tokenize("running")).toEqual(["run"]);
    expect(tokenize("stopped")).toEqual(["stop"]);
    expect(tokenize("boxes")).toEqual(["box"]);
    expect(tokenize("categories")).toEqual(["category"]);
    expect(tokenize("reviewed")).toEqual(["review"]);
  });

  it("leaves words it cannot safely reduce alone", () => {
    expect(tokenize("wireless")).toEqual(["wireless"]);
    expect(tokenize("headphone")).toEqual(["headphone"]);
    expect(tokenize("glass")).toEqual(["glass"]);
  });

  it("returns an empty list for empty input", () => {
    expect(tokenize("")).toEqual([]);
    expect(tokenize("   ")).toEqual([]);
  });
});

describe("BM25 lexical ranking", () => {
  // Each document has two tokens, so dl = avgdl = 2 and the saturation term simplifies to 1.0.
  const docs: SemanticDoc[] = [
    { id: 1, fields: { description: "aurora headphones" } },
    { id: 2, fields: { description: "wireless headphones" } },
    { id: 3, fields: { description: "wireless charger" } },
  ];
  const index = buildLexicalIndex(docs);

  it("scores a rare term above a common one", () => {
    // N = 3. "aurora" appears in 1 doc, "wireless" in 2.
    const auroraIdf = idf(3, 1); // 0.9808293
    const wirelessIdf = idf(3, 2); // 0.4700036
    expect(auroraIdf).toBeGreaterThan(wirelessIdf);

    const results = searchLexical(index, "aurora wireless", 10);
    expect(results.map((r) => r.id)).toEqual([1, 2, 3]);
    expect(results[0].score).toBeCloseTo(auroraIdf * saturatedTf(1), 9);
    expect(results[1].score).toBeCloseTo(wirelessIdf * saturatedTf(1), 9);
    expect(results[2].score).toBeCloseTo(wirelessIdf * saturatedTf(1), 9);
    expect(results[0].score).toBeGreaterThan(results[1].score * 2);
  });

  it("ranks every matching document and omits non-matches", () => {
    const results = searchLexical(index, "headphones", 10);
    // Both docs 1 and 2 contain the term, with identical length, so they tie and break by id.
    expect(results.map((r) => r.id)).toEqual([1, 2]);
    expect(results[0].score).toBeCloseTo(idf(3, 2) * saturatedTf(1), 9);
    expect(searchLexical(index, "telescope", 10)).toEqual([]);
  });

  it("respects the limit", () => {
    expect(searchLexical(index, "wireless headphones", 1)).toHaveLength(1);
    expect(searchLexical(index, "wireless headphones", 0)).toEqual([]);
  });

  it("returns nothing for an empty or stopword-only query", () => {
    expect(searchLexical(index, "", 10)).toEqual([]);
    expect(searchLexical(index, "the of and", 10)).toEqual([]);
  });

  it("counts a repeated query term once", () => {
    const once = searchLexical(index, "aurora", 5);
    const twice = searchLexical(index, "aurora aurora aurora", 5);
    expect(twice[0].score).toBeCloseTo(once[0].score, 12);
  });
});

describe("BM25 field boosts", () => {
  const docs: SemanticDoc[] = [
    { id: 1, fields: { title: "speaker" } },
    { id: 2, fields: { description: "speaker" } },
  ];
  const index = buildLexicalIndex(docs);

  it("ranks a title match above a description match", () => {
    const results = searchLexical(index, "speaker", 10);
    expect(results.map((r) => r.id)).toEqual([1, 2]);
  });

  it("scores the boosted field exactly (title boost 3 against trivially normalised length)", () => {
    // N = 2, df = 2, avgdl = 1 and dl = 1, so the length factor is 1.
    const termIdf = idf(2, 2); // ln(1.2) = 0.1823216
    const results = searchLexical(index, "speaker", 10);
    expect(results[0].score).toBeCloseTo(termIdf * saturatedTf(3), 9);
    expect(results[1].score).toBeCloseTo(termIdf * saturatedTf(1), 9);
  });

  it("scores tags above category, and both above the boost-1 subtitle and description", () => {
    const boosted: SemanticDoc[] = [
      { id: 10, fields: { description: "coupon" } },
      { id: 11, fields: { subtitle: "coupon" } },
      { id: 12, fields: { category: "coupon" } },
      { id: 13, fields: { tags: "coupon" } },
    ];
    const ranked = searchLexical(buildLexicalIndex(boosted), "coupon", 10);
    // subtitle and description share boost 1, so that tie breaks on ascending id.
    expect(ranked.map((r) => r.id)).toEqual([13, 12, 10, 11]);
  });

  it("applies the document weight multiplicatively", () => {
    const weighted: SemanticDoc[] = [
      { id: 1, fields: { description: "speaker" }, weight: 2 },
      { id: 2, fields: { description: "speaker" } },
    ];
    const results = searchLexical(buildLexicalIndex(weighted), "speaker", 10);
    expect(results[0].id).toBe(1);
    expect(results[0].score).toBeCloseTo(results[1].score * 2, 9);
  });
});

describe("embeddings", () => {
  it("is deterministic across calls and instances", () => {
    const a = embed("wireless bluetooth headphones");
    const b = embed("wireless bluetooth headphones");
    expect(Array.from(a)).toEqual(Array.from(b));
  });

  it("defaults to 256 dimensions", () => {
    expect(embed("speaker").length).toBe(256);
    expect(embed("speaker", 64).length).toBe(64);
  });

  it("is L2 normalised to unit length", () => {
    const vector = embed("stainless steel water bottle with a wide mouth");
    let sumSquares = 0;
    for (const value of vector) sumSquares += value * value;
    expect(Math.sqrt(sumSquares)).toBeCloseTo(1, 12);
  });

  it("uses signed contributions", () => {
    const vector = embed("aurora wireless bluetooth headphones for running");
    let positive = 0;
    let negative = 0;
    for (const value of vector) {
      if (value > 0) positive += 1;
      if (value < 0) negative += 1;
    }
    expect(positive).toBeGreaterThan(0);
    expect(negative).toBeGreaterThan(0);
  });

  it("returns a zero vector for empty or stopword-only text", () => {
    for (const empty of [embed(""), embed("the of and")]) {
      expect(empty.length).toBe(256);
      expect(Array.from(empty).every((value) => value === 0)).toBe(true);
    }
  });

  it("differs between unrelated texts", () => {
    const a = embed("wireless headphones");
    const b = embed("stainless steel water bottle");
    expect(cosine(a, b)).toBeLessThan(0.9);
    expect(cosine(a, embed("wireless headphones"))).toBeCloseTo(1, 12);
  });
});

describe("cosine", () => {
  it("guards zero vectors", () => {
    const zero = new Float64Array([0, 0, 0]);
    expect(cosine(zero, new Float64Array([1, 0, 0]))).toBe(0);
    expect(cosine(zero, zero)).toBe(0);
  });

  it("returns 1 for identical and -1 for opposite vectors", () => {
    expect(cosine(new Float64Array([0.6, 0.8]), new Float64Array([0.6, 0.8]))).toBeCloseTo(1, 12);
    expect(cosine(new Float64Array([1, 0]), new Float64Array([-1, 0]))).toBeCloseTo(-1, 12);
  });

  it("returns 0 for orthogonal vectors", () => {
    expect(cosine(new Float64Array([1, 0]), new Float64Array([0, 1]))).toBeCloseTo(0, 12);
  });

  it("matches the hand-computed value for a simple pair", () => {
    // dot = 1*3 + 2*4 = 11; |a| = sqrt(5), |b| = 5; cos = 11 / (sqrt(5) * 5).
    const expected = 11 / (Math.sqrt(5) * 5);
    expect(cosine(new Float64Array([1, 2]), new Float64Array([3, 4]))).toBeCloseTo(expected, 12);
  });
});

describe("vector index search", () => {
  const docs: SemanticDoc[] = [
    { id: 1, fields: { title: "Wireless Bluetooth Headphones", description: "over ear headphones" } },
    { id: 2, fields: { title: "Stainless Steel Water Bottle", description: "insulated bottle" } },
    { id: 3, fields: { title: "Yoga Mat", description: "non slip exercise mat" } },
  ];
  const index = buildVectorIndex(docs);

  it("puts the closest document first", () => {
    const results = searchVectors(index, "bluetooth headphones", 3);
    expect(results[0].id).toBe(1);
  });

  it("respects the limit and drops non-positive matches", () => {
    const results = searchVectors(index, "bluetooth headphones", 1);
    expect(results).toHaveLength(1);
    expect(results[0].score).toBeGreaterThan(0);
    expect(results[0].score).toBeLessThanOrEqual(1);
  });

  it("returns nothing for an empty query", () => {
    expect(searchVectors(index, "", 3)).toEqual([]);
  });
});

describe("reciprocal rank fusion", () => {
  const scored = (...ids: number[]) => ids.map((id, i) => ({ id, score: 100 - i }));

  it("rewards documents ranked well by every list", () => {
    const fused = fuse([scored(1, 2), scored(2, 1), scored(1, 2)]);
    expect(fused.map((r) => r.id)).toEqual([1, 2]);
    // id 1 is first, second and first: (2/61 + 1/62) / (3/61).
    const expected = (2 / 61 + 1 / 62) / (3 / 61);
    expect(fused[0].score).toBeCloseTo(expected, 12);
    // id 2 is second, first and second: (1/61 + 2/62) / (3/61).
    expect(fused[1].score).toBeCloseTo((1 / 61 + 2 / 62) / (3 / 61), 12);
  });

  it("rescales into 0..1 with a top score of exactly 1", () => {
    const fused = fuse([scored(5, 6)]);
    expect(fused[0].score).toBeCloseTo(1, 12);
    // Second place in a single list: (1/62) / (1/61).
    expect(fused[1].score).toBeCloseTo(61 / 62, 12);
    for (const item of fused) {
      expect(item.score).toBeGreaterThan(0);
      expect(item.score).toBeLessThanOrEqual(1);
    }
  });

  it("weights the lists", () => {
    const fused = fuse([scored(1), scored(2)], [3, 1]);
    // id 1: 3/61; id 2: 1/61; max = 4/61.
    expect(fused[0]).toEqual({ id: 1, score: 3 / 4 });
    expect(fused[1].score).toBeCloseTo(1 / 4, 12);
  });

  it("handles empty input and ties deterministically", () => {
    expect(fuse([])).toEqual([]);
    expect(fuse([[], []])).toEqual([]);
    // Both appear once at rank 1, so the tie breaks on ascending id.
    expect(fuse([scored(7), scored(7)]).map((r) => r.id)).toEqual([7]);
    expect(fuse([scored(3), scored(4)]).map((r) => r.id)).toEqual([3, 4]);
  });
});

describe("softmax normalise", () => {
  it("returns a distribution summing to 1", () => {
    const out = normalise([1, 2, 3]);
    expect(out.reduce((sum, v) => sum + v, 0)).toBeCloseTo(1, 12);
    // e^0, e^1, e^2 divided by their sum.
    const total = 1 + Math.E + Math.E * Math.E;
    expect(out[0]).toBeCloseTo(1 / total, 12);
    expect(out[1]).toBeCloseTo(Math.E / total, 12);
    expect(out[2]).toBeCloseTo((Math.E * Math.E) / total, 12);
    expect(out[2]).toBeGreaterThan(out[1]);
    expect(out[1]).toBeGreaterThan(out[0]);
  });

  it("is stable on large logits", () => {
    const out = normalise([1000, 1001]);
    const denom = 1 + Math.E;
    expect(out[0]).toBeCloseTo(1 / denom, 12);
    expect(out[1]).toBeCloseTo(Math.E / denom, 12);
    expect(out.every((v) => Number.isFinite(v))).toBe(true);
    // Extreme separation must not produce NaN.
    const extreme = normalise([1e6, -1e6]);
    expect(extreme.every((v) => Number.isFinite(v))).toBe(true);
    expect(extreme.reduce((sum, v) => sum + v, 0)).toBeCloseTo(1, 12);
  });

  it("smooths with temperature", () => {
    const out = normalise([1, 2], 2);
    const a = Math.exp(0.5);
    const b = Math.exp(1);
    expect(out[0]).toBeCloseTo(a / (a + b), 12);
    expect(out[1]).toBeCloseTo(b / (a + b), 12);
  });

  it("splits equal logits evenly and handles empty input", () => {
    expect(normalise([5, 5])).toEqual([0.5, 0.5]);
    expect(normalise([])).toEqual([]);
  });
});

describe("similarity", () => {
  it("maps identical text near 1 and stays in 0..1", () => {
    const same = similarity("wireless headphones", "wireless headphones");
    expect(same).toBeCloseTo(1, 9);
    expect(same).toBeLessThanOrEqual(1);
  });

  it("is (cos + 1) / 2 for a known pair", () => {
    const a = "bluetooth headphones";
    const b = "noise cancelling headphones";
    const cos = cosine(embed(a), embed(b));
    const expected = Math.min(1, Math.max(0, (cos + 1) / 2));
    expect(similarity(a, b)).toBeCloseTo(expected, 12);
  });

  it("separates unrelated text but never leaves 0..1", () => {
    const value = similarity("wireless headphones", "stainless steel water bottle");
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThanOrEqual(1);
    expect(value).toBeLessThan(similarity("wireless headphones", "wireless headphone"));
  });

  it("is 0.5 for two empty inputs, which have zero cosine", () => {
    expect(similarity("", "")).toBeCloseTo(0.5, 12);
  });
});

describe("determinism and performance", () => {
  const makeDocs = (count: number): SemanticDoc[] =>
    Array.from({ length: count }, (_, i) => ({
      id: i + 1,
      fields: {
        title: `Product ${i % 37} model ${i % 11}`,
        description: `A reliable device number ${i % 13} for everyday use in category ${i % 7}`,
        category: ["audio", "home", "outdoor", "fitness", "kitchen"][i % 5],
        tags: `tag${i % 9} tag${i % 4}`,
      },
    }));

  it("builds byte-identical indexes and rankings on repeat", () => {
    const docs = makeDocs(20);
    const first = searchLexical(buildLexicalIndex(docs), "reliable device category", 5);
    const second = searchLexical(buildLexicalIndex(docs), "reliable device category", 5);
    expect(first).toEqual(second);
    expect(Array.from(embed("deterministic ranking"))).toEqual(Array.from(embed("deterministic ranking")));
  });

  it("indexes 500 documents and runs 50 queries in well under a second", () => {
    const docs = makeDocs(500);
    const queries = Array.from({ length: 50 }, (_, i) => `reliable device ${i % 13} category audio`);
    const started = performance.now();
    const lex = buildLexicalIndex(docs);
    const vec = buildVectorIndex(docs);
    for (const query of queries) {
      searchLexical(lex, query, 10);
      searchVectors(vec, query, 10);
    }
    const elapsed = performance.now() - started;
    expect(elapsed).toBeLessThan(1000);
  });
});
