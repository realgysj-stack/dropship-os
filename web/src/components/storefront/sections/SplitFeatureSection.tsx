import type { ReactNode } from "react";
import type { SplitFeatureProps } from "../contract";
import { SectionLink } from "../contract";

/**
 * Image beside a copy column, used for a single focused feature or story.
 * The image is decorative: the heading and body carry the meaning.
 */

function paragraphs(body: string): string[] {
  return body
    .split(/\n[ \t]*\n/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0);
}

function withBreaks(block: string): ReactNode[] {
  return block.split("\n").map((line, index) => (
    <span key={index}>
      {index > 0 ? <br /> : null}
      {line}
    </span>
  ));
}

export function SplitFeatureSection({
  imageUrl,
  title,
  body,
  ctaLabel,
  ctaHref,
  flip,
  mode,
  onNavigate,
}: SplitFeatureProps) {
  const blocks = paragraphs(body);
  if (!imageUrl && !title && blocks.length === 0 && !ctaLabel) return null;

  const rootClass = ["sf-sec", "sf-sec-split-feature", "sf-split", flip ? "sf-split-flip" : ""]
    .filter((token) => token.length > 0)
    .join(" ");

  return (
    <section className={rootClass}>
      <div className="sf-wrap">
        {imageUrl ? (
          <div className="sf-split-media">
            <img src={imageUrl} alt="" loading="lazy" />
          </div>
        ) : null}
        <div className="sf-split-body">
          {title ? <h2 className="sf-title">{title}</h2> : null}
          {blocks.length > 0 ? (
            <div className="sf-prose">
              {blocks.map((block, index) => (
                <p key={index}>{withBreaks(block)}</p>
              ))}
            </div>
          ) : null}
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
