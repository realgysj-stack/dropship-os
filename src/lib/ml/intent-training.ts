/**
 * One complete training run: split, fit, evaluate, persist.
 *
 * Kept free of any database import at runtime so a run can be verified in a unit test with a fake
 * store, and so the same function is the only path used by the Render training job and by any
 * future in-app retrain.
 */
import {
  evaluateClassifier,
  encodeModel,
  trainClassifier,
  type IntentModel,
  type LabelledExample,
  type Evaluation,
} from "./classifier";
import { INTENT_LABELS, SEED_EXAMPLES, type SeedExample } from "./intent-dataset";
import type { TrainingRunRecord, TrainingSample, TrainingStore } from "../mongo/training";

export type TrainIntentOptions = {
  /** Extra labelled examples, typically shopper corrections collected in MongoDB. */
  feedback?: LabelledExample[];
  store?: TrainingStore | null;
  epochs?: number;
  learningRate?: number;
  l2?: number;
  seed?: number;
  /** Share of each label held out for honest evaluation. At least one example per label is kept. */
  validationShare?: number;
  now?: () => Date;
};

export type TrainIntentResult = {
  model: IntentModel;
  evaluation: Evaluation;
  run: TrainingRunRecord;
  trainCount: number;
  validationCount: number;
  feedbackCount: number;
};

function isKnownLabel(intent: string): boolean {
  return (INTENT_LABELS as readonly string[]).includes(intent);
}

/**
 * Stratified deterministic split: for each label the last examples become validation. Every label
 * keeps at least one training example, so a rare intent is never unlearnable.
 */
export function splitStratified(
  examples: LabelledExample[],
  validationShare: number,
): { train: LabelledExample[]; validation: LabelledExample[] } {
  const share = Math.max(0.05, Math.min(validationShare, 0.5));
  const byLabel = new Map<string, LabelledExample[]>();
  for (const example of examples) {
    const bucket = byLabel.get(example.intent) ?? [];
    bucket.push(example);
    byLabel.set(example.intent, bucket);
  }
  const train: LabelledExample[] = [];
  const validation: LabelledExample[] = [];
  for (const label of [...byLabel.keys()].sort()) {
    const bucket = byLabel.get(label)!;
    const heldOut = bucket.length <= 2 ? 0 : Math.min(bucket.length - 1, Math.round(bucket.length * share));
    const cut = bucket.length - heldOut;
    train.push(...bucket.slice(0, cut));
    validation.push(...bucket.slice(cut));
  }
  return { train, validation };
}

export async function trainIntentModel(options: TrainIntentOptions = {}): Promise<TrainIntentResult> {
  const startedAt = (options.now ?? (() => new Date()))().toISOString();
  const feedback: LabelledExample[] = (options.feedback ?? []).filter((example) => isKnownLabel(example.intent));
  const seen = new Set<string>();
  const examples: LabelledExample[] = [];
  const samples: TrainingSample[] = [];
  for (const example of [...(SEED_EXAMPLES as SeedExample[]), ...feedback]) {
    const key = `${example.intent}\u0000${example.text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    examples.push({ text: example.text, intent: example.intent });
    samples.push({
      text: example.text,
      intent: example.intent,
      source: (SEED_EXAMPLES as SeedExample[]).some((seed) => seed.text === example.text) ? "seed" : "feedback",
      createdAt: startedAt,
    });
  }

  const { train, validation } = splitStratified(examples, options.validationShare ?? 0.2);
  const model = trainClassifier(train, {
    epochs: options.epochs,
    learningRate: options.learningRate,
    l2: options.l2,
    seed: options.seed,
  });
  const evaluation = evaluateClassifier(model, validation.length > 0 ? validation : train);
  const macroF1 =
    evaluation.perClass.length === 0
      ? 0
      : Number(
          (
            evaluation.perClass.reduce((sum, entry) => sum + entry.f1, 0) / evaluation.perClass.length
          ).toFixed(4),
        );

  const store = options.store ?? null;
  let modelId: string | null = null;
  const config = {
    epochs: options.epochs ?? 400,
    learningRate: options.learningRate ?? 2,
    seed: options.seed ?? 20261230,
    l2: options.l2 ?? 0.0002,
    validationShare: options.validationShare ?? 0.2,
    algorithm: "softmax-regression/hashed-ngrams",
  };

  if (store) {
    modelId = await store.saveModel({
      runId: null,
      createdAt: startedAt,
      labels: model.labels,
      featureDim: model.featureDim,
      ...encodeModel(model),
      accuracy: evaluation.accuracy,
    });
    await store.upsertSamples(samples);
  }

  const run: TrainingRunRecord = {
    id: "",
    startedAt,
    finishedAt: (options.now ?? (() => new Date()))().toISOString(),
    status: "succeeded",
    modelId,
    config,
    dataset: {
      train: train.length,
      validation: validation.length,
      labels: model.labels.length,
      feedback: feedback.length,
    },
    metrics: {
      accuracy: evaluation.accuracy,
      top3Accuracy: evaluation.top3Accuracy,
      macroF1,
      perClass: evaluation.perClass,
    },
    error: null,
  };

  if (store) run.id = await store.saveRun(run);

  return {
    model,
    evaluation,
    run,
    trainCount: train.length,
    validationCount: validation.length,
    feedbackCount: feedback.length,
  };
}
