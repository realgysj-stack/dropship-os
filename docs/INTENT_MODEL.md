# Intent pattern recogniser

A small, CPU-only text classifier that learns the assistant's intents from labelled words. It is
advisory: the deterministic rules in `src/lib/assistant.ts` still produce every customer-facing
answer, and this model never overrides them.

## Why pattern recognition rather than a CNN

For short shop messages, a softmax regression over hashed word and character n-grams is accurate,
trains in about fifteen seconds on one CPU, and has no native dependency or model download. A
convolutional network would need a tensor runtime and GPU time without improving routing at this
vocabulary size. The character n-grams are what let it cope with typos such as "headphonez".

## Pipeline

| step | file | what happens |
| --- | --- | --- |
| features | `src/lib/ml/features.ts` | lowercase, word unigrams and bigrams, character trigrams, hashed into 4096 buckets, L2-normalised |
| model | `src/lib/ml/classifier.ts` | mini-batch SGD on softmax cross-entropy with L2, deterministic for a given seed |
| corpus | `src/lib/ml/intent-dataset.ts` | labelled examples for every assistant intent |
| run | `src/lib/ml/intent-training.ts` | stratified split, fit, evaluate top-1 and top-3, persist |
| storage | `src/lib/mongo/training.ts` | MongoDB collections for samples, runs and model weights |
| job | `scripts/train-intent.ts` | `npm run train:intent`, the command the Render cron job runs |
| serving | `src/app/api/ml/intent/route.ts` | `POST { "message": "..." }` returns the newest model's prediction |

## MongoDB collections

- `assistant_training_samples` — every labelled phrase, seeded from the corpus plus any shopper
  feedback, so the training data is auditable and can grow without a redeploy.
- `assistant_training_runs` — one document per run with its configuration, dataset sizes, accuracy,
  macro F1 and per-intent precision and recall.
- `assistant_intent_models` — the weights, base64 float32, newest first. The API reads the newest.

Weights are stored as base64 rather than an array of numbers to keep the document compact and the
round trip exact.

## Running it

```
npm run train:intent
```

With `MONGODB_URI` set it saves the samples, the run and the model, and prints the metrics. Without
it the run still trains and prints the metrics but saves nothing; on Render (`RENDER` is set) that is
a failure so a missing connection string cannot pass silently.

The job exits non-zero when held-out top-1 accuracy is below 0.55 or top-3 is below 0.8. Those
floors are deliberately honest about the problem: eighteen intents with overlapping meaning
("complaint" versus "damaged", "shipping" versus "order tracking") and roughly a dozen examples each.
Current run: about 62% top-1 and 88% top-3 on the held-out slice.

## Render

`render.yaml` defines the web service and a daily cron job (`elberto-intent-trainer`) that runs the
same image with `dockerCommand: npm run train:intent`, reusing the web service's `MONGODB_URI`.

## Adding training data

Add rows to `SEED_EXAMPLES` for permanent coverage, or write shopper corrections to
`assistant_training_samples` with `source: "feedback"`. The next run picks feedback up automatically,
deduplicated by text and intent, and ignores labels the assistant does not have.
