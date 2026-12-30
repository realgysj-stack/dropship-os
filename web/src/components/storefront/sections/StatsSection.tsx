import type { StatsProps } from "../contract";

/**
 * A short row of headline numbers. Each figure is a text pair rather than an image of a number,
 * so it stays readable, searchable and translatable.
 */

export function StatsSection({ title, items }: StatsProps) {
  const usable = items.filter((item) => item.value || item.label);

  if (!title && usable.length === 0) return null;

  return (
    <section className="sf-sec sf-sec-stats">
      <div className="sf-wrap">
        {title ? (
          <header className="sf-head">
            <h2 className="sf-title">{title}</h2>
          </header>
        ) : null}
        {usable.length > 0 ? (
          <div className="sf-stats">
            {usable.map((item, index) => (
              <div className="sf-stat" key={index}>
                <span className="sf-stat-value">{item.value}</span>
                <span className="sf-stat-label">{item.label}</span>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}
