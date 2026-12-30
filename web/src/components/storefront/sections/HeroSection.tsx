import type { HeroProps } from "../contract";
import { SectionLink } from "../contract";

/**
 * The page opener: an optional background photograph under a veil, one headline and one
 * call to action. Copy falls back to the store's own profile so an empty hero still reads.
 */
export function HeroSection({
  store,
  mode,
  onNavigate,
  eyebrow,
  title,
  subtitle,
  description,
  ctaLabel,
  ctaHref,
  imageUrl,
  align,
  height,
}: HeroProps) {
  const headline = title || store.name;
  const line = subtitle || store.tagline;
  const body = description || store.description;

  return (
    <section className={`sf-sec sf-sec-hero sf-hero sf-hero-${height} sf-hero-${align}`}>
      {imageUrl ? <img className="sf-hero-img" src={imageUrl} alt="" loading="lazy" decoding="async" /> : null}
      {imageUrl ? <span className="sf-hero-veil" aria-hidden="true" /> : null}
      <div className="sf-wrap sf-hero-inner">
        {eyebrow ? <p className="sf-eyebrow">{eyebrow}</p> : null}
        <h1 className="sf-hero-title">{headline}</h1>
        {line ? <p className="sf-sub">{line}</p> : null}
        {body ? <p className="sf-body">{body}</p> : null}
        {ctaLabel ? (
          <SectionLink href={ctaHref} mode={mode} onNavigate={onNavigate} className="sf-cta">
            {ctaLabel}
          </SectionLink>
        ) : null}
      </div>
    </section>
  );
}
