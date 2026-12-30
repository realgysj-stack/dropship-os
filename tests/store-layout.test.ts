import { describe, it, expect, beforeAll } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let layoutLib: typeof import("@/lib/store-layout");
let db: typeof import("@/lib/db").db;
let stores: typeof import("@/lib/stores");

beforeAll(async () => {
  process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), "elberto-layout-")), "test.db");
  db = (await import("@/lib/db")).db;
  layoutLib = await import("@/lib/store-layout");
  stores = await import("@/lib/stores");
});

const hero = (over: Record<string, unknown> = {}) => ({
  id: "hero",
  type: "hero",
  visible: true,
  props: { title: "Northline", eyebrow: "Shop", ...over },
});

describe("store layout validation", () => {
  it("starts every shop on the classic page shape", () => {
    const layout = layoutLib.defaultLayout();
    expect(layout.version).toBe(layoutLib.LAYOUT_VERSION);
    expect(layout.sections.map((section) => section.type)).toEqual(["hero", "featured", "catalogue", "footer"]);
    expect(layoutLib.blankLayout().sections.map((section) => section.type)).toEqual(["hero"]);
  });

  it("fills omitted optional props from the section defaults", () => {
    const result = layoutLib.validateLayout({ sections: [hero()] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const props = result.layout.sections[0].props;
    expect(props.ctaLabel).toBe("Browse the shelf");
    expect(props.align).toBe("left");
  });

  it("drops props the section does not define", () => {
    const result = layoutLib.validateLayout({ sections: [{ ...hero(), props: { title: "Halo", evil: "<script>" } }] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.sections[0].props.evil).toBeUndefined();
  });

  it("refuses a javascript: link and plain http", () => {
    for (const href of ["javascript:alert(1)", "http://example.com", "data:text/html,x"]) {
      const result = layoutLib.validateLayout({ sections: [{ ...hero(), props: { ctaHref: href } }] });
      expect(result.ok).toBe(false);
    }
  });

  it("accepts an https link, a root-relative path and an in-page anchor", () => {
    for (const href of ["https://example.com/a", "/shops", "#catalogue"]) {
      const result = layoutLib.validateLayout({ sections: [{ ...hero(), props: { ctaHref: href } }] });
      expect(result.ok).toBe(true);
    }
  });

  it("requires a section's required copy", () => {
    const result = layoutLib.validateLayout({ sections: [{ id: "note", type: "announcement", visible: true, props: { text: "   " } }] });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues.some((issue) => issue.path.endsWith("props.text"))).toBe(true);
  });

  it("enforces text length instead of truncating silently", () => {
    const result = layoutLib.validateLayout({ sections: [hero({ title: "x".repeat(91) })] });
    expect(result.ok).toBe(false);
  });

  it("strips control characters and collapses single-line whitespace", () => {
    expect(layoutLib.sanitiseText("  Halo\u0000   Aeon  ", false)).toBe("Halo Aeon");
    expect(layoutLib.sanitiseText("line one\n\nline two", true)).toBe("line one\n\nline two");
  });

  it("refuses duplicate and malformed section ids", () => {
    const duplicate = layoutLib.validateLayout({
      sections: [hero(), { ...hero(), type: "featured", props: {} }],
    });
    expect(duplicate.ok).toBe(false);

    const malformed = layoutLib.validateLayout({ sections: [{ ...hero(), id: "Not Valid!" }] });
    expect(malformed.ok).toBe(false);
  });

  it("refuses an unknown section type", () => {
    const result = layoutLib.validateLayout({ sections: [{ id: "x", type: "iframe", visible: true, props: {} }] });
    expect(result.ok).toBe(false);
  });

  it("caps the number of sections on a page", () => {
    const sections = Array.from({ length: layoutLib.MAX_SECTIONS + 1 }, (_, index) => ({
      id: `s${index}`,
      type: "richText",
      visible: true,
      props: { body: "copy" },
    }));
    const result = layoutLib.validateLayout({ sections });
    expect(result.ok).toBe(false);
  });

  it("refuses more list items than a section allows", () => {
    const items = Array.from({ length: 5 }, (_, index) => ({ value: String(index), label: `Stat ${index}` }));
    const result = layoutLib.validateLayout({
      sections: [{ id: "stats", type: "stats", visible: true, props: { items } }],
    });
    expect(result.ok).toBe(false);
  });

  it("refuses an out-of-range number and an unknown enum value", () => {
    expect(layoutLib.validateLayout({ sections: [{ id: "f", type: "featured", visible: true, props: { count: 99 } }] }).ok).toBe(false);
    expect(layoutLib.validateLayout({ sections: [{ id: "f", type: "featured", visible: true, props: { columns: "9" } }] }).ok).toBe(false);
  });
});

describe("store layout storage", () => {
  it("round-trips a saved layout for its own store", () => {
    const store = stores.getStoreBySlug("northline-supply")!;
    const saved = layoutLib.saveStoreLayout(store.id, {
      sections: [hero({ title: "Northline Supply", description: "Tools that outlast the job." })],
      theme: { accent: "#123456", mode: "dark", font: "serif", radius: "round", density: "compact" },
    });
    expect(saved.ok).toBe(true);

    const read = layoutLib.readStoreLayout(store.id);
    expect(read.sections).toHaveLength(1);
    expect(read.sections[0].props.title).toBe("Northline Supply");
    expect(read.theme.accent).toBe("#123456");
    expect(read.theme.mode).toBe("dark");
    expect(layoutLib.hasStoreLayout(store.id)).toBe(true);
  });

  it("never stores a document it refused", () => {
    const store = stores.getStoreByAddress("STORE-002")!;
    const before = layoutLib.hasStoreLayout(store.id);
    const saved = layoutLib.saveStoreLayout(store.id, { sections: [{ id: "x", type: "iframe", visible: true, props: {} }] });
    expect(saved.ok).toBe(false);
    expect(layoutLib.hasStoreLayout(store.id)).toBe(before);
  });

  it("falls back to the default when the stored row is corrupt", () => {
    const store = stores.getStoreByAddress("STORE-003")!;
    db()
      .prepare(`INSERT INTO store_layouts (store_id, layout) VALUES (?, ?) ON CONFLICT(store_id) DO UPDATE SET layout = excluded.layout`)
      .run(store.id, "{not json");
    const read = layoutLib.readStoreLayout(store.id);
    expect(read.sections.map((section) => section.type)).toEqual(["hero", "featured", "catalogue", "footer"]);
  });

  it("deletes the custom page on reset", () => {
    const store = stores.getStoreBySlug("northline-supply")!;
    layoutLib.saveStoreLayout(store.id, { sections: [hero()] });
    expect(layoutLib.hasStoreLayout(store.id)).toBe(true);
    layoutLib.resetStoreLayout(store.id);
    expect(layoutLib.hasStoreLayout(store.id)).toBe(false);
  });

  it("keys validation issues for a field-error response", () => {
    expect(layoutLib.issuesToFieldErrors([{ path: "sections.0.props.title", message: "Too long." }])).toEqual({
      "sections.0.props.title": "Too long.",
    });
  });
});
