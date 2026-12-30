import type { AnnouncementProps } from "../contract";
import { SectionLink } from "../contract";

/**
 * A single-line store notice. Renders nothing but text and, when configured, one link,
 * so it stays a valid, screen-reader-friendly band above the page content.
 */
export function AnnouncementSection({ text, linkLabel, linkHref, tone, mode, onNavigate }: AnnouncementProps) {
  return (
    <section className={`sf-sec sf-sec-announcement sf-announce sf-announce-${tone}`}>
      <div className="sf-wrap sf-announce-inner">
        <p className="sf-announce-text">{text}</p>
        {linkLabel ? (
          <SectionLink href={linkHref} mode={mode} onNavigate={onNavigate} className="sf-announce-link">
            {linkLabel}
          </SectionLink>
        ) : null}
      </div>
    </section>
  );
}
