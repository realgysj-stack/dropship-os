import type { ReactNode } from "react";
import { Link } from "../../router";
import type { Product, PublicStore } from "../../lib/types";

/**
 * The shared contract between the storefront renderer and every section component.
 *
 * A section is a pure presentational component: the renderer resolves the merchant's stored
 * props into these typed fields, so a section never sees raw JSON and never has to defend
 * against it. All copy arrives as plain strings and is rendered as text nodes.
 */

export type SectionMode = "live" | "preview";

export type SectionCommon = {
  store: PublicStore;
  products: Product[];
  categories: { name: string; count: number }[];
  mode: SectionMode;
  /** In preview, links must not navigate the editor away. */
  onNavigate?: (href: string) => void;
};

export type CatalogueControls = {
  query: string;
  onQuery: (value: string) => void;
  sort: string;
  onSort: (value: string) => void;
  activeCategory: string;
  onCategory: (name: string) => void;
  summary: string;
  status: "loading" | "ready" | "error";
  hasFilters: boolean;
  onClear: () => void;
  onRetry: () => void;
};

export type AnnouncementProps = SectionCommon & {
  text: string;
  linkLabel: string;
  linkHref: string;
  tone: "accent" | "muted";
};

export type HeroProps = SectionCommon & {
  eyebrow: string;
  title: string;
  subtitle: string;
  description: string;
  ctaLabel: string;
  ctaHref: string;
  imageUrl: string;
  align: "left" | "center";
  height: "compact" | "tall";
};

export type FeaturedProps = SectionCommon & {
  title: string;
  subtitle: string;
  count: number;
  columns: "2" | "3" | "4";
  channel: "all" | "merch" | "dropshipping";
};

export type CatalogueProps = SectionCommon & {
  title: string;
  subtitle: string;
  showSearch: boolean;
  showSort: boolean;
  columns: "2" | "3" | "4";
  channel: "all" | "merch" | "dropshipping";
  controls?: CatalogueControls;
};

export type CategoriesProps = SectionCommon & {
  title: string;
  subtitle: string;
};

export type RichTextProps = SectionCommon & {
  title: string;
  body: string;
  align: "left" | "center";
};

export type ImageBannerProps = SectionCommon & {
  imageUrl: string;
  title: string;
  subtitle: string;
  ctaLabel: string;
  ctaHref: string;
  height: "compact" | "tall";
};

export type SplitFeatureProps = SectionCommon & {
  imageUrl: string;
  title: string;
  body: string;
  ctaLabel: string;
  ctaHref: string;
  flip: boolean;
};

export type StatsProps = SectionCommon & {
  title: string;
  items: { value: string; label: string }[];
};

export type TestimonialsProps = SectionCommon & {
  title: string;
  items: { quote: string; author: string }[];
};

export type FaqProps = SectionCommon & {
  title: string;
  items: { question: string; answer: string }[];
};

export type GalleryProps = SectionCommon & {
  title: string;
  items: { imageUrl: string; caption: string }[];
};

export type LogoStripProps = SectionCommon & {
  title: string;
  items: { label: string }[];
};

export type NewsletterProps = SectionCommon & {
  title: string;
  body: string;
  buttonLabel: string;
  placeholder: string;
};

export type FooterProps = SectionCommon & {
  note: string;
  links: { label: string; href: string }[];
};

/* ------------------------------------------------------------------ helpers */

/** True when a link leaves this site, so it needs rel and target handling. */
export function isExternalHref(href: string): boolean {
  return /^https:\/\//i.test(href);
}

/**
 * One link that behaves correctly in both modes: a real href for crawlers and middle-click,
 * a no-op in the editor preview where leaving the page would lose the merchant's work.
 */
export function SectionLink({
  href,
  mode,
  onNavigate,
  className,
  children,
  ariaLabel,
}: {
  href: string;
  mode: SectionMode;
  onNavigate?: (href: string) => void;
  className?: string;
  children: ReactNode;
  ariaLabel?: string;
}) {
  if (!href) return <span className={className}>{children}</span>;

  if (mode === "preview") {
    return (
      <button
        type="button"
        className={className}
        aria-label={ariaLabel}
        onClick={(event) => {
          event.preventDefault();
          onNavigate?.(href);
        }}
      >
        {children}
      </button>
    );
  }

  if (isExternalHref(href)) {
    return (
      <a className={className} href={href} aria-label={ariaLabel} rel="noopener noreferrer nofollow" target="_blank">
        {children}
      </a>
    );
  }

  if (href.startsWith("#")) {
    return (
      <a className={className} href={href} aria-label={ariaLabel}>
        {children}
      </a>
    );
  }

  return (
    <Link to={href} className={className} aria-label={ariaLabel}>
      {children}
    </Link>
  );
}

/** Column class suffix that the stylesheet understands. */
export function columnClass(columns: "2" | "3" | "4"): string {
  return `sf-grid-${columns}`;
}
