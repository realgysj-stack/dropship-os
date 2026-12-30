# Stores and product distribution

Elberto Shops is one catalogue with many storefronts. The master store owns the
catalogue, stock and fulfilment; merchant stores sell from it at their own prices.

The master store is not a public shop. It has no storefront address under `/api/stores`
and no public catalogue, and nothing addressed by a shopper resolves to it: it exists to
own the catalogue and the internal cart, and merchant shops are what the public sees.

## The three records

| table | what it means |
| --- | --- |
| `stores` | one row per storefront. `is_master = 1` marks the single platform store that owns the catalogue (enforced by a partial unique index). |
| `store_listings` | a store's offer to sell one catalogue product: `(store_id, product_id, price_cents, visible)`, unique per store and product. |
| `orders.store_id` / `orders.store_ref` | which storefront made the sale, and a reference unique inside that store (`STORE-002-000147`). |

A listing is a reference, not a copy. There is no per-store product row, no per-store
stock and no per-store database.

## Pricing rules

- The master store has no listing rows and sells every product at `products.price_cents`.
- A merchant sells only products it has a visible listing for, at the listing's price.
  `compareAt` is null for merchant listings so a sale badge can never come from the
  central catalogue's comparison price.
- The cart stores the unit price it charged, and checkout charges that price. Listing
  membership is re-validated inside the checkout transaction, so a product pulled from
  a store between add-to-cart and payment cannot be ordered.
- Carts are bound to a store. A cart token presented on a different storefront is
  rejected rather than re-priced.

## Inventory

Stock lives once, on `products` and `variants`. Any sale in any store decrements the
same row inside the checkout transaction with a `WHERE inventory >= ?` guard, so two
stores cannot oversell the last unit between them.

## API

A shop is addressed by its slug or by its readable store code (`STORE-003`), matched
case-insensitively; `GET` requests take it as `?store=` or `X-Store-Slug`, and the other
routes take `X-Store-Slug`.

| endpoint | behaviour |
| --- | --- |
| `GET /api/stores` | public directory of live shops: slug, name, tagline, theme colour, currency, code and listed product count, ordered by name |
| `GET /api/stores/[address]` | public store identity by slug or code; 404 for an unknown, inactive or master address |
| `GET /api/products?store=slug` | that store's listed products at its prices; a request naming no shop, or the master store, is a 404 |
| `GET /api/products/[slug]?store=slug` | one product as that store sells it; same 404 rule |
| `GET /api/resolve/[address]` | `{ kind: "store", path }` — the canonical `/shop-slug` path for a slug or code address |
| `GET /api/resolve/[address]/[item]` | `{ kind: "item", path }` — the canonical `/shop-slug/product-slug` path for an item code |
| `POST /api/cart/items` | needs `X-Store-Slug`; prices from the store's listing |
| `POST /api/checkout` | needs `X-Store-Slug`; writes store attribution on the order and its items |

An item code is the shop's own: `STORE-003` selling listing 42 is item `STORE-003-0042`,
the listing id zero-padded to four digits and growing past that as needed. Item codes are
resolved inside the shop named in the address, so a code from another shop is a 404 rather
than a redirect into its catalogue.

The store is always resolved on the server from the request header or query, never
from a request body, so a client cannot attribute an order to a store it was not
buying from. A cart or order belongs to the shop it was created in, and a public request
that names no shop is refused with a 404 instead of falling back to the master store.

## Self-serve shops

Anyone can open a shop from the storefront's **Open a shop** page (`/sell`). No staff
approval is involved. Sign-up takes a shop name, an email and a password; the slug is
generated from the name. The shop is written with status `pending_licence` and a matching
`store_licences` row, and it is neither publicly readable nor able to sell until the
one-off licence fee is paid.

Paying the licence (`POST /api/merchants/licence`) flips the licence to `paid`, activates
the store and unlocks the merchant's private workshop. The fee is configuration
(`MERCHANT_LICENCE_FEE_CENTS`), recorded the same way checkout records payment: no card
processor is called in this deployment.

A merchant account is a `merchant_accounts` row, deliberately separate from `users`, with
its own bearer sessions in `merchant_sessions`. Every merchant request derives the store
from that token, so a merchant can only read and write their own shop. There is no admin
route that exposes merchant analytics, and a staff cookie never authenticates a merchant —
which is what keeps each workshop private.

After paying, the merchant lands on a welcome page, then works from `/merchant`: own
revenue, orders, best sellers, a fourteen-day chart, and their own listings with price and
visibility controls. Adding a listing is selling, so it is refused while the licence is
unpaid.

## Admin

`/admin/stores` lists every store and shows each store's listings against the catalogue
price, and lets staff distribute a catalogue product into a store at a price and hide or
publish a listing. Shops themselves are created by merchants, not staff.

## What this does not include yet

Per-store themes and page builders, real payment capture, per-merchant payouts, and
per-store discounts or settings. Checkout records an order and marks it paid without
calling a payment provider, and the licence payment is recorded rather than charged.
