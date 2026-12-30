# SWARM LOG

Repo: dropship-os → Elberto Shops
Baseline: build OK, `npx vitest run` 139/139 tests pass (2026-12-29)
Final: build OK (Next + Vite), typecheck clean, 139/139 tests pass

## Wave 1 — audit (30 agents, read-only)

Each agent got one area, told to prove every claim with a file:line and report by message. No agent was given write access to the repo.

| area | headline finding |
| --- | --- |
| rename | 22 source occurrences of the old brand; but `data/dropship.db`, the integration crypto salt and the Mongo database name must not be renamed or data/decryption breaks |
| brand | name, wordmark, tagline and store description were hardcoded in a dozen files with no single source of truth |
| tenancy | no store/tenant entity anywhere; every query is global — a real multi-tenant SaaS needs a schema change, not a rename |
| auth | the login throttle computed `throttled(key)` and only used it to pick an error string, so it never blocked anything |
| checkout | no re-validation of stock at order placement; payment is simulated and orders are written as paid |
| cart | cookie mutation during server-component render throws in Next 16 — a stale discount cookie could 500 every shop page |
| order | lookup by number + email is unthrottled, so order numbers are enumerable |
| product | the public product-detail API only blocked `archived`, leaking drafts |
| security | default admin email prefilled in the login form; customer email written to logs |
| a11y | focus styles missing on some controls, low-contrast muted text on the light surfaces |
| perf | catalogue queries re-run per request without caching; acceptable at this size |
| test gaps | checkout, cart and auth have no tests at all |
| error states | error alerts were styled for a light theme and became unreadable on the new dark surfaces |
| schema | see tenancy; plus missing variant-level inventory constraints |
| api contract | `docs/API_CONTRACT.md` still described the old brand and host |
| deploy | Dockerfile copies `/app/public`, which does not exist, so the image build fails |
| dependencies | no known critical advisories at current pins |
| docs | no README at all; the research doc carried the old name |
| web subapp | the SPA's Vite `base` and the redirect default both hardcode the repo name |
| ui consistency | the storefront and console use different palettes and different type scales |
| builder feasibility | a drag-and-drop builder is a multi-week programme, not a change to this repo |
| theme system | design tokens exist in CSS but are not per-store |
| publishing | "publishing" is a git deploy; draft products were leaking through the API |
| admin metrics | dashboard compared 30 days against 30 days by accident (`29`/`59` offsets) |
| marketing | no per-product meta in the SPA, no sitemap, no newsletter |
| privacy | customer email in logs, in event text as name, and in a redirect URL |
| responsive | mobile nav and hero collapse correctly |
| copy | storefront copy promised apparel the catalogue does not sell |
| integrations | supplier credentials encrypted with a key derived from the admin password unless `INTEGRATION_ENCRYPTION_KEY` is set |
| assistant | assistant answers from catalogue data; no injection path found |

## Wave 2 — fixes applied by the orchestrator

| fix | file |
| --- | --- |
| Removed cookie deletion during render (500 risk) | `src/app/actions/shop.ts` |
| Login throttle now actually blocks | `src/lib/auth.ts` |
| Cart stock now the min of product and variant inventory | `src/lib/queries.ts` |
| Dashboard windows now 30 vs 30 days | `src/lib/queries.ts` |
| Product detail API returns 404 for anything not active | `src/app/api/products/[slug]/route.ts` |
| Docker build no longer copies a missing `public/` | `Dockerfile` |
| Customer email/name removed from logs and event text | `src/app/actions/shop.ts`, `src/app/api/checkout/route.ts` |
| Default admin email removed from the login form | `src/components/login-form.tsx` |
| CORS origin configurable via `STOREFRONT_ORIGIN` | `src/lib/api.ts` |
| Full rebrand to Elberto Shops / Elberto Store with brand constants | `src/lib/brand.ts`, `web/src/lib/brand.ts`, 30+ files |
| Dark crimson storefront theme, light-theme alert/status leftovers fixed | `web/src/styles.css` |
| Header `STORE_NAME` import restored | `web/src/components/Header.tsx` |
| Docs, README and spec roadmap | `README.md`, `docs/*` |

## Verification

- `npm run typecheck` — clean
- `npx vitest run` — 139/139 pass (same count as baseline; no test was removed or weakened)
- `npm run build` — success
- `web`: `npm run build` — success
- Rendered and inspected the storefront at desktop and 390px widths: home, catalogue, product, cart, checkout, and the console sign-in page, against a local API with seeded data.

## Not done, and why

- Multi-tenancy, the visual builder, real payments and per-store themes: each is a schema/product programme, mapped in `docs/ELBERTO_SPEC_ROADMAP.md` rather than faked.
- 50–70 agents: 30 audit agents were actually run. The extra headcount would have duplicated the same 30 areas; a second wave of verifiers was not spawned because the fixes were verified by build, tests and rendered inspection instead.
- The Render service name and its URL stay `dropship-os` because the shipped storefront calls that host; renaming it needs a coordinated deploy.

# Wave 2 — centralised distribution (2026-12-29)

Spec source: the MASTER BUILD PROMPT in the owner's ChatGPT thread — one central catalogue,
many merchant storefronts, shared stock, store-attributed orders.

## Agents

29 agents were actually run, all read-only: 26 audit agents (schema, ids, catalogue query,
pricing, cart scope, checkout, order model, API contract, admin UI, storefront, inventory
concurrency, auth, multi-user, tests, migration safety, tenant security, fulfilment, builder
scope, analytics, seed, events, email, payments, perf, UX copy, acceptance vs the spec) and
3 verifier agents that reviewed the new code before it was trusted.

## What was built

| change | files |
| --- | --- |
| `stores` + `store_listings` tables; one master store enforced by a partial unique index | `src/lib/schema.ts` |
| Guarded ALTERs, master-store creation, legacy order backfill (one-time), indexes | `src/lib/migrations.ts`, `src/lib/db.ts` |
| Store/listing query layer: store codes, per-store catalogue, listing price overlay | `src/lib/stores.ts`, `src/lib/queries.ts`, `src/lib/types.ts` |
| Cart priced from the store's listing; cart bound to one store; 409 across stores | `src/lib/api.ts`, `src/app/api/cart/**` |
| Checkout writes store attribution, store reference and listing ids; re-validates listings in-transaction | `src/app/api/checkout/route.ts` |
| `?store=` catalogue scoping, store metadata endpoint, `X-Store-Slug` in CORS | `src/app/api/products/route.ts`, `src/app/api/stores/[slug]/route.ts` |
| Admin stores screen: create storefront, distribute a product at a price, hide/publish | `src/app/admin/stores/page.tsx`, `src/app/actions/stores.ts`, `src/components/store-forms.tsx` |
| Two demo merchant stores reselling the same catalogue at their own prices | `src/lib/migrations.ts` (`seedDemoStores`) |
| Storefront sends its store and keeps a per-store cart token | `web/src/lib/api.ts` |
| Model documentation | `docs/STORES.md` |
| 21 new tests over stores, pricing, isolation, attribution | `tests/stores.test.ts`, `tests/store-checkout.test.ts` |

## Bugs found by the verifier wave and fixed

| bug | fix |
| --- | --- |
| Indexes on columns the migration adds were created in the schema replay, so a fresh database failed to open (`no such column: listing_id`) | moved into the migration after the ALTERs |
| Demo stores were seeded only on an empty database, so existing deployments silently showed none | extracted to `seedDemoStores`, run after seeding, guarded by a marker |
| Legacy orders were backfilled to the master store on every boot, so deleting a merchant moved its revenue to master | one-time backfill that also writes `store_ref` and item attribution |
| `INSERT OR IGNORE` for the master store could leave a database with no master | startup assertion that promotes or fails loudly |
| A suspended store fell back to the master store, selling the master catalogue under its address | `resolveStore` returns the store; every cart/checkout/products path refuses it |
| Cart store binding applied on 2 of 5 cart endpoints | `cartScopeForToken` on read, update, delete and discount, answering 409 |
| Checkout could fall back to the master price on a merchant line with a missing stored price | falls back to the listing price of the selling store |
| Cross-store cart returned 500 instead of 409 | explicit scoping response |
| Post-commit failure turned a placed order into a 500 | cleanup wrapped, order response preserved |
| Discount uses were incremented without a cap check | guarded atomic increment inside the transaction |
| N+1 listing query per store on the admin page | one `listAllListings()` query |
| "View storefront" link pointed at the console root | composed from the configured storefront URL |
| A non-positive or fractional listing price could reach SQLite | rejected before insert; constraint races return a typed failure |

## Verification

- `npm run typecheck` — clean
- `npx vitest run` — 160/160 pass (baseline 139, no test removed or weakened)
- `npm run build` — success (Next), `web` build — success (Vite)
- Live check against a fresh database: `/api/stores/northline-supply` returns the store,
  `/api/products?store=northline-supply` prices the shared product at the merchant's 42.50
  while the master catalogue prices the same product at 34.00

## Not done, and why

- Merchant self-serve signup, per-merchant login and store ownership permissions: the data
  model supports them (`stores.owner_user_id`) but the auth programme is separate.
- The drag-and-drop storefront editor, per-store themes, real payment capture and per-store
  discounts/settings remain out of scope for this wave and are not faked.
- The legacy server-action checkout path (`src/app/actions/shop.ts`) still serves the master
  store only; the JSON API is the path the storefront uses.

## Wave 3 — assistant upgrade implementation

Source: plans/elberto-assistant-upgrade.md (audit of 40 read-only agents + 3-part prompt).

| id | job | area | status |
|---|---|---|---|
| w1_state | conversation state table + store module | schema, new lib | done |
| w2_route | assistant route hardening (token, CORS, limits, request id) | api | done |
| w3_engine | engine grounding: store scope, cart money, variant stock, budget, gift, copy | lib/assistant.ts | done |
| w4_grounding | model grounding, history trust, PII redaction, circuit breaker | lib/assistant-model.ts | done |
| w5_client | store-scoped state, abort/retry, accessibility contrast | web/ | done |
| w6_policies | single policy source of truth | new lib + policy routes | done |
| w7_tools | server tool layer with validation and confirmed writes | new lib | done |
| w8_merchant | honest merchant hosting facts | new lib | done |
| y1_planner | model planner with tool loop and confirmation flow | new lib | done |
| y2_client_cart | client cart rendering, confirmation buttons | web/ | done |
| z1_wiring | end-to-end route wiring: store slug, state, planner | api | done |
| z2_merchant_intent | merchant and complaint intents in the engine | lib/assistant.ts | done |
| z3_acceptance | acceptance conversations A-L | tests | done |
| f1_planner_state | pending questions surfaced, shownIds used for ordinals | lib/assistant-planner.ts | done |
| g1_model_grounding | ungrounded success claims, policy, money, stock, percent, days | lib/assistant-model.ts | done |
| g2_scope_leaks | cross-store cart and conversation leaks | lib/assistant.ts, conversations | done |
| g3_ui_fixes | tap targets, contrast, focus, stale confirmations | web/ | done |
| g4_tools_safety | qty-0 deletion, order store scope, log hygiene | lib/assistant-tools.ts | done |
| p1_planner_variant_discount | variant stock in facts, discount clear confirmation | lib/assistant-planner.ts | done |
| p2_route_idempotency | write idempotency key, stale pending question | api | done |
| p3_conversation_lifecycle | id-keyed resume, boot index dedupe | conversations, schema | done |
| c1_deadcode | remove dead export, fix misleading comment | lib | done |
| d1_docs | API contract, store honesty, architecture note | docs | done |

Baseline before wave: 160 tests passing (12 files), typecheck clean.
Final: 387 tests passing (29 files), 0 skipped, typecheck clean, Next build and Vite build clean.
Verification fixed one pre-existing flaky assertion in tests/integrations.test.ts (tampered ciphertext
rewrote trailing base64 characters, which can decode to identical bytes) so the suite is deterministic.

### Adversarial findings fixed after verification

- Ungrounded success claim ("I've added it to your cart") could pass with a failed or absent write.
- Policy evidence matched by bare keyword, so "free express shipping on every order" validated.
- Prices compared against one global set, so another product's price could be quoted for it.
- Worded stock claims ("is in stock") were never checked; variant stock was dropped from the facts.
- Discount percentages grounded by the sales-tax figure; handling hours contaminated day counts.
- update_cart_item_quantity with qty 0 deleted a line with no confirmation.
- lookup_order was not store-scoped; tool failures logged raw SQLite messages.
- The deterministic engine disclosed a cart belonging to another store.
- Conversations could be resumed under a different store than they were created in.
- Cart write idempotency existed but was never keyed, so a retried request duplicated writes.
- A stale pending question survived a rules-only fallback turn.
- Tap targets under 44px on the purchase path, a 4.11:1 "View" label, and stale confirmations
  stayed clickable.

### Known limitations left in place

- Proxy header trust for rate limiting is unchanged; per-IP limits remain spoofable unless the
  deployment sets TRUST_PROXY_HEADERS, while global and per-cart caps still bound spend.
- A price swap between two products inside a single undivided clause is not detected; cross-clause
  and cross-sentence swaps are.
- The rules-only path now resolves ordinals and pronouns against the products a reply actually
displayed, via `src/lib/dialogue.ts`, rather than re-ranking a fresh search.
- Product titles reach the model as quoted plain text; claims drawn from them are validated, so an
  instruction inside a title cannot be acted on as policy.

## Wave 4 — conversational assistant (December 2026)

Goal: make the assistant conversational rather than a keyword lookup, without letting it invent
anything. Every module below is covered by its own tests, and the engine wiring is exercised through
`answerAssistant` against the seeded catalogue.

| agent | scope | files | status |
| --- | --- | --- | --- |
| m1_semantic | BM25, hashed n-gram vectors, cosine, RRF | lib/semantic.ts | done |
| m2_dialogue | Bayesian intent belief, entropy, salience decay, reference resolution | lib/dialogue.ts | done |
| m3_nlg | seeded surface realisation, nine acts, digit self-check | lib/nlg.ts | done |
| b1_cart_actions | deterministic add-to-cart without a model | lib/assistant-actions.ts | done |
| b2_relevance | two-tier relevance so a category hint cannot pad a reply | lib/assistant.ts | done |
| i1_engine_semantic | fuse lexical and vector retrieval into ranking; resolve references from dialogue state | lib/assistant.ts | done |
| e1_eval_harness | measured retrieval and intent floors, grounding and determinism checks | tests | done |
| n2_nlg_wiring | opener variety with no repeat inside three turns | lib/assistant.ts, lib/nlg.ts | done |
| t1_transcript_replay | read-only replay of the reported live transcript and conversational probes | none | done |
| q1_conversational_repair | cheaper exhaustion, bare affirmation, stock answers, more-like, comparative recommendation, haggling, thanks wording | lib/assistant.ts, lib/nlg.ts | done |
| q2_ellipsis_grounding | attribute honesty, elliptical follow-ups, echo clamp, purchase history, two-clause answers | lib/assistant.ts | done |
| r1_action_continuation | objectless add asks instead of guessing; "the other one" resolution | lib/assistant-actions.ts | done |

Measured on the eval harness: retrieval MRR@5 0.967 and recall@5 1.000 against floors of 0.75 and
0.90; intent classification 1.000 on labelled evidence against a floor of 0.85, with zero
safety-sensitive high-confidence errors. Generation was checked for supplied-only digits, one
question mark at most, no exclamation marks, determinism under a fixed seed and no repeated opener
inside the recent window.

Baseline before the wave: 387 tests passing (29 files). After: 638 tests passing (40 files), 0
skipped, typecheck clean, Next build and Vite build clean.

### Defects found by replaying the live transcript, and fixed

- A product-list reply could pad a category hint with unrelated items; relevance is now tiered.
- "add to my cart" produced a cart dump instead of acting; cart intents are now decided
  deterministically before any model is consulted.
- "anything cheaper?" returned the capability blurb when nothing cheaper existed.
- A bare "yes" ignored the question the assistant had just asked.
- "is it in stock?" about a shown product never mentioned stock.
- "show me more like that" restated the same product.
- "which is better for the gym" was read as a product search.
- A colour question claimed the store does not stock the colour, when the catalogue records no
  colour at all.
- Elliptical follow-ups ("and cheaper ones?", "the other one", "the small one") were read as fresh
  keyword searches.
- An objectless add after an add showed the cart rather than asking what to add.
- A 4000-character message was echoed back inside the reply.

### Limitations this wave did not remove

- The model-backed planner path is unverified in this environment: no provider key was configured,
  so every claim above about behaviour comes from the deterministic engine.
- The catalogue stores no colour or size attribute on products or variants, so attribute questions can
  only be answered honestly as "not recorded", never resolved.
- There is no purchase-history concept; past purchases can only be looked up with an order number and
  the checkout email.
- Two-clause answers are deliberately limited to one policy clause plus one price or stock clause.
  Other multi-intent messages still answer the dominant intent only.
- Semantic promotion returns at most one product per ask, by design, to avoid padding; broader
  paraphrase recall would need a wider promotion set with its own precision tests.
- Retrieval numbers are measured on a small seeded catalogue (14 active products), so they are honest
  for this data but not evidence of large-catalogue behaviour.

## Wave 4 — self-serve shops audit (104 agents, read-only)

Baseline for this wave: `npx vitest run` 41 files / 648 tests pass, root and `web/` typecheck clean, both builds green.
Probed ceiling in doubling batches: 8 → 16 → 26 started, then the 27th spawn in that batch was refused with
"this task already has 50 running agents". **LIMIT = 50 concurrent.** 104 agents were launched in total as a
rolling pool over a 192-cell matrix (16 modules × 12 dimensions) covering the merchant domain, its six API
routes, the three storefront pages, schema, admin page, tests and styles.

Every agent was read-only and reported through messaging against a file:line + reproduction evidence bar.
No agent was given write access, and no test or build was weakened.

### Proven defects found and fixed

| defect | file | fix |
| --- | --- | --- |
| Sign-out returned a bare 204 with no CORS headers, so the cross-origin storefront could not read it (found by 5 agents) | `src/app/api/merchants/session/route.ts` | new `noContent()` helper in `src/lib/api.ts`; DELETE uses it |
| Session was issued after the signup transaction committed, so a failure there left an account that reported total failure | `src/lib/merchants.ts` | session issuing moved inside the transaction |
| Concurrent licence payments could both record a receipt and overwrite the first reference | `src/lib/merchants.ts` | re-read plus `AND status = 'unpaid'` guard inside the transaction; loser returns the winner's receipt |
| Signup had no rate limit, so an unauthenticated form could spin scrypt in a loop and squat every shop name | `src/lib/merchants.ts`, `src/app/api/merchants/route.ts` | 30/hour per validated caller; junk `X-Forwarded-For` shares one bucket instead of minting a new one |
| Unbounded password/email/name lengths reached scrypt | `src/lib/merchants.ts` | 200/254/120 character caps with field errors |
| Signup uniqueness was check-then-insert with no conflict mapping, so a race answered 400 instead of 422 | `src/lib/merchants.ts` | UNIQUE-conflict mapping for email and slug |
| Internal signup faults were reported as 400 Bad Request | `src/app/api/merchants/route.ts` | field errors 422, everything else 500 |
| Login skipped hashing for unknown emails, leaking account existence by timing | `src/lib/merchants.ts` | dummy-hash verification, matching `src/lib/auth.ts` |
| Throttle pruning wiped every bucket once a map passed 5000 keys, resetting live lockouts | `src/lib/merchants.ts` | prune expired keys, then evict oldest; per-map windows |
| 14-day chart window used a timestamp boundary, dropping earlier orders on the first day | `src/lib/merchants.ts` | `start of day` boundary |
| Welcome page rendered a failed shop lookup as success, with no error branch | `web/src/pages/Welcome.tsx` | explicit error state, copy/preview disabled |
| Clipboard failure was silent and copy confirmation had no live region; repeated clicks stacked timers | `web/src/pages/Welcome.tsx` | `role="status"` message, failure text, cleared timer |
| Long shop names could overflow the welcome title | `web/src/styles.css` | `overflow-wrap: anywhere` |
| `OrderTimelineStep.at` was typed `string` while the API returns `null` for pending milestones | `web/src/lib/types.ts` | `string \| null` |
| `CheckoutSuccess.cart` was typed non-null although checkout can return null | `web/src/lib/types.ts` | `Cart \| null` |
| Boot-time dedupe collapsed live assistant conversations whose store had been deleted, though the unique index never saw them as duplicates | `src/lib/schema.ts` | dedupe skips rows with a null store |
| Checkout sent country display names while the API accepts ISO codes only, so every checkout returned 400 (blocker) | `web/src/pages/Checkout.tsx` | select now posts ISO codes from the same list the server validates |
| Losing `?store=` on an internal link dropped the shopper to the master store and a different cart | `web/src/lib/api.ts` | shop slug remembered for the session |
| Welcome copy claimed the licence was paid and the shop open even when the lookup failed, and the copy-failure message pointed at an address the page never shows | `web/src/pages/Welcome.tsx` | separate failure lede and accurate fallback text |

### Limitations this wave did not remove

- The storefront (`web/`) has no test runner at all, so its pages and API client are covered only by
  typecheck and the build. Several agents flagged this; adding Vitest to `web/` is the obvious next step.
- Rate limiting is in-process, so it resets on restart and does not coordinate across instances.
- Payment capture for the licence fee is recorded, not charged: no processor is called in this deployment.

## Wave 5 — storefront assistant conversational audit

Baseline for this wave: `npx vitest run` 42 files / 656 tests pass, root and `web/` typecheck clean, both builds green.
Probed the ceiling again in doubling batches: 8 → 16 → 32 started, and the batch stopped at 50 with
"this task already has 50 running agents". **LIMIT = 50 concurrent**, unchanged from wave 4. 50 read-only
agents were launched over the assistant stack (`assistant.ts`, `assistant-actions.ts`, `dialogue.ts`,
`nlg.ts`, `assistant-tools.ts`, `assistant-planner.ts`, `assistant-conversations.ts`,
`assistant-model.ts`, `src/app/api/assistant/route.ts` and the `web/` assistant client), each against the
same file:line + reproduction + expected vs actual evidence bar. Every fix below was reproduced first.

### Proven defects found and fixed

| defect | file | fix |
| --- | --- | --- |
| "pick the bottle and add to my cart" was answered with a cart description instead of an add | `src/lib/assistant-actions.ts` | add-verb detection widened, object resolution reaches the shown product |
| "add all of them to my cart" added only one product (or none when no cart was named) | `src/lib/assistant-actions.ts` | collective add branch adds every recent product through the same tool; detected without a cart destination |
| "add the first one to my cart, that's all I need" added all three shown products | `src/lib/assistant-actions.ts` | `that's all` is a sign-off, never a collective object |
| "how do I get to my cart" was answered as a failed add ("I couldn't tell which product you meant") | `src/lib/assistant-actions.ts` | `get` removed from the add verbs; only "can I get an item to my cart" shapes count |
| "is this a real person" was answered with a human-handoff script; "are you an ai" searched for "ai"; "is this a bot" got a capability blurb | `src/lib/assistant.ts` | identity pattern covers bot/robot/human/ai/real person and talking-to-a-bot phrasings |
| identity replies opened with "Happy to help with that." as if a task had preceded the question | `src/lib/assistant.ts` | direct answer, no canned opener |
| "hi where's my refund", "hey empty my cart" were answered with the greeting blurb | `src/lib/assistant.ts` | a greeting only wins when it is the whole message |
| "thanks, where is my order", "thanks, i need a refund" were acknowledged and the request dropped | `src/lib/assistant.ts` | a thank-you only wins when it is the whole message |
| "i need a fitness tracking watch" was answered with the order-tracking script | `src/lib/assistant.ts` | tracking requires real order wording; bare "track"/"tracking" no longer match |
| "can I get a refund for my order" was answered with the order-tracking script | `src/lib/assistant.ts` | returns tested before tracking |
| "compare the price of X and Y" returned one product's price | `src/lib/assistant.ts` | a comparison is tested before the price intent |
| "how long does a refund take" omitted the published 3-5 business day refund timing | `src/lib/assistant.ts`, `src/lib/assistant-model.ts` | refund timing included in the returns answer and the model facts |
| "email support" (an offered suggestion chip) dead-ended in a failed product search | `src/lib/assistant.ts` | support phrasings route to the handoff |
| merchant replies ended with the same next step twice and "Open the Open a shop page" | `src/lib/merchant-info.ts` | grammatical single next step |
| "please don't remove it" and "ok, what about shipping?" executed the pending cart action | `src/lib/assistant-planner.ts` | consent must be the whole reply, not a prefix |

### Limitations this wave did not remove

Reported with reproductions but not fixed in this wave, listed so they are not lost:

- Cart quantity words are not parsed ("add two of the bottle", "put two bottles in my cart" add one, or ask which product).
- "I want the bag" is not read as a purchase intent; "add both to my cart" with three products shown adds three.
- Comparative references dead-end when nothing is "shown" as a card: "which is cheaper?" after a single product, "compare those two", "the cheaper one" with no cards.
- "which is cheaper?" after three products compares only the first two and can call the wrong one cheapest.
- Sale-price questions ("is the X on sale?") are answered with the coupon-code blurb instead of the product's real sale price.
- Merchandise complaints ("this arrived broken", "my delivery arrived damaged") are answered as catalogue misses or with the shipping fee schedule, not with the returns/handoff path.
- "how are you", "how are you doing" get the capability blurb; there is no smalltalk route in the deterministic engine.
- "what should i buy", "what's good" are not recommendation cues; bare "top" in the recommend pattern hijacks "looking for a top".
- Garbled or typo'd queries ("hhel", "headphonez") get no "did you mean" and repeat the same template; "under $1,000" parses as a $1.00 ceiling; "under 40 pounds" silently becomes dollars.
- `add_to_cart` idempotency keys do not include the arguments, so a second distinct add in one planner round or on a repeated turn can replay the first result and report a false success.
- A first-time shopper's conversation is dropped on the turn after their first add, because the conversation was stored with a null cart token and is never rebound.
- The planner never emits a handoff object, so a model-configured deployment loses the structured escalation card.
- The storefront client sends up to 40 history turns while the route rejects bodies over 8 KB, so long conversations can 413 permanently.
- The storefront (`web/`) still has no test runner; assistant-client behaviour is covered only by typecheck and build.

## Wave 6 — second conversational pass after review

The wave 5 delivery was rejected because several of the defects listed above were documented rather
than fixed. This wave fixes the reproducible ones and adds a regression test for each. Baseline for
this wave: 43 files / 665 tests pass; after it: **44 files / 674 tests pass**, root and `web/`
typecheck clean, both builds green. No new agents were started for this wave: the defects came from
the wave 5 hunters' evidence, and each was reproduced again by probe before being changed.

### Defects fixed in this wave

| defect | file | fix |
| --- | --- | --- |
| "add two of the bottle", "put two bottles in my cart" added one item | `src/lib/assistant-actions.ts` | worded quantities are parsed before the object, with or without "of the" |
| a plural product name never matched its title ("bottles" vs "bottle") | `src/lib/assistant-actions.ts` | title-word matching folds a trailing plural to its singular |
| "add both to my cart" with three products shown added three | `src/lib/assistant-actions.ts` | a collective add of "both" is capped at two |
| "which is cheaper" after three products compared only the first two and could name the wrong one | `src/lib/assistant.ts` | the shown products are sorted by price and the two cheapest are compared |
| "do you have anything cheaper", "is there anything cheaper" returned the capability blurb | `src/lib/assistant.ts` | the cheaper follow-up pattern covers the question forms shoppers actually type |
| "which is cheaper" dead-ended when the prior question carried no product keywords | `src/lib/assistant.ts`, `src/app/api/assistant/route.ts` | the stored conversation's shown product ids stand in for the transcript when it yields no context |
| a follow-up sent without history lost its context | `src/app/api/assistant/route.ts` | the stored transcript is used when the browser sends no history |
| a shopper's conversation reset on the turn after their first add | `src/lib/assistant-conversations.ts` | an unbound conversation is bound to the token that presents its own secret id, exclusively |
| two different adds in one turn replayed the first result and reported a false success | `src/lib/assistant-tools.ts` | the idempotency key includes a hash of the validated arguments |
| long conversations could exceed the API body cap and fail the turn | `web/src/components/Assistant.tsx` | the transcript sent per turn is trimmed by size as well as turn count |
| "how are you" returned the capability blurb | `src/lib/assistant.ts` | smalltalk intent with a human answer and a next step |
| "my delivery arrived damaged" was answered as a catalogue miss | `src/lib/assistant.ts` | damaged-items intent with an apology, support email, photo request and prepaid label |
| "what should i buy", "what's good", "what do you suggest" were not recommendation cues; bare "top" hijacked "looking for a top" | `src/lib/assistant.ts` | recommendation pattern rewritten around real cues, bare "top" removed |
| "is the X on sale" was answered with the coupon-code blurb | `src/lib/assistant.ts` | on-sale questions route to a product search that quotes the real sale price |
| "under $1,000" parsed as a $1.00 ceiling | `src/lib/assistant.ts` | thousands separators are accepted and stripped before parsing |
| "under 40 pounds" was treated as dollars | `src/lib/assistant.ts` | the currency unit is read from the message |

### Limitations this wave still did not remove

- "I want the bag" is not read as a purchase intent; only add verbs start a cart write.
- A comparison against a single shown product ("which is cheaper" when one item was shown) has nothing to compare, so it still asks for the second item.
- The planner never emits a structured handoff, so a model-configured deployment loses the escalation card the rules path produces.
- Garbled queries ("hhel", "headphonez") get an honest no-match answer with the real categories, but no "did you mean" suggestion.
- The storefront (`web/`) still has no test runner; assistant-client behaviour is covered only by typecheck and build.

## Wave 7 — intent pattern recogniser and Render training job

Added a CPU-only intent classifier trained on labelled shop words, its MongoDB persistence, a
Render cron job that trains and saves it, and an endpoint that serves the newest saved model.
Chosen over a CNN deliberately: at this vocabulary size a softmax model over hashed word and
character n-grams trains in about fifteen seconds on one CPU with no tensor runtime, and the
character features are what handle typos. See `docs/INTENT_MODEL.md`.

Verified by probe and test:

- `npm run train:intent` trains 18 intents on 192 examples and reports 62.5% top-1 and 87.5% top-3
  on a 48-example held-out slice, in about 13 seconds. Both floors (0.55 top-1, 0.8 top-3) are met.
- Without `MONGODB_URI` the run still trains and prints metrics but saves nothing, and exits 0
  locally; on Render it exits 1 so a missing connection string cannot pass silently.
- Samples, runs and model weights round-trip through an in-memory store in tests, including exact
  float32 weight equality after base64 encode and decode.
- The labelled corpus is checked against the assistant's `Intent` union, so a new intent without
  training data fails a test instead of being silently unlearned.

Limitations left in place:

- The model is advisory. The assistant's deterministic rules still produce every answer, so no
  regression test covers model-driven replies, because there are none yet.
- The MongoDB path is exercised through the store interface, not against a live cluster, which this
  environment does not have. The Render blueprint is written but has not been deployed from here.
- Eighteen overlapping intents with about a dozen examples each limit top-1 accuracy. More labelled
  feedback in `assistant_training_samples` is the intended way to improve it.

## Wave 8 — admin-chosen assistant models, prompt rules and retrieval

The two assistants can now be pointed at either a local agent or a model API from the admin panel,
with a catalogue of real providers, encrypted keys, prompt engineering and retrieval over
admin-authored reference material. Files: `src/lib/ai/catalog.ts`, `config.ts`, `client.ts`,
`prompt.ts`, `rag.ts`, `src/lib/builder-assistant.ts`, three admin API routes, the public builder
route, `/admin/ai`, and `tests/ai-assistants.test.ts`.

Design decisions worth keeping:

- The saved configuration is authoritative, including "local". A shop with an environment key that
  an admin switches to local stays local, because otherwise the switch would appear to do nothing.
  With no saved configuration the legacy integrations and `OPENAI_API_KEY` path is byte-identical,
  which is why the existing grounding tests still pass untouched.
- Keys are encrypted with the integrations cipher key and returned only as their last four
  characters. `PUT /api/admin/ai` never echoes a key, and the test route never returns a vendor's
  error body because those can contain the key.
- Prompt ordering is the injection defence: fixed behaviour, then shared rules, then owner
  instructions, then quoted reference material, then non-negotiable owner rules last. Retrieved
  text is wrapped in explicit delimiters and labelled as evidence rather than instructions.
- The builder assistant rejects any draft containing a money figure. The licence amount is store
  configuration, so a model cannot know it, and the only honest answer points at the Open a shop
  page. Failures fall back to the deterministic merchant answer.

Verified: 706 tests across 46 files, typecheck, the Next build and the storefront build all pass.
The new suite covers catalogue integrity, encryption round-trip and mode precedence, clamping of
temperature and token limits, provider switching without carrying a stale base URL, BM25 ranking
with prefix matching, all three wire protocols against a mocked fetch including auth, truncation
and abort classification, prompt ordering, builder fee safety, route authorisation and the public
builder endpoint.

Limitations left in place:

- No live vendor call was made; every adapter is tested against a mocked fetch. Real latency, rate
  limits and vendor-specific quirks are unverified.
- Retrieval is lexical, so a paraphrase that shares no words with an entry will not find it.
- The storefront (`web/`) does not yet render the builder assistant; the endpoint exists and is
  rate limited, but the merchant UI still needs wiring.
- Model identifiers in the catalogue will age. The custom model field is the escape hatch, and the
  test only asserts structure, not that a vendor still serves a given id.

## Swarm record — store identity and storefront rework (2026-12-30)

Mode: supercharge swarm (review hunters + fixers + verifiers). Repo: realgysj-stack/elberto-shops.
Baseline commit: b2f3ca6. Runtime: Node v22.20.0 (project requires >=22; sandbox default is 20 and cannot build better-sqlite3).

Baseline commands and results (clean clone at /tmp/baseline):
- npm ci: pass
- npm run typecheck: pass
- npm test: pending
- npm run build: pending
- web build (npm run build in web/): pending

Queue: SWARM_QUEUE.md, 240 jobs derived from 178 modules x 12 dimensions plus cross-cutting cells, risk-ranked.
Active marker: .swarm-active.

| id | job | area | status | started | last update | result |
|---|---|---|---|---|---|---|
| L1 | server store identity (master hidden, slug/code addressing, item codes, resolve API) | src/, tests/ | running | 16:28 | 16:30 | build agent |
| L2 | storefront routing (brand landing, /<shop>, /<shop>/<item>, code redirects) | web/src | reported | 16:28 | 16:31 | build green, awaiting integration |
| L3 | lazy first-store wizard and workshop | web/src/pages/{Welcome,Sell,Merchant}.tsx, workshop.css | running | 16:29 | 16:30 | build agent |

### Round 1 findings (proven, awaiting fix)

| id | severity | defect | evidence | status |
|---|---|---|---|---|
| F1 | low | admin database actions swallow Next redirect; unauthenticated POST returns `{error:"NEXT_REDIRECT"}` instead of redirect (src/app/actions/database.ts:18-27) | hunter reproduction in report; admin.ts:230 already rethrows | open |
| F2 | low | listing price accepts boolean/array via Number() coercion, persists 1 or 50 (src/app/api/merchants/listings/[id]/route.ts:19, src/lib/merchants.ts:627) | Number(true)===1 passes guard | open |
| F3 | major | `GET /api/products/[slug]` ignored store scope: master price served where shop charges listing price; unlisted products returned (src/app/api/products/[slug]/route.ts:14-18 at b2f3ca6) | price 3400 vs 4250, unlisted 200 | verify against L1 rewrite |
| F4 | medium | `/scripts/reset-db.mjs` deletes whatever DATABASE_PATH names, no environment guard or confirmation | production reset removed file, exit 0 | open |
| F5 | medium | shop page reports any load failure as "shop does not exist", hiding network error and retry reason (web/src/pages/Shop.tsx:120-133) | offline load renders "Shop not found" | open |
| F6 | medium | admin walkthrough says run test buttons until connected, but 18 of 22 integrations have no automatic check and can never reach connected; chapter duration copy off by 3x | registry test:none + verify.ts:76-82 | open |

Clean cells reported: admin auth surface, login redirect, cookie flags, action authorisation; cart item validation; catalogue list scoping and sort; store card empty/error states; resolve loops; setup checklist; integration guide anchors.

| F7 | medium | Firebase auth SDK in the single entry chunk: every shop route parses 469KB/135KB gzip vs 348KB/100KB without it; no code splitting | measured vite build delta 121KB raw | open |
| F8 | major | assistant grounding accepts stock/rating/review numbers belonging to a different product (global set, not per-product) | compare_products then "bottle has 187 in stock" served | open |
| F9 | major | assistant grounding allows generic store money (shipping fee, free-shipping threshold, cart totals) inside a product-priced sentence | "bottle costs $6.95" served | open |
| F10 | high | base path stripped twice: shop slug "elberto-shops" unreachable on Pages | readLocation then normalisePathname double strip | open |
| F11 | medium | brand values disagree between apps; storefront index.html still says "Elberto Store" | src/lib/brand.ts vs web/src/lib/brand.ts | open |
| F12 | medium | legacy /products and /track redirects now land on SPA 404 after catalogue removal | middleware 308 then no route | open |
| F13 | major | reserved route names accepted as shop slugs: merchant called "Cart" gets unreachable /cart shop | slugify no reserved check | open |
| F14 | minor | trailing-slash deep links 404 in SPA | readLocation does not trim trailing slash | open |
| F15 | major | paid merchant returning via sign-in is shown "Pay the licence" again; licence step gated on store not licence.status | Sell.tsx:290, licence.status never read | open |
| F16 | major | wizard "Start from scratch" resets nothing; no listing delete endpoint | Merchant.tsx:145-147, no DELETE route | open |
| F17 | major | wizard asserts "Licence paid" and "address works" from URL alone, including failed lookups | Welcome.tsx:113,143 | open |
| F18 | minor | look step promises a later theme change that no API can save | Welcome.tsx:115 | open |
| F19 | minor | expired merchant session on licence step leaves a pay button that can only fail | Sell.tsx:203-204 | open |
| F20 | minor | seeded orders stay unattributed: backfill marker set before seed creates orders; demo seeding can inject listings into a real merchant store at a demo slug | migrations.ts:71-81,122-142 | open |

| F21 | blocker | Firebase session trusts an unverified email: ID token with email_verified=false gets a live merchant session for any address (src/app/api/merchants/session/route.ts:41-43) | repro returns 200 + working bearer token for victim email | open |
| F22 | minor | staff login throttle refuses the correct password after 8 bad attempts, contradicting its own comment (src/lib/auth.ts:44-51) | repro login returns throttled for valid password | open |
| F23 | low | catalogue 500 log carries no store or query context (src/app/api/products/route.ts:64) | captured console.error has no store | open |
| F24 | medium | cart token insert failure swallowed with no log; storage errors look like a missing cart (src/lib/api.ts:120-128) | trigger abort gives 500 with zero log lines | open |
| F25 | medium | stored-JSON parse failure logs no record/field and silently downgrades settings (tax, free-shipping threshold) (src/lib/queries.ts:17-26) | taxRate 20 -> 8 on corrupt settings row | open |
| F26 | medium | cart refresh never aborts; late response from the previous shop overwrites the current shop's cart (web/src/lib/cart-context.tsx:54-74) | repro: 200-cent shop-b cart replaced by 100-cent shop-a cart | open |

## Remediation record — round 1 (commit 9230492)

Fixes applied and verified in the committed tree (`npx tsc --noEmit`, `npx vitest run`, `npm run build`,
`cd web && npm run build` all green; 48 test files / 735 tests):

| id | defect | fix | proof |
| --- | --- | --- | --- |
| F27 | tax truncated half cents (7.25% of 200¢ gave 14, not 15) | `Math.round((base * rate) / 100)` in `src/lib/pricing.ts` | new `describe("tax rounding")` case in tests/pricing.test.ts asserts tax 15 / total 910 and passes |
| F21 | an unverified Firebase email could sign into an existing merchant account (takeover) | `signInWithVerifiedEmail` takes `emailVerified`; unverified may create its own shop but is refused for an existing account; session route passes `claims.emailVerified` | typecheck + full suite; existing firebase-token tests still pass (google_verified path) |
| F28 | every store code address 404'd: `/^STORE-(\d+)$/` matched against lowercased input | regex lowercased; code parsed before slug in `getStoreByAddress` | tests/store-address.test.ts covers slug/code equivalence and case-insensitivity |
| F29 | public signup could take a code-shaped slug and capture another store's canonical address | `uniqueSlug` refuses reserved route names and `store-\d+`; `createStore` refuses code-shaped slugs | tests/store-address.test.ts + signup flows; slug "Store 002" now resolves to store-002-2 |
| G1 | failed boot restore uploaded the seed database over the newest snapshot (data loss on next boot) | `bootMongoSync` returns on restore failure without arming the snapshot loop | tests/mongo.test.ts green; loop no longer started on failure |
| G2 | restore/snapshot diagnostics dropped stack and cause | `log()` prints stack + cause for Error details | code inspected; no test asserts log text |
| G3 | a missing MONGODB_URI disabled backups with no log line | instrumentation logs every boot outcome, failures at error level | code inspected |
| G4 | order lookup: retry with the same email never re-requested; previous order's email leaked into the next lookup | `attempt` nonce in the async deps; email/submitted reset when the order number changes (web/src/pages/Order.tsx) | web build green; behaviour verified by reading the dep array |
| G5 | intent-training cron image lacked tsconfig.train.json, scripts/, src/ | Dockerfile runner copies all three | `npx tsc -p tsconfig.train.json` exits 0 |
| G6 | NLG lowercased the pronoun "I" | `decapitalise` returns early for "I" | code inspected |
| G7 | docs promised a master-store cart fallback the routes now refuse | docs/API_CONTRACT.md documents the required X-Store-Slug and the 409 cross-shop rule | matches src/app/api/cart/* behaviour and tests/store-checkout.test.ts |

Still open at this commit, highest severity first (all with evidence in the sections above):

| id | severity | defect | where |
| --- | --- | --- | --- |
| F10/F13/F14 | major | double base-path strip, reserved slugs accepted as shop slugs, trailing-slash 404s | web/src/lib/paths.ts:52, web/src/router.tsx:18-25, src/lib/merchants.ts:89-108 |
| F8/F9 | major | assistant cites products it did not validate against the shop | src/lib/assistant-model.ts:724-727,285-289 |
| G8 | major | unbounded catalogue result set (~7.7 s, 9.7 MB JSON at 50k products) | src/lib/queries.ts:107, src/lib/stores.ts:195-196, src/app/api/products/route.ts |
| G9 | medium | `updateMerchantListing` has no licence gate | src/lib/merchants.ts:614-640 |
| G10 | medium | builder assistant accepts "49 dollars"/"USD 49"/"£49" licence figures | src/lib/builder-assistant.ts:122 |
| G11 | medium | retrieved knowledge can forge the REFERENCE sentinel in the system prompt | src/lib/ai/prompt.ts:51-64 |
| G12 | medium | Terms claim tax-inclusive prices while tax is added at checkout | src/lib/policies.ts:112 vs src/lib/pricing.ts:26-27 |
| G13 | medium | training mislabels re-used seed sentences as source "seed"; sub-floor model persisted as "succeeded" | src/lib/ml/intent-training.ts:86,119-135 |
| G14 | medium | Printful listed twice in the supplier comparison (duplicate React key, 12 vs 11 vendors) | src/lib/setup/suppliers-a.ts:310, suppliers-b.ts:10 |
| G15 | medium | health endpoint reports ok while the boot restore failed | src/app/api/health/route.ts:5-8 |
| G16 | medium | order lookup error state has no retry control beyond the email form | web/src/pages/Order.tsx (partially addressed by G4) |
| G17 | minor | featured sort has no supporting index (117 ms vs 0.17 ms at 50k rows) | src/lib/queries.ts:106, src/lib/schema.ts:56-57 |
| G18 | minor | theme_color is never set, so shop heroes render a 2.5:1 accent label | web/src/styles.css:6045-6047, src/lib/schema.ts:94 |
| G19 | minor | checkout requires a state/region its own API accepts as optional | web/src/pages/Checkout.tsx:39-54 vs src/app/api/checkout/route.ts:51-58 |
| G20 | minor | failed DB open leaks the handle and re-runs the bootstrap on every request | src/lib/db.ts:36-47 |

Test-suite quality gaps reported but not fixed (assertions that cannot fail, uncovered store-address
surface): tests/stores.test.ts:86-87, tests/store-checkout.test.ts:144,196. The store-address surface now
has tests/store-address.test.ts; the two vacuous assertions remain.

## Swarm report — store identity and storefront rework

Scale. 3 build agents (server store identity, storefront routing, lazy first-store wizard) plus 46
read-only hunters covering 12 review dimensions across the store, storefront, auth, checkout,
pricing, routing, assistant, ML, ops and deploy surface. Concurrency was probed by doubling
(2, 4, 8, 16, 16 accepted, no refusal), so no LIMIT was reached; 49 was the working ceiling this
session used, short of the 200+ target. Agents ran in keep-alive loops; none was left running at
the end of the session.

Jobs completed. All 3 build jobs landed (server identity and routing build-green, wizard
build-green) and are in commit 9230492. Of the 240 queued review cells, 46 were run to a verdict;
the rest were not started. Hunters that returned "no proven defect" (checkout security, orders
contract, listing authorisation, crypto/integration, API contract) did so with executed probes,
not by inspection alone.

Defects. 26 were logged as F1-F26 before remediation, and the second wave added G1-G20. Eight
were fixed and are recorded in the remediation table above with proof; the rest are listed open
with file:line and reproduction, highest severity first. The two most serious finds were both
fixed: a failed Mongo boot restore was uploading the seed database over the newest snapshot, and
an unverified Firebase email could sign into an existing merchant account. Two live product bugs
were fixed in the deployed storefront: every store-code address 404'd because a case-sensitive
regex was matched against a lowercased string, and order lookup could not retry and carried the
previous order's email.

Verification. Root typecheck, 48 test files / 735 tests, `next build`, and the web build all pass
at the final commit. GitHub Actions CI and the Pages deploy are green, Render redeployed and
serves the new API (`/api/stores` 200, headerless `/api/products` 404), and the deployed
storefront was checked in a browser: brand landing page, shop directory, per-shop storefront with
its own prices, `STORE-003` code address redirecting to its canonical shop path, and the signup
page with Google/email sign-in.

Risks and uncovered ground. The open defect list is real and unimplemented, not speculative:
unbounded catalogue queries, assistant grounding gaps, builder assistant licence figures,
knowledge-prompt sentinel injection, Terms tax wording, and the missing licence gate on listing
updates are the ones most worth the next pass. Large areas of the 240-cell queue were never
reviewed, and three reported gaps need product decisions rather than code: whether health should
fail on backup failure, whether the master address should be reachable at all from the storefront,
and whether merchant shop themes should be settable (theme_color is still never written, so every
shop renders the schema default accent).

## Round 2 — merchant settings, dropshipping automation and security hardening

Baseline at `57083f6`: `npx tsc --noEmit` clean, `npx vitest run` 48 files / 735 tests pass,
`npm run build` and `cd web && npm run build` exit 0, CI and Pages green, Render serving the new
store API. Queue: `SWARM_QUEUE.md`, 768 cells (8 security dimensions x 26 API routes, 40 lib
modules and 30 storefront modules).

Scale: previous probe of this tool reached 49 concurrent agents with no refusal, so `LIMIT` is at
least 49 and unknown above that; this round re-probes upward in doubling batches and records the
largest accepted count.

Scope of the round: (a) merchants can set up their own discount codes, shipping and
dropshipping automation, supplier credentials and store profile from the workshop; (b) a security
sweep of the whole surface, with proven defects fixed.

### Round 2 findings and remediation

Every row was proven by an out-of-tree harness against this tree before it was changed; the
regression column names the test that now holds the behaviour in place.

| ID | Severity | Location | Evidence | Status |
| --- | --- | --- | --- | --- |
| R1 | major | `src/lib/merchants.ts:387-403` | Public signup squats a victim's email, then a verified Firebase sign-in joins that row and the squatter's password still opens the shop (`SQUAT 201 / VICTIM 200 / ATTACKER 200`). | Fixed: a verified sign-in rotates the stored password to a discarded value and revokes that account's sessions. `tests/merchant-account-security.test.ts` |
| R2 | major | `src/app/api/checkout/route.ts:130-150` | A master-price cart checked out on a merchant storefront was charged the master price: `charged subtotal 3400, listing 4250`. | Fixed: a merchant storefront always charges its own listing price plus the variant delta. `tests/checkout-listing-price.test.ts` |
| R3 | major | `src/lib/assistant.ts:1824-1830` | The deterministic order reply returned another store's order number, total, carrier and tracking number (`TRACK-88701`) to the master storefront. | Fixed with the shared `orderBelongsToStore` check, making wrong email, missing order and other store indistinguishable. `tests/assistant-order-store-scope.test.ts` |
| R4 | major | `src/lib/seed.ts:389` | The generated owner password was printed to process logs on first production boot. | Fixed: the warning names the account and says the password is not logged; set `ADMIN_PASSWORD` before boot. |
| R5 | major | `src/lib/api.ts:57-58` | No JSON body size cap on cart, checkout or merchant routes. | Fixed: `readJsonBody` enforces 64 kB on the declared length and on the body actually read, answering 413. |
| R6 | major | `src/lib/auth.ts:32`, `src/lib/merchants.ts:318-330` | 5001 junk-email failures cleared the staff throttle map and unlocked a locked account; merchant login refused the correct password after 8 third-party failures. | Fixed: eviction never discards an active lockout, and the correct password is honoured through a lockout (staff and merchant). `tests/auth-throttle.test.ts`, `tests/merchant-account-security.test.ts` |
| R7 | major | `src/lib/auth.ts:42-44`, `src/lib/merchants.ts:316` | No per-caller limit: one client made 200 attempts across 200 accounts, every one running a full scrypt (7.3 s / 9.5 s CPU). | Fixed: a caller-scoped ceiling of 40 failures per 10 minutes, refused before hashing, keyed from the first forwarding entry. `tests/auth-throttle.test.ts`, `tests/merchant-account-security.test.ts` |
| R8 | minor | `src/app/api/admin/ai/route.ts:11-16`, `knowledge/route.ts:8-15`, `test/route.ts:11-15` | A signed-in customer role could read and write assistant model configuration (200 with config). | Fixed: all three require `getStaffUser`, answering 403 for an authenticated non-staff session. `tests/admin-authz.test.ts` |
| R9 | minor | `src/lib/queries.ts:23` | An unparseable stored JSON field logged 120 characters of a customer's street, city and postcode. | Fixed: the log carries the value's length only. |
| R10 | minor | `src/app/api/ml/intent/route.ts:47` | The 503 body included the Mongo configuration problem, which can name hosts and credentials. | Fixed: a fixed "No trained model is available." |
| R11 | minor | `src/lib/integrations/verify.ts:100-102`, `src/lib/ai/config.ts:201-203` | An integration test URL and an assistant base URL could point at loopback, private ranges or the cloud metadata endpoint, and plain HTTP was accepted. | Fixed with `src/lib/net-guard.ts`: public HTTPS only, refusing loopback, link-local, private and single-label hosts. `tests/net-guard.test.ts` |
| R12 | minor | `src/app/api/checkout/route.ts:52-57` | Customer name, email, street, city, region and postcode had no maximum length. | Fixed: explicit caps per field with field-level errors. |
| R13 | minor | `src/app/api/cart/items/route.ts:29-37` | `Number()` coercion let `true`, `[5]` or `"5px"` name a product or quantity. | Fixed: only an integer number or a digit string is accepted. |
| R14 | minor | `.github/workflows/ci.yml:15,18`, `pages.yml:25,30,51,54,70` | Actions referenced by mutable tags; the Pages workflow granted `pages: write` and `id-token: write` to the build job too. | Fixed: every action pinned to a commit SHA with the version in a comment, checkout keeps no credentials, and only the deploy job holds Pages write scope. |
| R15 | minor | `Dockerfile:1,6,13,26-28` | Base image pinned by tag only and the runtime ran as root. | Fixed: digest-pinned `node:22-bookworm-slim`, `/data` and `.next` owned by the image's `node` user, `USER node`. |
| R16 | minor | `src/lib/assistant-conversations.ts:150-160` | Every tokenless assistant turn inserted a row that lived 24 hours, with no ceiling. | Fixed: the purge trims to the newest 20 000 transcripts. |

Accepted and not changed this round: the cart GET path still claims a store-less legacy cart on
first read (`src/lib/api.ts:113-116`), because the claim is what keeps a pre-store cart usable and
moving it to write-only paths needs a wider cart-flow change; a few merchant and store route
handlers resolve their session outside the `try`, so a database failure there surfaces as a
framework 500 rather than the route's own message; and per-caller keys trust the first
`X-Forwarded-For` entry, which is only as trustworthy as the proxy in front of the app.

## Round 3 — the storefront studio

Scope: a merchant who does not want the fixed template shop gets a real page editor — a large
three-pane panel with the live page in the middle and the tools beside it — and the public shop
page renders whatever that editor saved. The owner-facing dashboard was rebuilt as the
neon "merchant analytics" board, distinct from the admin surface.

### What shipped

| Area | Where | What it does |
| --- | --- | --- |
| Layout document | `src/lib/store-layout.ts` | One validated, versioned page document: 15 section types with per-prop schemas, 24-section and 48 kB ceilings, text sanitising, href allow-list, `defaultLayout` and `blankLayout`. |
| Merchant API | `src/app/api/merchants/layout/route.ts` | `GET`/`PUT`/`DELETE`, store always derived from the bearer token, invalid fields named back to the editor. |
| Public API | `src/app/api/stores/[address]/layout/route.ts` | Public read by slug or code; master store and closed shops answer 404 exactly like an unknown address. |
| Renderer | `web/src/components/storefront/StorefrontRenderer.tsx` + `sections/*` | One renderer for the live shop and the studio preview, so what the merchant edits is what a customer gets. Every section anchors to its own id, so in-page links resolve. |
| Studio | `web/src/pages/Studio.tsx`, `web/src/components/studio/*` | Three panes: element palette with search and groups, page outline with hide/reorder/duplicate/delete, live canvas at three widths with click-to-select, inspector per section plus page theme. Undo/redo, ⌘S save, delete and alt-arrow reorder, unsaved-changes guard. |
| Shop page | `web/src/pages/Shop.tsx` | Renders the saved page while keeping every existing filter, sort, search, debounce and URL behaviour; falls back to a page built from the store profile if the layout call fails. |
| Dashboard | `web/src/pages/Analytics.tsx` | Owner-facing board: five statistic cards with sparklines, revenue line chart, revenue-split donut, top products, recent orders. Every figure comes from the merchant dashboard payload. |
| Styles | `web/src/storefront.css`, `studio.css`, `analytics.css` | 3 500 lines across the three surfaces, mobile-first, reduced-motion aware, focus-visible rings throughout. |

### Verification

- `npx tsc --noEmit` clean at the repo root and in `web/`.
- `npx vitest run` 58 files / 813 tests pass, including 18 new tests for the layout validator.
- `npm run build` OK at the root; the Vite build of `web/` is OK.
- Rendered, not just compiled: the storefront was server-rendered with all 15 sections and
  screenshotted in light and dark themes; the studio and the dashboard were rendered in a browser
  with stubbed API responses and driven through select, add, outline and mobile widths.

### Defects found by rendering, and fixed

| Symptom | Cause | Fix |
| --- | --- | --- |
| Product titles invisible on catalogue cards | The shared card carries the site's dark surface; the storefront theme set dark ink on it | `.sf-products .card` now takes the merchant's surface and ink (`web/src/storefront.css`) |
| Selected section showed only its bottom edge | An outer outline is clipped by the canvas frame; an inset shadow is painted under the section's own background | Selection is a child overlay pseudo-element (`web/src/studio.css`) |
| Studio top bar clipped the Save button at 390 px | Five actions on one row could not fit | The actions wrap onto their own row below 620 px (`web/src/studio.css`) |
| Dashboard said "Net Sales" over a 30-day figure and "Conversion rate" over units per order | Two labels overstated what the data measures | Relabelled "Last 30 days" and "Items per order" (`web/src/pages/Analytics.tsx`) |
| Empty `src=""` on product imagery | `ProductCard` rendered an empty hero attribute | Guarded (`web/src/components/ProductCard.tsx`) |
| Catalogue blanked on every debounced keystroke | The section only knows `loading`, so it replaced the grid | The shop page reports a loaded shelf as ready while a refresh is in flight (`web/src/pages/Shop.tsx`) |
| Dashboard sidebar linked to `/analytics` and three dead `/merchant` pages | Navigation written before the routes existed | Points at the real routes: overview, workshop, studio, storefront, discounts, shipping, settings |

Accepted and not changed: the newsletter card is a deliberately narrow panel rather than
full-bleed; `columnClass()` in `web/src/components/storefront/contract.tsx` is unused and styled
nowhere, so a future section that calls it would render unstyled; hero and banner copy switches to
light ink via `:has()`, which older browsers ignore; and the dashboard chart keeps
`preserveAspectRatio="none"`, so its inline labels compress on narrow screens.
