import type { LogoStripProps } from "../contract";

/**
 * A quiet row of partner or press names. Labels are text rather than images so the strip
 * stays legible without asset uploads.
 */
export function LogoStripSection({ title, items }: LogoStripProps) {
  const labels = items.filter((item) => item.label.trim().length > 0);

  return (
    <section className="sf-sec sf-sec-logoStrip">
      <div className="sf-wrap">
        {title.trim() ? (
          <div className="sf-head">
            <h2 className="sf-title">{title}</h2>
          </div>
        ) : null}
        {labels.length > 0 ? (
          <div className="sf-logos">
            {labels.map((item, index) => (
              <span className="sf-logo" key={`${index}-${item.label}`}>
                {item.label}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}
