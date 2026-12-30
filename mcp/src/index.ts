#!/usr/bin/env node
/**
 * An MCP server for the Elberto shop builder.
 *
 * It gives an agent the same verbs a merchant has in the studio — see what a page can be made
 * of, add a hero, move a catalogue, set the theme, publish — over the API the storefront already
 * serves. Nothing is written locally: every tool call reads or replaces the shop's one validated
 * layout document, so an agent and a merchant can work on the same page without stepping on each
 * other, and the server's schema stays the only authority on what a page may contain.
 *
 * Wiring: `ELBERTO_MERCHANT_TOKEN` is the bearer token from a merchant sign-in, and
 * `ELBERTO_API_URL` points at the API (defaults to the hosted one). Without a token the tools
 * that touch a page return a clear message instead of failing obscurely; the read-only tools
 * (element catalogue, shop directory, a published page) work without one.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const API_URL = (process.env.ELBERTO_API_URL ?? "https://dropship-os.onrender.com").replace(/\/+$/, "");
const MERCHANT_TOKEN = (process.env.ELBERTO_MERCHANT_TOKEN ?? "").trim();

type Json = Record<string, unknown>;

/** An error worth showing to the caller word for word. */
class ToolError extends Error {}

function authHeaders(): Record<string, string> {
  if (!MERCHANT_TOKEN) {
    throw new ToolError(
      "No merchant token is configured. Set ELBERTO_MERCHANT_TOKEN to the bearer token from a merchant sign-in to edit a shop's page.",
    );
  }
  return { Authorization: `Bearer ${MERCHANT_TOKEN}` };
}

/** One JSON request, with the API's own error message surfaced unchanged. */
async function call(path: string, init: { method?: string; body?: Json; auth?: boolean } = {}): Promise<Json> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (init.auth) Object.assign(headers, authHeaders());

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch (error) {
    throw new ToolError(`Could not reach the shop API at ${API_URL}: ${(error as Error).message}`);
  }

  const text = await response.text();
  let parsed: Json = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Json;
    } catch {
      throw new ToolError(`The shop API returned a non-JSON response (${response.status}).`);
    }
  }
  if (!response.ok) {
    const fieldErrors = parsed.fieldErrors as Record<string, string> | undefined;
    const detail = fieldErrors
      ? ` ${Object.entries(fieldErrors)
          .map(([field, message]) => `${field}: ${message}`)
          .join("; ")}`
      : "";
    throw new ToolError(`${String(parsed.error ?? `Request failed with ${response.status}.`)}${detail}`);
  }
  return parsed;
}

/* ------------------------------- layout shapes ------------------------------ */

type LayoutSection = { id: string; type: string; visible: boolean; props: Json };
type LayoutTheme = { accent: string; mode: string; font: string; radius: string; density: string };
type Layout = { version: number; theme: LayoutTheme; sections: LayoutSection[] };

const DEFAULT_THEME: LayoutTheme = { accent: "", mode: "light", font: "sans", radius: "soft", density: "comfortable" };

async function readPage(): Promise<Layout> {
  const data = await call("/api/merchants/layout", { auth: true });
  const layout = data.layout as Layout | undefined;
  if (!layout) throw new ToolError("The API did not return a page.");
  return { version: layout.version, theme: layout.theme ?? DEFAULT_THEME, sections: layout.sections ?? [] };
}

async function writePage(layout: Layout): Promise<Layout> {
  const data = await call("/api/merchants/layout", {
    method: "PUT",
    auth: true,
    body: { version: layout.version, theme: layout.theme, sections: layout.sections } as Json,
  });
  return data.layout as Layout;
}

/** The catalogue of elements, straight from the server that validates them. */
async function readElements(): Promise<{ elements: { type: string; label: string; defaults: Json }[] }> {
  const data = await call("/api/builder/elements");
  return data as { elements: { type: string; label: string; defaults: Json }[] };
}

function sectionId(type: string): string {
  return `${type}-${Math.random().toString(36).slice(2, 7)}`;
}

/** A stable, readable summary a model can act on without parsing the whole document. */
function summarise(layout: Layout): Json {
  return {
    theme: layout.theme,
    sectionCount: layout.sections.length,
    sections: layout.sections.map((section, index) => ({
      index,
      id: section.id,
      type: section.type,
      visible: section.visible,
      heading: firstText(section.props),
    })),
  };
}

/** The first human-readable line in a section, so a page reads like an outline. */
function firstText(props: Json): string {
  for (const key of ["title", "heading", "text", "quote", "question", "label"]) {
    const value = props[key];
    if (typeof value === "string" && value.trim()) return value.trim().slice(0, 80);
  }
  return "";
}

function text(value: unknown): { content: { type: "text"; text: string }[] } {
  return { content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] };
}

function failure(error: unknown): { content: { type: "text"; text: string }[]; isError: true } {
  const message = error instanceof ToolError ? error.message : `Unexpected error: ${(error as Error).message}`;
  return { content: [{ type: "text", text: message }], isError: true };
}

/* ---------------------------------- server --------------------------------- */

const server = new McpServer({
  name: "elberto-store",
  version: "1.0.0",
});

server.registerTool(
  "list_elements",
  {
    title: "List page elements",
    description:
      "Every element a shop page can be built from, with the prop names each one accepts and the defaults the server fills in. Read this before adding or updating a section so you use real types and prop names.",
    inputSchema: {},
  },
  async () => {
    try {
      const catalogue = await readElements();
      return text(
        catalogue.elements.map((element) => ({
          type: element.type,
          label: element.label,
          defaults: element.defaults,
        })),
      );
    } catch (error) {
      return failure(error);
    }
  },
);

server.registerTool(
  "get_page",
  {
    title: "Get shop page",
    description:
      "The signed-in merchant's page: theme and an ordered outline of sections with their ids, types and headings. Use the ids with update_element, move_element and remove_element.",
    inputSchema: {},
  },
  async () => {
    try {
      const layout = await readPage();
      return text({ summary: summarise(layout), layout });
    } catch (error) {
      return failure(error);
    }
  },
);

server.registerTool(
  "add_element",
  {
    title: "Add element",
    description:
      "Add one element to the page and save it. Any prop you omit keeps the server default, so a hero can be added with just a title. Position is the index to insert at (0 is the top of the page); leave it out to append.",
    inputSchema: {
      type: z.string().describe("Element type from list_elements, for example hero, catalogue or faq."),
      props: z.record(z.unknown()).optional().describe("Prop values to override, keyed by prop name."),
      position: z.number().int().min(0).optional().describe("Index to insert at. Omit to append to the end."),
      visible: z.boolean().optional().describe("Defaults to true."),
    },
  },
  async ({ type, props, position, visible }) => {
    try {
      const catalogue = await readElements();
      const known = catalogue.elements.find((element) => element.type === type);
      if (!known) {
        throw new ToolError(
          `There is no element type "${type}". Valid types: ${catalogue.elements.map((element) => element.type).join(", ")}.`,
        );
      }
      const layout = await readPage();
      const section: LayoutSection = {
        id: sectionId(type),
        type,
        visible: visible !== false,
        props: { ...known.defaults, ...(props ?? {}) },
      };
      const at = position === undefined ? layout.sections.length : Math.min(position, layout.sections.length);
      layout.sections.splice(at, 0, section);
      const saved = await writePage(layout);
      return text({ added: section.id, at, page: summarise(saved) });
    } catch (error) {
      return failure(error);
    }
  },
);

server.registerTool(
  "update_element",
  {
    title: "Update element",
    description:
      "Change props on one section, leaving the rest of the page alone. Only the props you send are replaced; every other prop keeps its value.",
    inputSchema: {
      id: z.string().describe("Section id from get_page."),
      props: z.record(z.unknown()).describe("Prop values to set, keyed by prop name."),
      visible: z.boolean().optional().describe("Show or hide the section."),
    },
  },
  async ({ id, props, visible }) => {
    try {
      const layout = await readPage();
      const section = layout.sections.find((entry) => entry.id === id);
      if (!section) {
        throw new ToolError(`No section with id "${id}". Call get_page to see the current ids.`);
      }
      section.props = { ...section.props, ...props };
      if (visible !== undefined) section.visible = visible;
      const saved = await writePage(layout);
      return text({ updated: id, page: summarise(saved) });
    } catch (error) {
      return failure(error);
    }
  },
);

server.registerTool(
  "remove_element",
  {
    title: "Remove element",
    description: "Delete one section from the page by id and save it.",
    inputSchema: {
      id: z.string().describe("Section id from get_page."),
    },
  },
  async ({ id }) => {
    try {
      const layout = await readPage();
      const before = layout.sections.length;
      layout.sections = layout.sections.filter((section) => section.id !== id);
      if (layout.sections.length === before) {
        throw new ToolError(`No section with id "${id}". Call get_page to see the current ids.`);
      }
      const saved = await writePage(layout);
      return text({ removed: id, page: summarise(saved) });
    } catch (error) {
      return failure(error);
    }
  },
);

server.registerTool(
  "move_element",
  {
    title: "Move element",
    description: "Move a section to a new position in the page and save it.",
    inputSchema: {
      id: z.string().describe("Section id from get_page."),
      position: z.number().int().min(0).describe("The index it should end up at, where 0 is the top of the page."),
    },
  },
  async ({ id, position }) => {
    try {
      const layout = await readPage();
      const from = layout.sections.findIndex((section) => section.id === id);
      if (from < 0) throw new ToolError(`No section with id "${id}". Call get_page to see the current ids.`);
      const [section] = layout.sections.splice(from, 1);
      const to = Math.min(position, layout.sections.length);
      layout.sections.splice(to, 0, section);
      const saved = await writePage(layout);
      return text({ moved: id, to, page: summarise(saved) });
    } catch (error) {
      return failure(error);
    }
  },
);

server.registerTool(
  "set_theme",
  {
    title: "Set page theme",
    description:
      "Set the page's look: accent colour, light or dark mode, typeface, corner shape and density. Fields you leave out keep their current value. An empty accent means the shop's own colour is used.",
    inputSchema: {
      accent: z.string().optional().describe("Hex colour like #e11d2a, or an empty string for the shop colour."),
      mode: z.enum(["light", "dark"]).optional(),
      font: z.enum(["sans", "serif", "mono"]).optional(),
      radius: z.enum(["sharp", "soft", "round"]).optional(),
      density: z.enum(["compact", "comfortable"]).optional(),
    },
  },
  async (input) => {
    try {
      const layout = await readPage();
      const theme: LayoutTheme = { ...layout.theme };
      for (const key of ["accent", "mode", "font", "radius", "density"] as const) {
        const value = input[key];
        if (value !== undefined) theme[key] = value;
      }
      layout.theme = theme;
      const saved = await writePage(layout);
      return text({ theme: saved.theme, page: summarise(saved) });
    } catch (error) {
      return failure(error);
    }
  },
);

server.registerTool(
  "replace_page",
  {
    title: "Replace page",
    description:
      "Write a whole page in one call: the sections array becomes the page exactly as sent. Use this to build a page from scratch; prefer add_element when changing one thing. Every prop is validated by the server and nothing is written if any of it is invalid.",
    inputSchema: {
      sections: z
        .array(
          z.object({
            type: z.string().describe("Element type from list_elements."),
            props: z.record(z.unknown()).optional(),
            visible: z.boolean().optional(),
          }),
        )
        .describe("The page, in order, top to bottom."),
      theme: z.record(z.unknown()).optional().describe("Full theme object; the current theme is kept if omitted."),
    },
  },
  async ({ sections, theme }) => {
    try {
      const catalogue = await readElements();
      const byType = new Map(catalogue.elements.map((element) => [element.type, element]));
      const current = await readPage();
      const built = sections.map((entry, index) => {
        const known = byType.get(entry.type);
        if (!known) {
          throw new ToolError(
            `Section ${index} has type "${entry.type}", which does not exist. Valid types: ${[...byType.keys()].join(", ")}.`,
          );
        }
        return {
          id: sectionId(entry.type),
          type: entry.type,
          visible: entry.visible !== false,
          props: { ...known.defaults, ...(entry.props ?? {}) },
        };
      });
      const nextTheme = (theme ? { ...current.theme, ...theme } : current.theme) as LayoutTheme;
      const saved = await writePage({ version: current.version, theme: nextTheme, sections: built });
      return text({ page: summarise(saved) });
    } catch (error) {
      return failure(error);
    }
  },
);

server.registerTool(
  "reset_page",
  {
    title: "Reset page",
    description:
      "Remove the shop's saved page so it is empty again. This is the same as Clear page in the studio: the page goes back to having no sections at all.",
    inputSchema: {},
  },
  async () => {
    try {
      const data = await call("/api/merchants/layout", { method: "DELETE", auth: true });
      return text({ reset: true, layout: data.layout });
    } catch (error) {
      return failure(error);
    }
  },
);

server.registerTool(
  "list_shops",
  {
    title: "List shops",
    description: "The public shop directory: every live shop with its slug, name, tagline and product count.",
    inputSchema: {},
  },
  async () => {
    try {
      return text(await call("/api/stores"));
    } catch (error) {
      return failure(error);
    }
  },
);

server.registerTool(
  "read_published_page",
  {
    title: "Read a published page",
    description:
      "The page a live shop is serving, by slug or store code. Useful for checking what customers see after a change. Works without a merchant token.",
    inputSchema: {
      address: z.string().describe("Shop slug, for example ignaciovega-store, or its store code."),
    },
  },
  async ({ address }) => {
    try {
      const data = await call(`/api/stores/${encodeURIComponent(address)}/layout`);
      return text(data);
    } catch (error) {
      return failure(error);
    }
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
