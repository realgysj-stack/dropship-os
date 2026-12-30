import { apiError, json, preflightResponse } from "@/lib/api";
import { describeMongoConfig, mongoConfig } from "@/lib/mongo/config";
import { createMongoTrainingStore } from "@/lib/mongo/training";
import { decodeModel, predictIntent, type IntentModel } from "@/lib/ml/classifier";

export const dynamic = "force-dynamic";

/**
 * Classify one message with the newest intent model stored in MongoDB.
 *
 * This is the read side of the training job: the cron run writes the weights, and this route
 * serves them, so a deployment never retrains on the web dyno. The model is advisory — the
 * assistant's deterministic rules still own every answer — so a missing or stale model is an
 * honest 503, never a guess.
 */
const MIN_MESSAGE = 1;
const MAX_MESSAGE = 280;

type Cached = { model: IntentModel; meta: Record<string, unknown>; fetchedAt: number };
const CACHE_MS = 60_000;
let cache: Cached | null = null;

export function OPTIONS(): Response {
  return preflightResponse();
}

export async function POST(request: Request): Promise<Response> {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return apiError("Body must be JSON.", 400);
  }
  const message =
    payload && typeof payload === "object" && typeof (payload as { message?: unknown }).message === "string"
      ? (payload as { message: string }).message.trim()
      : "";
  if (message.length < MIN_MESSAGE) return apiError("message is required.", 400, { message: "Enter a message." });
  if (message.length > MAX_MESSAGE) {
    return apiError(`message must be at most ${MAX_MESSAGE} characters.`, 400, { message: "Too long." });
  }

  const config = mongoConfig();
  if (!config) {
    const status = describeMongoConfig();
    return apiError(
      // Never surface the configuration reason: it can name hosts and credentials.
      status.configured ? "MongoDB is unavailable." : "No trained model is available.",
      503,
    );
  }

  try {
    if (!cache || Date.now() - cache.fetchedAt > CACHE_MS) {
      const store = createMongoTrainingStore(config);
      const stored = await store.latestModel();
      if (!stored) return apiError("No trained intent model has been saved yet. Run the training job.", 503);
      cache = {
        model: decodeModel(stored),
        meta: {
          modelId: stored.id,
          trainedAt: stored.createdAt,
          accuracy: stored.accuracy,
          labels: stored.labels.length,
        },
        fetchedAt: Date.now(),
      };
    }
    const prediction = predictIntent(cache.model, message);
    return json({
      intent: prediction.intent,
      confidence: prediction.confidence,
      top3: prediction.scores.slice(0, 3),
      model: cache.meta,
    });
  } catch (error) {
    console.error("Intent model unavailable", { reason: error instanceof Error ? error.name : "unknown" });
    return apiError("The trained intent model could not be read.", 503);
  }
}
