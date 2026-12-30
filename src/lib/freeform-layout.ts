/**
 * Validated building blocks for the freeform storefront canvas.
 *
 * A canvas document is declarative JSON. It never accepts HTML, CSS source, JavaScript,
 * event handlers, or arbitrary URLs. The renderer only maps this allow-listed model to React.
 */
export const FREEFORM_NODE_TYPES = [
  "container",
  "grid",
  "card",
  "heading",
  "text",
  "image",
  "button",
  "badge",
  "divider",
  "spacer",
  "shape",
] as const;

export type FreeformNodeType = (typeof FREEFORM_NODE_TYPES)[number];
export type FreeformScalar = string | number | boolean;

export type FreeformNode = {
  id: string;
  type: FreeformNodeType;
  props: Record<string, FreeformScalar>;
  children: FreeformNode[];
};

export type FreeformDocument = {
  version: 1;
  nodes: FreeformNode[];
};

export type FreeformIssue = { path: string; message: string };
export type FreeformValidation =
  | { ok: true; document: FreeformDocument; nodeCount: number }
  | { ok: false; issues: FreeformIssue[] };

export const MAX_FREEFORM_NODES = 48;
export const MAX_FREEFORM_DEPTH = 5;
export const MAX_FREEFORM_CHILDREN = 16;

const ID_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
const HEX_RE = /^#[0-9a-f]{6}$/i;
const CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const NODE_TYPE_SET = new Set<string>(FREEFORM_NODE_TYPES);
const CONTAINER_TYPES = new Set<FreeformNodeType>(["container", "grid", "card"]);

const TEXT_KEYS = new Set(["text", "alt"]);
const URL_KEYS = new Set(["src", "href"]);
const COLOR_KEYS = new Set(["background", "gradientTo", "color", "borderColor"]);
const ENUMS: Record<string, readonly string[]> = {
  align: ["left", "center", "right"],
  justify: ["start", "center", "end", "space-between"],
  shadow: ["none", "soft", "strong"],
  objectFit: ["cover", "contain"],
  direction: ["row", "column"],
  textAlign: ["left", "center", "right"],
  fontWeight: ["400", "500", "600", "700", "800"],
};
const NUMBERS: Record<string, { min: number; max: number; integer?: boolean }> = {
  width: { min: 1, max: 100, integer: true },
  tabletWidth: { min: 1, max: 100, integer: true },
  mobileWidth: { min: 1, max: 100, integer: true },
  minHeight: { min: 0, max: 1200, integer: true },
  padding: { min: 0, max: 120, integer: true },
  marginTop: { min: -80, max: 200, integer: true },
  gap: { min: 0, max: 80, integer: true },
  columns: { min: 1, max: 4, integer: true },
  radius: { min: 0, max: 60, integer: true },
  fontSize: { min: 10, max: 96, integer: true },
  opacity: { min: 0, max: 1 },
  borderWidth: { min: 0, max: 8, integer: true },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanText(value: string): string {
  return value.replace(CONTROL_RE, "").trim();
}

/** Accept only the same safe navigation forms as store links. */
function safeUrl(value: string): boolean {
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

function validateNodeProps(raw: unknown, path: string, issues: FreeformIssue[]): Record<string, FreeformScalar> {
  if (raw === undefined) return {};
  if (!isRecord(raw)) {
    issues.push({ path, message: "Expected a props object." });
    return {};
  }

  const allowed = new Set([...TEXT_KEYS, ...URL_KEYS, ...COLOR_KEYS, ...Object.keys(ENUMS), ...Object.keys(NUMBERS)]);
  const props: Record<string, FreeformScalar> = {};
  for (const [key, value] of Object.entries(raw)) {
    const at = `${path}.${key}`;
    if (!allowed.has(key)) {
      issues.push({ path: at, message: "This design property is not supported." });
      continue;
    }
    if (TEXT_KEYS.has(key)) {
      if (typeof value !== "string") {
        issues.push({ path: at, message: "Expected text." });
        continue;
      }
      const limit = key === "alt" ? 180 : 600;
      const cleaned = cleanText(value);
      if (cleaned.length > limit) {
        issues.push({ path: at, message: `Use ${limit} characters or fewer.` });
        continue;
      }
      props[key] = cleaned;
      continue;
    }
    if (URL_KEYS.has(key)) {
      if (typeof value !== "string" || !safeUrl(value.trim())) {
        issues.push({ path: at, message: "Use an https:// URL, a /path, or a #anchor." });
        continue;
      }
      props[key] = value.trim();
      continue;
    }
    if (COLOR_KEYS.has(key)) {
      if (typeof value !== "string" || (value !== "" && !HEX_RE.test(value.trim()))) {
        issues.push({ path: at, message: "Use a six-digit hex colour such as #ff6a1a." });
        continue;
      }
      props[key] = value.trim().toLowerCase();
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(ENUMS, key)) {
      const choices = ENUMS[key];
      const candidate = typeof value === "number" ? String(value) : value;
      if (typeof candidate !== "string" || !choices.includes(candidate)) {
        issues.push({ path: at, message: `Choose one of: ${choices.join(", ")}.` });
        continue;
      }
      props[key] = candidate;
      continue;
    }
    const rule = NUMBERS[key];
    if (typeof value !== "number" || !Number.isFinite(value) || value < rule.min || value > rule.max || (rule.integer && !Number.isInteger(value))) {
      issues.push({ path: at, message: `Use a number from ${rule.min} to ${rule.max}${rule.integer ? " (whole number)" : ""}.` });
      continue;
    }
    props[key] = value;
  }
  return props;
}

/** Validate, normalise and bound a whole freeform canvas document. */
export function validateFreeformDocument(raw: unknown): FreeformValidation {
  const issues: FreeformIssue[] = [];
  if (!isRecord(raw)) return { ok: false, issues: [{ path: "document", message: "Expected a design document." }] };
  if (raw.version !== undefined && raw.version !== 1) {
    issues.push({ path: "document.version", message: "Only design document version 1 is supported." });
  }
  if (!Array.isArray(raw.nodes)) {
    issues.push({ path: "document.nodes", message: "Expected a nodes array." });
    return { ok: false, issues };
  }
  if (raw.nodes.length > MAX_FREEFORM_CHILDREN) {
    issues.push({ path: "document.nodes", message: `A canvas can have at most ${MAX_FREEFORM_CHILDREN} root elements.` });
  }
  const extraRoot = Object.keys(raw).find((key) => !["version", "nodes"].includes(key));
  if (extraRoot) issues.push({ path: `document.${extraRoot}`, message: "Unknown design document property." });

  const ids = new Set<string>();
  let nodeCount = 0;
  const visit = (entries: unknown[], depth: number, path: string): FreeformNode[] => {
    if (depth > MAX_FREEFORM_DEPTH) {
      issues.push({ path, message: `Design nesting cannot exceed ${MAX_FREEFORM_DEPTH} levels.` });
      return [];
    }
    if (entries.length > MAX_FREEFORM_CHILDREN) {
      issues.push({ path, message: `A design container can have at most ${MAX_FREEFORM_CHILDREN} children.` });
    }
    const nodes: FreeformNode[] = [];
    for (let index = 0; index < Math.min(entries.length, MAX_FREEFORM_CHILDREN); index += 1) {
      const at = `${path}.${index}`;
      const rawNode = entries[index];
      if (!isRecord(rawNode)) {
        issues.push({ path: at, message: "Expected an element object." });
        continue;
      }
      nodeCount += 1;
      if (nodeCount > MAX_FREEFORM_NODES) {
        issues.push({ path: at, message: `A canvas can contain at most ${MAX_FREEFORM_NODES} elements.` });
        break;
      }
      if (typeof rawNode.id !== "string" || !ID_RE.test(rawNode.id)) {
        issues.push({ path: `${at}.id`, message: "Element id must be a short lowercase id." });
        continue;
      }
      if (ids.has(rawNode.id)) {
        issues.push({ path: `${at}.id`, message: "Element ids must be unique across the canvas." });
        continue;
      }
      ids.add(rawNode.id);
      if (typeof rawNode.type !== "string" || !NODE_TYPE_SET.has(rawNode.type)) {
        issues.push({ path: `${at}.type`, message: "Unsupported element type." });
        continue;
      }
      const type = rawNode.type as FreeformNodeType;
      const props = validateNodeProps(rawNode.props, `${at}.props`, issues);
      const childrenRaw = rawNode.children === undefined ? [] : rawNode.children;
      if (!Array.isArray(childrenRaw)) {
        issues.push({ path: `${at}.children`, message: "Children must be an array." });
      }
      const childrenArray = Array.isArray(childrenRaw) ? childrenRaw : [];
      if (childrenArray.length && !CONTAINER_TYPES.has(type)) {
        issues.push({ path: `${at}.children`, message: "Only containers, grids and cards can hold child elements." });
      }
      const children = CONTAINER_TYPES.has(type) ? visit(childrenArray, depth + 1, `${at}.children`) : [];
      const extra = Object.keys(rawNode).find((key) => !["id", "type", "props", "children"].includes(key));
      if (extra) issues.push({ path: `${at}.${extra}`, message: "Unknown element property." });
      nodes.push({ id: rawNode.id, type, props, children });
    }
    return nodes;
  };

  const nodes = visit(raw.nodes.slice(0, MAX_FREEFORM_CHILDREN), 1, "document.nodes");
  if (issues.length) return { ok: false, issues };
  return { ok: true, document: { version: 1, nodes }, nodeCount };
}
