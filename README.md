# Northwind Supply — DropShip OS

A complete, production-shaped dropshipping platform: a design-led storefront plus the operations console behind it.
Built with Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4 and SQLite.

Everything runs out of the box with a seeded demo store — no API keys required. The integrations that need your
accounts (payments, supplier APIs, email, storage) are stubbed behind clear seams and documented below.

---

## What's inside

**Storefront**
- Editorial home page, category browsing, search and 5 sort modes
- Product pages with image gallery, colour variants, live stock and add-to-bag
- Persistent server-side cart with quantity limits enforced against real inventory
- Discount codes validated server-side (percent, fixed, free shipping; min spend, usage caps, expiry)
- Checkout with server-side validation, stock reservation, tax and shipping rules
- Order confirmation, public order lookup and a fulfilment timeline
- Six policy pages (shipping, returns, sourcing, contact, privacy, terms)

**Operations console** (`/admin`)
- Dashboard: revenue, orders, AOV, margin, fulfilment mix, 30-day chart, top products, low stock, supplier load, activity feed
- Orders: filter by status, search, per-order detail, status transitions, tracking entry, profit per order
- Catalogue: create/edit products with live margin preview, archive, draft/active states
- Suppliers: reliability scores, lead times, revenue, one-click catalogue import at your markup rule, inventory sync
- Customers: lifetime spend, order count, average order, last purchase
- Analytics: revenue and profit by month, category performance, top destinations
- Discounts: create and pause codes with full rule set
- Settings: store identity, markup, tax, free-shipping threshold, automation toggles

**Under the hood**
- SQLite via `better-sqlite3`, WAL mode, foreign keys on, single shared connection
- Schema + realistic seed data (14 products, 4 suppliers, 78 orders over 90 days) created automatically on first run
- Session auth: scrypt password hashing, HTTP-only cookies, DB-backed sessions, login rate limiting
- All mutations are server actions that re-check the staff session and validate input — no client trust
- 25 unit tests covering pricing, discounts, formatting, margins and order invariants

---

## Quick start

```bash
npm install
cp .env.example .env.local     # optional for the demo, required before going live
npm run dev
```

Open http://localhost:3000 for the storefront and http://localhost:3000/admin for the console.

**Demo admin login**

```
admin@northwindsupply.com
ChangeMe123!
```

These defaults are for local development only. In production the seed refuses to fall back to them: set
`ADMIN_EMAIL` and `ADMIN_PASSWORD` (a random password is generated and logged if you don't), and the login page
stops advertising demo credentials. `npm run db:reset` deletes the local database so it reseeds.

### Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server with hot reload |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm test` | Run the unit test suite |
| `npm run typecheck` | TypeScript, no emit |
| `npm run db:reset` | Delete the local database so it reseeds fresh |

---

## What you still need to set up

These are the only things left — each is a copy-paste of keys, no code required unless noted.

1. **Admin credentials** — set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env.local`, then `npm run db:reset`.
2. **Payments** — add `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`. Checkout currently runs in clearly-labelled
   demo mode; wire the payment intent inside `placeOrderAction` in `src/app/actions/shop.ts` (one function, marked
   with a comment).
3. **Supplier APIs** — no supplier connector is implemented yet. The catalogue import, inventory sync and
   supplier records in the console all read the local database. To go live, add a connector that calls your
   supplier's API and write to `supplier_products`; the seam is `syncInventoryAction` / `importSupplierProductAction`
   in `src/app/actions/admin.ts`. Keys are reserved as `CJ_DROPSHIPPING_API_KEY`, `ZENDROP_API_KEY`,
   `SPOCKET_API_KEY`, `ALIEXPRESS_API_KEY`.
4. **Transactional email** — no email is sent today. Order confirmations and tracking updates need an email
   provider wired into `placeOrderAction` and `addTrackingAction`; `.env.example` reserves `RESEND_API_KEY` and
   `EMAIL_FROM` for that work.
5. **Product image uploads** — paste image URLs today; point `hero_image` writes at S3/Cloudinary in
   `saveProductAction` when you want uploads.
6. **AI copy** — optional and not implemented. `OPENAI_API_KEY` is reserved if you add description generation to
   the product editor.
7. **Deployment** — the app is a standard Next.js server. `npm run build && npm run start` behind any Node host.
   SQLite needs a persistent volume; switch `DATABASE_PATH` to a mounted disk, or port `src/lib/db.ts` to Postgres if
   you expect multiple instances. Set `NEXT_PUBLIC_APP_URL` to your real domain.
8. **Legal** — the policy pages are realistic templates, not legal advice. Have them reviewed for your jurisdiction.

---

## Architecture

```
src/
  app/
    (shop)/            storefront routes — home, products, cart, checkout, order, track, policies
    admin/             operations console (auth-gated in the layout)
    actions/           server actions: shop.ts (cart, checkout), admin.ts (catalogue, orders, settings)
    login/             admin sign-in
  components/          UI primitives, charts, forms (server + client split)
  lib/
    db.ts              SQLite connection + schema bootstrap + seed trigger
    schema.ts          full DDL
    seed.ts            demo catalogue, suppliers, customers, 90 days of orders
    queries.ts         typed read layer (products, orders, dashboard, analytics)
    pricing.ts         shipping quote + discount engine (shared by cart, checkout, tests)
    auth.ts            scrypt hashing, sessions, rate limiting
    cart.ts            anonymous cart identity via cookie
tests/                 vitest unit tests
```

**Money is stored in integer cents** everywhere. No floats in the money path.
**Prices are never trusted from the client** — checkout recomputes every line from the database.
**Stock is decremented inside a transaction** with the order insert, so a failed write cannot leak inventory.

---

## Design notes

The visual language is warm paper, ink and a single ember accent, with a serif display face for headings against a
system sans for UI. Everything is responsive from 360px up, and motion respects `prefers-reduced-motion`.
The admin uses a dark rail with a light canvas so long sessions stay readable.

---

## License

MIT — do what you like with it.
