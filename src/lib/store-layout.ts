/**
 * The storefront layout a merchant builds in the studio.
 *
 * One document per store, stored as JSON. Nothing here trusts the client: every value is
 * validated against a per-section schema before it is written, the whole document is size
 * capped, and a stored document is re-validated on read so a corrupted or hand-edited row
 * degrades to the default layout instead of rendering something unexpected.
 *
 * There is no HTML in this format. Copy is plain text, links are checked schemes, and the
 * renderer emits every value as a text node, so a merchant cannot inject markup into their
 * own shop or a customer's browser.
 *
 * A shop that has never saved a page has no sections at all. There is no starter template:
 * an empty document is the honest representation of a page nobody has built yet.
 */
import { db } from "./db";
import { validateFreeformDocument } from "./freeform-layout";

export const LAYOUT_VERSION = 1;

/** Caps chosen so one document stays small enough to serve on every storefront request. */
export const MAX_SECTIONS = 24;
export const MAX_LAYOUT_BYTES = 48 * 1024;

export type LayoutTheme = {
  /** Empty string means "use the store's saved theme colour". */
  accent: string;
  mode: "light" | "dark";
  backgroundEffect: "none" | "creator-glow" | "ignacio-flame";
  font: "sans" | "serif" | "mono";
  radius: "sharp" | "soft" | "round";
  density: "compact" | "comfortable";
  contentWidth: "standard" | "wide" | "full";
  sectionSpacing: "tight" | "balanced" | "airy";
  textScale: "normal" | "large" | "largest";
  contrast: "standard" | "high";
  reduceMotion: boolean;
};

export type LayoutPropValue = string | number | boolean | LayoutListItem[];
export type LayoutListItem = Record<string, string | number | boolean>;

export type LayoutSection = {
  id: string;
  type: LayoutSectionType;
  visible: boolean;
  props: Record<string, LayoutPropValue>;
};

export type StorefrontChromeLink = { label: string; href: string };
export type StorefrontChrome = {
  headerLinks: StorefrontChromeLink[];
  footerLinks: StorefrontChromeLink[];
  footerNote: string;
  showStoreName: boolean;
  showCart: boolean;
  showChannelSwitcher: boolean;
};

export type StoreLayout = {
  version: number;
  theme: LayoutTheme;
  chrome: StorefrontChrome;
  sections: LayoutSection[];
};

export const DEFAULT_STOREFRONT_CHROME: StorefrontChrome = {
  headerLinks: [],
  footerLinks: [],
  footerNote: "",
  showStoreName: false,
  showCart: false,
  showChannelSwitcher: false,
};

/* ------------------------------- prop schema ------------------------------- */

type PropSpec =
  | { kind: "text"; max: number; required?: boolean }
  | { kind: "paragraph"; max: number; required?: boolean }
  | { kind: "color" }
  | { kind: "int"; min: number; max: number }
  | { kind: "bool" }
  | { kind: "enum"; values: readonly string[] }
  | { kind: "url"; required?: boolean }
  | { kind: "json"; max: number }
  | { kind: "list"; max: number; item: Record<string, PropSpec> };

type SectionSpec = {
  label: string;
  props: Record<string, PropSpec>;
  defaults: Record<string, LayoutPropValue>;
};

const ALIGN = ["left", "center"] as const;
const COLUMNS = ["2", "3", "4"] as const;

/** The catalogue of sections a merchant can place. Order here is the palette order. */
export const SECTION_SPECS: Record<string, SectionSpec> = {
  designCanvas: {
    label: "Freeform canvas",
    props: {
      document: { kind: "json", max: 24000 },
      label: { kind: "text", max: 60 },
    },
    defaults: { document: "{\"version\":1,\"nodes\":[]}", label: "Custom composition" },
  },
  announcement: {
    label: "Announcement bar",
    props: {
      text: { kind: "text", max: 140, required: true },
      linkLabel: { kind: "text", max: 40 },
      linkHref: { kind: "url" },
      tone: { kind: "enum", values: ["accent", "muted"] },
    },
    defaults: { text: "Free delivery over the threshold — see shipping for details.", linkLabel: "", linkHref: "", tone: "accent" },
  },
  hero: {
    label: "Hero",
    props: {
      eyebrow: { kind: "text", max: 40 },
      title: { kind: "text", max: 90 },
      subtitle: { kind: "text", max: 120 },
      description: { kind: "paragraph", max: 400 },
      ctaLabel: { kind: "text", max: 40 },
      ctaHref: { kind: "url" },
      imageUrl: { kind: "url" },
      align: { kind: "enum", values: ALIGN },
      height: { kind: "enum", values: ["compact", "tall"] },
    },
    defaults: {
      eyebrow: "Shop",
      title: "",
      subtitle: "",
      description: "",
      ctaLabel: "Browse the shelf",
      ctaHref: "#catalogue",
      imageUrl: "",
      align: "left",
      height: "tall",
    },
  },
  featured: {
    label: "Featured shelf",
    props: {
      title: { kind: "text", max: 60 },
      subtitle: { kind: "text", max: 140 },
      count: { kind: "int", min: 1, max: 8 },
      columns: { kind: "enum", values: COLUMNS },
      channel: { kind: "enum", values: ["all", "merch", "dropshipping"] },
    },
    defaults: { title: "Featured", subtitle: "Hand-picked from the shelf.", count: 4, columns: "4", channel: "all" },
  },
  catalogue: {
    label: "Full catalogue",
    props: {
      title: { kind: "text", max: 60 },
      subtitle: { kind: "text", max: 140 },
      showSearch: { kind: "bool" },
      showSort: { kind: "bool" },
      columns: { kind: "enum", values: COLUMNS },
      channel: { kind: "enum", values: ["all", "merch", "dropshipping"] },
    },
    defaults: { title: "Shop all", subtitle: "", showSearch: true, showSort: true, columns: "4", channel: "all" },
  },
  categories: {
    label: "Category links",
    props: {
      title: { kind: "text", max: 60 },
      subtitle: { kind: "text", max: 140 },
    },
    defaults: { title: "Browse by category", subtitle: "" },
  },
  richText: {
    label: "Story",
    props: {
      title: { kind: "text", max: 80 },
      body: { kind: "paragraph", max: 1200, required: true },
      align: { kind: "enum", values: ALIGN },
    },
    defaults: { title: "Our story", body: "Tell customers what makes this shop different.", align: "left" },
  },
  imageBanner: {
    label: "Image banner",
    props: {
      imageUrl: { kind: "url", required: true },
      title: { kind: "text", max: 80 },
      subtitle: { kind: "text", max: 140 },
      ctaLabel: { kind: "text", max: 40 },
      ctaHref: { kind: "url" },
      height: { kind: "enum", values: ["compact", "tall"] },
    },
    defaults: { imageUrl: "", title: "", subtitle: "", ctaLabel: "", ctaHref: "", height: "compact" },
  },
  splitFeature: {
    label: "Split feature",
    props: {
      imageUrl: { kind: "url" },
      title: { kind: "text", max: 80, required: true },
      body: { kind: "paragraph", max: 600 },
      ctaLabel: { kind: "text", max: 40 },
      ctaHref: { kind: "url" },
      flip: { kind: "bool" },
    },
    defaults: { imageUrl: "", title: "Made to last", body: "Explain the craft behind what you sell.", ctaLabel: "", ctaHref: "", flip: false },
  },
  stats: {
    label: "Stat strip",
    props: {
      title: { kind: "text", max: 60 },
      items: {
        kind: "list",
        max: 4,
        item: {
          value: { kind: "text", max: 16, required: true },
          label: { kind: "text", max: 40, required: true },
        },
      },
    },
    defaults: {
      title: "Why shoppers choose us",
      items: [
        { value: "4.8/5", label: "Average rating" },
        { value: "48h", label: "Dispatch time" },
        { value: "30d", label: "Returns window" },
      ],
    },
  },
  testimonials: {
    label: "Testimonials",
    props: {
      title: { kind: "text", max: 60 },
      items: {
        kind: "list",
        max: 3,
        item: {
          quote: { kind: "paragraph", max: 240, required: true },
          author: { kind: "text", max: 60, required: true },
        },
      },
    },
    defaults: {
      title: "What customers say",
      items: [{ quote: "Exactly as described, and it arrived early.", author: "A happy customer" }],
    },
  },
  faq: {
    label: "FAQ",
    props: {
      title: { kind: "text", max: 60 },
      items: {
        kind: "list",
        max: 8,
        item: {
          question: { kind: "text", max: 140, required: true },
          answer: { kind: "paragraph", max: 600, required: true },
        },
      },
    },
    defaults: {
      title: "Questions",
      items: [{ question: "How long does delivery take?", answer: "Orders leave the workshop within the dispatch window shown at checkout." }],
    },
  },
  gallery: {
    label: "Gallery",
    props: {
      title: { kind: "text", max: 60 },
      items: {
        kind: "list",
        max: 6,
        item: {
          imageUrl: { kind: "url", required: true },
          caption: { kind: "text", max: 80 },
        },
      },
    },
    defaults: { title: "Gallery", items: [] },
  },
  logoStrip: {
    label: "Logo strip",
    props: {
      title: { kind: "text", max: 60 },
      items: {
        kind: "list",
        max: 8,
        item: { label: { kind: "text", max: 40, required: true } },
      },
    },
    defaults: { title: "As seen in", items: [{ label: "Local press" }] },
  },
  newsletter: {
    label: "Newsletter",
    props: {
      title: { kind: "text", max: 70, required: true },
      body: { kind: "paragraph", max: 300 },
      buttonLabel: { kind: "text", max: 30 },
      placeholder: { kind: "text", max: 60 },
    },
    defaults: { title: "Get first look at new arrivals", body: "", buttonLabel: "Notify me", placeholder: "you@example.com" },
  },
  footer: {
    label: "Footer note",
    props: {
      note: { kind: "paragraph", max: 400 },
      links: {
        kind: "list",
        max: 6,
        item: {
          label: { kind: "text", max: 40, required: true },
          href: { kind: "url", required: true },
        },
      },
    },
    defaults: { note: "", links: [] },
  },
};

export type LayoutSectionType = keyof typeof SECTION_SPECS;
export const SECTION_TYPES = Object.keys(SECTION_SPECS) as LayoutSectionType[];

/* --------------------------------- helpers --------------------------------- */

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const ID_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
const CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/** Strip control characters and normalise whitespace; length is checked by the caller. */
export function sanitiseText(value: string, multiline: boolean): string {
  const cleaned = value.replace(CONTROL_RE, "").replace(/\r\n?/g, "\n");
  if (!multiline) return cleaned.replace(/\s+/g, " ").trim();
  return cleaned
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trimEnd())
    .join("\n")
    .trim();
}

/**
 * A link is either an in-page anchor, a site-relative path, or an absolute HTTPS URL. Nothing
 * else survives: no javascript:, data:, or plain http.
 */
export function isSafeHref(value: string): boolean {
  if (value === "") return true;
  if (value.length > 2048) return false;
  if (value.startsWith("#")) return value.length > 1;
  if (value.startsWith("/")) return !value.startsWith("//");
  try {
    const url = new URL(value);
    return url.protocol === "https:";
  } catch {
    return false;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type Issues = Array<{ path: string; message: string }>;

function validateProp(spec: PropSpec, value: unknown, path: string, issues: Issues): LayoutPropValue | undefined {
  switch (spec.kind) {
    case "text":
    case "paragraph": {
      if (typeof value !== "string") {
        issues.push({ path, message: "Expected text." });
        return undefined;
      }
      const text = sanitiseText(value, spec.kind === "paragraph");
      if (spec.required && !text) {
        issues.push({ path, message: "This field is required." });
        return undefined;
      }
      if (text.length > spec.max) {
        issues.push({ path, message: `Use ${spec.max} characters or fewer.` });
        return undefined;
      }
      return text;
    }
    case "json": {
      if (typeof value !== "string") {
        issues.push({ path, message: "Expected a JSON design document." });
        return undefined;
      }
      if (value.length > spec.max) {
        issues.push({ path, message: `Use ${spec.max} characters or fewer.` });
        return undefined;
      }
      try {
        const parsed = JSON.parse(value);
        const validated = validateFreeformDocument(parsed);
        if (!validated.ok) {
          for (const issue of validated.issues.slice(0, 8)) {
            issues.push({ path: issue.path.startsWith("document.") ? `${path}.${issue.path.slice("document.".length)}` : path, message: issue.message });
          }
          return undefined;
        }
        return JSON.stringify(validated.document);
      } catch {
        issues.push({ path, message: "The design document is not valid JSON." });
        return undefined;
      }
    }
    case "color": {
      if (typeof value !== "string" || !HEX_RE.test(value.trim())) {
        issues.push({ path, message: "Pick a colour like #1a2b3c." });
        return undefined;
      }
      return value.trim().toLowerCase();
    }
    case "int": {
      if (typeof value !== "number" || !Number.isInteger(value) || value < spec.min || value > spec.max) {
        issues.push({ path, message: `Use a whole number between ${spec.min} and ${spec.max}.` });
        return undefined;
      }
      return value;
    }
    case "bool": {
      if (typeof value !== "boolean") {
        issues.push({ path, message: "Choose on or off." });
        return undefined;
      }
      return value;
    }
    case "enum": {
      if (typeof value !== "string" || !spec.values.includes(value)) {
        issues.push({ path, message: "Choose one of the offered options." });
        return undefined;
      }
      return value;
    }
    case "url": {
      if (typeof value !== "string") {
        issues.push({ path, message: "Expected a link." });
        return undefined;
      }
      const href = sanitiseText(value, false);
      if (spec.required && !href) {
        issues.push({ path, message: "This link is required." });
        return undefined;
      }
      if (!isSafeHref(href)) {
        issues.push({ path, message: "Use an https:// address, a /path or a #anchor." });
        return undefined;
      }
      return href;
    }
    case "list": {
      if (!Array.isArray(value)) {
        issues.push({ path, message: "Expected a list." });
        return undefined;
      }
      if (value.length > spec.max) {
        issues.push({ path, message: `Use ${spec.max} items or fewer.` });
        return undefined;
      }
      const items: LayoutListItem[] = [];
      for (let index = 0; index < value.length; index += 1) {
        const raw = value[index];
        if (!isPlainObject(raw)) {
          issues.push({ path: `${path}.${index}`, message: "Expected an item." });
          continue;
        }
        const item: LayoutListItem = {};
        for (const [key, itemSpec] of Object.entries(spec.item)) {
          const validated = validateProp(itemSpec, raw[key], `${path}.${index}.${key}`, issues);
          if (validated !== undefined) item[key] = validated as string | number | boolean;
        }
        items.push(item);
      }
      return items;
    }
    default:
      return undefined;
  }
}

function validateTheme(raw: unknown, issues: Issues): LayoutTheme {
  const fallback: LayoutTheme = { accent: "", mode: "light", backgroundEffect: "none", font: "sans", radius: "soft", density: "comfortable", contentWidth: "standard", sectionSpacing: "balanced", textScale: "normal", contrast: "standard", reduceMotion: false };
  if (raw === undefined) return fallback;
  if (!isPlainObject(raw)) {
    issues.push({ path: "theme", message: "Expected a theme." });
    return fallback;
  }
  const theme = { ...fallback };
  if (raw.accent !== undefined) {
    if (typeof raw.accent !== "string" || (raw.accent !== "" && !HEX_RE.test(raw.accent.trim()))) {
      issues.push({ path: "theme.accent", message: "Pick a colour like #1a2b3c." });
    } else {
      theme.accent = raw.accent.trim().toLowerCase();
    }
  }
  const choices = {
    mode: ["light", "dark"],
    backgroundEffect: ["none", "creator-glow", "ignacio-flame"],
    font: ["sans", "serif", "mono"],
    radius: ["sharp", "soft", "round"],
    density: ["compact", "comfortable"],
    contentWidth: ["standard", "wide", "full"],
    sectionSpacing: ["tight", "balanced", "airy"],
    textScale: ["normal", "large", "largest"],
    contrast: ["standard", "high"],
  } as const;
  for (const [key, allowed] of Object.entries(choices)) {
    const value = raw[key];
    if (value === undefined) continue;
    if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
      issues.push({ path: `theme.${key}`, message: "Choose one of the offered options." });
    } else {
      (theme as Record<string, unknown>)[key] = value;
    }
  }
  if (raw.reduceMotion !== undefined) {
    if (typeof raw.reduceMotion !== "boolean") {
      issues.push({ path: "theme.reduceMotion", message: "Choose on or off." });
    } else {
      theme.reduceMotion = raw.reduceMotion;
    }
  }
  return theme;
}

function validateChromeLinks(raw: unknown, path: string, issues: Issues): StorefrontChromeLink[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    issues.push({ path, message: "Expected a list of navigation links." });
    return [];
  }
  if (raw.length > 6) {
    issues.push({ path, message: "Use six links or fewer." });
  }
  const links: StorefrontChromeLink[] = [];
  for (let index = 0; index < Math.min(raw.length, 6); index += 1) {
    const entry = raw[index];
    if (!isPlainObject(entry)) {
      issues.push({ path: `${path}.${index}`, message: "Expected a link." });
      continue;
    }
    const label = validateProp({ kind: "text", max: 36, required: true }, entry.label, `${path}.${index}.label`, issues);
    const href = validateProp({ kind: "url", required: true }, entry.href, `${path}.${index}.href`, issues);
    if (typeof label === "string" && typeof href === "string") links.push({ label, href });
  }
  return links;
}

function validateStorefrontChrome(raw: unknown, issues: Issues): StorefrontChrome {
  const fallback = { ...DEFAULT_STOREFRONT_CHROME, headerLinks: [], footerLinks: [] };
  if (raw === undefined) return fallback;
  if (!isPlainObject(raw)) {
    issues.push({ path: "chrome", message: "Expected storefront navigation settings." });
    return fallback;
  }
  const headerLinks = validateChromeLinks(raw.headerLinks, "chrome.headerLinks", issues);
  const footerLinks = validateChromeLinks(raw.footerLinks, "chrome.footerLinks", issues);
  const footerNoteValue = validateProp(
    { kind: "paragraph", max: 240 },
    raw.footerNote === undefined ? "" : raw.footerNote,
    "chrome.footerNote",
    issues,
  );
  // Old layouts used showCart=true as a platform default. If showStoreName is absent,
  // this is a legacy document: migrate its implicit header/cart off rather than treating the
  // old platform default as a merchant choice.
  const legacyChrome = raw.showStoreName === undefined;
  const showStoreNameValue = validateProp(
    { kind: "bool" },
    legacyChrome ? false : raw.showStoreName,
    "chrome.showStoreName",
    issues,
  );
  const showCartValue = validateProp(
    { kind: "bool" },
    legacyChrome ? false : raw.showCart === undefined ? false : raw.showCart,
    "chrome.showCart",
    issues,
  );
  const showChannelSwitcherValue = validateProp(
    { kind: "bool" },
    raw.showChannelSwitcher === undefined ? false : raw.showChannelSwitcher,
    "chrome.showChannelSwitcher",
    issues,
  );
  return {
    headerLinks,
    footerLinks,
    footerNote: typeof footerNoteValue === "string" ? footerNoteValue : "",
    showStoreName: typeof showStoreNameValue === "boolean" ? showStoreNameValue : false,
    showCart: typeof showCartValue === "boolean" ? showCartValue : false,
    showChannelSwitcher: typeof showChannelSwitcherValue === "boolean" ? showChannelSwitcherValue : false,
  };
}

/* -------------------------------- validation ------------------------------- */

export type LayoutValidation =
  | { ok: true; layout: StoreLayout }
  | { ok: false; issues: Issues };

/**
 * Validate an untrusted layout document. Unknown section types and unknown props are dropped
 * rather than refused, so an older client that does not know a newer section still saves; every
 * value that is kept has been checked.
 */
export function validateLayout(raw: unknown): LayoutValidation {
  const issues: Issues = [];
  if (!isPlainObject(raw)) return { ok: false, issues: [{ path: "", message: "Expected a layout." }] };

  const theme = validateTheme(raw.theme, issues);
  const chrome = validateStorefrontChrome(raw.chrome, issues);

  if (!Array.isArray(raw.sections)) {
    return { ok: false, issues: [...issues, { path: "sections", message: "Expected a list of sections." }] };
  }
  if (raw.sections.length > MAX_SECTIONS) {
    issues.push({ path: "sections", message: `A page can hold ${MAX_SECTIONS} sections at most.` });
  }

  const seen = new Set<string>();
  const sections: LayoutSection[] = [];
  const limited = raw.sections.slice(0, MAX_SECTIONS);

  for (let index = 0; index < limited.length; index += 1) {
    const entry = limited[index];
    const at = `sections.${index}`;
    if (!isPlainObject(entry)) {
      issues.push({ path: at, message: "Expected a section." });
      continue;
    }
    const type = entry.type;
    if (typeof type !== "string" || !Object.prototype.hasOwnProperty.call(SECTION_SPECS, type)) {
      issues.push({ path: `${at}.type`, message: "Unknown section type." });
      continue;
    }
    if (typeof entry.id !== "string" || !ID_RE.test(entry.id)) {
      issues.push({ path: `${at}.id`, message: "Section id is not valid." });
      continue;
    }
    if (seen.has(entry.id)) {
      issues.push({ path: `${at}.id`, message: "Section ids must be unique." });
      continue;
    }
    seen.add(entry.id);

    const spec = SECTION_SPECS[type];
    const provided = isPlainObject(entry.props) ? entry.props : {};
    const props: Record<string, LayoutPropValue> = {};
    for (const [key, propSpec] of Object.entries(spec.props)) {
      const value = provided[key] === undefined ? spec.defaults[key] : provided[key];
      const validated = validateProp(propSpec, value, `${at}.props.${key}`, issues);
      if (validated !== undefined) props[key] = validated;
    }

    sections.push({
      id: entry.id,
      type: type as LayoutSectionType,
      visible: entry.visible === undefined ? true : entry.visible === true,
      props,
    });
  }

  if (issues.length) return { ok: false, issues };
  return { ok: true, layout: { version: LAYOUT_VERSION, theme, chrome, sections } };
}

/* --------------------------------- defaults -------------------------------- */

/** The theme a page starts on before its owner picks one. Colours follow the store. */
export const DEFAULT_LAYOUT_THEME: LayoutTheme = {
  accent: "",
  mode: "light",
  backgroundEffect: "none",
  font: "sans",
  radius: "soft",
  density: "comfortable",
  contentWidth: "standard",
  sectionSpacing: "balanced",
  textScale: "normal",
  contrast: "standard",
  reduceMotion: false,
};

/**
 * The layout a shop has before its owner builds one: empty.
 *
 * There is deliberately no starter page. A shop that has never saved a layout has no sections
 * at all, so nothing a merchant did not choose can ever appear on their storefront or in the
 * studio, and no template has to be kept in sync between the server and the editor.
 */
export function defaultLayout(): StoreLayout {
  return {
    version: LAYOUT_VERSION,
    theme: { ...DEFAULT_LAYOUT_THEME },
    chrome: { ...DEFAULT_STOREFRONT_CHROME, headerLinks: [], footerLinks: [] },
    sections: [],
  };
}

/* --------------------------------- storage --------------------------------- */

type Row = Record<string, unknown>;

/** Read a stored layout, falling back to the default when the row is absent or corrupt. */
export function readStoreLayout(storeId: number): StoreLayout {
  const row = db().prepare("SELECT layout FROM store_layouts WHERE store_id = ?").get(storeId) as Row | undefined;
  if (!row || typeof row.layout !== "string") return defaultLayout();
  try {
    const parsed = JSON.parse(row.layout);
    const result = validateLayout(parsed);
    return result.ok ? result.layout : defaultLayout();
  } catch {
    return defaultLayout();
  }
}

/** True when the store has saved a layout of its own. */
export function hasStoreLayout(storeId: number): boolean {
  const row = db().prepare("SELECT 1 FROM store_layouts WHERE store_id = ?").get(storeId);
  return Boolean(row);
}

export type LayoutSaveResult =
  | { ok: true; layout: StoreLayout }
  | { ok: false; issues: Issues };

/** Validate then persist. The document is re-serialised from the validated form, so nothing
 * the client sent beyond the schema is ever stored. */
export function saveStoreLayout(storeId: number, raw: unknown): LayoutSaveResult {
  const validation = validateLayout(raw);
  if (!validation.ok) return validation;

  const serialised = JSON.stringify(validation.layout);
  if (serialised.length > MAX_LAYOUT_BYTES) {
    return { ok: false, issues: [{ path: "", message: "This page is too large to save. Remove a section or shorten its copy." }] };
  }

  db()
    .prepare(
      `INSERT INTO store_layouts (store_id, layout, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(store_id) DO UPDATE SET layout = excluded.layout, updated_at = datetime('now')`,
    )
    .run(storeId, serialised);
  return { ok: true, layout: validation.layout };
}

/** Remove a store's custom layout so its page is empty again. */
export function resetStoreLayout(storeId: number): StoreLayout {
  db().prepare("DELETE FROM store_layouts WHERE store_id = ?").run(storeId);
  return defaultLayout();
}

/** Issues keyed for a route's `fieldErrors` response. */
export function issuesToFieldErrors(issues: Issues): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of issues) fields[issue.path || "layout"] = issue.message;
  return fields;
}
