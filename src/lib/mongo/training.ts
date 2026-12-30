/**
 * MongoDB persistence for the intent pattern recogniser.
 *
 * Three collections, one job each:
 * - `assistant_training_samples` holds the labelled words themselves, so training data grows and
 *   stays auditable instead of living only in the source tree.
 * - `assistant_training_runs` records every training attempt with its configuration and metrics,
 *   which is how a bad model is diagnosed later.
 * - `assistant_intent_models` stores the weights themselves, newest first, so the API can serve the
 *   latest trained model without retraining on the web dyno.
 *
 * The store is an interface: training and tests use an in-memory implementation, so no cluster is
 * needed to verify the pipeline.
 */
import type { MongoConfig } from "./config";
import { mongoClient } from "./store";

export type TrainingSample = {
  text: string;
  intent: string;
  source: "seed" | "feedback";
  createdAt: string;
};

export type TrainingRunRecord = {
  id: string;
  startedAt: string;
  finishedAt: string;
  status: "succeeded" | "failed";
  modelId: string | null;
  config: Record<string, unknown>;
  dataset: { train: number; validation: number; labels: number; feedback: number };
  metrics: {
    accuracy: number;
    top3Accuracy: number;
    macroF1: number;
    perClass: { intent: string; precision: number; recall: number; f1: number; support: number }[];
  } | null;
  error: string | null;
};

export type StoredModelRecord = {
  id: string;
  runId: string | null;
  createdAt: string;
  labels: string[];
  featureDim: number;
  weights: string;
  bias: string;
  accuracy: number | null;
};

export type TrainingStore = {
  saveRun(run: Omit<TrainingRunRecord, "id">): Promise<string>;
  saveModel(model: Omit<StoredModelRecord, "id">): Promise<string>;
  latestModel(): Promise<StoredModelRecord | null>;
  listRuns(limit: number): Promise<TrainingRunRecord[]>;
  upsertSamples(samples: TrainingSample[]): Promise<number>;
  readSamples(limit: number): Promise<TrainingSample[]>;
};

const SAMPLES = "assistant_training_samples";
const RUNS = "assistant_training_runs";
const MODELS = "assistant_intent_models";

function iso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return typeof value === "string" ? value : new Date(0).toISOString();
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

export function createMongoTrainingStore(config: MongoConfig): TrainingStore {
  const database = mongoClient(config).db(config.database);

  return {
    async saveRun(run) {
      const result = await database.collection(RUNS).insertOne({ ...run });
      return String(result.insertedId);
    },

    async saveModel(model) {
      const result = await database.collection(MODELS).insertOne({ ...model });
      return String(result.insertedId);
    },

    async latestModel() {
      const doc = await database.collection(MODELS).findOne({}, { sort: { createdAt: -1 } });
      if (!doc) return null;
      return {
        id: String(doc._id),
        runId: typeof doc.runId === "string" ? doc.runId : null,
        createdAt: iso(doc.createdAt),
        labels: strings(doc.labels),
        featureDim: typeof doc.featureDim === "number" ? doc.featureDim : 0,
        weights: typeof doc.weights === "string" ? doc.weights : "",
        bias: typeof doc.bias === "string" ? doc.bias : "",
        accuracy: typeof doc.accuracy === "number" ? doc.accuracy : null,
      };
    },

    async listRuns(limit) {
      const docs = await database
        .collection(RUNS)
        .find({}, { sort: { finishedAt: -1 }, limit: Math.max(1, Math.min(limit, 100)) })
        .toArray();
      return docs.flatMap((doc) => {
        if (typeof doc.startedAt !== "string" || typeof doc.finishedAt !== "string") return [];
        const status = doc.status === "failed" ? "failed" : "succeeded";
        return [
          {
            id: String(doc._id),
            startedAt: doc.startedAt,
            finishedAt: doc.finishedAt,
            status,
            modelId: typeof doc.modelId === "string" ? doc.modelId : null,
            config: (doc.config ?? {}) as Record<string, unknown>,
            dataset: (doc.dataset ?? { train: 0, validation: 0, labels: 0, feedback: 0 }) as TrainingRunRecord["dataset"],
            metrics: (doc.metrics ?? null) as TrainingRunRecord["metrics"],
            error: typeof doc.error === "string" ? doc.error : null,
          },
        ];
      });
    },

    async upsertSamples(samples) {
      if (samples.length === 0) return 0;
      const operations = samples.map((sample) => ({
        updateOne: {
          filter: { text: sample.text, intent: sample.intent },
          update: { $setOnInsert: sample },
          upsert: true,
        },
      }));
      const result = await database.collection(SAMPLES).bulkWrite(operations, { ordered: false });
      return result.upsertedCount;
    },

    async readSamples(limit) {
      const docs = await database
        .collection(SAMPLES)
        .find({}, { limit: Math.max(1, Math.min(limit, 5000)) })
        .toArray();
      return docs.flatMap((doc) =>
        typeof doc.text === "string" && typeof doc.intent === "string"
          ? [
              {
                text: doc.text,
                intent: doc.intent,
                source: doc.source === "feedback" ? ("feedback" as const) : ("seed" as const),
                createdAt: iso(doc.createdAt),
              },
            ]
          : [],
      );
    },
  };
}
