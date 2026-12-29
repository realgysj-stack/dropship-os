# Elberto Shops — split deployment contract

Backend: Render web service (`https://elberto-shops.onrender.com`) runs the existing Next.js app,
including its admin console, and now also exposes a JSON API under `/api/*`.

Frontend: a static single-page app in `web/` built with Vite + React + TypeScript, published to
GitHub Pages at `https://realgysj-stack.github.io/elberto-shops/`. It talks only to the JSON API.

Base URL is injected at build time as `VITE_API_BASE_URL`
(default `https://elberto-shops.onrender.com`).

## Conventions

- All requests/responses are JSON, `Content-Type: application/json`.
- Money is integer cents everywhere; field names end in `Cents` or are documented.
- Cart identity: client generates an opaque token (UUID v4), stores it in `localStorage`,
  and sends it as the `X-Cart-Token` header on cart/checkout calls. No cookies, because the
  frontend and API are on different sites.
- CORS: `Access-Control-Allow-Origin: https://realgysj-stack.github.io`,
  allowed headers `Content-Type, X-Cart-Token`, methods `GET, POST, PATCH, DELETE, OPTIONS`.
  Preflight `OPTIONS` returns 204.
- Errors: non-2xx with `{ "error": "human readable message", "fieldErrors"?: { field: message } }`.
- Validation happens server-side; the client never sends prices.

## Endpoints

### `GET /api/products?category=&sort=&q=`
`{ products: Product[], categories: { name, count }[], total: number }`
`Product = { id, slug, title, subtitle, hero, priceCents, compareAtCents|null, rating, reviews, inventory, category, badge|null }`
`sort` ∈ `featured | price-asc | price-desc | rating | newest`.

### `GET /api/products/[slug]`
`{ product: Product & { description, features: string[], images: string[], supplierName|null, variants: Variant[] } }`
`Variant = { id, name, swatch, priceDeltaCents, inventory }`. 404 → `{ error }`.

### `GET /api/policies/[slug]`
`{ title, updatedAt, body: string[] }` (paragraphs). 404 → `{ error }`.

### `GET /api/cart` (X-Cart-Token required)
`{ cart: { lines: CartLine[], subtotalCents, discountCents, shippingCents, taxCents, totalCents,
freeShippingThresholdCents, discountCode|null, discountMessage|null } }`
`CartLine = { id, productId, slug, title, image, variantName, qty, unitPriceCents, lineTotalCents, inventory }`
An unknown token returns an empty cart, never an error.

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

### `POST /api/assistant` `{ message, cartToken? }`
Shopping assistant. Server-side, deterministic, no external key required:
- Retrieves the catalogue with the existing `listProducts` search layer and ranks matches.
- Answers intents: product search/recommendation, price and stock questions, shipping and returns
  policy questions, discount help, order-tracking guidance, and "what's in my cart".
- Never invents products: only names items that exist in the catalogue, with real prices.
- Returns `{ reply: string, products: Product[], suggestions: string[] }`.
400 on empty message; 200 with a helpful fallback for unknown intents.

## Health
`GET /api/health` → `{ status: "ok", database: "ok" }` (already implemented).
