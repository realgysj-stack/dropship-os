/**
 * Retrieval maths for the conversational assistant.
 *
 * Pure, deterministic and dependency-free: lexical ranking (BM25), hashed n-gram embeddings with
 * cosine similarity, reciprocal rank fusion and softmax. Nothing here reads the clock, the file
 * system, the network or `Math.random`, so the same input always produces the same output — in
 * this process and in any other.
 *
 * See plans/assistant-conversational-math.md, "Module 1 — src/lib/semantic.ts (retrieval maths)".
 */

export type SemanticDoc = { id: number; fields: Record<string, string>; weight?: number };
export type Scored = { id: number; score: number };

/* -------------------------------------------------------------------------------------------
 * Tokenising and stemming
 * ---------------------------------------------------------------------------------------- */

/** Words carrying no retrieval signal. Dropped before stemming so "was" never becomes "wa". */
const STOPWORDS = new Set<string>([
  "a", "about", "above", "after", "again", "all", "also", "am", "an", "and", "any", "are",
  "as", "at", "be", "because", "been", "before", "being", "below", "between", "both", "but",
  "by", "can", "could", "did", "do", "does", "doing", "down", "during", "each", "few", "for",
  "from", "further", "had", "has", "have", "having", "he", "her", "here", "hers", "herself",
  "him", "himself", "his", "how", "i", "if", "in", "into", "is", "it", "its", "itself", "just",
  "me", "more", "most", "my", "myself", "no", "nor", "not", "now", "of", "off", "on", "once",
  "only", "or", "other", "our", "ours", "ourselves", "out", "over", "own", "same", "she",
  "should", "so", "some", "such", "than", "that", "the", "their", "theirs", "them", "themselves",
  "then", "there", "these", "they", "this", "those", "through", "to", "too", "under", "until",
  "up", "very", "was", "we", "were", "what", "when", "where", "which", "while", "who", "whom",
  "why", "will", "with", "would", "you", "your", "yours", "yourself", "yourselves",
]);

const VOWELS = "aeiou";

function isVowel(ch: string): boolean {
  return VOWELS.includes(ch);
}

/**
 * Light, deliberately non-Porter stemming: plurals and a few common suffixes. It is aggressive
 * enough that "headphones", "headphone" and "headphones'" collapse to one term, and predictable
 * enough to reason about by hand.
 */
function stem(word: string): string {
  let w = word;

  // Plurals.
  if (w.length > 4 && w.endsWith("ies")) {
    w = `${w.slice(0, -3)}y`;
  } else if (w.length > 4 && /(s|x|z|ch|sh)es$/.test(w)) {
    w = w.slice(0, -2);
  } else if (w.length > 3 && w.endsWith("s") && !/(ss|us|is)$/.test(w)) {
    w = w.slice(0, -1);
  }

  // Common suffixes. Each needs enough leftover letters to stay a word.
  if (w.length > 5 && w.endsWith("ing")) {
    w = w.slice(0, -3);
    w = undouble(w);
  } else if (w.length > 5 && w.endsWith("ed")) {
    w = w.slice(0, -2);
    w = undouble(w);
  } else if (w.length > 5 && w.endsWith("ly")) {
    w = w.slice(0, -2);
  }

  return w;
}

/**
 * "runn" -> "run": collapse a doubled final consonant when the letter before the pair is a vowel,
 * which is what suffix stripping leaves behind ("running", "stopped", "shipping").
 */
function undouble(w: string): string {
  if (w.length < 3) return w;
  const last = w[w.length - 1];
  const prev = w[w.length - 2];
  if (last !== prev) return w;
  if (isVowel(last)) return w;
  if (last === "l" || last === "s" || last === "z") return w;
  return isVowel(w[w.length - 3]) ? w.slice(0, -1) : w;
}

/**
 * Lowercase, strip punctuation (apostrophes included, so "headphones'" reads as "headphones"),
 * split on whitespace, drop stopwords and stem.
 */
export function tokenize(text: string): string[] {
  if (typeof text !== "string" || text.length === 0) return [];
  const cleaned = text.toLowerCase().replace(/[^a-z0-9]+/g, " ");
  const out: string[] = [];
  for (const raw of cleaned.split(/\s+/)) {
    if (raw.length === 0) continue;
    if (STOPWORDS.has(raw)) continue;
    const stemmed = stem(raw);
    if (stemmed.length > 0) out.push(stemmed);
  }
  return out;
}

/* -------------------------------------------------------------------------------------------
 * Stable hashing (FNV-1a 32-bit)
 * ---------------------------------------------------------------------------------------- */

function fnv1a(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i) & 0xff;
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/* -------------------------------------------------------------------------------------------
 * BM25 lexical index
 * ---------------------------------------------------------------------------------------- */

const K1 = 1.2;
const B = 0.75;

/** Field boosts from the spec; any other field name scores as a description. */
const FIELD_BOOSTS: Record<string, number> = {
  title: 3,
  tags: 2,
  category: 1.5,
  subtitle: 1,
  description: 1,
};

const DEFAULT_FIELD_BOOST = 1;

type Posting = { doc: number; tf: number };

export type LexicalIndex = {
  readonly ids: number[];
  readonly weights: number[];
  /** Sum of unweighted token counts per document. */
  readonly docLengths: number[];
  readonly avgdl: number;
  readonly postings: Map<string, Posting[]>;
  readonly idf: Map<string, number>;
};

export function buildLexicalIndex(docs: SemanticDoc[]): LexicalIndex {
  const ids: number[] = [];
  const weights: number[] = [];
  const docLengths: number[] = [];
  const postings = new Map<string, Posting[]>();
  const docFreq = new Map<string, number>();

  for (let d = 0; d < docs.length; d += 1) {
    const doc = docs[d];
    ids.push(doc.id);
    weights.push(typeof doc.weight === "number" && Number.isFinite(doc.weight) ? doc.weight : 1);

    // term -> summed boosted term frequency across fields
    const termTf = new Map<string, number>();
    let length = 0;

    for (const fieldName of Object.keys(doc.fields ?? {})) {
      const value = doc.fields[fieldName];
      if (typeof value !== "string") continue;
      const tokens = tokenize(value);
      length += tokens.length;
      const boost = FIELD_BOOSTS[fieldName] ?? DEFAULT_FIELD_BOOST;
      for (const token of tokens) {
        termTf.set(token, (termTf.get(token) ?? 0) + boost);
      }
    }

    docLengths.push(length);
    for (const [term, tf] of termTf) {
      const list = postings.get(term);
      if (list) list.push({ doc: d, tf });
      else postings.set(term, [{ doc: d, tf }]);
      docFreq.set(term, (docFreq.get(term) ?? 0) + 1);
    }
  }

  const totalLength = docLengths.reduce((sum, n) => sum + n, 0);
  const avgdl = docLengths.length > 0 ? totalLength / docLengths.length : 0;

  const idf = new Map<string, number>();
  const n = docs.length;
  for (const [term, df] of docFreq) {
    idf.set(term, Math.log(1 + (n - df + 0.5) / (df + 0.5)));
  }

  return { ids, weights, docLengths, avgdl, postings, idf };
}

/**
 * BM25 ranking. Query terms are de-duplicated so a repeated word cannot inflate a score, and
 * ties break on ascending document id so the ordering is total and stable.
 */
export function searchLexical(index: LexicalIndex, query: string, limit: number): Scored[] {
  const max = Math.floor(limit);
  if (!(max > 0)) return [];
  const terms = Array.from(new Set(tokenize(query)));
  if (terms.length === 0 || index.ids.length === 0) return [];

  const scores = new Map<number, number>();
  const avgdl = index.avgdl > 0 ? index.avgdl : 1;

  for (const term of terms) {
    const list = index.postings.get(term);
    const termIdf = index.idf.get(term);
    if (!list || termIdf === undefined) continue;
    for (const posting of list) {
      const dl = index.docLengths[posting.doc];
      const norm = K1 * (1 - B + (B * dl) / avgdl);
      const contribution = (termIdf * (posting.tf * (K1 + 1))) / (posting.tf + norm);
      scores.set(posting.doc, (scores.get(posting.doc) ?? 0) + contribution);
    }
  }

  const results: Scored[] = [];
  for (const [doc, raw] of scores) {
    const score = raw * index.weights[doc];
    if (score > 0) results.push({ id: index.ids[doc], score });
  }
  results.sort((a, b) => (b.score - a.score) || (a.id - b.id));
  return results.slice(0, max);
}

/* -------------------------------------------------------------------------------------------
 * Hashed n-gram embeddings
 * ---------------------------------------------------------------------------------------- */

export const DEFAULT_DIMS = 256;

const UNIGRAM_WEIGHT = 1;
const BIGRAM_WEIGHT = 0.5;
const TRIGRAM_WEIGHT = 0.3;

/**
 * Signed hashing-trick embedding over unigrams, bigrams and character 3-grams, L2 normalised.
 * Bucket and sign come from two independent FNV-1a hashes, so the vector never depends on
 * insertion order or on the JS engine's string hash.
 */
export function embed(text: string, dims: number = DEFAULT_DIMS): Float64Array {
  const size = Math.floor(dims);
  const vector = new Float64Array(size > 0 ? size : 0);
  if (vector.length === 0) return vector;

  const tokens = tokenize(text);
  if (tokens.length === 0) return vector;

  const add = (feature: string, weight: number): void => {
    const bucket = fnv1a(`b:${feature}`) % vector.length;
    const sign = (fnv1a(`s:${feature}`) & 1) === 0 ? 1 : -1;
    vector[bucket] += sign * weight;
  };

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    add(token, UNIGRAM_WEIGHT);
    for (let j = 0; j + 3 <= token.length; j += 1) {
      add(`#${token.slice(j, j + 3)}`, TRIGRAM_WEIGHT);
    }
    if (i + 1 < tokens.length) {
      add(`${token} ${tokens[i + 1]}`, BIGRAM_WEIGHT);
    }
  }

  let sumSquares = 0;
  for (let i = 0; i < vector.length; i += 1) sumSquares += vector[i] * vector[i];
  if (sumSquares > 0) {
    const norm = Math.sqrt(sumSquares);
    for (let i = 0; i < vector.length; i += 1) vector[i] /= norm;
  }
  return vector;
}

/** Cosine similarity. Zero vectors score 0 rather than NaN. Mismatched lengths compare the overlap. */
export function cosine(a: Float64Array, b: Float64Array): number {
  if (!a || !b) return 0;
  const shared = Math.min(a.length, b.length);
  let dot = 0;
  for (let i = 0; i < shared; i += 1) dot += a[i] * b[i];
  let normA = 0;
  for (let i = 0; i < a.length; i += 1) normA += a[i] * a[i];
  let normB = 0;
  for (let i = 0; i < b.length; i += 1) normB += b[i] * b[i];
  if (normA === 0 || normB === 0) return 0;
  const value = dot / (Math.sqrt(normA) * Math.sqrt(normB));
  if (value > 1) return 1;
  if (value < -1) return -1;
  return value;
}

export type VectorIndex = {
  readonly ids: number[];
  readonly weights: number[];
  readonly vectors: Float64Array[];
};

export function buildVectorIndex(docs: SemanticDoc[]): VectorIndex {
  const ids: number[] = [];
  const weights: number[] = [];
  const vectors: Float64Array[] = [];
  for (const doc of docs) {
    ids.push(doc.id);
    weights.push(typeof doc.weight === "number" && Number.isFinite(doc.weight) ? doc.weight : 1);
    const text = Object.keys(doc.fields ?? {})
      .map((field) => doc.fields[field])
      .filter((value): value is string => typeof value === "string")
      .join(" ");
    vectors.push(embed(text));
  }
  return { ids, weights, vectors };
}

/** Cosine ranking against a hashed query embedding. Non-positive similarities are dropped. */
export function searchVectors(index: VectorIndex, query: string, limit: number): Scored[] {
  const max = Math.floor(limit);
  if (!(max > 0)) return [];
  const queryVector = embed(query);
  let queryNorm = 0;
  for (let i = 0; i < queryVector.length; i += 1) queryNorm += queryVector[i] * queryVector[i];
  if (queryNorm === 0) return [];

  const results: Scored[] = [];
  for (let d = 0; d < index.vectors.length; d += 1) {
    const score = cosine(queryVector, index.vectors[d]) * index.weights[d];
    if (score > 0) results.push({ id: index.ids[d], score });
  }
  results.sort((a, b) => (b.score - a.score) || (a.id - b.id));
  return results.slice(0, max);
}

/* -------------------------------------------------------------------------------------------
 * Fusion and normalisation
 * ---------------------------------------------------------------------------------------- */

export const RRF_K = 60;

/**
 * Reciprocal rank fusion: `Σ w_i / (k + rank_i)` with 1-based ranks, rescaled by the maximum a
 * document could reach (first place in every list) so fused scores live in 0..1 and are
 * comparable across queries.
 */
export function fuse(rankings: Scored[][], weights?: number[]): Scored[] {
  if (!Array.isArray(rankings) || rankings.length === 0) return [];

  const scores = new Map<number, number>();
  let maxPossible = 0;

  for (let r = 0; r < rankings.length; r += 1) {
    const weight = weights && typeof weights[r] === "number" ? weights[r] : 1;
    maxPossible += weight / (RRF_K + 1);
    const ranking = rankings[r] ?? [];
    for (let i = 0; i < ranking.length; i += 1) {
      const id = ranking[i].id;
      scores.set(id, (scores.get(id) ?? 0) + weight / (RRF_K + i + 1));
    }
  }

  if (!(maxPossible > 0)) return [];

  const fused: Scored[] = [];
  for (const [id, raw] of scores) {
    const score = raw / maxPossible;
    if (score > 0) fused.push({ id, score });
  }
  fused.sort((a, b) => (b.score - a.score) || (a.id - b.id));
  return fused;
}

/** Softmax over the logits, max-subtracted for numerical stability. Returns a distribution. */
export function normalise(scores: number[], temperature: number = 1): number[] {
  if (!Array.isArray(scores) || scores.length === 0) return [];
  const t = typeof temperature === "number" && temperature > 0 ? temperature : 1;

  let max = -Infinity;
  for (const value of scores) {
    const scaled = value / t;
    if (scaled > max) max = scaled;
  }
  if (!Number.isFinite(max)) {
    // Degenerate input (all -Infinity): fall back to a uniform distribution.
    return scores.map(() => 1 / scores.length);
  }

  const exps = scores.map((value) => Math.exp(value / t - max));
  const total = exps.reduce((sum, value) => sum + value, 0);
  if (!(total > 0) || !Number.isFinite(total)) return scores.map(() => 1 / scores.length);
  return exps.map((value) => value / total);
}

/** Cosine of the two embeddings mapped to 0..1, so it reads as a probability-like number. */
export function similarity(a: string, b: string): number {
  const value = (cosine(embed(a), embed(b)) + 1) / 2;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}
