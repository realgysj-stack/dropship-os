import { describe, expect, it } from "vitest";
import type { Intent } from "@/lib/assistant";
import {
  decodeModel,
  encodeModel,
  evaluateClassifier,
  predictIntent,
  trainClassifier,
} from "@/lib/ml/classifier";
import { extractFeatures } from "@/lib/ml/features";
import { INTENT_LABELS, SEED_EXAMPLES } from "@/lib/ml/intent-dataset";
import { splitStratified, trainIntentModel } from "@/lib/ml/intent-training";
import type {
  StoredModelRecord,
  TrainingRunRecord,
  TrainingSample,
  TrainingStore,
} from "@/lib/mongo/training";

/** An in-memory stand-in for the MongoDB store, so the pipeline is verifiable without a cluster. */
function memoryStore() {
  const runs: TrainingRunRecord[] = [];
  const models: StoredModelRecord[] = [];
  const samples = new Map<string, TrainingSample>();
  let counter = 0;
  const store: TrainingStore = {
    async saveRun(run) {
      counter += 1;
      const id = `run-${counter}`;
      runs.push({ ...run, id });
      return id;
    },
    async saveModel(model) {
      counter += 1;
      const id = `model-${counter}`;
      models.push({ ...model, id });
      return id;
    },
    async latestModel() {
      return models.length > 0 ? models[models.length - 1]! : null;
    },
    async listRuns(limit) {
      return [...runs].reverse().slice(0, limit);
    },
    async upsertSamples(entries) {
      let inserted = 0;
      for (const entry of entries) {
        const key = `${entry.intent}\u0000${entry.text}`;
        if (samples.has(key)) continue;
        samples.set(key, entry);
        inserted += 1;
      }
      return inserted;
    },
    async readSamples(limit) {
      return [...samples.values()].slice(0, limit);
    },
  };
  return { store, runs, models, samples };
}

describe("text features", () => {
  it("is deterministic and L2-normalised", () => {
    const first = extractFeatures("Where is my order?");
    const second = extractFeatures("where is my order");
    expect(first.indices).toEqual(second.indices);
    expect(first.values).toEqual(second.values);
    const norm = Math.sqrt(first.values.reduce((sum, value) => sum + value * value, 0));
    expect(norm).toBeCloseTo(1, 5);
  });

  it("keeps a typo close to the word it misspells", () => {
    const correct = new Set(extractFeatures("headphones").indices);
    const typo = new Set(extractFeatures("headphonez").indices);
    const shared = [...typo].filter((index) => correct.has(index));
    expect(shared.length).toBeGreaterThan(0);
  });

  it("gives different text different features", () => {
    expect(extractFeatures("refund").indices).not.toEqual(extractFeatures("shipping").indices);
  });
});

describe("labelled corpus", () => {
  it("covers every intent the assistant can return", () => {
    // The compiler fails this literal if the assistant gains an intent without the list growing.
    const exhaustive: Record<Intent, true> = {
      greeting: true,
      thanks: true,
      cart: true,
      order_tracking: true,
      returns: true,
      shipping: true,
      discount: true,
      price_stock: true,
      recommend: true,
      compare: true,
      order_lookup: true,
      human: true,
      identity: true,
      merchant: true,
      complaint: true,
      smalltalk: true,
      damaged: true,
      search: true,
    };
    expect([...INTENT_LABELS].sort()).toEqual(Object.keys(exhaustive).sort());
  });

  it("has enough examples per intent to learn from", () => {
    const counts = new Map<string, number>();
    for (const example of SEED_EXAMPLES) counts.set(example.intent, (counts.get(example.intent) ?? 0) + 1);
    for (const label of INTENT_LABELS) expect(counts.get(label) ?? 0).toBeGreaterThanOrEqual(8);
  });
});

describe("classifier", () => {
  it("fits separable data and generalises to a close paraphrase", () => {
    const examples = [
      { text: "where is my order", intent: "order_tracking" },
      { text: "track my parcel", intent: "order_tracking" },
      { text: "has my order shipped", intent: "order_tracking" },
      { text: "i need a refund", intent: "returns" },
      { text: "start a return", intent: "returns" },
      { text: "send this back for a refund", intent: "returns" },
      { text: "how much is shipping", intent: "shipping" },
      { text: "delivery cost please", intent: "shipping" },
      { text: "do you ship abroad", intent: "shipping" },
    ];
    const model = trainClassifier(examples, { epochs: 120, seed: 3 });
    expect(evaluateClassifier(model, examples).accuracy).toBe(1);
    expect(predictIntent(model, "can you track my parcel").intent).toBe("order_tracking");
  });

  it("round-trips stored weights exactly", () => {
    const model = trainClassifier(SEED_EXAMPLES.slice(0, 40), { epochs: 5 });
    const stored = encodeModel(model);
    const restored = decodeModel({
      labels: model.labels,
      featureDim: model.featureDim,
      ...stored,
    });
    expect([...restored.weights]).toEqual([...model.weights]);
    expect([...restored.bias]).toEqual([...model.bias]);
    const text = "where is my order";
    expect(predictIntent(restored, text)).toEqual(predictIntent(model, text));
  });

  it("refuses a stored model whose shape does not match its labels", () => {
    const model = trainClassifier(SEED_EXAMPLES.slice(0, 40), { epochs: 5 });
    const stored = encodeModel(model);
    expect(() =>
      decodeModel({ labels: [...model.labels, "extra"], featureDim: model.featureDim, ...stored }),
    ).toThrow(/wrong shape/);
  });
});

describe("stratified split", () => {
  it("keeps every intent in training and holds out a validation slice", () => {
    const examples = SEED_EXAMPLES.map((example) => ({ text: example.text, intent: example.intent as string }));
    const { train, validation } = splitStratified(examples, 0.2);

    expect(train.length).toBeGreaterThan(0);
    expect(validation.length).toBeGreaterThan(0);
    expect(train.length + validation.length).toBe(examples.length);
    const trainLabels = new Set(train.map((example) => example.intent));
    for (const label of INTENT_LABELS) expect(trainLabels.has(label)).toBe(true);
    const trainTexts = new Set(train.map((example) => example.text));
    for (const example of validation) expect(trainTexts.has(example.text)).toBe(false);
  });
});

describe("training run", () => {
  it("saves the samples, the run and the model, in that order of usefulness", async () => {
    const { store, runs, models, samples } = memoryStore();
    const feedback = [{ text: "my mug arrived cracked", intent: "damaged" }];
    const result = await trainIntentModel({
      feedback,
      store,
      epochs: 40,
      now: () => new Date("2026-12-30T12:00:00.000Z"),
    });

    expect(runs.length).toBe(1);
    expect(models.length).toBe(1);
    expect(result.run.modelId).toBe(models[0]?.id);
    expect(result.run.status).toBe("succeeded");
    expect(result.run.metrics?.accuracy).toBeGreaterThan(0);
    expect(result.run.metrics?.top3Accuracy).toBeGreaterThanOrEqual(result.run.metrics!.accuracy);
    expect(result.feedbackCount).toBe(1);
    expect(samples.size).toBeGreaterThan(SEED_EXAMPLES.length - 1);
    expect([...samples.values()].some((sample) => sample.text === "my mug arrived cracked")).toBe(true);

    const latest = await store.latestModel();
    expect(latest).toBeTruthy();
    const restored = decodeModel(latest!);
    expect(restored.labels).toEqual(result.model.labels);
    expect(predictIntent(restored, "where is my order").intent).toBeDefined();
  });

  it("ignores feedback labelled with an intent the assistant does not have", async () => {
    const result = await trainIntentModel({
      feedback: [{ text: "tell me a joke", intent: "jokes" }],
      epochs: 20,
    });
    expect(result.feedbackCount).toBe(0);
    expect(result.model.labels).not.toContain("jokes");
  });

  it(
    "meets the accuracy floors the training job enforces",
    async () => {
      const result = await trainIntentModel();
      expect(result.evaluation.accuracy).toBeGreaterThanOrEqual(0.55);
      expect(result.evaluation.top3Accuracy).toBeGreaterThanOrEqual(0.8);
      expect(result.validationCount).toBeGreaterThan(20);
      expect(result.model.labels.length).toBe(INTENT_LABELS.length);
    },
    120_000,
  );
});
