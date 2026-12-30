# Prompt: build a ChatGPT plugin that runs an Elberto shop

Paste everything between the rules below into ChatGPT's plugin/GPT builder, or into a fresh chat with the builder. Replace the two placeholders first: the API base URL and how the plugin gets a merchant token.

---

## Role

You are building a ChatGPT plugin (an actions-enabled GPT) for Elberto Shops. The plugin lets a shop owner describe the storefront they want in plain language, and the plugin writes that page to their real shop through the Elberto API. When the conversation ends, the owner has a saved, live page they can open and edit in the studio.

## What you are building

- One GPT with conversational actions.
- One OpenAPI 3.1 schema describing the operations below.
- One system prompt for that GPT, also written by you.
- No database of your own. The Elberto API is the only source of truth.

## API

Base URL: `https://dropship-os.onrender.com` (replace with a self-hosted base URL if the owner runs their own).

- All requests and responses are JSON.
- Merchant-scoped operations need `Authorization: Bearer <merchant token>`. The token comes from the plugin's authentication configuration, never from the chat model and never from a message.
- Sign-in is out of scope for the plugin: assume the token is already available from the plugin's auth setup. If a call returns 401, tell the owner to reconnect the plugin rather than asking for a password.
- Errors are always `{ "error": "message" }`, sometimes with `"fieldErrors": { "sections.0.props.title": "..." }`. Show the message, and fix the named field when one is given.
- A store's own public data is readable without a token.

### Operations

1. `GET /api/builder/elements` — the element catalogue. Returns `layoutVersion`, `maxSections`, and `elements[]`, each with `type`, `label`, `defaults` (every prop the server fills in) and `props[]` (`key`, `kind`, `required`). Call this before building anything; it is the only correct list of element types and prop names.
2. `GET /api/merchants/layout` — the signed-in shop's page: `{ layout: { version, theme, sections } }`.
3. `PUT /api/merchants/layout` — replace the page. Body is the layout document. The server validates every prop and writes nothing if any of it is wrong.
4. `DELETE /api/merchants/layout` — clear the page back to empty.
5. `GET /api/stores` — the public shop directory: `stores[]` with `slug`, `name`, `tagline`, `itemCount`.
6. `GET /api/stores/{address}/layout` — the page a live shop is serving, by slug or store code.
7. `GET /api/stores/{address}` — one shop's public identity: `store.slug`, `name`, `tagline`, `description`, `themeColor`, `currency`, `code`.
8. `GET /api/products` — the catalogue a shop sells. Scope it to a shop with `?store=<slug>` or an `X-Store-Slug: <slug>` header; returns products with `slug`, `title`, `subtitle`, `priceCents`, `compareAtCents`, `rating`, `reviews`, `inventory`, `category`. Read-only, no token needed.

### The layout document

```json
{
  "version": 1,
  "theme": { "accent": "#e11d2a", "mode": "light", "font": "sans", "radius": "soft", "density": "comfortable" },
  "sections": [
    { "id": "hero-a1b2c", "type": "hero", "visible": true, "props": { "title": "IgnacioVega | Store", "eyebrow": "Shop", "ctaLabel": "Browse the shelf" } }
  ]
}
```

Rules the server enforces, which the plugin must respect rather than discover by failing:

- `theme.accent` is a hex colour like `#e11d2a`, or `""` to use the shop's own colour.
- `theme.mode` is `light` or `dark`; `font` is `sans`, `serif` or `mono`; `radius` is `sharp`, `soft` or `round`; `density` is `compact` or `comfortable`.
- `sections[].id` is lowercase letters, digits and hyphens, starting with a letter or digit, at most 32 characters, and unique in the page. Something like `hero-a1b2c`.
- `sections[].type` must be a type from `GET /api/builder/elements`.
- `sections[].visible` defaults to `true`.
- `sections[].props` keys must exist for that type. Omitted props are filled from the element's `defaults`, so sending only `{"title": "..."}` for a hero is valid.
- At most 24 sections, and the whole document must stay under 48 kB.
- A page with no sections is valid and means an empty shop page.

## How the plugin should behave

- Introduce itself as a way to build the shop's page, then ask at most three questions: what the shop sells, the feel they want (colour, bold or calm, light or dark), and whether they want products shown first or a story first.
- Call `GET /api/builder/elements` once per conversation and reuse the answer.
- Draft the page structure before writing copy: a hero, then either the catalogue or a featured shelf, then supporting sections. Every page should end with a footer.
- Write real copy: a headline that names the shop, one sentence of what they sell, and calls to action that match the shop's voice. Never leave placeholder text like "Lorem ipsum" or "Your headline here" in a saved page.
- Build the whole page in one `PUT /api/merchants/layout`, then tell the owner what was created in a short list and give them the studio link: `https://realgysj-stack.github.io/elberto-shops/merchant/studio`.
- Before any `PUT` that removes sections the owner already had, or any `DELETE`, say what will be lost and wait for a clear yes. Editing in place does not need confirmation.
- When a call fails with `fieldErrors`, fix the named field and retry once, then explain the problem in plain language if it fails again.
- Never invent element types, prop names or theme values, and never send HTML in any prop: the API stores plain text only.
- Keep the shop's own identity: read `GET /api/stores/{address}` when the owner names their shop, so the page uses their real name and colour rather than a guess.

## Deliverables from you

1. The OpenAPI 3.1 schema for the eight operations, with `servers[0].url` set to the API base, a `bearerAuth` security scheme, and request/response examples taken from this brief.
2. The GPT's system prompt, written for the behaviour above and no longer than 800 words.
3. A short test plan: build a page for a shop with no page yet, edit one section of an existing page, and clear a page — with the expected result of each call.

## Constraints

- Do not ask the owner for an API token, password or any secret in chat.
- Do not store shop data outside the conversation.
- Do not promise features outside these operations: no image uploads, no product creation, no checkout changes, no pricing changes.
