import type { TestimonialsProps } from "../contract";

/**
 * Customer quotes. Empty quotes are dropped rather than rendered as blank cards, so a
 * half-filled section in the editor never looks broken on the live storefront.
 */
export function TestimonialsSection({ title, items }: TestimonialsProps) {
  const quotes = items.filter((item) => item.quote.trim().length > 0);

  return (
    <section className="sf-sec sf-sec-testimonials">
      <div className="sf-wrap">
        {title.trim() ? (
          <div className="sf-head">
            <h2 className="sf-title">{title}</h2>
          </div>
        ) : null}
        {quotes.length > 0 ? (
          <div className="sf-quotes">
            {quotes.map((item, index) => (
              <blockquote className="sf-quote" key={`${index}-${item.author}`}>
                <p>{item.quote}</p>
                <cite className="sf-quote-author">{item.author}</cite>
              </blockquote>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}
