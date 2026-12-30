import { useId, useState } from "react";
import type { NewsletterProps } from "../contract";

/**
 * Email capture. There is no backend yet, so submitting only confirms locally: the form is
 * replaced by a polite status message and nothing leaves the page.
 */
export function NewsletterSection({ title, body, buttonLabel, placeholder }: NewsletterProps) {
  const inputId = useId();
  const [done, setDone] = useState(false);

  return (
    <section className="sf-sec sf-sec-newsletter">
      <div className="sf-wrap">
        <div className="sf-newsletter">
          {title.trim() ? <h2 className="sf-title">{title}</h2> : null}
          {body.trim() ? <p className="sf-body">{body}</p> : null}
          {done ? (
            <p className="sf-newsletter-done" role="status">
              Thanks — we will be in touch.
            </p>
          ) : (
            <form
              className="sf-newsletter-form"
              onSubmit={(event) => {
                event.preventDefault();
                setDone(true);
              }}
            >
              <label className="sr-only" htmlFor={inputId}>
                Email address
              </label>
              <input
                className="sf-newsletter-input"
                id={inputId}
                type="email"
                name="email"
                autoComplete="email"
                required
                placeholder={placeholder}
              />
              <button type="submit" className="sf-cta">
                {buttonLabel}
              </button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
