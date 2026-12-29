# Elberto Shops — platform spec roadmap

This maps the product spec for a Shopify-style platform onto the current codebase. It is written after a full read-only audit, so each phase states what exists, what is missing, and the smallest honest next step. Nothing here is implemented unless the status says so.

## Current architecture in one paragraph

The repository is a single-tenant commerce engine. The customer storefront is a static Vite React app in `web/`, deployed to GitHub Pages. The Next.js app on Render serves the admin console, the JSON API and a health page, and 308-redirects customer paths to the static storefront. Data lives in one SQLite file with a MongoDB GridFS snapshot for backup. There is no store or tenant entity anywhere in the schema.

## Phase-by-phase

| Spec phase | Status | Reality | Next honest step |
| --- | --- | --- | --- |
| 1. Audit existing project | Done | This document and the swarm audit behind it | Keep as living doc |
| 2. Multi-user SaaS architecture | Not started | No `stores` table, no `store_id` on any table; queries are global | Add `stores` + `store_id` to every commerce table, make `storeId` a required query argument, add a membership table |
| 3. Drag-and-drop builder | Not started | Storefront pages are hardcoded React in `web/` | Ship a JSON page model (hero, product grid, rich text) rendered by the SPA, with `/admin/design` editing it; skip a drag library at first |
| 4. Themes and templates | Partial | Design tokens exist in `web/src/styles.css` and `src/app/globals.css`; no per-store theme | Store theme tokens as JSON and expose `GET /api/theme`; apply as CSS variables |
| 5. Products and inventory | Partial | Product CRUD exists; no variant CRUD, no digital products, no oversell guard at variant level | Add variant actions, then digital product type with signed download URLs |
| 6. Cart and checkout | Partial | Cart and checkout work; payment is simulated and every order is written as paid | Add a real payment intent plus signature-verified webhook before fulfilment |
| 7. Order management | Partial | Statuses, tracking and cancellation exist; refunds are simulated; no audit trail with actors | Add `order_events` with actor, from/to status, and a refunds table |
| 8. Store owner dashboard | Partial | Metrics come from real SQL; window comparison and demo-data contamination need fixes | Fix windows, exclude seeded demo rows, label revenue definition |
| 9. Store publishing | Partial | Static storefront publish is a git deploy; draft products leak through the product API (fixed) | Add draft/published separation for pages, per-store origins |
| 10. Platform administration | Not started | Admin is the store owner console only | Add a platform-level admin behind a separate role |
| 11. Elberto Store | Done (brand) | Storefront, metadata, theme and copy now carry the Elberto brand; catalogue is still sample data | Replace seed catalogue with real merch when available |
| 12. Marketing and SEO | Partial | Discounts are real; no newsletter, no per-product meta in the SPA, no sitemap | Add per-product meta injection, newsletter capture, sitemap |
| 13. Security and reliability | Partial | SQL is parameterised, auth exists; login throttle, render-time cookie write, draft leak fixed in this pass | Add rate limits to order lookup, audit logging, tenant-scoped authz with phase 2 |
| 14. UI/UX | Partial | Console is consistent; storefront now wears the Elberto identity | Design-token pass across admin hardcoded hex values |
| 15. Implementation and testing | Partial | 139 tests at baseline; checkout and auth paths largely untested | Add tests for checkout, cart, auth and order transitions |

## What this pass actually changed

- Renamed the project and brand from Dropship OS / Northwind Supply to Elberto Shops / Elberto Store, with brand constants as the single source of truth.
- Re-skinned the storefront to the black, crimson and bone Elberto identity and rewrote the hero copy.
- Fixed a render-time cookie mutation that could 500 every storefront page, a no-op login throttle, draft products leaking through the public API, cart stock showing the wrong availability, and a 29-vs-30-day dashboard comparison.
- Removed customer email and name from server logs and event messages.
- Fixed the Docker build copying a non-existent `public/` directory.
- Added a README and this roadmap.

## Deliberately not attempted

Multi-tenancy, the visual builder, real payments and the theme marketplace are each multi-week programmes. Faking them would repeat the exact failure the spec warns about: decorative controls pretending to work.
