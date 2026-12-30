import type { GalleryProps } from "../contract";

/**
 * A small grid of photographs with optional captions. Items without a usable image are dropped
 * rather than shown as empty frames, and the grid is capped so one section never swamps the page.
 */

const MAX_ITEMS = 6;

export function GallerySection({ title, items }: GalleryProps) {
  const usable = items.filter((item) => item.imageUrl).slice(0, MAX_ITEMS);

  if (!title && usable.length === 0) return null;

  return (
    <section className="sf-sec sf-sec-gallery">
      <div className="sf-wrap">
        {title ? (
          <header className="sf-head">
            <h2 className="sf-title">{title}</h2>
          </header>
        ) : null}
        {usable.length > 0 ? (
          <div className="sf-gallery">
            {usable.map((item, index) => (
              <figure className="sf-gallery-item" key={index}>
                <img src={item.imageUrl} alt="" loading="lazy" />
                {item.caption ? <figcaption className="sf-gallery-cap">{item.caption}</figcaption> : null}
              </figure>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}
