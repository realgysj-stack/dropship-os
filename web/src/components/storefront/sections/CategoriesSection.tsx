import { pluralise } from "../../../lib/format";
import type { CategoriesProps } from "../contract";
import { SectionLink } from "../contract";

/**
 * The category index: one link per category into the catalogue, pre-filtered by name.
 * When the store has no categories the heading still renders, but the grid is omitted.
 */
export function CategoriesSection({ store, categories, mode, onNavigate, title, subtitle }: CategoriesProps) {
  return (
    <section className="sf-sec sf-sec-categories">
      <div className="sf-wrap">
        {title || subtitle ? (
          <div className="sf-head">
            {title ? <h2 className="sf-title">{title}</h2> : null}
            {subtitle ? <p className="sf-sub">{subtitle}</p> : null}
          </div>
        ) : null}

        {categories.length > 0 ? (
          <div className="sf-cat-grid">
            {categories.map((category) => (
              <SectionLink
                key={category.name}
                href={`/${store.slug}?category=${encodeURIComponent(category.name)}`}
                mode={mode}
                onNavigate={onNavigate}
                className="sf-cat"
              >
                <span className="sf-cat-name">{category.name}</span>
                <span className="sf-cat-count">
                  {`${category.count} ${pluralise(category.count, "item")}`}
                </span>
              </SectionLink>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}
