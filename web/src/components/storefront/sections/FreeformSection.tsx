import type { CSSProperties, ReactNode } from "react";
import type { FreeformNode, FreeformNodeType } from "../../../lib/types";

const NODE_TYPES = new Set<FreeformNodeType>([
  "container", "grid", "card", "heading", "text", "image", "button", "badge", "divider", "spacer", "shape",
]);
const HEX = /^#[0-9a-f]{6}$/i;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}
function number(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}
function colour(value: unknown): string | undefined {
  return typeof value === "string" && HEX.test(value) ? value : undefined;
}
function safeUrl(value: unknown): string {
  if (typeof value !== "string") return "";
  const href = value.trim();
  if (!href) return "";
  if (href.startsWith("#")) return href.length > 1 ? href : "";
  if (href.startsWith("/")) return href.startsWith("//") ? "" : href;
  try {
    return new URL(href).protocol === "https:" ? href : "";
  } catch {
    return "";
  }
}
function oneOf<T extends string>(value: unknown, values: readonly T[], fallback: T): T {
  return typeof value === "string" && values.includes(value as T) ? (value as T) : fallback;
}

function normaliseNodes(value: unknown, depth = 0, budget = { count: 0 }): FreeformNode[] {
  if (!Array.isArray(value) || depth > 5) return [];
  const result: FreeformNode[] = [];
  for (const entry of value.slice(0, 16)) {
    if (!record(entry) || typeof entry.id !== "string" || typeof entry.type !== "string" || !NODE_TYPES.has(entry.type as FreeformNodeType)) continue;
    budget.count += 1;
    if (budget.count > 48) break;
    const props = record(entry.props) ? entry.props : {};
    const type = entry.type as FreeformNodeType;
    const children = ["container", "grid", "card"].includes(type) ? normaliseNodes(entry.children, depth + 1, budget) : [];
    result.push({ id: entry.id, type, props: props as FreeformNode["props"], children });
  }
  return result;
}

function nodeStyle(props: Record<string, unknown>): CSSProperties {
  const style: CSSProperties & Record<string, string | number | undefined> = {
    width: `${number(props.width, 100, 1, 100)}%`,
    minHeight: number(props.minHeight, 0, 0, 1200) || undefined,
    padding: number(props.padding, 0, 0, 120) || undefined,
    marginTop: number(props.marginTop, 0, -80, 200) || undefined,
    gap: number(props.gap, 16, 0, 80),
    color: colour(props.color),
    backgroundColor: colour(props.background),
    borderColor: colour(props.borderColor),
    borderWidth: number(props.borderWidth, 0, 0, 8) || undefined,
    borderStyle: number(props.borderWidth, 0, 0, 8) > 0 ? "solid" : undefined,
    borderRadius: number(props.radius, 0, 0, 60),
    opacity: number(props.opacity, 1, 0, 1),
    fontSize: number(props.fontSize, 16, 10, 96),
    fontWeight: Number(oneOf(props.fontWeight, ["400", "500", "600", "700", "800"] as const, "500")),
    textAlign: oneOf(props.textAlign, ["left", "center", "right"] as const, "left"),
    boxShadow: oneOf(props.shadow, ["none", "soft", "strong"] as const, "none") === "soft"
      ? "0 8px 28px rgba(0,0,0,.12)"
      : oneOf(props.shadow, ["none", "soft", "strong"] as const, "none") === "strong"
        ? "0 18px 48px rgba(0,0,0,.22)"
        : undefined,
    objectFit: oneOf(props.objectFit, ["cover", "contain"] as const, "cover"),
    flexDirection: oneOf(props.direction, ["row", "column"] as const, "column"),
    alignItems: oneOf(props.align, ["left", "center", "right"] as const, "left") === "center"
      ? "center"
      : oneOf(props.align, ["left", "center", "right"] as const, "left") === "right" ? "flex-end" : "flex-start",
    justifyContent: oneOf(props.justify, ["start", "center", "end", "space-between"] as const, "start") === "space-between"
      ? "space-between"
      : oneOf(props.justify, ["start", "center", "end", "space-between"] as const, "start") === "center"
        ? "center"
        : oneOf(props.justify, ["start", "center", "end", "space-between"] as const, "start") === "end" ? "flex-end" : "flex-start",
  };
  const gradientTo = colour(props.gradientTo);
  const background = colour(props.background);
  if (background && gradientTo) style.background = `linear-gradient(135deg, ${background}, ${gradientTo})`;
  return {
    ...style,
    ["--freeform-width" as string]: `${number(props.width, 100, 1, 100)}%`,
    ["--freeform-tablet-width" as string]: `${number(props.tabletWidth, number(props.width, 100, 1, 100), 1, 100)}%`,
    ["--freeform-mobile-width" as string]: `${number(props.mobileWidth, number(props.width, 100, 1, 100), 1, 100)}%`,
  } as CSSProperties;
}

function NodeView({ node }: { node: FreeformNode }): ReactNode {
  const props = node.props as Record<string, unknown>;
  const children = node.children.map((child) => <NodeView key={child.id} node={child} />);
  const style = nodeStyle(props);
  const className = `sf-freeform-node sf-freeform-${node.type}`;
  const responsive = props.mobileWidth !== undefined || props.tabletWidth !== undefined;
  const wrapperProps = {
    className,
    style,
    "data-node-id": node.id,
    "data-responsive-width": responsive ? "true" : undefined,
  };

  switch (node.type) {
    case "container":
      return <div {...wrapperProps}>{children}</div>;
    case "grid":
      return <div {...wrapperProps} style={{ ...style, display: "grid", gridTemplateColumns: `repeat(${number(props.columns, 2, 1, 4)}, minmax(0, 1fr))` }}>{children}</div>;
    case "card":
      return <div {...wrapperProps}>{children}</div>;
    case "heading": {
      const level = number(props.level, 2, 1, 3);
      const copy = text(props.text, "Your headline");
      if (level === 1) return <h1 {...wrapperProps}>{copy}</h1>;
      if (level === 3) return <h3 {...wrapperProps}>{copy}</h3>;
      return <h2 {...wrapperProps}>{copy}</h2>;
    }
    case "text":
      return <p {...wrapperProps}>{text(props.text, "Write your text here.")}</p>;
    case "image": {
      const src = safeUrl(props.src);
      return src
        ? <figure className={className} style={style}><img src={src} alt={text(props.alt)} loading="lazy" style={{ objectFit: oneOf(props.objectFit, ["cover", "contain"] as const, "cover") }} /><span className="sf-freeform-image-caption">{text(props.text)}</span></figure>
        : <div {...wrapperProps} role="img" aria-label="Image placeholder"><span className="sf-freeform-image-placeholder">Add an image URL in the inspector</span>{text(props.text) ? <figcaption>{text(props.text)}</figcaption> : null}</div>;
    }
    case "button": {
      const href = safeUrl(props.href);
      const label = text(props.text, "Explore");
      return href ? <a {...wrapperProps} href={href}>{label}</a> : <span {...wrapperProps}>{label}</span>;
    }
    case "badge":
      return <span {...wrapperProps}>{text(props.text, "NEW")}</span>;
    case "divider":
      return <hr {...wrapperProps} />;
    case "spacer":
      return <div {...wrapperProps} aria-hidden="true" style={{ ...style, minHeight: number(props.minHeight, 32, 0, 1200) }} />;
    case "shape":
      return <div {...wrapperProps} aria-hidden="true" />;
    default:
      return null;
  }
}

export function FreeformSection({ document }: { document: string }) {
  let nodes: FreeformNode[] = [];
  try {
    const parsed: unknown = JSON.parse(document);
    if (record(parsed)) nodes = normaliseNodes(parsed.nodes);
  } catch {
    nodes = [];
  }
  if (!nodes.length) {
    return (
      <section className="sf-freeform-empty">
        <p>Freeform canvas ready</p>
        <span>Add containers, grids, text, images, buttons and shapes from Build Lab → Freeform.</span>
      </section>
    );
  }
  return <section className="sf-freeform-root">{nodes.map((node) => <NodeView key={node.id} node={node} />)}</section>;
}
