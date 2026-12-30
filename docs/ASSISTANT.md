# The shopping assistant

The storefront assistant answers questions about products, prices, stock, shipping, returns,
discounts, orders and the cart. Its defining rule is that it may only state what the store's own
data confirms. This note describes how that is built and where each part lives.

## Layers

| layer | responsibility | source |
| --- | --- | --- |
| Language / model planner | When a model is configured, chooses which tool to call and drafts the reply; otherwise the deterministic engine answers. | `src/lib/assistant-planner.ts` |
| Model client and drafting | Builds the provider request from store facts, calls an OpenAI-compatible endpoint, and validates the draft. Also supplies the optional rephrase used by the deterministic path. | `src/lib/assistant-model.ts` |
| Deterministic engine | Classifies intent from keywords and composes an answer from catalogue, cart and policy reads. The guaranteed fallback. | `src/lib/assistant.ts` |
| Dialogue state | Server-side transcript, shown products, constraints and any pending question or confirmation, keyed by conversation id, cart token and store. | `src/lib/assistant-conversations.ts` |
| Action layer | Tool schemas and execution; read tools over the catalogue and cart, write tools through the cart routes. | `src/lib/assistant-tools.ts` |
| Grounding validation | Rejects a draft that states a product, price, stock count, day count, percentage, rating, review count, policy promise or completed write the facts do not support. | `src/lib/assistant-model.ts` (`validateDraft`) |
| API and reliability | Request parsing, truncation, rate limits, CORS, error mapping and planner-versus-fallback selection. | `src/app/api/assistant/route.ts` |
| Store scoping | Resolves the storefront slug to a store and scopes every catalogue read to it. | `src/lib/stores.ts`, `src/app/api/assistant/route.ts` (`resolveRequestStore`) |
| Client | Sends the message, cart token, history, conversation id and store slug; renders actions, cart and confirmation payloads. | `web/src/lib/api.ts`, `web/src/components/Assistant.tsx` |

## Planner and fallback

`answerAssistantSmart` in `src/lib/assistant.ts` runs the deterministic `answerAssistant` first;
`composeModelReply` may then rephrase its answer, and only a draft that passes grounding replaces
it. Separately, `planAssistant` in `src/lib/assistant-planner.ts` is a tool-using planner that runs
when `isModelConfigured()` is true, or when a confirmation is pending. The route in
`src/app/api/assistant/route.ts` decides between the two: if the planner returns `null` for any
reason (provider error, timeout, exhausted rounds, failed grounding, no configuration) it calls
`answerAssistantSmart` instead. The deterministic engine therefore always produces a reply, with or
without a model key.

## Grounding rules

A model may never invent a product, price, stock level, discount or policy claim. In
`validateDraft` (`src/lib/assistant-model.ts`) each of these is checked against the facts string
built from that turn's tool results plus the published policy and merchant facts:

- Money must already appear in the facts, or the draft is rejected (`money`).
- Named products must be in the allowed catalogue titles or slugs (`product`).
- Stock counts, day counts, percentages, ratings and review counts must each match a fact
  (`stock`, `days`, `percent`, `rating`, `reviews`).
- A policy promise must be one the policy facts make (`policy`).
- A cart write may only be reported as done when the backend confirmed that exact write this turn
  (`action`).

Any failure discards the whole draft. The planner then falls back, or `composeModelReply` returns
`null` and the deterministic answer stands. The model is only ever given facts read from the
database; it cannot browse, and cart contents, emails, order numbers and tracking-like identifiers
are redacted before any provider request (`redactForProvider`).

The deterministic path is grounded by construction: it composes answers from `listStoreProducts`,
`getCartLines` and `getPolicy` reads in `src/lib/assistant.ts`, so it cannot state a price or policy
the store does not have.

## Confirmation rule

Destructive or replacing writes are never executed on the model's say-so. `confirmationGate` in
`src/lib/assistant-planner.ts` requires a confirmation for `remove_cart_item` and for replacing a
discount code already on the cart. The proposed action is stored in conversation state, the shopper
gets a `confirmation` payload, and the stored tool runs on the next turn only if the reply is
affirmative (`resolveConfirmation`); a negative reply changes nothing (`cancelConfirmation`). The
confirmation wording is validated against the confirmed cart, so it names a real line and a real
total.

## Store scoping rule

Every read and write is scoped to the resolved store. `resolveRequestStore` in
`src/app/api/assistant/route.ts` takes the `X-Store-Slug` header, falling back to a body `store`
field, and resolves it through `resolveStore`; an unknown slug resolves to the master store, while a
known but suspended store is answered honestly and never served master prices. In the tool layer
(`src/lib/assistant-tools.ts`) reads go through `resolveStore` and the store catalogue helpers, so a
merchant storefront cannot be offered a product it does not list and prices come from its listing.
Conversation state is bound to the same store id, so a copied or cross-store conversation id starts
fresh rather than leaking another store's context.

## Writes through the cart endpoints

Write tools do not reimplement pricing or stock. `src/lib/assistant-tools.ts` imports the existing
cart route handlers (`POST /api/cart/items`, `PATCH` and `DELETE /api/cart/items/[id]`,
`POST /api/cart/discount`) and calls them in-process with a `Request`, consuming the response as an
HTTP client would. A successful write returns the cart read back from the database, never the
intended state, and no tool accepts a price, stock level or discount amount as an argument.
