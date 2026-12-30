import type { LayoutPropValue } from "../../lib/types";

/**
 * The palette and the inspector both read this one catalogue, so a section can never appear in
 * one without the other. Defaults mirror `src/lib/store-layout.ts`; the server re-validates
 * everything, so a drift here shows up as a save error rather than bad data.
 */

export type FieldSpec =
  | { key: string; label: string; kind: "text"; max: number; placeholder?: string; help?: string }
  | { key: string; label: string; kind: "paragraph"; max: number; placeholder?: string; help?: string }
  | { key: string; label: string; kind: "url"; placeholder?: string; help?: string }
  | { key: string; label: string; kind: "bool"; help?: string }
  | { key: string; label: string; kind: "int"; min: number; max: number; step?: number; help?: string }
  | { key: string; label: string; kind: "enum"; options: { value: string; label: string }[]; help?: string }
  | {
      key: string;
      label: string;
      kind: "list";
      max: number;
      help?: string;
      /** Which item field titles the collapsed row in the editor. */
      titleKey: string;
      fields: FieldSpec[];
    };

export type SectionDefinition = {
  type: string;
  label: string;
  description: string;
  /** Monogram shown in the palette tile; the studio styles it. */
  glyph: string;
  defaults: Record<string, LayoutPropValue>;
  fields: FieldSpec[];
};

const align: FieldSpec = {
  key: "align",
  label: "Alignment",
  kind: "enum",
  options: [
    { value: "left", label: "Left" },
    { value: "center", label: "Centre" },
  ],
};

const height: FieldSpec = {
  key: "height",
  label: "Height",
  kind: "enum",
  options: [
    { value: "compact", label: "Compact" },
    { value: "tall", label: "Tall" },
  ],
};

const columns: FieldSpec = {
  key: "columns",
  label: "Columns",
  kind: "enum",
  options: [
    { value: "2", label: "Two" },
    { value: "3", label: "Three" },
    { value: "4", label: "Four" },
  ],
};

const cta = (label = "Button label"): FieldSpec => ({ key: "ctaLabel", label, kind: "text", max: 40 });
const ctaHref: FieldSpec = {
  key: "ctaHref",
  label: "Button link",
  kind: "url",
  placeholder: "/#catalogue or https://…",
  help: "An https:// address, a /path, or a #anchor.",
};

export const SECTION_DEFS: SectionDefinition[] = [
  {
    type: "designCanvas",
    label: "Freeform canvas",
    description: "Build a custom composition from containers, grids, cards, text, images, buttons, shapes and dividers.",
    glyph: "FX",
    defaults: { label: "Custom composition", document: "{\"version\":1,\"nodes\":[]}" },
    fields: [
      { key: "label", label: "Canvas label", kind: "text", max: 60 },
      { key: "document", label: "Design document", kind: "paragraph", max: 24000, help: "Use Build Lab → Freeform to add visual elements and edit their properties. The saved canvas uses validated JSON." },
    ],
  },
  {
    type: "hero",
    label: "Hero",
    description: "The opening statement: name, promise and a way in.",
    glyph: "HE",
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
    fields: [
      { key: "eyebrow", label: "Eyebrow", kind: "text", max: 40 },
      { key: "title", label: "Headline", kind: "text", max: 90, help: "Leave blank to use the shop name." },
      { key: "subtitle", label: "Tagline", kind: "text", max: 120, help: "Leave blank to use the shop tagline." },
      { key: "description", label: "Description", kind: "paragraph", max: 400 },
      cta("Button label"),
      ctaHref,
      { key: "imageUrl", label: "Background image", kind: "url", placeholder: "https://…" },
      align,
      height,
    ],
  },
  {
    type: "announcement",
    label: "Announcement bar",
    description: "A one-line notice above everything else.",
    glyph: "AN",
    defaults: { text: "Free delivery over the threshold — see shipping for details.", linkLabel: "", linkHref: "", tone: "accent" },
    fields: [
      { key: "text", label: "Message", kind: "text", max: 140 },
      { key: "linkLabel", label: "Link label", kind: "text", max: 40 },
      ctaHref,
      {
        key: "tone",
        label: "Tone",
        kind: "enum",
        options: [
          { value: "accent", label: "Accent" },
          { value: "muted", label: "Muted" },
        ],
      },
    ],
  },
  {
    type: "featured",
    label: "Featured shelf",
    description: "A short row of products pulled to the front.",
    glyph: "FE",
    defaults: { title: "Featured", subtitle: "Hand-picked from the shelf.", count: 4, columns: "4", channel: "all" },
    fields: [
      { key: "title", label: "Title", kind: "text", max: 60 },
      { key: "subtitle", label: "Subtitle", kind: "text", max: 140 },
      { key: "count", label: "Products shown", kind: "int", min: 1, max: 8 },
      columns,
      { key: "channel", label: "Product channel", kind: "enum", options: [{ value: "all", label: "All products" }, { value: "merch", label: "Merch" }, { value: "dropshipping", label: "Dropshipping" }] },
    ],
  },
  {
    type: "catalogue",
    label: "Full catalogue",
    description: "Products from one channel or the full catalogue, with search and sorting.",
    glyph: "CA",
    defaults: { title: "Shop all", subtitle: "", showSearch: true, showSort: true, columns: "4", channel: "all" },
    fields: [
      { key: "title", label: "Title", kind: "text", max: 60 },
      { key: "subtitle", label: "Subtitle", kind: "text", max: 140 },
      { key: "showSearch", label: "Show search", kind: "bool" },
      { key: "showSort", label: "Show sort", kind: "bool" },
      columns,
      { key: "channel", label: "Product channel", kind: "enum", options: [{ value: "all", label: "All products" }, { value: "merch", label: "Merch" }, { value: "dropshipping", label: "Dropshipping" }] },
    ],
  },
  {
    type: "categories",
    label: "Category links",
    description: "Jump links into each category the shop sells.",
    glyph: "CT",
    defaults: { title: "Browse by category", subtitle: "" },
    fields: [
      { key: "title", label: "Title", kind: "text", max: 60 },
      { key: "subtitle", label: "Subtitle", kind: "text", max: 140 },
    ],
  },
  {
    type: "richText",
    label: "Story",
    description: "Long-form copy about the shop. Plain text, no markup.",
    glyph: "ST",
    defaults: { title: "Our story", body: "Tell customers what makes this shop different.", align: "left" },
    fields: [
      { key: "title", label: "Title", kind: "text", max: 80 },
      { key: "body", label: "Story", kind: "paragraph", max: 1200 },
      align,
    ],
  },
  {
    type: "imageBanner",
    label: "Image banner",
    description: "A wide image with an optional message over it.",
    glyph: "IM",
    defaults: { imageUrl: "", title: "", subtitle: "", ctaLabel: "", ctaHref: "", height: "compact" },
    fields: [
      { key: "imageUrl", label: "Image", kind: "url", placeholder: "https://…" },
      { key: "title", label: "Title", kind: "text", max: 80 },
      { key: "subtitle", label: "Subtitle", kind: "text", max: 140 },
      cta("Button label"),
      ctaHref,
      height,
    ],
  },
  {
    type: "splitFeature",
    label: "Split feature",
    description: "Image beside copy, for a story or a promise.",
    glyph: "SP",
    defaults: { imageUrl: "", title: "Made to last", body: "Explain the craft behind what you sell.", ctaLabel: "", ctaHref: "", flip: false },
    fields: [
      { key: "imageUrl", label: "Image", kind: "url", placeholder: "https://…" },
      { key: "title", label: "Title", kind: "text", max: 80 },
      { key: "body", label: "Copy", kind: "paragraph", max: 600 },
      cta("Button label"),
      ctaHref,
      { key: "flip", label: "Image on the right", kind: "bool" },
    ],
  },
  {
    type: "stats",
    label: "Stat strip",
    description: "A few numbers that build trust.",
    glyph: "NU",
    defaults: {
      title: "Why shoppers choose us",
      items: [
        { value: "4.8/5", label: "Average rating" },
        { value: "48h", label: "Dispatch time" },
        { value: "30d", label: "Returns window" },
      ],
    },
    fields: [
      { key: "title", label: "Title", kind: "text", max: 60 },
      {
        key: "items",
        label: "Stats",
        kind: "list",
        max: 4,
        titleKey: "label",
        fields: [
          { key: "value", label: "Value", kind: "text", max: 16 },
          { key: "label", label: "Label", kind: "text", max: 40 },
        ],
      },
    ],
  },
  {
    type: "testimonials",
    label: "Testimonials",
    description: "Customer quotes, one to three.",
    glyph: "TE",
    defaults: { title: "What customers say", items: [{ quote: "Exactly as described, and it arrived early.", author: "A happy customer" }] },
    fields: [
      { key: "title", label: "Title", kind: "text", max: 60 },
      {
        key: "items",
        label: "Quotes",
        kind: "list",
        max: 3,
        titleKey: "author",
        fields: [
          { key: "quote", label: "Quote", kind: "paragraph", max: 240 },
          { key: "author", label: "Author", kind: "text", max: 60 },
        ],
      },
    ],
  },
  {
    type: "faq",
    label: "FAQ",
    description: "Answers to the questions that stop a sale.",
    glyph: "FA",
    defaults: {
      title: "Questions",
      items: [{ question: "How long does delivery take?", answer: "Orders leave the workshop within the dispatch window shown at checkout." }],
    },
    fields: [
      { key: "title", label: "Title", kind: "text", max: 60 },
      {
        key: "items",
        label: "Questions",
        kind: "list",
        max: 8,
        titleKey: "question",
        fields: [
          { key: "question", label: "Question", kind: "text", max: 140 },
          { key: "answer", label: "Answer", kind: "paragraph", max: 600 },
        ],
      },
    ],
  },
  {
    type: "gallery",
    label: "Gallery",
    description: "A grid of images with optional captions.",
    glyph: "GA",
    defaults: { title: "Gallery", items: [] },
    fields: [
      { key: "title", label: "Title", kind: "text", max: 60 },
      {
        key: "items",
        label: "Images",
        kind: "list",
        max: 6,
        titleKey: "caption",
        fields: [
          { key: "imageUrl", label: "Image", kind: "url", placeholder: "https://…" },
          { key: "caption", label: "Caption", kind: "text", max: 80 },
        ],
      },
    ],
  },
  {
    type: "logoStrip",
    label: "Logo strip",
    description: "Names of places that stock or featured you.",
    glyph: "LO",
    defaults: { title: "As seen in", items: [{ label: "Local press" }] },
    fields: [
      { key: "title", label: "Title", kind: "text", max: 60 },
      {
        key: "items",
        label: "Names",
        kind: "list",
        max: 8,
        titleKey: "label",
        fields: [{ key: "label", label: "Name", kind: "text", max: 40 }],
      },
    ],
  },
  {
    type: "newsletter",
    label: "Newsletter",
    description: "A sign-up prompt for new arrivals.",
    glyph: "NE",
    defaults: { title: "Get first look at new arrivals", body: "", buttonLabel: "Notify me", placeholder: "you@example.com" },
    fields: [
      { key: "title", label: "Title", kind: "text", max: 70 },
      { key: "body", label: "Body", kind: "paragraph", max: 300 },
      { key: "buttonLabel", label: "Button label", kind: "text", max: 30 },
      { key: "placeholder", label: "Placeholder", kind: "text", max: 60 },
    ],
  },
  {
    type: "footer",
    label: "Footer note",
    description: "Closing copy and a few links.",
    glyph: "FO",
    defaults: { note: "", links: [] },
    fields: [
      { key: "note", label: "Note", kind: "paragraph", max: 400 },
      {
        key: "links",
        label: "Links",
        kind: "list",
        max: 6,
        titleKey: "label",
        fields: [
          { key: "label", label: "Label", kind: "text", max: 40 },
          { key: "href", label: "Link", kind: "url", placeholder: "/shops or https://…" },
        ],
      },
    ],
  },
];

export const SECTION_BY_TYPE: Record<string, SectionDefinition> = Object.fromEntries(
  SECTION_DEFS.map((definition) => [definition.type, definition]),
);

/** A fresh section with unique defaults, ready to append to a page. */
export function newSection(type: string, id: string): { id: string; type: string; visible: boolean; props: Record<string, LayoutPropValue> } {
  const definition = SECTION_BY_TYPE[type];
  const props = definition ? (structuredClone(definition.defaults) as Record<string, LayoutPropValue>) : {};
  return { id, type, visible: true, props };
}
