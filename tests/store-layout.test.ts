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
  it("starts every shop on an empty page with no starter template", () => {
    const layout = layoutLib.defaultLayout();
    expect(layout.version).toBe(layoutLib.LAYOUT_VERSION);
    expect(layout.sections).toEqual([]);
    expect(layout.theme).toEqual(layoutLib.DEFAULT_LAYOUT_THEME);
    expect(layout.theme).toMatchObject({
      contentWidth: "standard",
      sectionSpacing: "balanced",
      textScale: "normal",
      contrast: "standard",
      reduceMotion: false,
    });
    expect(layout.chrome).toEqual({
      headerLinks: [],
      footerLinks: [],
      footerNote: "",
      showStoreName: false,
      showCart: false,
      showChannelSwitcher: false,
    });
  });

  it("migrates legacy default chrome to a fully blank opt-in state", () => {
    const result = layoutLib.validateLayout({
      chrome: {
        headerLinks: [],
        footerLinks: [],
        footerNote: "",
        showCart: true,
      },
      sections: [],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.chrome.showStoreName).toBe(false);
    expect(result.layout.chrome.showCart).toBe(false);
    expect(result.layout.chrome.showChannelSwitcher).toBe(false);
  });

  it("fills safe accessibility and responsive defaults for older saved layouts", () => {
    const result = layoutLib.validateLayout({ sections: [] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.theme.contentWidth).toBe("standard");
    expect(result.layout.theme.sectionSpacing).toBe("balanced");
    expect(result.layout.theme.textScale).toBe("normal");
    expect(result.layout.theme.contrast).toBe("standard");
    expect(result.layout.theme.reduceMotion).toBe(false);
  });

  it("validates and stores accessible design settings", () => {
    const result = layoutLib.validateLayout({
      theme: {
        textScale: "largest",
        contrast: "high",
        reduceMotion: true,
        contentWidth: "wide",
        sectionSpacing: "airy",
        backgroundEffect: "ignacio-flame",
      },
      sections: [],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.theme.textScale).toBe("largest");
    expect(result.layout.theme.contrast).toBe("high");
    expect(result.layout.theme.reduceMotion).toBe(true);
    expect(result.layout.theme.contentWidth).toBe("wide");
    expect(result.layout.theme.sectionSpacing).toBe("airy");
    expect(result.layout.theme.backgroundEffect).toBe("ignacio-flame");
  });

  it("rejects invalid accessibility and layout settings", () => {
    for (const theme of [
      { textScale: "huge" },
      { contrast: "maximum" },
      { contentWidth: "ultra" },
      { sectionSpacing: "random" },
      { backgroundEffect: "neon" },
      { reduceMotion: "yes" },
    ]) {
      expect(layoutLib.validateLayout({ theme, sections: [] }).ok).toBe(false);
    }
  });

  it("validates and saves merchant-owned header and footer links", () => {
    const result = layoutLib.validateLayout({
      chrome: {
        headerLinks: [{ label: "Our story", href: "#story" }],
        footerLinks: [{ label: "Shipping", href: "/policies/shipping" }],
        footerNote: "Thanks for visiting.",
        showStoreName: true,
        showCart: true,
        showChannelSwitcher: true,
      },
      sections: [],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.chrome.headerLinks).toEqual([{ label: "Our story", href: "#story" }]);
    expect(result.layout.chrome.footerLinks).toEqual([{ label: "Shipping", href: "/policies/shipping" }]);
    expect(result.layout.chrome.footerNote).toBe("Thanks for visiting.");
    expect(result.layout.chrome.showStoreName).toBe(true);
    expect(result.layout.chrome.showCart).toBe(true);
    expect(result.layout.chrome.showChannelSwitcher).toBe(true);
  });

  it("rejects unsafe or excessive merchant navigation links", () => {
    const unsafe = layoutLib.validateLayout({
      chrome: { headerLinks: [{ label: "Unsafe", href: "javascript:alert(1)" }] },
      sections: [],
    });
    const excessive = layoutLib.validateLayout({
      chrome: { footerLinks: Array.from({ length: 7 }, (_, i) => ({ label: `Link ${i}`, href: "/shops" })) },
      sections: [],
    });
    expect(unsafe.ok).toBe(false);
    expect(excessive.ok).toBe(false);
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

  it("validates channel-specific product shelves", () => {
    const result = layoutLib.validateLayout({ sections: [
      { id: "merch", type: "catalogue", visible: true, props: { channel: "merch" } },
      { id: "drops", type: "catalogue", visible: true, props: { channel: "dropshipping" } },
    ] });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.layout.sections[0].props.channel).toBe("merch");
      expect(result.layout.sections[1].props.channel).toBe("dropshipping");
    }
    expect(layoutLib.validateLayout({ sections: [{ id: "bad", type: "catalogue", visible: true, props: { channel: "unknown" } }] }).ok).toBe(false);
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
      chrome: {
        headerLinks: [{ label: "Our story", href: "#story" }],
        footerLinks: [{ label: "Shipping", href: "/policies/shipping" }],
        footerNote: "Built for the long haul.",
        showStoreName: true,
        showCart: true,
        showChannelSwitcher: true,
      },
    });
    expect(saved.ok).toBe(true);

    const read = layoutLib.readStoreLayout(store.id);
    expect(read.sections).toHaveLength(1);
    expect(read.sections[0].props.title).toBe("Northline Supply");
    expect(read.theme.accent).toBe("#123456");
    expect(read.theme.mode).toBe("dark");
    expect(read.chrome.headerLinks).toEqual([{ label: "Our story", href: "#story" }]);
    expect(read.chrome.footerLinks).toEqual([{ label: "Shipping", href: "/policies/shipping" }]);
    expect(read.chrome.footerNote).toBe("Built for the long haul.");
    expect(read.chrome.showStoreName).toBe(true);
    expect(read.chrome.showCart).toBe(true);
    expect(read.chrome.showChannelSwitcher).toBe(true);
    expect(layoutLib.hasStoreLayout(store.id)).toBe(true);
  });

  it("never stores a document it refused", () => {
    const store = stores.getStoreByAddress("STORE-002")!;
    const before = layoutLib.hasStoreLayout(store.id);
    const saved = layoutLib.saveStoreLayout(store.id, { sections: [{ id: "x", type: "iframe", visible: true, props: {} }] });
    expect(saved.ok).toBe(false);
    expect(layoutLib.hasStoreLayout(store.id)).toBe(before);
  });

  it("falls back to an empty page when the stored row is corrupt", () => {
    const store = stores.getStoreByAddress("STORE-003")!;
    db()
      .prepare(`INSERT INTO store_layouts (store_id, layout) VALUES (?, ?) ON CONFLICT(store_id) DO UPDATE SET layout = excluded.layout`)
      .run(store.id, "{not json");
    const read = layoutLib.readStoreLayout(store.id);
    expect(read.sections).toEqual([]);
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


describe("freeform canvas validation", () => {
  const canvas = (document: unknown) => ({
    id: "design",
    type: "designCanvas",
    visible: true,
    props: { label: "Storefront composition", document: JSON.stringify(document) },
  });

  it("accepts a bounded composition of supported blocks and normalises it", () => {
    const result = layoutLib.validateLayout({
      sections: [canvas({
        version: 1,
        nodes: [{
          id: "main-wrap",
          type: "container",
          props: { width: 100, padding: 24, background: "#170d21", gradientTo: "#38133f", gap: 16 },
          children: [
            { id: "headline", type: "heading", props: { text: "Made for the story", color: "#ffffff", fontSize: 52, fontWeight: "800", textAlign: "center" } },
            { id: "cta", type: "button", props: { text: "Shop the drop", href: "/products" } },
          ],
        }],
      })],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.sections[0].type).toBe("designCanvas");
    const document = JSON.parse(String(result.layout.sections[0].props.document));
    expect(document.nodes[0].children).toHaveLength(2);
    expect(document.nodes[0].props.background).toBe("#170d21");
  });

  it("rejects unsafe image and button URLs", () => {
    for (const node of [
      { id: "image", type: "image", props: { src: "javascript:alert(1)" } },
      { id: "button", type: "button", props: { text: "Click", href: "data:text/html,hello" } },
    ]) {
      const result = layoutLib.validateLayout({ sections: [canvas({ version: 1, nodes: [node] })] });
      expect(result.ok).toBe(false);
    }
  });

  it("rejects arbitrary style properties and unsupported element types", () => {
    const badStyle = layoutLib.validateLayout({ sections: [canvas({ version: 1, nodes: [{ id: "box", type: "container", props: { customCss: "position:fixed" } }] })] });
    const badNode = layoutLib.validateLayout({ sections: [canvas({ version: 1, nodes: [{ id: "frame", type: "iframe", props: {} }] })] });
    expect(badStyle.ok).toBe(false);
    expect(badNode.ok).toBe(false);
  });

  it("rejects children on non-container nodes and duplicate node ids", () => {
    const badChildren = layoutLib.validateLayout({ sections: [canvas({ version: 1, nodes: [{ id: "title", type: "heading", props: { text: "Heading" }, children: [{ id: "nested", type: "text", props: { text: "No" } }] }] })] });
    const duplicate = layoutLib.validateLayout({ sections: [canvas({ version: 1, nodes: [{ id: "same", type: "text", props: { text: "A" } }, { id: "same", type: "text", props: { text: "B" } }] })] });
    expect(badChildren.ok).toBe(false);
    expect(duplicate.ok).toBe(false);
  });

  it("enforces node count and nesting limits", () => {
    const tooMany = Array.from({ length: 17 }, (_, index) => ({ id: `node-${index}`, type: "text", props: { text: "x" } }));
    const rootOverflow = layoutLib.validateLayout({ sections: [canvas({ version: 1, nodes: tooMany })] });
    const deep = { id: "level-1", type: "container", props: {}, children: [{ id: "level-2", type: "container", props: {}, children: [{ id: "level-3", type: "container", props: {}, children: [{ id: "level-4", type: "container", props: {}, children: [{ id: "level-5", type: "container", props: {}, children: [{ id: "level-6", type: "text", props: { text: "too deep" } }] }] }] }] }] };
    const depthOverflow = layoutLib.validateLayout({ sections: [canvas({ version: 1, nodes: [deep] })] });
    expect(rootOverflow.ok).toBe(false);
    expect(depthOverflow.ok).toBe(false);
  });
});
