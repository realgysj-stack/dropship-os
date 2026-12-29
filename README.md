# Elberto Shops

Elberto Shops is the self-hosted commerce engine and operations console behind **Elberto Store**, a black-and-crimson anime streetwear label. One repository runs the storefront, the admin console and the JSON API that powers both.

## What is in this repo

| Surface | Location | What it does |
| --- | --- | --- |
| Storefront | `web/` (Vite + React, static) | Customer shop, product pages, cart, checkout, order lookup, policies, shopping assistant |
| Operations console | `src/app/admin` (Next.js 16) | Products, orders, customers, discounts, suppliers, analytics, integrations, database |
| Commerce API | `src/app/api` | Public JSON API for products, carts, checkout, orders, policies, assistant, health |
| Shared domain logic | `src/lib` | Schema, queries, pricing, discounts, auth, integrations, MongoDB snapshots |

The Next.js app serves `/` (health + console entry) and `/admin`. Customer-facing paths are 308-redirected to the static storefront, which is deployed to GitHub Pages by `.github/workflows/pages.yml`.

## Quick start

```bash
npm ci
cp .env.example .env.local     # set ADMIN_EMAIL and ADMIN_PASSWORD
npm run dev                    # http://localhost:3000/admin
```

The storefront runs separately:

```bash
cd web
npm ci
npm run dev                    # http://localhost:5173
```

Point the storefront at a local API with `VITE_API_BASE_URL=http://localhost:3000`.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Next.js dev server (console + API) |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest suite |
| `npm run db:reset` | Recreate the local SQLite database |

## Stack

Next.js 16 (App Router), React 19, TypeScript, Tailwind 4, better-sqlite3, MongoDB (GridFS snapshots), Vite + React for the storefront, Vitest.

## Documentation

- `docs/API_CONTRACT.md` — public JSON API contract
- `docs/DEEPRESEARCH.md` — evidence base for the commerce roadmap
- `docs/ELBERTO_SPEC_ROADMAP.md` — how the Elberto Shops platform spec maps onto this codebase

## Deployment notes

- Render runs the Next.js service with `ADMIN_EMAIL` and `ADMIN_PASSWORD` set. `ADMIN_PASSWORD` must be set in production; the seed refuses to invent owner credentials there.
- The SQLite file lives at `DATABASE_PATH` (default `./data/dropship.db`). The filename is frozen for compatibility with existing installs; it is not a brand string.
- Storefront deploys from `web/` to GitHub Pages on push to `main`.
- `INTEGRATION_ENCRYPTION_KEY` is strongly recommended in production so stored supplier and payment credentials are not derived from the admin password.

## Licence

MIT — see `LICENSE`.
