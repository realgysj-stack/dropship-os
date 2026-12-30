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
field, and resolves it as a shop slug or code through `resolveNamedStore`; an unknown or invisible
shop is a 404 rather than a fallback to the master store, while a known but suspended store is
answered honestly and never served master prices. A turn that names no shop keeps the assistant's
internal default, the platform catalogue, which is what the console uses. In the tool layer
(`src/lib/assistant-tools.ts`) reads go through `resolveStore` and the store catalogue helpers, so a
merchant storefront cannot be offered a product it does not list and prices come from its listing.
Conversation state is bound to the same store id, so a copied or cross-store conversation id starts
fresh rather than leaking another store's context.

## Conversational retrieval, dialogue state and phrasing

Three leaf modules carry the conversational work; `src/lib/assistant.ts` imports them and nothing
imports back, so the planner-to-tools-to-engine direction is unchanged.

| module | what it computes | where it is used |
| --- | --- | --- |
| `src/lib/semantic.ts` | BM25 lexical scoring (k1 1.2, b 0.75) over the same catalogue fields the keyword matcher reads; hashed character n-gram vectors at 256 dimensions with signed FNV-1a hashing; cosine similarity; reciprocal rank fusion at k 60 | A paraphrase that shares no keyword with a product ("bag for a weekend trip") can still be read. A BM25 hit is required first, so pure vector similarity never creates a match |
| `src/lib/dialogue.ts` | Log-odds Bayesian belief over intents with a softmax posterior, normalised Shannon entropy and margin, so ambiguity is measured rather than guessed; exponential salience decay with a two-turn half-life for mentions; ordinal, pronoun and comparative resolution | Reference questions resolve against what was actually displayed, and a genuinely ambiguous reference asks instead of picking |
| `src/lib/nlg.ts` | Seeded surface realisation for nine speech acts: curated openers and connectives, list joining, pluralisation, money formatting, and a digit self-check | Only the surrounding words vary. Every price, title, rating and stock figure is still the one the engine computed, and a reply never repeats an opener from the previous three turns |

Retrieval promotion in `src/lib/assistant.ts` is tiered and conservative: products with keyword
evidence always win; a semantic reading is promoted only when the ask is narrow, no keyword evidence
exists, the blended score clears its floor and it leads the runner-up by a clear margin; otherwise
the existing category-hint fallback answers, and an honest no-match stands. Price ceilings are
applied before any tier, so a semantic match can never step over a budget.

Follow-ups are answered from conversation state rather than re-searched as fresh keywords: "anything
cheaper?" applies a real ceiling and, when nothing cheaper exists, says so with the cheapest real
item and its price instead of reciting capabilities; "more like that" widens to genuine alternatives
instead of restating the same product; "the other one" resolves only when exactly two products are
in play; a colour or size question states that the catalogue does not record that attribute rather
than claiming the store does not stock it. A bare "yes" answers the question the assistant actually
asked when that question is one it can answer from data, otherwise it acknowledges and asks one
clarifying question. An add request with no product named asks which product and changes nothing.

Two narrow multi-clause cases are answered in full rather than half-answered: exactly two clauses
joined by "and", one about shipping, returns or policy and one about a named product's price or
stock. Anything involving a cart write or an order lookup is never merged, so a write is never
bundled with policy prose.

## Writes through the cart endpoints

Write tools do not reimplement pricing or stock. `src/lib/assistant-tools.ts` imports the existing
cart route handlers (`POST /api/cart/items`, `PATCH` and `DELETE /api/cart/items/[id]`,
`POST /api/cart/discount`) and calls them in-process with a `Request`, consuming the response as an
HTTP client would. A successful write returns the cart read back from the database, never the
intended state, and no tool accepts a price, stock level or discount amount as an argument.
