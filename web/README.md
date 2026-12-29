# Dropship OS — storefront

The customer-facing shop for Dropship OS ("Northwind."). A static, client-side
single-page app built with Vite, React 19 and TypeScript. It talks to the
existing Next.js API over `fetch`; it has no server of its own.

## Running locally

```bash
cd web
npm install
npm run dev
```

Vite prints a local URL (default <http://localhost:5173/dropship-os/>). Because
the build is configured for a GitHub Pages project site, every route lives under
the `/dropship-os/` base path — open the URL Vite prints rather than bare
`localhost:5173`.

Other scripts:

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server with hot reload |
| `npm run build` | Type-check (`tsc --noEmit`), bundle into `dist/`, then copy `dist/index.html` to `dist/404.html` |
| `npm run preview` | Serve the production build locally |
| `npm run typecheck` | `tsc --noEmit` only |

## Pointing at a different backend

The API base URL is baked in at build time (and at dev-server start) from the
`VITE_API_BASE_URL` environment variable. It defaults to
`https://dropship-os.onrender.com` when the variable is absent.

```bash
# local API on another port
VITE_API_BASE_URL=http://localhost:3000 npm run dev

# build against a staging API
VITE_API_BASE_URL=https://staging.example.com npm run build
```

You can also drop the same value into `web/.env.local` for a sticky local
override (`.env.local` is git-ignored). Restart the dev server after changing it.
CORS on the API must allow the origin you are serving from.

## Routing and the base path

`vite.config.ts` sets `base: "/dropship-os/"` so asset URLs resolve correctly on
a GitHub Pages project site (`https://<user>.github.io/dropship-os/`). The
hand-rolled router in `src/router.tsx` reads that same base path from
`import.meta.env.BASE_URL`, strips it before matching routes, and re-adds it to
every generated link. That keeps `npm run dev` and the deployed build using
identical route strings.

Routing uses the History API, so a direct hit on a deep link (for example
`/dropship-os/products/aurora-anc-headphones`) has no file on the server. The
post-build step copies `index.html` to `dist/404.html`; GitHub Pages serves that
file for unknown paths, the app boots and the router renders the right view. No
hash routing, no server rewrite rules needed.

## Deployment

`.github/workflows/pages.yml` deploys the site on every push to `main`:

1. Check out the repo and install Node 22.
2. `npm ci` and `npm run build` inside `web/`.
3. Upload `web/dist` as a Pages artifact.
4. Deploy it with `actions/deploy-pages`.

The workflow requests `pages: write` and `id-token: write` and uses a `pages`
concurrency group so overlapping runs do not race. It needs the repository's
Pages source set to **GitHub Actions** (Settings → Pages). To ship a different
API host from CI, set `VITE_API_BASE_URL` for the build step in the workflow.

## Cart and checkout

The cart lives entirely on the server, keyed by a token the browser generates
once with `crypto.randomUUID()` and stores in `localStorage` under
`dos_cart_token`. Every cart and checkout request sends it as the `X-Cart-Token`
header. Clearing site data starts a fresh, empty cart.

All money from the API is integer cents; formatting to USD happens in
`src/lib/format.ts` via `Intl.NumberFormat`. Nothing is stored as a float.

## Layout

```
web/
├── index.html
├── vite.config.ts
├── scripts/postbuild.mjs      # copies index.html → 404.html
├── public/favicon.svg
└── src/
    ├── main.tsx, App.tsx, router.tsx, styles.css
    ├── components/            # header, footer, product card, assistant, UI primitives
    ├── lib/                   # api client, types, formatting, data hook, cart context
    ├── fonts/                 # self-hosted Fraunces (display headings)
    └── pages/                 # home, products, product detail, cart, checkout, order, policy, 404
```

The floating "Ask about this shop" panel posts to `POST /api/assistant` and
renders the reply, suggested follow-ups and any product links it returns. If the
endpoint is unavailable it shows an inline error and the rest of the shop keeps
working.
