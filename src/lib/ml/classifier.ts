/**
 * A softmax (multinomial logistic regression) pattern classifier over hashed text features.
 *
 * This is the pattern-recognition half of "CNN or pattern recognition": for short shop messages a
 * linear model over word and character n-grams is accurate, trains in well under a second on a CPU,
 * and needs no native dependency, which is what makes it runnable as a Render cron job. A
 * convolutional network would add a tensor runtime and GPU cost without improving intent routing at
 * this vocabulary size.
 *
 * Training is deterministic for a given seed, so a run recorded in MongoDB can be reproduced.
 */
import { FEATURE_DIM, extractFeatures, type FeatureVector } from "./features";

export type LabelledExample = { text: string; intent: string };

export type IntentModel = {
  labels: string[];
  featureDim: number;
  /** Row-major weights, `labels.length` rows of `featureDim`. */
  weights: Float32Array;
  bias: Float32Array;
};

export type TrainOptions = {
  epochs?: number;
  learningRate?: number;
  l2?: number;
  seed?: number;
};

export type Prediction = {
  intent: string;
  confidence: number;
  scores: { intent: string; probability: number }[];
};

export type ClassMetrics = { intent: string; precision: number; recall: number; f1: number; support: number };

export type Evaluation = {
  accuracy: number;
  /** Top-3 hit rate: the right intent is among the three most likely. The routing metric that matters. */
  top3Accuracy: number;
  total: number;
  perClass: ClassMetrics[];
  /** confusion[actual][predicted] counts, both indexed by `labels`. */
  confusion: number[][];
  labels: string[];
};

/** Small deterministic PRNG so shuffling is reproducible from the run's seed. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: T[], random: () => number): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap]!, copy[index]!];
  }
  return copy;
}

function softmax(scores: number[]): number[] {
  const max = Math.max(...scores);
  const exps = scores.map((score) => Math.exp(score - max));
  const total = exps.reduce((sum, value) => sum + value, 0) || 1;
  return exps.map((value) => value / total);
}

function emptyModel(labels: string[]): IntentModel {
  return {
    labels,
    featureDim: FEATURE_DIM,
    weights: new Float32Array(labels.length * FEATURE_DIM),
    bias: new Float32Array(labels.length),
  };
}

/** Sparse forward pass: only the active features contribute to a score. */
function scoresFor(model: IntentModel, features: FeatureVector): number[] {
  const scores = new Array<number>(model.labels.length).fill(0);
  for (let label = 0; label < model.labels.length; label += 1) {
    scores[label] = model.bias[label]!;
  }
  for (let position = 0; position < features.indices.length; position += 1) {
    const index = features.indices[position]!;
    const value = features.values[position]!;
    for (let label = 0; label < model.labels.length; label += 1) {
      scores[label] += model.weights[label * model.featureDim + index]! * value;
    }
  }
  return scores;
}

/**
 * Mini-batch SGD on cross-entropy. Batches keep the update stable on a corpus where one intent has
 * more examples than another; the L2 term is applied to active features only, which is exact for
 * the features an example touches and keeps the cost proportional to its length.
 */
export function trainClassifier(examples: LabelledExample[], options: TrainOptions = {}): IntentModel {
  if (examples.length === 0) throw new Error("Cannot train on an empty dataset.");
  const epochs = options.epochs ?? 400;
  const learningRate = options.learningRate ?? 2;
  const l2 = options.l2 ?? 0.0002;
  const seed = options.seed ?? 20261230;

  const labels = [...new Set(examples.map((example) => example.intent))].sort();
  const labelIndex = new Map(labels.map((label, index) => [label, index]));
  const model = emptyModel(labels);
  const prepared = examples.map((example) => ({
    features: extractFeatures(example.text),
    label: labelIndex.get(example.intent)!,
  }));

  const random = mulberry32(seed);
  const batchSize = 16;
  let step = 0;
  for (let epoch = 0; epoch < epochs; epoch += 1) {
    const order = shuffled(prepared, random);
    for (let start = 0; start < order.length; start += batchSize) {
      const batch = order.slice(start, start + batchSize);
      const weightGrad = new Map<string, number>();
      const biasGrad = new Array<number>(labels.length).fill(0);
      for (const example of batch) {
        const probabilities = softmax(scoresFor(model, example.features));
        for (let label = 0; label < labels.length; label += 1) {
          const error = probabilities[label]! - (label === example.label ? 1 : 0);
          if (error === 0) continue;
          biasGrad[label] += error;
          for (let position = 0; position < example.features.indices.length; position += 1) {
            const index = example.features.indices[position]!;
            const key = `${label}:${index}`;
            weightGrad.set(key, (weightGrad.get(key) ?? 0) + error * example.features.values[position]!);
          }
        }
      }
      step += 1;
      // A gentle decay keeps the last epochs from overshooting a good solution.
      const rate = learningRate / (1 + 0.01 * step);
      for (let label = 0; label < labels.length; label += 1) {
        model.bias[label] = model.bias[label]! - rate * (biasGrad[label]! / batch.length);
      }
      for (const [key, gradient] of weightGrad) {
        const [labelText, indexText] = key.split(":");
        const label = Number(labelText);
        const index = Number(indexText);
        const offset = label * model.featureDim + index;
        const current = model.weights[offset]!;
        model.weights[offset] = current - rate * (gradient / batch.length + l2 * current);
      }
    }
  }
  return model;
}

export function predictIntent(model: IntentModel, text: string): Prediction {
  const probabilities = softmax(scoresFor(model, extractFeatures(text)));
  let best = 0;
  for (let index = 1; index < probabilities.length; index += 1) {
    if (probabilities[index]! > probabilities[best]!) best = index;
  }
  return {
    intent: model.labels[best]!,
    confidence: Number(probabilities[best]!.toFixed(4)),
    scores: model.labels
      .map((intent, index) => ({ intent, probability: Number(probabilities[index]!.toFixed(4)) }))
      .sort((a, b) => b.probability - a.probability),
  };
}

export function evaluateClassifier(model: IntentModel, examples: LabelledExample[]): Evaluation {
  const labels = model.labels;
  const index = new Map(labels.map((label, position) => [label, position]));
  const confusion = labels.map(() => new Array<number>(labels.length).fill(0));
  let correct = 0;
  let top3Correct = 0;
  for (const example of examples) {
    const prediction = predictIntent(model, example.text);
    const predicted = prediction.intent;
    if (prediction.scores.slice(0, 3).some((score) => score.intent === example.intent)) top3Correct += 1;
    const actualIndex = index.get(example.intent);
    const predictedIndex = index.get(predicted);
    if (actualIndex == null || predictedIndex == null) continue;
    confusion[actualIndex]![predictedIndex] += 1;
    if (actualIndex === predictedIndex) correct += 1;
  }

  const perClass: ClassMetrics[] = labels.map((label, labelIndex) => {
    const truePositives = confusion[labelIndex]![labelIndex]!;
    const predictedTotal = confusion.reduce((sum, row) => sum + row[labelIndex]!, 0);
    const actualTotal = confusion[labelIndex]!.reduce((sum, value) => sum + value, 0);
    const precision = predictedTotal === 0 ? 0 : truePositives / predictedTotal;
    const recall = actualTotal === 0 ? 0 : truePositives / actualTotal;
    const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
    return {
      intent: label,
      precision: Number(precision.toFixed(3)),
      recall: Number(recall.toFixed(3)),
      f1: Number(f1.toFixed(3)),
      support: actualTotal,
    };
  });

  return {
    accuracy: examples.length === 0 ? 0 : Number((correct / examples.length).toFixed(4)),
    top3Accuracy: examples.length === 0 ? 0 : Number((top3Correct / examples.length).toFixed(4)),
    total: examples.length,
    perClass,
    confusion,
    labels,
  };
}

/** Weights travel to MongoDB as base64 float32 buffers: compact, exact and trivially reversible. */
export function encodeModel(model: IntentModel): { weights: string; bias: string } {
  return {
    weights: Buffer.from(model.weights.buffer, model.weights.byteOffset, model.weights.byteLength).toString("base64"),
    bias: Buffer.from(model.bias.buffer, model.bias.byteOffset, model.bias.byteLength).toString("base64"),
  };
}

function decodeFloat32(value: string, expected: number): Float32Array {
  const buffer = Buffer.from(value, "base64");
  if (buffer.byteLength !== expected * 4) throw new Error("Stored model has the wrong shape.");
  return new Float32Array(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength));
}

export function decodeModel(input: {
  labels: string[];
  featureDim: number;
  weights: string;
  bias: string;
}): IntentModel {
  return {
    labels: [...input.labels],
    featureDim: input.featureDim,
    weights: decodeFloat32(input.weights, input.labels.length * input.featureDim),
    bias: decodeFloat32(input.bias, input.labels.length),
  };
}
