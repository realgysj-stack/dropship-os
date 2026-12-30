import type { CSSProperties, DragEvent, ReactNode } from "react";
import type { LayoutSection, Product, PublicStore, StoreLayout } from "../../lib/types";
import type { DropSide } from "../studio/drag";
import type { CatalogueControls, SectionCommon, SectionMode } from "./contract";
import { AnnouncementSection } from "./sections/AnnouncementSection";
import { CatalogueSection } from "./sections/CatalogueSection";
import { CategoriesSection } from "./sections/CategoriesSection";
import { FaqSection } from "./sections/FaqSection";
import { FeaturedSection } from "./sections/FeaturedSection";
import { FooterSection } from "./sections/FooterSection";
import { FreeformSection } from "./sections/FreeformSection";
import { GallerySection } from "./sections/GallerySection";
import { HeroSection } from "./sections/HeroSection";
import { ImageBannerSection } from "./sections/ImageBannerSection";
import { LogoStripSection } from "./sections/LogoStripSection";
import { NewsletterSection } from "./sections/NewsletterSection";
import { RichTextSection } from "./sections/RichTextSection";
import { SplitFeatureSection } from "./sections/SplitFeatureSection";
import { StatsSection } from "./sections/StatsSection";
import { TestimonialsSection } from "./sections/TestimonialsSection";

/**
 * Renders a store's saved page. Shared by the public storefront and the studio preview, so what
 * a merchant sees while editing is exactly what a customer gets.
 *
 * Values are read defensively even though the API validated them: a stored document can always
 * be older than this renderer.
 */

const str = (value: unknown, fallback = ""): string => (typeof value === "string" ? value : fallback);
const num = (value: unknown, fallback: number): number => (typeof value === "number" && Number.isFinite(value) ? value : fallback);
const bool = (value: unknown, fallback: boolean): boolean => (typeof value === "boolean" ? value : fallback);
const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;

function rows(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is Record<string, unknown> => typeof entry === "object" && entry !== null && !Array.isArray(entry));
}

/**
 * Studio-only hooks that turn the rendered page into an editable canvas. The public storefront
 * passes nothing, so a customer's page carries no handles, drop targets or extra markup.
 *
 * Everything here is drag state the canvas owns; the renderer only draws it. That keeps the
 * drag rules in one place (the studio) and this file a straight mapping from props to pixels.
 */
export type SectionEditor = {
  selectedId: string | null;
  select: (id: string) => void;
  move: (id: string, delta: number) => void;
  duplicate: (id: string) => void;
  remove: (id: string) => void;
  dragStart: (id: string, event: DragEvent<HTMLElement>) => void;
  dragEnd: () => void;
  dragOver: (id: string, event: DragEvent<HTMLElement>) => void;
  dragLeave: (id: string, event: DragEvent<HTMLElement>) => void;
  drop: (id: string, event: DragEvent<HTMLElement>) => void;
  /** Which edge of this section the dragged item would land on, if any. */
  dropSide: (id: string) => DropSide | null;
  draggingId: string | null;
};

export type StorefrontRendererProps = {
  layout: StoreLayout;
  store: PublicStore;
  products: Product[];
  categories: { name: string; count: number }[];
  mode: SectionMode;
  onNavigate?: (href: string) => void;
  controls?: CatalogueControls;
  /** Studio-only: selection, reordering and the per-section toolbar. */
  editor?: SectionEditor;
};

function categoriesForProducts(products: Product[]): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const product of products) {
    const name = product.category?.trim();
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return Array.from(counts, ([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name));
}

function renderSection(section: LayoutSection, common: SectionCommon, controls?: CatalogueControls): ReactNode {
  const p = section.props ?? {};
  switch (section.type) {
    case "announcement":
      return (
        <AnnouncementSection
          {...common}
          text={str(p.text)}
          linkLabel={str(p.linkLabel)}
          linkHref={str(p.linkHref)}
          tone={oneOf(p.tone, ["accent", "muted"] as const, "accent")}
        />
      );
    case "hero":
      return (
        <HeroSection
          {...common}
          eyebrow={str(p.eyebrow)}
          title={str(p.title)}
          subtitle={str(p.subtitle)}
          description={str(p.description)}
          ctaLabel={str(p.ctaLabel)}
          ctaHref={str(p.ctaHref)}
          imageUrl={str(p.imageUrl)}
          align={oneOf(p.align, ["left", "center"] as const, "left")}
          height={oneOf(p.height, ["compact", "tall"] as const, "tall")}
        />
      );
    case "featured": {
      const channel = oneOf(p.channel, ["all", "merch", "dropshipping"] as const, "all");
      const sectionProducts = channel === "all" ? common.products : common.products.filter((product) => product.channel === channel);
      return (
        <FeaturedSection
          {...common}
          products={sectionProducts}
          channel={channel}
          title={str(p.title)}
          subtitle={str(p.subtitle)}
          count={Math.min(Math.max(num(p.count, 4), 1), 8)}
          columns={oneOf(p.columns, ["2", "3", "4"] as const, "4")}
        />
      );
    }
    case "catalogue": {
      const channel = oneOf(p.channel, ["all", "merch", "dropshipping"] as const, "all");
      const sectionProducts = channel === "all" ? common.products : common.products.filter((product) => product.channel === channel);
      const sectionCommon = channel === "all"
        ? common
        : { ...common, products: sectionProducts, categories: categoriesForProducts(sectionProducts) };
      return (
        <CatalogueSection
          {...sectionCommon}
          products={sectionProducts}
          channel={channel}
          title={str(p.title)}
          subtitle={str(p.subtitle)}
          showSearch={bool(p.showSearch, true)}
          showSort={bool(p.showSort, true)}
          columns={oneOf(p.columns, ["2", "3", "4"] as const, "4")}
          controls={controls}
        />
      );
    }
    case "categories":
      return <CategoriesSection {...common} title={str(p.title)} subtitle={str(p.subtitle)} />;
    case "richText":
      return (
        <RichTextSection
          {...common}
          title={str(p.title)}
          body={str(p.body)}
          align={oneOf(p.align, ["left", "center"] as const, "left")}
        />
      );
    case "imageBanner":
      return (
        <ImageBannerSection
          {...common}
          imageUrl={str(p.imageUrl)}
          title={str(p.title)}
          subtitle={str(p.subtitle)}
          ctaLabel={str(p.ctaLabel)}
          ctaHref={str(p.ctaHref)}
          height={oneOf(p.height, ["compact", "tall"] as const, "compact")}
        />
      );
    case "splitFeature":
      return (
        <SplitFeatureSection
          {...common}
          imageUrl={str(p.imageUrl)}
          title={str(p.title)}
          body={str(p.body)}
          ctaLabel={str(p.ctaLabel)}
          ctaHref={str(p.ctaHref)}
          flip={bool(p.flip, false)}
        />
      );
    case "stats":
      return (
        <StatsSection
          {...common}
          title={str(p.title)}
          items={rows(p.items).map((item) => ({ value: str(item.value), label: str(item.label) }))}
        />
      );
    case "testimonials":
      return (
        <TestimonialsSection
          {...common}
          title={str(p.title)}
          items={rows(p.items).map((item) => ({ quote: str(item.quote), author: str(item.author) }))}
        />
      );
    case "faq":
      return (
        <FaqSection
          {...common}
          title={str(p.title)}
          items={rows(p.items).map((item) => ({ question: str(item.question), answer: str(item.answer) }))}
        />
      );
    case "gallery":
      return (
        <GallerySection
          {...common}
          title={str(p.title)}
          items={rows(p.items).map((item) => ({ imageUrl: str(item.imageUrl), caption: str(item.caption) }))}
        />
      );
    case "logoStrip":
      return (
        <LogoStripSection
          {...common}
          title={str(p.title)}
          items={rows(p.items).map((item) => ({ label: str(item.label) }))}
        />
      );
    case "newsletter":
      return (
        <NewsletterSection
          {...common}
          title={str(p.title)}
          body={str(p.body)}
          buttonLabel={str(p.buttonLabel)}
          placeholder={str(p.placeholder)}
        />
      );
    case "designCanvas":
      return <FreeformSection document={str(p.document, "{\"version\":1,\"nodes\":[]}")} />;
    case "footer":
      return (
        <FooterSection
          {...common}
          note={str(p.note)}
          links={rows(p.links).map((item) => ({ label: str(item.label), href: str(item.href) }))}
        />
      );
    default:
      return null;
  }
}

export function StorefrontRenderer({
  layout,
  store,
  products,
  categories,
  mode,
  onNavigate,
  controls,
  editor,
}: StorefrontRendererProps) {
  const accent = layout.theme.accent || store.themeColor || "#e11d2a";
  const style = {
    "--sf-accent": accent,
  } as CSSProperties;

  const themeClass = [
    "sf",
    `sf-mode-${layout.theme.mode}`,
    `sf-bg-effect-${layout.theme.backgroundEffect ?? "none"}`,
    `sf-font-${layout.theme.font}`,
    `sf-radius-${layout.theme.radius}`,
    `sf-density-${layout.theme.density}`,
    `sf-width-${layout.theme.contentWidth ?? "standard"}`,
    `sf-spacing-${layout.theme.sectionSpacing ?? "balanced"}`,
    `sf-text-${layout.theme.textScale ?? "normal"}`,
    `sf-contrast-${layout.theme.contrast ?? "standard"}`,
    layout.theme.reduceMotion ? "sf-reduce-motion" : "",
  ].filter(Boolean).join(" ");

  const common: SectionCommon = { store, products, categories, mode, onNavigate };
  const visible = layout.sections.filter((section) => section.visible);
  const catalogueControlId = visible.find((section) => section.type === "catalogue")?.id;

  if (visible.length === 0) return null;

  return (
    <div className={themeClass} style={style}>
      {visible.map((section) => {
        const sectionControls = section.type === "catalogue" && section.id === catalogueControlId ? controls : undefined;
        const content = renderSection(section, common, sectionControls);
        if (!content) return null;

        if (!editor) {
          return (
            <div key={section.id} id={section.id} className="sf-section" data-section-id={section.id}>
              {content}
            </div>
          );
        }

        const index = layout.sections.findIndex((entry) => entry.id === section.id);
        const selected = editor.selectedId === section.id;
        const side = editor.dropSide(section.id);
        const classes = [
          "sf-section",
          "sf-editable",
          selected ? "is-selected" : "",
          editor.draggingId === section.id ? "is-dragging" : "",
          side ? `is-drop-${side}` : "",
        ]
          .filter(Boolean)
          .join(" ");

        return (
          <div
            key={section.id}
            id={section.id}
            className={classes}
            data-section-id={section.id}
            role="group"
            aria-label={`Section ${section.id}`}
            onDragOver={(event) => editor.dragOver(section.id, event)}
            onDragLeave={(event) => editor.dragLeave(section.id, event)}
            onDrop={(event) => editor.drop(section.id, event)}
            onClick={(event) => {
              // Let an interactive control inside the section keep its own click.
              const target = event.target as HTMLElement;
              if (target.closest("a,button,input,select,textarea")) return;
              editor.select(section.id);
            }}
          >
            <div className="sf-tools" onClick={(event) => event.stopPropagation()}>
              <button
                type="button"
                className="sf-tool sf-tool-grip"
                draggable
                title="Drag to reorder"
                aria-label={`Drag the ${section.type} section to reorder it`}
                onDragStart={(event) => editor.dragStart(section.id, event)}
                onDragEnd={editor.dragEnd}
              >
                <span aria-hidden="true">⠿</span>
              </button>
              <button
                type="button"
                className="sf-tool"
                title="Move up"
                aria-label={`Move the ${section.type} section up`}
                disabled={index <= 0}
                onClick={() => editor.move(section.id, -1)}
              >
                <span aria-hidden="true">↑</span>
              </button>
              <button
                type="button"
                className="sf-tool"
                title="Move down"
                aria-label={`Move the ${section.type} section down`}
                disabled={index < 0 || index >= layout.sections.length - 1}
                onClick={() => editor.move(section.id, 1)}
              >
                <span aria-hidden="true">↓</span>
              </button>
              <button
                type="button"
                className="sf-tool"
                title="Duplicate"
                aria-label={`Duplicate the ${section.type} section`}
                onClick={() => editor.duplicate(section.id)}
              >
                <span aria-hidden="true">⧉</span>
              </button>
              <button
                type="button"
                className="sf-tool sf-tool-danger"
                title="Delete"
                aria-label={`Delete the ${section.type} section`}
                onClick={() => editor.remove(section.id)}
              >
                <span aria-hidden="true">✕</span>
              </button>
            </div>
            {content}
          </div>
        );
      })}
    </div>
  );
}
