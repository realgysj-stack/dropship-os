import type { LayoutPropValue, LayoutTheme, StorefrontChrome, StoreLayout, LayoutSection } from "../../lib/types";
import { SECTION_BY_TYPE, type FieldSpec } from "./section-catalogue";

const MAX_SECTIONS = 24;
const ID_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
const HEX_RE = /^#[0-9a-f]{6}$/i;
const DEFAULT_THEME: LayoutTheme = { accent: "", mode: "light", backgroundEffect: "none", font: "sans", radius: "soft", density: "comfortable", contentWidth: "standard", sectionSpacing: "balanced", textScale: "normal", contrast: "standard", reduceMotion: false };
const DEFAULT_CHROME: StorefrontChrome = {
  headerLinks: [],
  footerLinks: [],
  footerNote: "",
  showStoreName: false,
  showCart: false,
  showChannelSwitcher: false,
};

export type LayoutCodeResult =
  | { ok: true; layout: StoreLayout; formulaCount: number }
  | { ok: false; message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertFinite(value: number): number {
  if (!Number.isFinite(value) || Math.abs(value) > 1_000_000_000) {
    throw new Error("The result is outside the supported numeric range.");
  }
  return value;
}

/**
 * A tiny arithmetic parser for layout values. It deliberately does not use eval(), Function(),
 * or JavaScript expressions. Only arithmetic and a short allow-list of numeric functions work.
 */
export function evaluateMathExpression(source: string): number {
  const input = source.trim();
  if (!input) throw new Error("Enter a maths expression.");
  const tokens = input.match(/[A-Za-z_][A-Za-z0-9_]*|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[()+\-*/%^,]/g) ?? [];
  if (tokens.join("") !== input.replace(/\s+/g, "")) {
    throw new Error("Use numbers, + − × ÷, brackets, powers and supported functions only.");
  }
  let cursor = 0;
  const peek = () => tokens[cursor];
  const take = () => tokens[cursor++];

  const parseExpression = (): number => {
    let value = parseTerm();
    while (peek() === "+" || peek() === "-") {
      const operator = take();
      const right = parseTerm();
      value = assertFinite(operator === "+" ? value + right : value - right);
    }
    return value;
  };

  const parseTerm = (): number => {
    let value = parseUnary();
    while (peek() === "*" || peek() === "/" || peek() === "%") {
      const operator = take();
      const right = parseUnary();
      if ((operator === "/" || operator === "%") && right === 0) throw new Error("You cannot divide by zero.");
      value = assertFinite(operator === "*" ? value * right : operator === "/" ? value / right : value % right);
    }
    return value;
  };

  const parseUnary = (): number => {
    if (peek() === "+") {
      take();
      return parseUnary();
    }
    if (peek() === "-") {
      take();
      return assertFinite(-parseUnary());
    }
    return parsePower();
  };

  const parsePower = (): number => {
    const base = parsePrimary();
    if (peek() === "^") {
      take();
      return assertFinite(Math.pow(base, parseUnary()));
    }
    return base;
  };

  const parsePrimary = (): number => {
    const token = peek();
    if (token === "(") {
      take();
      const value = parseExpression();
      if (take() !== ")") throw new Error("A closing bracket is missing.");
      return value;
    }
    if (token && /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(token)) {
      take();
      return assertFinite(Number(token));
    }
    if (token && /^[A-Za-z_]/.test(token)) {
      const name = take().toLowerCase();
      if (take() !== "(") throw new Error(`Function ${name} needs brackets.`);
      const args: number[] = [];
      if (peek() !== ")") {
        args.push(parseExpression());
        while (peek() === ",") {
          take();
          args.push(parseExpression());
        }
      }
      if (take() !== ")") throw new Error("A function is missing a closing bracket.");
      const one = (fn: (n: number) => number) => {
        if (args.length !== 1) throw new Error(`${name}() takes one value.`);
        return assertFinite(fn(args[0]));
      };
      switch (name) {
        case "abs": return one(Math.abs);
        case "ceil": return one(Math.ceil);
        case "floor": return one(Math.floor);
        case "round": return one(Math.round);
        case "sqrt": return one((n) => {
          if (n < 0) throw new Error("sqrt() cannot use a negative value.");
          return Math.sqrt(n);
        });
        case "min":
          if (args.length < 1) throw new Error("min() needs at least one value.");
          return assertFinite(Math.min(...args));
        case "max":
          if (args.length < 1) throw new Error("max() needs at least one value.");
          return assertFinite(Math.max(...args));
        case "clamp":
          if (args.length !== 3) throw new Error("clamp(value, min, max) needs three values.");
          if (args[1] > args[2]) throw new Error("clamp() minimum must not exceed its maximum.");
          return assertFinite(Math.min(Math.max(args[0], args[1]), args[2]));
        default:
          throw new Error(`Unknown maths function: ${name}().`);
      }
    }
    throw new Error("Expected a number, function or opening bracket.");
  };

  const result = parseExpression();
  if (cursor !== tokens.length) throw new Error(`Unexpected token: ${peek()}.`);
  return result;
}

function safeHref(value: string): boolean {
  if (value === "") return true;
  if (value.length > 2048) return false;
  if (value.startsWith("#")) return value.length > 1;
  if (value.startsWith("/")) return !value.startsWith("//");
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

const REQUIRED_ROOT: Record<string, string[]> = {
  announcement: ["text"],
  richText: ["body"],
  imageBanner: ["imageUrl"],
  splitFeature: ["title"],
  newsletter: ["title"],
};
const REQUIRED_ITEMS: Record<string, Record<string, string[]>> = {
  stats: { items: ["value", "label"] },
  testimonials: { items: ["quote", "author"] },
  faq: { items: ["question", "answer"] },
  logoStrip: { items: ["label"] },
  footer: { links: ["label", "href"] },
  gallery: { items: ["imageUrl"] },
};

function validateField(
  spec: FieldSpec,
  raw: unknown,
  path: string,
  required: boolean,
  formulas: { count: number },
  sectionType = "",
): { value?: LayoutPropValue; error?: string } {
  if (spec.kind === "text" || spec.kind === "paragraph") {
    if (typeof raw !== "string") return required ? { error: "This field is required and must be text." } : { value: "" };
    const cleaned = raw.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();
    if (required && !cleaned) return { error: "This field cannot be empty." };
    if (cleaned.length > spec.max) return { error: `Use ${spec.max} characters or fewer.` };
    return { value: cleaned };
  }
  if (spec.kind === "url") {
    if (typeof raw !== "string") return required ? { error: "This link is required." } : { value: "" };
    const href = raw.trim();
    if (required && !href) return { error: "This link is required." };
    if (!safeHref(href)) return { error: "Use an https:// address, a /path or a #anchor." };
    return { value: href };
  }
  if (spec.kind === "bool") {
    return typeof raw === "boolean" ? { value: raw } : { error: "Use true or false." };
  }
  if (spec.kind === "int") {
    let value = raw;
    if (typeof value === "string" && value.trim().startsWith("=")) {
      try {
        value = evaluateMathExpression(value.trim().slice(1));
        formulas.count += 1;
      } catch (error) {
        return { error: error instanceof Error ? error.message : "Invalid maths expression." };
      }
    }
    if (typeof value !== "number" || !Number.isInteger(value) || value < spec.min || value > spec.max) {
      return { error: `Use a whole number from ${spec.min} to ${spec.max}. You may also use a maths expression starting with =.` };
    }
    return { value };
  }
  if (spec.kind === "enum") {
    if (typeof raw !== "string" || !spec.options.some((option) => option.value === raw)) {
      return { error: `Choose: ${spec.options.map((option) => option.value).join(", ")}.` };
    }
    return { value: raw };
  }
  if (spec.kind === "list") {
    if (!Array.isArray(raw)) return { error: "Expected a list." };
    if (raw.length > spec.max) return { error: `Use ${spec.max} items or fewer.` };
    const items: Record<string, string | number | boolean>[] = [];
    for (let index = 0; index < raw.length; index += 1) {
      if (!isRecord(raw[index])) return { error: `Item ${index + 1} must be an object.` };
      const item: Record<string, string | number | boolean> = {};
      for (const field of spec.fields) {
        const itemRequired = (REQUIRED_ITEMS[sectionType]?.[spec.key] ?? []).includes(field.key);
        const checked = validateField(field, raw[index][field.key], `${path}.${index}.${field.key}`, itemRequired, formulas, sectionType);
        if (checked.error) return { error: `Item ${index + 1}, ${field.label}: ${checked.error}` };
        if (checked.value !== undefined && (typeof checked.value === "string" || typeof checked.value === "number" || typeof checked.value === "boolean")) {
          item[field.key] = checked.value;
        }
      }
      const known = new Set(spec.fields.map((field) => field.key));
      const extra = Object.keys(raw[index]).find((key) => !known.has(key));
      if (extra) return { error: `Unknown item field “${extra}”.` };
      items.push(item);
    }
    return { value: items };
  }
  return { error: "Unsupported field type." };
}

function validateTheme(raw: unknown): { theme?: LayoutTheme; error?: string } {
  const value = raw === undefined ? {} : raw;
  if (!isRecord(value)) return { error: "theme must be an object." };
  const theme = { ...DEFAULT_THEME };
  if (value.accent !== undefined) {
    if (typeof value.accent !== "string" || (value.accent !== "" && !HEX_RE.test(value.accent.trim()))) {
      return { error: "theme.accent must be blank or a six-digit hex colour, like #ff6a1a." };
    }
    theme.accent = value.accent.trim().toLowerCase();
  }
  const choices = {
    mode: ["light", "dark"],
    font: ["sans", "serif", "mono"],
    radius: ["sharp", "soft", "round"],
    density: ["compact", "comfortable"],
    contentWidth: ["standard", "wide", "full"],
    sectionSpacing: ["tight", "balanced", "airy"],
    textScale: ["normal", "large", "largest"],
    contrast: ["standard", "high"],
  } as const;
  for (const [key, allowed] of Object.entries(choices)) {
    const candidate = value[key];
    if (candidate === undefined) continue;
    if (typeof candidate !== "string" || !(allowed as readonly string[]).includes(candidate)) {
      return { error: `theme.${key} must be one of: ${allowed.join(", ")}.` };
    }
    (theme as unknown as Record<string, string>)[key] = candidate;
  }
  if (value.reduceMotion !== undefined) {
    if (typeof value.reduceMotion !== "boolean") return { error: "theme.reduceMotion must be true or false." };
    theme.reduceMotion = value.reduceMotion;
  }
  const extra = Object.keys(value).find((key) => !["accent", "mode", "font", "radius", "density", "contentWidth", "sectionSpacing", "textScale", "contrast", "reduceMotion"].includes(key));
  if (extra) return { error: `Unknown theme setting: ${extra}.` };
  return { theme };
}

function validateChrome(raw: unknown): { chrome?: StorefrontChrome; error?: string } {
  if (raw === undefined) return { chrome: { ...DEFAULT_CHROME, headerLinks: [], footerLinks: [] } };
  if (!isRecord(raw)) return { error: "chrome must be an object." };

  const readLinks = (value: unknown, key: "headerLinks" | "footerLinks") => {
    if (value === undefined) return [];
    if (!Array.isArray(value)) throw new Error(`chrome.${key} must be an array.`);
    if (value.length > 6) throw new Error(`chrome.${key} can contain at most six links.`);
    return value.map((item, index) => {
      if (!isRecord(item)) throw new Error(`chrome.${key} item ${index + 1} must be an object.`);
      const label = item.label;
      const href = item.href;
      if (typeof label !== "string" || !label.trim() || label.trim().length > 36) {
        throw new Error(`chrome.${key} item ${index + 1} needs a label of 1–36 characters.`);
      }
      if (typeof href !== "string" || !href.trim() || !safeHref(href.trim())) {
        throw new Error(`chrome.${key} item ${index + 1} needs a safe https:// URL, /path or #anchor.`);
      }
      const extra = Object.keys(item).find((name) => !["label", "href"].includes(name));
      if (extra) throw new Error(`Unknown chrome link field: ${extra}.`);
      return { label: label.trim(), href: href.trim() };
    });
  };

  try {
    const headerLinks = readLinks(raw.headerLinks, "headerLinks");
    const footerLinks = readLinks(raw.footerLinks, "footerLinks");
    const footerNote = raw.footerNote === undefined ? "" : raw.footerNote;
    // Old layout documents carried showCart=true as an automatic platform default. Treat those
    // documents as opt-out legacy chrome until the merchant explicitly saves the new controls.
    const legacyChrome = raw.showStoreName === undefined;
    const showStoreName = legacyChrome ? false : raw.showStoreName;
    const showCart = legacyChrome ? false : raw.showCart === undefined ? false : raw.showCart;
    const showChannelSwitcher = raw.showChannelSwitcher === undefined ? false : raw.showChannelSwitcher;
    if (typeof footerNote !== "string" || footerNote.length > 240) {
      return { error: "chrome.footerNote must be text of 240 characters or fewer." };
    }
    if (typeof showStoreName !== "boolean") return { error: "chrome.showStoreName must be true or false." };
    if (typeof showCart !== "boolean") return { error: "chrome.showCart must be true or false." };
    if (typeof showChannelSwitcher !== "boolean") return { error: "chrome.showChannelSwitcher must be true or false." };
    const extra = Object.keys(raw).find((key) => !["headerLinks", "footerLinks", "footerNote", "showStoreName", "showCart", "showChannelSwitcher"].includes(key));
    if (extra) return { error: `Unknown chrome setting: ${extra}.` };
    return { chrome: { headerLinks, footerLinks, footerNote: footerNote.trim(), showStoreName, showCart, showChannelSwitcher } };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "The storefront navigation is invalid." };
  }
}

/**
 * Parse and validate the JSON layout language used by the code panel. This is a declarative
 * document, not JavaScript/HTML: only the storefront's supported sections and props are accepted.
 * Numeric fields may contain a quoted safe formula, e.g. "count": "=min(8, 2 * 3)".
 */
export function parseLayoutCode(source: string): LayoutCodeResult {
  let raw: unknown;
  try {
    raw = JSON.parse(source.replace(/^\uFEFF/, ""));
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "The JSON could not be read." };
  }
  if (!isRecord(raw)) return { ok: false, message: "The layout must start with a JSON object." };
  if (raw.version !== undefined && raw.version !== 1) return { ok: false, message: "Only layout version 1 is supported." };
  const themeResult = validateTheme(raw.theme);
  const chromeResult = validateChrome(raw.chrome);
  if (chromeResult.error || !chromeResult.chrome) return { ok: false, message: chromeResult.error ?? "The storefront navigation is invalid." };
  if (themeResult.error || !themeResult.theme) return { ok: false, message: themeResult.error ?? "The theme is invalid." };
  if (!Array.isArray(raw.sections)) return { ok: false, message: "sections must be an array." };
  if (raw.sections.length > MAX_SECTIONS) return { ok: false, message: `A page can have at most ${MAX_SECTIONS} sections.` };

  const seen = new Set<string>();
  const sections: LayoutSection[] = [];
  const formulas = { count: 0 };

  for (let index = 0; index < raw.sections.length; index += 1) {
    const section = raw.sections[index];
    const path = `sections[${index}]`;
    if (!isRecord(section)) return { ok: false, message: `${path} must be an object.` };
    if (typeof section.type !== "string" || !SECTION_BY_TYPE[section.type]) {
      return { ok: false, message: `${path}.type is not supported. Use one of the available section types.` };
    }
    if (typeof section.id !== "string" || !ID_RE.test(section.id)) {
      return { ok: false, message: `${path}.id must be 1–32 lowercase letters, numbers or hyphens, and start with a letter or number.` };
    }
    if (seen.has(section.id)) return { ok: false, message: `Duplicate section id: ${section.id}.` };
    seen.add(section.id);
    if (section.visible !== undefined && typeof section.visible !== "boolean") {
      return { ok: false, message: `${path}.visible must be true or false.` };
    }
    const definition = SECTION_BY_TYPE[section.type];
    const rawProps = section.props === undefined ? {} : section.props;
    if (!isRecord(rawProps)) return { ok: false, message: `${path}.props must be an object.` };
    const known = new Set(definition.fields.map((field) => field.key));
    const extra = Object.keys(rawProps).find((key) => !known.has(key));
    if (extra) return { ok: false, message: `${path}.props contains unknown field “${extra}”.` };

    const props = structuredClone(definition.defaults) as Record<string, LayoutPropValue>;
    for (const spec of definition.fields) {
      const required = (REQUIRED_ROOT[section.type] ?? []).includes(spec.key);
      const value = rawProps[spec.key] === undefined ? props[spec.key] : rawProps[spec.key];
      const checked = validateField(spec, value, `${section.type}.${spec.key}`, required, formulas, section.type);
      if (checked.error) return { ok: false, message: `${path}.props.${spec.key}: ${checked.error}` };
      if (checked.value !== undefined) props[spec.key] = checked.value;
    }
    const sectionExtra = Object.keys(section).find((key) => !["id", "type", "visible", "props"].includes(key));
    if (sectionExtra) return { ok: false, message: `${path} contains unknown property “${sectionExtra}”.` };
    sections.push({ id: section.id, type: section.type, visible: section.visible !== false, props });
  }

  const extraRoot = Object.keys(raw).find((key) => !["version", "theme", "chrome", "sections"].includes(key));
  if (extraRoot) return { ok: false, message: `Unknown layout key: ${extraRoot}.` };

  return {
    ok: true,
    layout: { version: 1, theme: themeResult.theme, chrome: chromeResult.chrome, sections },
    formulaCount: formulas.count,
  };
}
