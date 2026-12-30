import type { FaqProps } from "../contract";

/**
 * Questions and answers as native details/summary, so keyboard and screen reader behaviour
 * comes from the browser instead of hand-rolled collapse state.
 */
export function FaqSection({ title, items }: FaqProps) {
  const entries = items.filter((item) => item.question.trim().length > 0);

  return (
    <section className="sf-sec sf-sec-faq">
      <div className="sf-wrap">
        {title.trim() ? (
          <div className="sf-head">
            <h2 className="sf-title">{title}</h2>
          </div>
        ) : null}
        {entries.length > 0 ? (
          <div className="sf-faq">
            {entries.map((item, index) => (
              <details className="sf-faq-item" key={`${index}-${item.question}`}>
                <summary className="sf-faq-q">{item.question}</summary>
                {item.answer.trim() ? <p className="sf-faq-a">{item.answer}</p> : null}
              </details>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}
