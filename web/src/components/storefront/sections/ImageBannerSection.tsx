import type { ImageBannerProps } from "../contract";
import { SectionLink } from "../contract";

/**
 * A wide promotional panel. The photograph is decorative backdrop, so the veil keeps the copy
 * legible without the image carrying any meaning of its own.
 */

export function ImageBannerSection({
  imageUrl,
  title,
  subtitle,
  ctaLabel,
  ctaHref,
  height,
  mode,
  onNavigate,
}: ImageBannerProps) {
  if (!imageUrl && !title && !subtitle && !ctaLabel) return null;

  return (
    <section className={`sf-sec sf-sec-image-banner sf-banner sf-banner-${height}`}>
      <div className="sf-wrap">
        {imageUrl ? (
          <>
            <img className="sf-banner-img" src={imageUrl} alt="" loading="lazy" />
            <span className="sf-banner-veil" aria-hidden="true" />
          </>
        ) : null}
        <div className="sf-banner-body">
          {title ? <h2 className="sf-title">{title}</h2> : null}
          {subtitle ? <p className="sf-sub">{subtitle}</p> : null}
          {ctaLabel ? (
            <SectionLink href={ctaHref} mode={mode} onNavigate={onNavigate} className="sf-cta">
              {ctaLabel}
            </SectionLink>
          ) : null}
        </div>
      </div>
    </section>
  );
}
