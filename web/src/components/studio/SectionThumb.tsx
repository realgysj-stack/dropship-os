/**
 * A wireframe thumbnail of a section type.
 *
 * Every element in the palette shows what it will look like instead of a name alone, so a
 * builder can recognise a hero or a gift-card strip at a glance without adding it first. The
 * drawings are plain inline SVG: they scale to any tile, cost nothing to load, follow the
 * studio's text colour, and never drift out of sync with a bitmap asset on a CDN.
 *
 * These are sketches of shape, not previews of content. Real copy and real products come from
 * the renderer; nothing here reads the layout.
 */

type Props = {
  type: string;
  /** Extra class so a caller can size one instance differently from another. */
  className?: string;
  /** Set on the surrounding tile instead when the tile already carries a label. */
  title?: string;
};

/** Structure of one drawing. Bars are text lines, blocks are imagery or cards. */
type Part = { x: number; y: number; w: number; h: number; kind?: "bar" | "block" | "line" };

const LINE = 0.55;
const BLOCK = 0.16;

function Part({ part }: { part: Part }) {
  const { x, y, w, h, kind = "block" } = part;
  if (kind === "line") {
    return <line x1={x} y1={y} x2={x + w} y2={y} stroke="currentColor" strokeOpacity={0.32} strokeWidth={1} />;
  }
  return (
    <rect
      x={x}
      y={y}
      width={w}
      height={h}
      rx={kind === "bar" ? Math.min(1.6, h / 2) : 2.5}
      fill="currentColor"
      fillOpacity={kind === "bar" ? LINE : BLOCK}
    />
  );
}

/** Column helper: `n` bars of even height down a column. */
function bars(x: number, y: number, w: number, count: number, gap = 4, h = 2.5): Part[] {
  return Array.from({ length: count }, (_, index) => ({
    x,
    y: y + index * (h + gap),
    w: index === count - 1 ? w * 0.66 : w,
    h,
    kind: "bar" as const,
  }));
}

/** Row helper: `n` equal blocks across the width. */
function row(x: number, y: number, w: number, count: number, h: number, gap = 3): Part[] {
  const each = (w - gap * (count - 1)) / count;
  return Array.from({ length: count }, (_, index) => ({
    x: x + index * (each + gap),
    y,
    w: each,
    h,
    kind: "block" as const,
  }));
}

const DRAWINGS: Record<string, Part[]> = {
  /* A freeform canvas with a layered composition and reusable blocks. */
  designCanvas: [
    { x: 6, y: 5, w: 76, h: 42, kind: "block" },
    { x: 12, y: 11, w: 62, h: 7, kind: "bar" },
    { x: 12, y: 22, w: 46, h: 2, kind: "bar" },
    { x: 12, y: 28, w: 28, h: 8, kind: "block" },
    { x: 44, y: 28, w: 28, h: 8, kind: "block" },
  ],
  /* Big statement plus a product image. */
  hero: [
    { x: 8, y: 10, w: 14, h: 2, kind: "bar" },
    { x: 8, y: 17, w: 34, h: 6, kind: "bar" },
    { x: 8, y: 26, w: 26, h: 2, kind: "bar" },
    { x: 8, y: 32, w: 16, h: 5, kind: "bar" },
    { x: 52, y: 8, w: 28, h: 36, kind: "block" },
  ],
  /* Thin full-width strip above everything. */
  announcement: [
    { x: 0, y: 20, w: 88, h: 12, kind: "block" },
    { x: 30, y: 25, w: 28, h: 2, kind: "bar" },
  ],
  /* Heading over a row of product cards. */
  featured: [
    { x: 8, y: 6, w: 22, h: 3, kind: "bar" },
    { x: 8, y: 12, w: 30, h: 1.5, kind: "bar" },
    ...row(8, 20, 72, 3, 24),
  ],
  /* A denser product grid. */
  catalogue: [
    { x: 8, y: 5, w: 26, h: 3, kind: "bar" },
    ...row(8, 12, 72, 3, 16),
    ...row(8, 31, 72, 3, 16),
  ],
  /* Category tiles standing in for collections. */
  categories: [
    { x: 8, y: 5, w: 20, h: 3, kind: "bar" },
    ...row(8, 13, 72, 4, 30),
  ],
  /* Long-form copy. */
  richText: [
    { x: 18, y: 6, w: 30, h: 3.5, kind: "bar" },
    ...bars(18, 14, 52, 5, 4, 2),
    ...bars(18, 34, 52, 3, 4, 2),
  ],
  /* Full-bleed image with copy over it. */
  imageBanner: [
    { x: 4, y: 4, w: 80, h: 44, kind: "block" },
    { x: 22, y: 18, w: 44, h: 5, kind: "bar" },
    { x: 30, y: 27, w: 28, h: 2, kind: "bar" },
  ],
  /* Copy on one side, image on the other. */
  splitFeature: [
    { x: 8, y: 12, w: 26, h: 4, kind: "bar" },
    ...bars(8, 21, 28, 3, 4, 2),
    { x: 8, y: 36, w: 12, h: 4, kind: "bar" },
    { x: 46, y: 8, w: 34, h: 36, kind: "block" },
  ],
  /* Four numbers in a row. */
  stats: [
    { x: 8, y: 12, w: 14, h: 7, kind: "bar" },
    { x: 8, y: 23, w: 12, h: 2, kind: "bar" },
    { x: 30, y: 12, w: 14, h: 7, kind: "bar" },
    { x: 30, y: 23, w: 12, h: 2, kind: "bar" },
    { x: 52, y: 12, w: 14, h: 7, kind: "bar" },
    { x: 52, y: 23, w: 12, h: 2, kind: "bar" },
    { x: 72, y: 12, w: 10, h: 7, kind: "bar" },
    { x: 72, y: 23, w: 8, h: 2, kind: "bar" },
  ],
  /* Two review cards. */
  testimonials: [
    { x: 8, y: 7, w: 24, h: 3, kind: "bar" },
    { x: 8, y: 16, w: 34, h: 28, kind: "block" },
    { x: 46, y: 16, w: 34, h: 28, kind: "block" },
    { x: 13, y: 22, w: 24, h: 2, kind: "bar" },
    { x: 13, y: 27, w: 20, h: 2, kind: "bar" },
    { x: 51, y: 22, w: 24, h: 2, kind: "bar" },
    { x: 51, y: 27, w: 20, h: 2, kind: "bar" },
  ],
  /* Stacked question rows. */
  faq: [
    { x: 20, y: 5, w: 26, h: 3, kind: "bar" },
    ...[0, 1, 2, 3].flatMap((index) => [
      { x: 14, y: 14 + index * 9, w: 60, h: 1, kind: "line" as const },
      { x: 14, y: 10 + index * 9, w: 26, h: 2, kind: "bar" as const },
      { x: 70, y: 10 + index * 9, w: 3, h: 2, kind: "bar" as const },
    ]),
  ],
  /* Image mosaic. */
  gallery: [
    { x: 3, y: 4, w: 38, h: 26, kind: "block" },
    { x: 45, y: 4, w: 40, h: 12, kind: "block" },
    { x: 45, y: 19, w: 19, h: 11, kind: "block" },
    { x: 66, y: 19, w: 19, h: 11, kind: "block" },
    { x: 3, y: 33, w: 82, h: 15, kind: "block" },
  ],
  /* A row of brand marks. */
  logoStrip: [
    { x: 8, y: 21, w: 12, h: 6, kind: "bar" },
    { x: 25, y: 21, w: 12, h: 6, kind: "bar" },
    { x: 42, y: 21, w: 12, h: 6, kind: "bar" },
    { x: 59, y: 21, w: 12, h: 6, kind: "bar" },
    { x: 76, y: 21, w: 8, h: 6, kind: "bar" },
  ],
  /* Centred heading with a sign-up field. */
  newsletter: [
    { x: 26, y: 10, w: 36, h: 4, kind: "bar" },
    { x: 32, y: 18, w: 24, h: 2, kind: "bar" },
    { x: 20, y: 26, w: 34, h: 8, kind: "block" },
    { x: 57, y: 26, w: 14, h: 8, kind: "bar" },
  ],
  /* Link columns with a base line. */
  footer: [
    { x: 8, y: 8, w: 18, h: 3, kind: "bar" },
    ...bars(8, 16, 16, 3, 4, 2),
    ...[0, 1, 2].flatMap((index) => bars(44 + index * 15, 8, 11, 4, 4, 2)),
    { x: 8, y: 42, w: 72, h: 1, kind: "line" },
  ],
};

/** Anything without a drawing gets a neutral two-column sketch so the tile is never blank. */
const FALLBACK: Part[] = [
  { x: 8, y: 8, w: 72, h: 14, kind: "block" },
  ...bars(8, 27, 60, 3, 4, 2),
];

export function SectionThumb({ type, className, title }: Props) {
  const parts = DRAWINGS[type] ?? FALLBACK;
  return (
    <svg
      className={className ? `st-thumb ${className}` : "st-thumb"}
      viewBox="0 0 88 52"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
      preserveAspectRatio="xMidYMid meet"
    >
      {parts.map((part, index) => (
        <Part key={index} part={part} />
      ))}
    </svg>
  );
}
