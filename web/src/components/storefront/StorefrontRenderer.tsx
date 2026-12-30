import type { CSSProperties, ReactNode } from "react";
import type { LayoutSection, Product, PublicStore, StoreLayout } from "../../lib/types";
import type { CatalogueControls, SectionCommon, SectionMode } from "./contract";
import { AnnouncementSection } from "./sections/AnnouncementSection";
import { CatalogueSection } from "./sections/CatalogueSection";
import { CategoriesSection } from "./sections/CategoriesSection";
import { FaqSection } from "./sections/FaqSection";
import { FeaturedSection } from "./sections/FeaturedSection";
import { FooterSection } from "./sections/FooterSection";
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

export type StorefrontRendererProps = {
  layout: StoreLayout;
  store: PublicStore;
  products: Product[];
  categories: { name: string; count: number }[];
  mode: SectionMode;
  onNavigate?: (href: string) => void;
  controls?: CatalogueControls;
  /** Studio-only: mark and select sections in the canvas. */
  selectedId?: string | null;
  onSelectSection?: (id: string) => void;
};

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
    case "featured":
      return (
        <FeaturedSection
          {...common}
          title={str(p.title)}
          subtitle={str(p.subtitle)}
          count={Math.min(Math.max(num(p.count, 4), 1), 8)}
          columns={oneOf(p.columns, ["2", "3", "4"] as const, "4")}
        />
      );
    case "catalogue":
      return (
        <CatalogueSection
          {...common}
          title={str(p.title)}
          subtitle={str(p.subtitle)}
          showSearch={bool(p.showSearch, true)}
          showSort={bool(p.showSort, true)}
          columns={oneOf(p.columns, ["2", "3", "4"] as const, "4")}
          controls={controls}
        />
      );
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
  selectedId,
  onSelectSection,
}: StorefrontRendererProps) {
  const accent = layout.theme.accent || store.themeColor || "#e11d2a";
  const style = {
    "--sf-accent": accent,
  } as CSSProperties;

  const themeClass = [
    "sf",
    `sf-mode-${layout.theme.mode}`,
    `sf-font-${layout.theme.font}`,
    `sf-radius-${layout.theme.radius}`,
    `sf-density-${layout.theme.density}`,
  ].join(" ");

  const common: SectionCommon = { store, products, categories, mode, onNavigate };
  const visible = layout.sections.filter((section) => section.visible);

  return (
    <div className={themeClass} style={style}>
      {visible.map((section) => {
        const selected = selectedId === section.id;
        const content = renderSection(section, common, controls);
        if (!content) return null;
        if (!onSelectSection) {
          return (
            <div key={section.id} id={section.id} className="sf-section" data-section-id={section.id}>
              {content}
            </div>
          );
        }
        return (
          <div
            key={section.id}
            id={section.id}
            className={`sf-section sf-editable${selected ? " is-selected" : ""}`}
            data-section-id={section.id}
            role="group"
            aria-label={`Section ${section.id}`}
            onClick={(event) => {
              // Let an interactive control inside the section keep its own click.
              const target = event.target as HTMLElement;
              if (target.closest("a,button,input,select,textarea")) return;
              onSelectSection(section.id);
            }}
          >
            {content}
          </div>
        );
      })}
    </div>
  );
}
