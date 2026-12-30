# Elberto store MCP

An MCP server that lets an agent build a shop page on Elberto Shops. It exposes the same page a
merchant edits in the studio — read it, add a hero, move the catalogue, set the theme, save — over
the API the storefront already serves.

Nothing is stored locally. Every tool call reads or replaces the shop's one validated layout
document, so an agent and the merchant can work on the same page, and the server stays the only
authority on what a page may contain.

## Tools

| Tool | What it does | Needs a token |
| --- | --- | --- |
| `list_elements` | Every element type with the props it accepts and their defaults | No |
| `get_page` | The signed-in shop's page, as an outline plus the full document | Yes |
| `add_element` | Add one element, at a position or at the end | Yes |
| `update_element` | Change props on one section, leaving the rest alone | Yes |
| `remove_element` | Delete a section | Yes |
| `move_element` | Move a section to a new position | Yes |
| `set_theme` | Accent colour, light or dark, typeface, corners, density | Yes |
| `replace_page` | Write a whole page in one call | Yes |
| `reset_page` | Clear the page back to empty | Yes |
| `list_shops` | The public shop directory | No |
| `read_published_page` | The page a live shop is serving, by slug | No |

## Setup

```bash
cd mcp
npm install
npm run build
```

Then point your MCP client at `node mcp/dist/index.js` with two environment variables:

- `ELBERTO_MERCHANT_TOKEN` — the bearer token from a merchant sign-in. Without it the tools that
  write a page return a clear message instead of failing obscurely.
- `ELBERTO_API_URL` — the API to talk to. Defaults to `https://dropship-os.onrender.com`.

A typical client entry:

```json
{
  "mcpServers": {
    "elberto-store": {
      "command": "node",
      "args": ["/absolute/path/to/elberto-shops/mcp/dist/index.js"],
      "env": {
        "ELBERTO_API_URL": "https://dropship-os.onrender.com",
        "ELBERTO_MERCHANT_TOKEN": "..."
      }
    }
  }
}
```

## A page in five calls

1. `list_elements` — see what a page can be made of.
2. `replace_page` with a hero, a catalogue and a footer — the page now exists.
3. `update_element` on the hero with the shop's own headline.
4. `set_theme` with the shop's colour.
5. `read_published_page` with the shop's slug — check what customers see.

## Notes

- Props are plain text. The API stores no HTML, so markup in a prop is rejected rather than
  rendered.
- A page with no sections is valid and means an empty shop page; that is what `reset_page` leaves
  behind.
- The element catalogue is served by the same code that validates a save, so a type the API does
  not know can never appear in a tool's output.
