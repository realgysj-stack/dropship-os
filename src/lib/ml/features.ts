/**
 * Text features for the intent pattern recogniser.
 *
 * The classifier is deliberately dependency-free: every word and character pattern is hashed into
 * a fixed-width vector, so training runs in a plain Node process with no tensor runtime and no
 * model download. Hashing can collide, which only ever costs a little accuracy, never correctness
 * of the surrounding assistant: this model is advisory and the deterministic rules still answer.
 */

/** Width of the hashed feature space. Large enough that collisions stay rare for shop language. */
export const FEATURE_DIM = 4096;

export type FeatureVector = {
  /** Sorted, unique feature indices. */
  indices: number[];
  /** Value per index, L2-normalised so a long sentence does not dominate a short one. */
  values: number[];
};

/** Lowercase, strip punctuation that carries no intent, collapse whitespace. */
export function normaliseText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[^a-z0-9' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** FNV-1a, 32-bit, kept in one place so feature hashes never depend on the platform. */
function hash32(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function bucket(feature: string): number {
  return hash32(feature) % FEATURE_DIM;
}

/**
 * Word unigrams and bigrams catch phrasing ("track my order"), character trigrams catch typos and
 * morphology ("headphonez", "returned"), which is the part a bag-of-words model misses.
 */
export function extractFeatures(text: string): FeatureVector {
  const normalised = normaliseText(text);
  const counts = new Map<number, number>();
  const add = (feature: string, weight: number): void => {
    const index = bucket(feature);
    counts.set(index, (counts.get(index) ?? 0) + weight);
  };

  const words = normalised.split(" ").filter(Boolean);
  for (const word of words) {
    add(`w:${word}`, 1);
    const padded = `^${word}$`;
    for (let index = 0; index + 3 <= padded.length; index += 1) {
      add(`c:${padded.slice(index, index + 3)}`, 0.5);
    }
  }
  for (let index = 0; index + 1 < words.length; index += 1) {
    add(`b:${words[index]} ${words[index + 1]}`, 0.75);
  }

  const indices = [...counts.keys()].sort((a, b) => a - b);
  const raw = indices.map((index) => counts.get(index) ?? 0);
  const norm = Math.sqrt(raw.reduce((total, value) => total + value * value, 0)) || 1;
  return { indices, values: raw.map((value) => value / norm) };
}
