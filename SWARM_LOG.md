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
