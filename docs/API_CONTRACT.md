# Elberto Shops — split deployment contract

Backend: Render web service (`https://dropship-os.onrender.com`) runs the existing Next.js app,
including its admin console, and now also exposes a JSON API under `/api/*`.

Frontend: a static single-page app in `web/` built with Vite + React + TypeScript, published to
GitHub Pages at `https://realgysj-stack.github.io/elberto-shops/`. It talks only to the JSON API.

Base URL is injected at build time as `VITE_API_BASE_URL`
(default `https://dropship-os.onrender.com`).

## Conventions

- All requests/responses are JSON, `Content-Type: application/json`.
- Money is integer cents everywhere; field names end in `Cents` or are documented.
- Cart identity: client generates an opaque token (UUID v4), stores it in `localStorage`,
  and sends it as the `X-Cart-Token` header on cart/checkout calls. No cookies, because the
  frontend and API are on different sites.
- CORS: `Access-Control-Allow-Origin: https://realgysj-stack.github.io`,
  allowed headers `Content-Type, Authorization, X-Cart-Token, X-Store-Slug`,
  methods `GET, POST, PATCH, DELETE, OPTIONS`.
  Preflight `OPTIONS` returns 204.
- Errors: non-2xx with `{ "error": "human readable message", "fieldErrors"?: { field: message } }`.
- Validation happens server-side; the client never sends prices.

## Endpoints

Every cart, checkout and assistant request also carries `X-Store-Slug` (a shop slug or code such as
`STORE-003`). It names the shop the request is priced against. A missing or unknown shop is
`404 { error: "That shop does not exist." }`: the master store is the internal catalogue owner, not
a public shop, so there is deliberately no fallback to it.

### `GET /api/products?category=&sort=&q=`
`{ products: Product[], categories: { name, count }[], total: number }`
`Product = { id, slug, title, subtitle, hero, priceCents, compareAtCents|null, rating, reviews, inventory, category, badge|null }`
`sort` ∈ `featured | price-asc | price-desc | rating | newest`.

### `GET /api/products/[slug]`
`{ product: Product & { description, features: string[], images: string[], supplierName|null, variants: Variant[] } }`
`Variant = { id, name, swatch, priceDeltaCents, inventory }`. 404 → `{ error }`.

### `GET /api/policies/[slug]`
`{ title, updatedAt, body: string[] }` (paragraphs). 404 → `{ error }`.

### `GET /api/cart` (X-Cart-Token and X-Store-Slug required)
`{ cart: { lines: CartLine[], subtotalCents, discountCents, shippingCents, taxCents, totalCents,
freeShippingThresholdCents, discountCode|null, discountMessage|null } }`
`CartLine = { id, productId, slug, title, image, variantName, qty, unitPriceCents, lineTotalCents, inventory }`
An unknown token returns an empty cart, never an error. A cart is bound to the shop it was
started in: reads, writes and checkout from a different `X-Store-Slug` return
`409 { error }` rather than inheriting another shop's lines.

### `POST /api/cart/items` `{ productId, variantId?, qty }`
Adds or increments; returns the same cart shape as `GET /api/cart`.
400 on invalid product/variant, insufficient stock, or qty outside 1..20.

### `PATCH /api/cart/items/[id]` `{ qty }`
Sets quantity, deletes the line when qty <= 0, clamps to available stock and 20. Returns cart.

### `DELETE /api/cart/items/[id]`
Removes the line. Returns cart.

### `POST /api/cart/discount` `{ code }`
Empty code clears the discount. Invalid code returns 200 with the cart plus
`discountMessage` explaining why, and must not clear a previously applied valid code.
Returns cart.

### `POST /api/checkout`
`{ customer: { name, email, line1, city, region, postal, country, notes? } }`
Prices and stock are recomputed server-side from the cart. On success:
`{ order: { number, totalCents, email } , cart: emptyCart }`
400 with `fieldErrors` for customer validation, 409 when stock changed or cart is empty
(`{ error }`), never partial writes.

### `GET /api/orders/[number]?email=`
`{ order: { number, status, paymentStatus, createdAt, totalCents, subtotalCents, shippingCents,
taxCents, discountCents, items: { title, variantName, qty, unitPriceCents, image }[], timeline: { label, at, done }[] } }`
Wrong email or unknown order → 404 `{ error: "We couldn't find that order." }` (same message for both).

### `POST /api/assistant`

Shopping assistant. Every answer is grounded in a database read; the assistant never quotes a
product, price or policy the store does not actually have. There are two answering layers:

- When a model is configured (see the environment variables below), a model-backed planner decides
  which read or cart tool to call and drafts the reply, and a grounding check validates the draft
  against the facts returned this turn. If the draft invents anything, or the model errors, times
  out or is not configured, the reply is discarded.
- The deterministic engine is the guaranteed fallback and needs no external key. It classifies the
  intent from keywords, reads the catalogue, cart and policies, and composes the answer from those
  facts. It is what answers whenever the planner is unavailable or is rejected.

A pending confirmation is resolved before any model call, and a suspended storefront is answered
deterministically instead of with model prose. Write actions (add to cart, quantity change, item
removal, discount) are performed by calling the same validated cart endpoints used by the rest of
the API, in-process, so price, stock, listing, variant, ownership and store checks are not
reimplemented. No tool accepts a price, stock level or discount amount as an argument.

#### Request

`Content-Type: application/json`. Accepted headers: `Content-Type`, `X-Cart-Token`, `X-Store-Slug`.
An `X-Store-Slug` header wins over a body `store` field; either may be a shop slug or a shop code,
and an unknown or invisible shop is a 404 rather than a fallback to the master store. A request that
names no shop keeps the assistant's internal default, the platform catalogue.

| field | type | notes |
| --- | --- | --- |
| `message` | string, required | Trimmed and truncated to 500 characters. Empty or whitespace-only returns 400. |
| `cartToken` | string, optional | Cart token, 8 to 100 non-whitespace characters. Also accepted as the `X-Cart-Token` header; the body value wins. A value failing the rule returns 400. |
| `history` | array, optional | Client transcript of `{ role: "user" \| "assistant", text }`, oldest first. Only the last 12 turns are read, each text truncated to 500 characters; malformed entries are dropped. The transcript is untrusted and treated as context, never store policy or the assistant's own prior words. |
| `conversationId` | string, optional | Opaque server-issued id (8 to 64 base64url characters) echoed from a previous reply to continue a conversation. A junk or forged value starts a fresh conversation rather than failing the turn. |
| `store` | string, optional | Storefront slug. The `X-Store-Slug` header is preferred; this is the fallback. |

#### Response

`200` returns an `AssistantReply`:

| field | type | notes |
| --- | --- | --- |
| `reply` | string | The answer text. |
| `products` | `AssistantProduct[]` | Products the answer refers to, up to 3. |
| `suggestions` | `string[]` | Follow-up prompt strings for the client to offer. |
| `actions` | `AssistantAction[]`, optional | Structured follow-ups: `{ label, kind: "prompt" \| "link", value }`. `prompt` resends `value` as text; `link` navigates to the storefront path. |
| `intent` | string, optional | Classified intent (for example `search`, `shipping`, `cart`), present when the deterministic engine classified one. |
| `handoff` | `{ email, subject } \| null`, optional | Set when the shopper should be handed to a human. |
| `source` | `"rules" \| "model"` | Which layer produced the text. |
| `cart` | `Cart`, optional | Present after a reply that changed the cart. Built from the tool's read-back of the database, never from prose; same shape as `GET /api/cart`. |
| `confirmation` | object, optional | Present when a destructive or replacing action needs a yes: `{ prompt, confirmText, cancelText, action?: AssistantAction }`. The stored action runs on the next turn only if the shopper agrees. |
| `conversationId` | string, optional | Server-issued handle to echo on the next turn. |

`AssistantProduct = { id, slug, title, subtitle, hero, priceCents, compareAtCents|null, rating,
reviews, inventory, category, badge|null }`.

#### Grounding and state

- Products, prices, stock counts, day counts, percentages, ratings, review counts, discount claims
  and policy promises in a model draft are each validated against the facts of that turn's tool
  results plus the published policy and merchant facts. A draft that states anything not supported
  is discarded and the deterministic answer is used instead.
- Conversation context (transcript, shown products, constraints, a pending question or confirmation)
  is stored server-side and is valid only while its id, cart token and store agree. Rows expire 24
  hours after the last write and are purged opportunistically; an expired or cross-store id simply
  starts a fresh conversation. Client-supplied history is never read back as authoritative state.

#### Errors and limits

| status | when |
| --- | --- |
| `400` | Body is not JSON, `message` is missing or empty, or a supplied cart token fails validation. |
| `413` | Request body exceeds 8192 bytes. |
| `429` | Rate limit exceeded. |
| `500` | Unexpected server error; `{ error }` carries a safe message. |

Error bodies are `{ "error": "human readable message" }`. Rate limits are sliding one-minute
windows: 30 requests per client IP, 20 per cart token, and 600 globally. Per-IP identity uses the
proxy headers only when `TRUST_PROXY_HEADERS` is not set to `0`, `false`, `off` or `no`, and only
when every forwarded hop is a well-formed IP; otherwise callers share one bucket. The global ceiling
bounds total spend regardless.

Each response carries an `X-Request-Id` header. CORS allows the storefront origin
(`STOREFRONT_ORIGIN`, falling back to `https://realgysj-stack.github.io`), methods `POST, OPTIONS`,
headers `Content-Type, Authorization, X-Cart-Token, X-Store-Slug`; `OPTIONS` returns 204.

#### Model configuration

The model layer is optional. It is configured from the admin Integrations page (provider `openai`)
or from the environment: `OPENAI_API_KEY` enables it, `OPENAI_BASE_URL` sets an
OpenAI-compatible endpoint (default `https://api.openai.com/v1`), and `ASSISTANT_MODEL` selects the
model (default `gpt-4o-mini`). Any OpenAI-compatible endpoint works, including a local or
self-hosted model. When no API key is present the assistant runs on the deterministic engine alone.

## Merchants (self-serve shops)

Merchant calls are authenticated with `Authorization: Bearer <token>`, never with the staff cookie.
A token is bound to exactly one store; no endpoint accepts a store id from the client, so a merchant
can only ever read and write their own shop.

### `POST /api/merchants` `{ storeName, email, password }`
Creates a merchant account, a storefront with a generated slug and an unpaid licence in one
transaction. Returns `201 { token, merchant, store, licence }`. The shop status is `pending_licence`
and it is not publicly readable until the licence is paid. `422` carries `fieldErrors`.

### `POST /api/merchants/session` `{ email, password }`
`{ token, store }`. Throttled per email. `DELETE` with the bearer token revokes it and returns 204.

### `GET /api/merchants/me`
`{ merchant, store, licence, analytics, listings, catalogue }` for the token's own shop only.
`analytics` is revenue, orders, units, average order, last-30-day figures, top products, recent
orders and a fourteen-day daily series. `401` without a valid merchant token — a staff session is
not accepted, which is what keeps merchant analytics out of the console.

### `POST /api/merchants/licence`
Records the one-off licence payment, activates the store and returns `{ licence }`. The fee is fixed
server-side (`MERCHANT_LICENCE_FEE_CENTS`, default 2900). Idempotent: a repeat call returns the
original receipt rather than charging twice. No card processor is called in this deployment.

### `POST /api/merchants/catalogue` `{ productId, priceCents }`
Adds a catalogue product to the merchant's shop as a listing at their price. Refused with `400`
while the licence is unpaid. `PATCH /api/merchants/listings/[id]` `{ priceCents?, visible? }`
changes a listing only when the token's store owns it; another store's listing is a `404`.

## Health
`GET /api/health` → `{ status: "ok", database: "ok" }` (already implemented).
