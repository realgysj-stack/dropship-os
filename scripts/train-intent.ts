/**
 * Train the intent pattern recogniser and save the run in MongoDB.
 *
 * This is what the Render cron job runs: `npm run train:intent`. It reads the seed corpus from the
 * repository, adds any shopper-labelled feedback already stored in MongoDB, trains, evaluates on a
 * held-out slice, writes the samples, the run and the model weights back, and exits non-zero when
 * the model is not good enough. Exiting non-zero is deliberate: a Render cron job that quietly
 * saves a bad model is worse than one that fails visibly.
 */
import { trainIntentModel } from "../src/lib/ml/intent-training";
import { predictIntent } from "../src/lib/ml/classifier";
import { describeMongoConfig } from "../src/lib/mongo/config";
import { createMongoTrainingStore } from "../src/lib/mongo/training";
import { closeMongoClient } from "../src/lib/mongo/store";

/**
 * Floors for an honest run. Top-1 is the single best guess; with eighteen overlapping shop intents
 * and roughly ten examples each, top-3 is the routing metric that reflects usefulness, so both are
 * recorded and both are enforced. A run below either floor is reported as a failure.
 */
const MIN_ACCURACY = 0.55;
const MIN_TOP3_ACCURACY = 0.8;

/** A few sentences outside the corpus, so the log shows real routing, not just training fit. */
const SMOKE_MESSAGES = [
  "where is my order",
  "add two bottles to my cart",
  "my parcel turned up broken",
  "how much is shipping to ireland",
  "which is cheaper",
  "are you a real person",
];

async function main(): Promise<number> {
  const status = describeMongoConfig();
  const store = status.configured ? createMongoTrainingStore({ uri: process.env.MONGODB_URI!.trim(), database: status.database }) : null;

  if (!store) {
    const message = `Not saving this run: ${status.configured ? "" : status.problem}`;
    if (process.env.RENDER) {
      console.error(message);
      return 1;
    }
    console.warn(message);
  }

  const feedback = store ? (await store.readSamples(2000)).filter((sample) => sample.source === "feedback") : [];
  const started = Date.now();
  const result = await trainIntentModel({ feedback, store });
  const seconds = ((Date.now() - started) / 1000).toFixed(2);

  console.log(`Trained ${result.model.labels.length} intents on ${result.trainCount} examples in ${seconds}s`);
  console.log(
    `Held-out accuracy ${(result.evaluation.accuracy * 100).toFixed(1)}% top-1, ` +
      `${(result.evaluation.top3Accuracy * 100).toFixed(1)}% top-3, on ${result.validationCount} examples`,
  );
  console.log(
    `Weakest intents: ${[...result.evaluation.perClass]
      .sort((a, b) => a.f1 - b.f1)
      .slice(0, 3)
      .map((entry) => `${entry.intent} f1=${entry.f1}`)
      .join(", ")}`,
  );
  for (const message of SMOKE_MESSAGES) {
    const prediction = predictIntent(result.model, message);
    console.log(`  "${message}" -> ${prediction.intent} (${(prediction.confidence * 100).toFixed(0)}%)`);
  }
  console.log(
    JSON.stringify({
      runId: result.run.id || null,
      modelId: result.run.modelId,
      saved: store !== null,
      accuracy: result.evaluation.accuracy,
      top3Accuracy: result.evaluation.top3Accuracy,
      macroF1: result.run.metrics?.macroF1 ?? null,
      train: result.trainCount,
      validation: result.validationCount,
      feedback: result.feedbackCount,
    }),
  );

  if (result.evaluation.accuracy < MIN_ACCURACY) {
    console.error(`Held-out top-1 accuracy ${result.evaluation.accuracy} is below the ${MIN_ACCURACY} floor.`);
    return 1;
  }
  if (result.evaluation.top3Accuracy < MIN_TOP3_ACCURACY) {
    console.error(
      `Held-out top-3 accuracy ${result.evaluation.top3Accuracy} is below the ${MIN_TOP3_ACCURACY} floor.`,
    );
    return 1;
  }
  return 0;
}

main()
  .then(async (code) => {
    await closeMongoClient();
    process.exitCode = code;
  })
  .catch(async (error: unknown) => {
    console.error("Training failed", error instanceof Error ? error.message : "unknown error");
    await closeMongoClient();
    process.exitCode = 1;
  });
